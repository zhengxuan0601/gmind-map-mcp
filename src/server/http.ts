import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { GimiMindApiClient } from '../client/apiClient.js'
import { GimiMindApiError } from '../client/errors.js'
import { getApiBaseUrl, PACKAGE_NAME, PACKAGE_VERSION } from '../config.js'
import { logger } from '../utils/logger.js'
import { createGimiMindServer, type CreateGimiMindServerOptions } from './createServer.js'

export const DEFAULT_OAUTH_RESOURCE_METADATA_URL = 'https://mind.zdxblog.cn/.well-known/oauth-protected-resource'
export const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024
export const DEFAULT_TOKEN_CACHE_TTL_MS = 30_000
const MAX_TOKEN_CACHE_ENTRIES = 2_000
const PAT_FORMAT_PATTERN = /^gm_pat_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{32}$/
const DEFAULT_SCOPES = 'mind:read mind:write share:write'

export interface StartHttpServerOptions extends CreateGimiMindServerOptions {
	host?: string
	port?: number
	path?: string
	resourceMetadataUrl?: string
	corsOrigin?: string
	maxBodyBytes?: number
	tokenCacheTtlMs?: number
	validateToken?: boolean
	registerSignalHandlers?: boolean
	shutdownTimeoutMs?: number
}

class PayloadTooLargeError extends Error {
	constructor(maxBytes: number) {
		super(`Request body exceeds limit of ${maxBytes} bytes`)
		this.name = 'PayloadTooLargeError'
	}
}

class InvalidJsonBodyError extends Error {
	constructor() {
		super('Invalid JSON request body')
		this.name = 'InvalidJsonBodyError'
	}
}

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex')
}

function parseEndpointPaths(rawPath?: string): Set<string> {
	const source = rawPath ?? '/mcp,/mcp-server'
	const paths = source
		.split(',')
		.map(item => item.trim())
		.filter(Boolean)
		.map(item => {
			const normalized = item.startsWith('/') ? item : `/${item}`
			return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized
		})
	return new Set(paths.length > 0 ? paths : ['/mcp', '/mcp-server'])
}

function normalizePathname(pathname: string): string {
	return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
}

function extractBearerToken(request: IncomingMessage): { present: boolean; token?: string } {
	const authorization = request.headers.authorization
	if (typeof authorization !== 'string' || !authorization.trim()) {
		return { present: false }
	}
	const match = /^Bearer\s+(.+)$/i.exec(authorization.trim())
	const token = match?.[1]?.trim()
	return { present: true, token: token || undefined }
}

function applyCorsHeaders(res: ServerResponse, corsOrigin: string): void {
	res.setHeader('Access-Control-Allow-Origin', corsOrigin)
	res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
	res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Mcp-Session-Id, Last-Event-ID, MCP-Protocol-Version')
	res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, WWW-Authenticate, Retry-After')
	res.setHeader('Access-Control-Max-Age', '86400')
}

function buildWwwAuthenticateHeader(resourceMetadataUrl: string, invalidToken: boolean): string {
	const safeUrl = resourceMetadataUrl.replace(/"/g, '')
	const parts = [`Bearer resource_metadata="${safeUrl}"`, `scope="${DEFAULT_SCOPES}"`]
	if (invalidToken) {
		parts.push('error="invalid_token"')
	}
	return parts.join(', ')
}

function sendJson(
	res: ServerResponse,
	statusCode: number,
	body: Record<string, unknown>,
	extraHeaders: Record<string, string> = {}
): void {
	res.writeHead(statusCode, {
		'Content-Type': 'application/json; charset=utf-8',
		...extraHeaders
	})
	res.end(JSON.stringify(body))
}

function sendUnauthorized(
	res: ServerResponse,
	resourceMetadataUrl: string,
	invalidToken: boolean,
	description: string
): void {
	sendJson(
		res,
		401,
		{
			error: invalidToken ? 'invalid_token' : 'unauthorized',
			error_description: description
		},
		{
			'WWW-Authenticate': buildWwwAuthenticateHeader(resourceMetadataUrl, invalidToken),
			'Cache-Control': 'no-store'
		}
	)
}

async function readJsonBody(request: IncomingMessage, maxBodyBytes: number): Promise<unknown> {
	const contentLengthHeader = request.headers['content-length']
	if (typeof contentLengthHeader === 'string') {
		const declaredLength = Number(contentLengthHeader)
		if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
			request.resume()
			throw new PayloadTooLargeError(maxBodyBytes)
		}
	}

	const chunks: Buffer[] = []
	let totalBytes = 0
	for await (const chunk of request.iterator({ destroyOnReturn: false })) {
		const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
		totalBytes += buffer.byteLength
		if (totalBytes > maxBodyBytes) {
			request.resume()
			throw new PayloadTooLargeError(maxBodyBytes)
		}
		chunks.push(buffer)
	}

	const raw = Buffer.concat(chunks).toString('utf8').trim()
	if (!raw) throw new InvalidJsonBodyError()
	try {
		return JSON.parse(raw)
	} catch {
		throw new InvalidJsonBodyError()
	}
}

export async function closeHttpServerGracefully(server: Server, timeoutMs = 10_000): Promise<void> {
	await new Promise<void>(resolve => {
		let finished = false
		const done = () => {
			if (!finished) {
				finished = true
				clearTimeout(timer)
				resolve()
			}
		}
		const timer = setTimeout(() => {
			logger.warn('HTTP server graceful shutdown timed out, closing remaining connections')
			server.closeAllConnections?.()
			done()
		}, timeoutMs)
		timer.unref?.()
		server.close(() => done())
		server.closeIdleConnections?.()
	})
}

/**
 * Production-hardened Streamable HTTP transport entry for Remote MCP hosting.
 * Supports:
 * - Standard MCP OAuth 2.1 discovery via HTTP 401 + WWW-Authenticate resource_metadata
 * - Direct PAT authentication via Authorization: Bearer gm_pat_...
 * - Request size limiting, CORS handling, token verification caching, structured stderr logging, and graceful shutdown
 */
export async function startHttpServer(options: StartHttpServerOptions = {}): Promise<Server> {
	const env = options.env ?? process.env
	const host = options.host ?? env.GIMIMIND_MCP_HOST ?? '127.0.0.1'
	const port = options.port ?? Number(env.GIMIMIND_MCP_PORT || 3100)
	const endpointPaths = parseEndpointPaths(options.path ?? env.GIMIMIND_MCP_PATH)
	const resourceMetadataUrl = (
		options.resourceMetadataUrl
		?? env.GIMIMIND_OAUTH_RESOURCE_METADATA_URL
		?? DEFAULT_OAUTH_RESOURCE_METADATA_URL
	).trim()
	const corsOrigin = (options.corsOrigin ?? env.GIMIMIND_MCP_CORS_ORIGIN ?? '*').trim() || '*'
	const limit = options.maxBodyBytes ?? Number(env.GIMIMIND_MCP_MAX_BODY_BYTES || DEFAULT_MAX_BODY_BYTES)
	const maxBodyBytes = Number.isSafeInteger(limit) ? Math.max(1024, limit) : DEFAULT_MAX_BODY_BYTES
	const ttl = options.tokenCacheTtlMs ?? DEFAULT_TOKEN_CACHE_TTL_MS
	const tokenCacheTtlMs = Number.isFinite(ttl) ? Math.max(0, ttl) : DEFAULT_TOKEN_CACHE_TTL_MS
	const validateToken = options.validateToken ?? true
	const apiBaseUrl = getApiBaseUrl(options.apiBaseUrl, env)
	const fetchImpl = options.fetchImpl ?? fetch
	const startedAt = Date.now()
	const tokenValidationCache = new Map<string, number>()

	type Verification = 'valid' | 'invalid' | 'upstream_error' | { retryAfter: number }
	const validations = new Map<string, Promise<Verification>>()

	async function fetchIdentity(token: string, key: string): Promise<Verification> {
		const cacheUntil = Date.now() + tokenCacheTtlMs
		try {
			const client = new GimiMindApiClient({ token, baseUrl: apiBaseUrl, fetchImpl, timeoutMs: options.timeoutMs })
			const me = await client.getMe()
			if (typeof me?.userId !== 'string' || !me.userId.trim()) return 'upstream_error'
			const expiresAt = me.token?.expiresAt == null ? Infinity : Date.parse(me.token.expiresAt)
			if (Number.isNaN(expiresAt)) return 'upstream_error'
			if (expiresAt <= Date.now()) return 'invalid'
			const until = Math.min(cacheUntil, expiresAt)
			if (until > Date.now()) {
				if (tokenValidationCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
					const oldestKey = tokenValidationCache.keys().next().value
					if (oldestKey) tokenValidationCache.delete(oldestKey)
				}
				tokenValidationCache.set(key, until)
			}
			return 'valid'
		} catch (error) {
			if (error instanceof GimiMindApiError) {
				if (error.status === 401 || error.status === 403) return 'invalid'
				if (error.status === 429) return { retryAfter: error.retryAfter ?? 60 }
			}
			logger.warn('Failed to verify Bearer token against GimiMind API', error)
			return 'upstream_error'
		}
	}

	async function verifyToken(token: string): Promise<Verification> {
		if (!validateToken) return 'valid'
		const key = hashToken(token)
		if ((tokenValidationCache.get(key) ?? 0) > Date.now()) return 'valid'
		tokenValidationCache.delete(key)
		const existing = validations.get(key)
		if (existing) return existing
		const pending = fetchIdentity(token, key).finally(() => validations.delete(key))
		validations.set(key, pending)
		return pending
	}

	async function handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
		const requestStart = Date.now()
		let requestUrl: URL
		try {
			requestUrl = new URL(req.url || '/', 'http://localhost')
		} catch {
			sendJson(res, 400, { error: 'invalid_request' })
			return
		}
		const pathname = normalizePathname(requestUrl.pathname)
		let authState = 'none'

		applyCorsHeaders(res, corsOrigin)

		res.on('finish', () => {
			logger.info('http_request', {
				method: req.method,
				path: pathname,
				statusCode: res.statusCode,
				durationMs: Date.now() - requestStart,
				auth: authState
			})
		})

		if (req.method === 'OPTIONS') {
			res.writeHead(204)
			res.end()
			return
		}

		if (pathname === '/health' && req.method === 'GET') {
			sendJson(res, 200, {
				status: 'ok',
				name: PACKAGE_NAME,
				version: PACKAGE_VERSION,
				transport: 'streamable-http',
				uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000)
			})
			return
		}

		if (!endpointPaths.has(pathname)) {
			sendJson(res, 404, { error: 'not_found', error_description: 'Not Found' })
			return
		}

		const extracted = extractBearerToken(req)
		const requestToken = extracted.present ? extracted.token : options.token
		if (!requestToken || !PAT_FORMAT_PATTERN.test(requestToken)) {
			authState = extracted.present ? 'invalid_format' : 'missing'
			sendUnauthorized(
				res,
				resourceMetadataUrl,
				extracted.present,
				extracted.present
					? 'Bearer token format is invalid. Re-authenticate via OAuth or supply a valid GimiMind PAT.'
					: 'Authentication required. Discover OAuth metadata via WWW-Authenticate resource_metadata or pass Authorization: Bearer <PAT>.'
			)
			return
		}

		const verification = await verifyToken(requestToken)
		if (res.destroyed || res.writableEnded) return
		if (typeof verification === 'object') {
			authState = 'rate_limited'
			sendJson(res, 429, { error: 'rate_limited' }, { 'Retry-After': String(verification.retryAfter) })
			return
		}
		if (verification === 'invalid') {
			authState = 'invalid_token'
			sendUnauthorized(
				res,
				resourceMetadataUrl,
				true,
				'Access token is invalid, expired, or revoked. Please re-authenticate.'
			)
			return
		}
		if (verification === 'upstream_error') {
			authState = 'upstream_error'
			sendJson(res, 502, {
				error: 'upstream_unavailable',
				error_description: 'Unable to validate token with GimiMind API. Please retry shortly.'
			})
			return
		}
		authState = 'authenticated'

		let parsedBody: unknown
		if (req.method === 'POST') {
			try {
				parsedBody = await readJsonBody(req, maxBodyBytes)
			} catch (error) {
				if (error instanceof PayloadTooLargeError) {
					sendJson(res, 413, {
						error: 'payload_too_large',
						error_description: error.message
					})
					return
				}
				if (error instanceof InvalidJsonBodyError) {
					sendJson(res, 400, {
						error: 'invalid_request',
						error_description: error.message
					})
					return
				}
				throw error
			}
		}

		if (res.destroyed || res.writableEnded) return
		const mcpServer = createGimiMindServer({
			...options,
			token: requestToken,
			allowLocalCredentials: false
		})
		const transport = new StreamableHTTPServerTransport({
			sessionIdGenerator: undefined
		})
		let cleanedUp = false
		const cleanup = () => {
			if (cleanedUp) return
			cleanedUp = true
			void transport.close().catch(error => logger.debug('Failed to close Streamable HTTP transport', error))
			void mcpServer.close().catch(error => logger.debug('Failed to close MCP server instance', error))
		}
		res.once('close', cleanup)

		try {
			await mcpServer.connect(transport)
			await transport.handleRequest(req, res, parsedBody)
		} finally {
			if (res.writableEnded || res.destroyed) cleanup()
		}
	}

	const httpServer = createServer((req, res) => {
		void handleHttpRequest(req, res).catch(error => {
			if (res.destroyed || res.writableEnded) return
			logger.error('Streamable HTTP request failed', error)
			if (res.headersSent) res.destroy()
			else sendJson(res, 500, { error: 'server_error', error_description: 'Internal Server Error' })
		})
	})

	await new Promise<void>((resolve, reject) => {
		httpServer.once('error', reject)
		httpServer.listen(port, host, () => {
			httpServer.off('error', reject)
			resolve()
		})
	})

	if (options.registerSignalHandlers) {
		let shuttingDown = false
		const handleShutdown = (signal: string) => {
			if (shuttingDown) return
			shuttingDown = true
			logger.info(`Received ${signal}, gracefully shutting down GimiMind MCP HTTP server`)
			void closeHttpServerGracefully(httpServer, options.shutdownTimeoutMs ?? 10_000).then(() => {
				process.exit(0)
			})
		}
		const interrupt = () => handleShutdown('SIGINT')
		const terminate = () => handleShutdown('SIGTERM')
		process.once('SIGINT', interrupt)
		process.once('SIGTERM', terminate)
		httpServer.once('close', () => {
			process.off('SIGINT', interrupt)
			process.off('SIGTERM', terminate)
		})
	}

	logger.info('GimiMind MCP Streamable HTTP server started', {
		host,
		port,
		paths: [...endpointPaths],
		resourceMetadataUrl,
		maxBodyBytes
	})
	return httpServer
}
