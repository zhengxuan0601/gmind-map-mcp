import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { logger } from '../utils/logger.js'
import { createGimiMindServer, type CreateGimiMindServerOptions } from './createServer.js'

export interface StartHttpServerOptions extends CreateGimiMindServerOptions {
	host?: string
	port?: number
	path?: string
}

function extractBearerToken(request: IncomingMessage): string | undefined {
	const authorization = request.headers.authorization
	if (typeof authorization !== 'string') {
		return undefined
	}
	const match = /^Bearer\s+(.+)$/i.exec(authorization.trim())
	return match?.[1]?.trim() || undefined
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = []
	for await (const chunk of request) {
		chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
	}
	const raw = Buffer.concat(chunks).toString('utf8').trim()
	if (!raw) {
		return undefined
	}
	return JSON.parse(raw)
}

/**
 * Streamable HTTP transport entry (reserved for remote MCP / P1 deployment).
 * Each stateless request creates a scoped MCP server instance bound to the
 * Authorization Bearer token (or fallback local/env credentials).
 */
export async function startHttpServer(options: StartHttpServerOptions = {}): Promise<Server> {
	const host = options.host ?? process.env.GIMIMIND_MCP_HOST ?? '127.0.0.1'
	const port = options.port ?? Number(process.env.GIMIMIND_MCP_PORT || 3100)
	const endpointPath = options.path ?? '/mcp'

	const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
		const requestUrl = new URL(req.url || '/', `http://${req.headers.host || `${host}:${port}`}`)

		if (requestUrl.pathname === '/health' && req.method === 'GET') {
			res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
			res.end(JSON.stringify({ status: 'ok', transport: 'streamable-http' }))
			return
		}

		if (requestUrl.pathname !== endpointPath) {
			res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
			res.end(JSON.stringify({ error: 'Not Found' }))
			return
		}

		const requestToken = extractBearerToken(req) ?? options.token
		const mcpServer = createGimiMindServer({
			...options,
			token: requestToken,
			allowLocalCredentials: false
		})
		const transport = new StreamableHTTPServerTransport({
			sessionIdGenerator: undefined
		})

		try {
			await mcpServer.connect(transport)
			const parsedBody = req.method === 'POST' ? await readJsonBody(req) : undefined
			await transport.handleRequest(req, res, parsedBody)
		} catch (error) {
			logger.error('Streamable HTTP request failed', error)
			if (!res.headersSent) {
				res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
				res.end(JSON.stringify({ error: 'Internal Server Error' }))
			}
		} finally {
			res.on('close', () => {
				void transport.close()
				void mcpServer.close()
			})
		}
	})

	await new Promise<void>((resolve, reject) => {
		httpServer.once('error', reject)
		httpServer.listen(port, host, () => {
			httpServer.off('error', reject)
			resolve()
		})
	})

	logger.info(`GimiMind MCP Streamable HTTP server listening on http://${host}:${port}${endpointPath}`)
	return httpServer
}
