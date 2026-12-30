import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PACKAGE_NAME, PACKAGE_VERSION } from '../src/config.js'
import { isExecutedDirectly } from '../src/index.js'
import {
	closeHttpServerGracefully,
	DEFAULT_OAUTH_RESOURCE_METADATA_URL,
	startHttpServer
} from '../src/server/http.js'

const VALID_PAT = 'gm_pat_valid123_1234567890abcdef1234567890abcdef'
const REVOKED_PAT = 'gm_pat_revoked1_1234567890abcdef1234567890abcdef'

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	})
}

const activeServers: Array<Awaited<ReturnType<typeof startHttpServer>>> = []

afterEach(async () => {
	while (activeServers.length > 0) {
		const server = activeServers.pop()!
		await closeHttpServerGracefully(server, 2_000)
	}
})

async function startTestServer(options: Parameters<typeof startHttpServer>[0] = {}) {
	const server = await startHttpServer({
		host: '127.0.0.1',
		port: 0,
		...options
	})
	activeServers.push(server)
	const { port } = server.address() as AddressInfo
	return {
		server,
		baseUrl: `http://127.0.0.1:${port}`
	}
}

describe('Remote Streamable HTTP MCP Server', () => {
	const ping = async (url: string, token = VALID_PAT) => {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
		})
		await response.text()
		return response
	}

	it('coalesces concurrent checks per token on the configured path and releases signal listeners', async () => {
		const before = process.listenerCount('SIGTERM')
		const fetchImpl = vi.fn(async () => {
			await new Promise(resolve => setTimeout(resolve, 40))
			return jsonResponse({ code: 0, data: { userId: 'test' } })
		})
		const { server, baseUrl } = await startTestServer({ fetchImpl, registerSignalHandlers: true, env: { GIMIMIND_MCP_PATH: 'custom' } })
		expect((await ping(baseUrl + '/mcp')).status).toBe(404)
		const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => ping(baseUrl + '/custom', i % 2 ? VALID_PAT : REVOKED_PAT)))
		expect(replies.every(response => response.status === 200)).toBe(true)
		expect(fetchImpl).toHaveBeenCalledTimes(2)
		await closeHttpServerGracefully(server)
		expect(process.listenerCount('SIGTERM')).toBe(before)
	})

	it('does not cache failures, rate limits, empty identity or expired tokens', async () => {
		const fetchImpl = vi.fn()
			.mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'Retry-After': '19' } }))
			.mockResolvedValueOnce(jsonResponse({ code: 0, data: {} }))
			.mockResolvedValueOnce(jsonResponse({ code: 0, data: { userId: 'test', token: { expiresAt: '2020-01-01' } } }))
			.mockResolvedValueOnce(jsonResponse({ code: 0, data: { userId: 'test' } }))
		const { baseUrl } = await startTestServer({ fetchImpl })
		const url = baseUrl + '/mcp'
		const limited = await ping(url)
		expect(limited.status).toBe(429)
		expect(limited.headers.get('retry-after')).toBe('19')
		expect((await ping(url)).status).toBe(502)
		expect((await ping(url)).status).toBe(401)
		expect((await ping(url)).status).toBe(200)
		expect(fetchImpl).toHaveBeenCalledTimes(4)
	})

	it('bounds upstream verification time even when the fetch implementation ignores abort', async () => {
		const { baseUrl } = await startTestServer({ timeoutMs: 10, fetchImpl: () => new Promise<Response>(() => {}) })
		expect((await ping(baseUrl + '/mcp')).status).toBe(502)
	})

	it('serves /health, handles CORS preflight, and returns 404 on unknown paths', async () => {
		const { baseUrl } = await startTestServer({ validateToken: false })

		const healthRes = await fetch(`${baseUrl}/health`)
		expect(healthRes.status).toBe(200)
		const healthBody = await healthRes.json() as Record<string, unknown>
		expect(healthBody).toMatchObject({
			status: 'ok',
			name: PACKAGE_NAME,
			version: PACKAGE_VERSION,
			transport: 'streamable-http'
		})
		expect(typeof healthBody.uptimeSeconds).toBe('number')

		const optionsRes = await fetch(`${baseUrl}/mcp-server`, { method: 'OPTIONS' })
		expect(optionsRes.status).toBe(204)
		expect(optionsRes.headers.get('access-control-allow-origin')).toBe('*')
		expect(optionsRes.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate')

		const notFoundRes = await fetch(`${baseUrl}/unknown`)
		expect(notFoundRes.status).toBe(404)
	})

	it('returns HTTP 401 with RFC 9728 WWW-Authenticate resource_metadata when token is missing, malformed, or revoked', async () => {
		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			const auth = new Headers(init?.headers).get('authorization')
			if (url.pathname === '/api/v1/open/auth/me') {
				if (auth === `Bearer ${REVOKED_PAT}`) {
					return jsonResponse({ code: 401, errorCode: 'TOKEN_REVOKED', message: 'Token 已注销' }, 401)
				}
				return jsonResponse({ code: 0, message: 'success', data: { userId: 'u1' } }, 200)
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const { baseUrl } = await startTestServer({ fetchImpl })

		// 1. Missing Authorization header
		const missingRes = await fetch(`${baseUrl}/mcp-server`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
		})
		expect(missingRes.status).toBe(401)
		const missingHeader = missingRes.headers.get('www-authenticate') || ''
		expect(missingHeader).toContain(`resource_metadata="${DEFAULT_OAUTH_RESOURCE_METADATA_URL}"`)
		expect(missingHeader).toContain('scope="mind:read mind:write share:write"')
		expect(missingHeader).not.toContain('error="invalid_token"')

		// 2. Malformed Bearer token
		const malformedRes = await fetch(`${baseUrl}/mcp-server`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: 'Bearer not_a_valid_pat'
			},
			body: '{}'
		})
		expect(malformedRes.status).toBe(401)
		expect(malformedRes.headers.get('www-authenticate')).toContain('error="invalid_token"')
		expect(malformedRes.headers.get('www-authenticate')).toContain(`resource_metadata="${DEFAULT_OAUTH_RESOURCE_METADATA_URL}"`)

		// 3. Revoked PAT rejected via /open/auth/me
		const revokedRes = await fetch(`${baseUrl}/mcp-server`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${REVOKED_PAT}`
			},
			body: '{}'
		})
		expect(revokedRes.status).toBe(401)
		expect(revokedRes.headers.get('www-authenticate')).toContain('error="invalid_token"')
	})

	it('authenticates valid Bearer PAT, caches /open/auth/me validation, and handles MCP Streamable HTTP JSON-RPC', async () => {
		const authMeCalls = vi.fn()
		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/auth/me') {
				authMeCalls(new Headers(init?.headers).get('authorization'))
				return jsonResponse({ code: 0, message: 'success', data: { userId: 'u_remote' } }, 200)
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const { baseUrl } = await startTestServer({ fetchImpl, tokenCacheTtlMs: 60_000 })

		const initRes = await fetch(`${baseUrl}/mcp-server`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				Authorization: `Bearer ${VALID_PAT}`
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'initialize',
				params: {
					protocolVersion: '2025-03-26',
					capabilities: {},
					clientInfo: { name: 'test-http-client', version: '1.0.0' }
				}
			})
		})
		expect(initRes.status).toBe(200)
		const initText = await initRes.text()
		expect(initText).toContain(PACKAGE_NAME)

		// Second request should hit in-memory token validation cache
		const listRes = await fetch(`${baseUrl}/mcp`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				Authorization: `Bearer ${VALID_PAT}`
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 2,
				method: 'tools/list',
				params: {}
			})
		})
		expect(listRes.status).toBe(200)
		const listText = await listRes.text()
		expect(listText).toContain('gimimind_create_flowchart')
		expect(authMeCalls).toHaveBeenCalledTimes(1)
	})

	it('enforces maxBodyBytes (413) and rejects invalid JSON (400)', async () => {
		const { baseUrl } = await startTestServer({
			validateToken: false,
			maxBodyBytes: 1024
		})

		const oversizedRes = await fetch(`${baseUrl}/mcp-server`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${VALID_PAT}`
			},
			body: JSON.stringify({ padding: 'x'.repeat(2048) })
		})
		expect(oversizedRes.status).toBe(413)
		const oversizedJson = await oversizedRes.json() as Record<string, unknown>
		expect(oversizedJson.error).toBe('payload_too_large')

		const badJsonRes = await fetch(`${baseUrl}/mcp-server`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${VALID_PAT}`
			},
			body: '{invalid-json'
		})
		expect(badJsonRes.status).toBe(400)
		const badJson = await badJsonRes.json() as Record<string, unknown>
		expect(badJson.error).toBe('invalid_request')
	})

	it('returns 502 upstream_unavailable without caching when /open/auth/me returns 200 HTML or non-zero code', async () => {
		let callCount = 0
		const fetchImpl: typeof fetch = vi.fn(async (input) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/auth/me') {
				callCount += 1
				if (callCount <= 2) {
					return new Response('<html><body>Bad Gateway</body></html>', {
						status: 200,
						headers: { 'Content-Type': 'text/html; charset=utf-8' }
					})
				}
				return jsonResponse({ code: 999, message: 'service busy' }, 200)
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const { baseUrl } = await startTestServer({ fetchImpl, tokenCacheTtlMs: 60_000 })
		const requestInit: RequestInit = {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				Authorization: `Bearer ${VALID_PAT}`
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
		}

		// HTTP 200 HTML should return 502 upstream_unavailable and not be cached
		const htmlRes1 = await fetch(`${baseUrl}/mcp-server`, requestInit)
		expect(htmlRes1.status).toBe(502)
		expect((await htmlRes1.json() as Record<string, unknown>).error).toBe('upstream_unavailable')

		const htmlRes2 = await fetch(`${baseUrl}/mcp-server`, requestInit)
		expect(htmlRes2.status).toBe(502)
		expect((await htmlRes2.json() as Record<string, unknown>).error).toBe('upstream_unavailable')
		expect(callCount).toBe(2)

		// HTTP 200 with code !== 0 should return 502 upstream_unavailable and not be cached
		const badCodeRes1 = await fetch(`${baseUrl}/mcp-server`, requestInit)
		expect(badCodeRes1.status).toBe(502)
		expect((await badCodeRes1.json() as Record<string, unknown>).error).toBe('upstream_unavailable')

		const badCodeRes2 = await fetch(`${baseUrl}/mcp-server`, requestInit)
		expect(badCodeRes2.status).toBe(502)
		expect((await badCodeRes2.json() as Record<string, unknown>).error).toBe('upstream_unavailable')
		expect(callCount).toBe(4)
	})

	it('handles requests to /mcp-server/ with trailing slash', async () => {
		const fetchImpl: typeof fetch = vi.fn(async (input) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/auth/me') {
				return jsonResponse({ code: 0, message: 'success', data: { userId: 'u_trailing_slash' } }, 200)
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const { baseUrl } = await startTestServer({ fetchImpl })
		const res = await fetch(`${baseUrl}/mcp-server/`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json, text/event-stream',
				Authorization: `Bearer ${VALID_PAT}`
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
				method: 'initialize',
				params: {
					protocolVersion: '2025-03-26',
					capabilities: {},
					clientInfo: { name: 'trailing-slash-client', version: '1.0.0' }
				}
			})
		})
		expect(res.status).toBe(200)
		const body = await res.text()
		expect(body).toContain(PACKAGE_NAME)
	})

	it('detects direct execution under both CLI argv[1] and PM2 pm_exec_path', () => {
		const indexPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/index.ts')
		expect(isExecutedDirectly(['node', indexPath, '--http'], {})).toBe(true)
		expect(
			isExecutedDirectly(
				['node', '/usr/lib/node_modules/pm2/lib/ProcessContainerFork.js', '--http'],
				{ pm_exec_path: indexPath }
			)
		).toBe(true)
		expect(isExecutedDirectly(['node', '/tmp/other-script.js'], {})).toBe(false)
	})
})
