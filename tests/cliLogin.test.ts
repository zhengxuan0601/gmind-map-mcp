import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadCredential, saveCredentials } from '../src/auth/credentials.js'
import { runLogin } from '../src/cli/login.js'
import { runLogout } from '../src/cli/logout.js'
import { runWhoami } from '../src/cli/whoami.js'

const tempDirs: string[] = []

async function createTempCredentialsPath(): Promise<string> {
	const dir = await mkdtemp(path.join(os.tmpdir(), 'gimimind-cli-test-'))
	tempDirs.push(dir)
	return path.join(dir, '.gimimind', 'credentials.json')
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	})
}

function sseResponse(events: string[]): Response {
	const encoder = new TextEncoder()
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of events) {
				controller.enqueue(encoder.encode(chunk))
			}
			controller.close()
		}
	})
	return new Response(stream, {
		status: 200,
		headers: { 'Content-Type': 'text/event-stream' }
	})
}

afterEach(async () => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!
		await rm(dir, { recursive: true, force: true })
	}
})

describe('CLI login / whoami / logout (AUTH-01, AUTH-06, AUTH-08, AUTH-09)', () => {
	it('completes login via SSE, exchanges bare-string PAT, saves credentials, and prints client configs', async () => {
		const credentialsPath = await createTempCredentialsPath()
		const issuedToken = 'gm_pat_a7k9m2x4_1234567890abcdef1234567890abcdef'
		const stdout: string[] = []
		const stderr: string[] = []
		const openedUrls: string[] = []
		let capturedChallenge = ''

		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/auth/start' && init?.method === 'POST') {
				const body = JSON.parse(String(init.body)) as { challenge: string }
				capturedChallenge = body.challenge
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						requestId: '0123456789abcdef0123456789abcdef',
						authorizeUrl: 'https://gimimind.com/mcp/authorize?requestId=0123456789abcdef0123456789abcdef',
						expiresAt: Date.now() + 300_000
					}
				})
			}
			if (url.pathname === '/api/v1/open/auth/stream') {
				return sseResponse([
					': heartbeat\n\n',
					'event: oauth\ndata: {"status":"pending"}\n\n',
					'event: oauth\ndata: {"status":"ready","ticket":"ticket_123456789012345678901234567890123456"}\n\n'
				])
			}
			if (url.pathname === '/api/v1/open/auth/consume' && init?.method === 'POST') {
				const body = JSON.parse(String(init.body)) as { requestId: string; verifier: string; ticket: string }
				expect(body.requestId).toBe('0123456789abcdef0123456789abcdef')
				expect(body.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
				expect(body.ticket).toBe('ticket_123456789012345678901234567890123456')
				return jsonResponse({
					code: 0,
					message: 'success',
					data: issuedToken
				})
			}
			if (url.pathname === '/api/v1/open/auth/me') {
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						userId: 'user_42',
						nickname: '极米开发者',
						email: 'dev@gimimind.com',
						token: {
							id: 'tok_1',
							name: 'GimiMind CLI',
							source: 'cli_oauth',
							scopes: ['mind:read', 'mind:write', 'share:write'],
							expiresAt: null
						}
					}
				})
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const result = await runLogin({
			apiBaseUrl: 'https://gimimind.com/api/v1',
			credentialsPath,
			env: {},
			fetchImpl,
			openBrowser: async url => {
				openedUrls.push(url)
			},
			writeStdout: text => stdout.push(text),
			writeStderr: text => stderr.push(text)
		})

		expect(capturedChallenge).toMatch(/^[a-f0-9]{64}$/)
		expect(openedUrls).toEqual(['https://gimimind.com/mcp/authorize?requestId=0123456789abcdef0123456789abcdef'])
		expect(stderr.join('')).toContain('https://gimimind.com/mcp/authorize?requestId=0123456789abcdef0123456789abcdef')
		expect(result.success).toBe(true)
		expect(result.token).toBe(issuedToken)

		const saved = await loadCredential({ filePath: credentialsPath, env: {} })
		expect(saved?.token).toBe(issuedToken)
		expect(saved?.account?.nickname).toBe('极米开发者')

		const outputText = stdout.join('')
		expect(outputText).toContain('Cursor')
		expect(outputText).toContain('Claude Desktop')
		expect(outputText).toContain('Codex')
		expect(outputText).toContain('Antigravity')
	})

	it('falls back to status polling when SSE fails and supports object consume response', async () => {
		const credentialsPath = await createTempCredentialsPath()
		const issuedToken = 'gm_pat_poll1234_1234567890abcdef1234567890abcdef'
		let pollCalls = 0

		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/auth/start') {
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						requestId: 'fedcba9876543210fedcba9876543210',
						authorizeUrl: 'https://gimimind.com/mcp/authorize?requestId=fedcba9876543210fedcba9876543210',
						expiresAt: Date.now() + 300_000
					}
				})
			}
			if (url.pathname === '/api/v1/open/auth/stream') {
				return new Response('SSE unavailable', { status: 503 })
			}
			if (url.pathname === '/api/v1/open/auth/status') {
				pollCalls++
				if (pollCalls === 1) {
					return jsonResponse({ code: 0, message: 'success', data: { status: 'pending', expiresAt: Date.now() + 300_000 } })
				}
				return jsonResponse({
					code: 0,
					message: 'success',
					data: { status: 'ready', ticket: 'poll_ticket_1234567890123456789012345678901' }
				})
			}
			if (url.pathname === '/api/v1/open/auth/consume' && init?.method === 'POST') {
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						token: issuedToken,
						item: {
							id: 'tok_2',
							name: 'CLI Poll Token',
							scopes: ['mind:read', 'mind:write'],
							expiresAt: '2027-01-01T00:00:00.000Z'
						}
					}
				})
			}
			if (url.pathname === '/api/v1/open/auth/me') {
				return jsonResponse({ code: 401, message: 'ignore me error' }, 401)
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const result = await runLogin({
			apiBaseUrl: 'https://gimimind.com/api/v1',
			credentialsPath,
			env: {},
			fetchImpl,
			openBrowser: async () => {
				throw new Error('headless browser unavailable')
			},
			pollIntervalMs: 1,
			sleep: async () => {},
			writeStdout: () => {},
			writeStderr: () => {}
		})

		expect(pollCalls).toBe(2)
		expect(result.success).toBe(true)
		expect(result.token).toBe(issuedToken)
		expect(result.account?.tokenName).toBe('CLI Poll Token')
	})

	it('does not save credentials when user cancels authorization in browser (AUTH-06)', async () => {
		const credentialsPath = await createTempCredentialsPath()
		const fetchImpl: typeof fetch = vi.fn(async input => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/auth/start') {
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						requestId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
						authorizeUrl: 'https://gimimind.com/mcp/authorize?requestId=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
						expiresAt: Date.now() + 300_000
					}
				})
			}
			if (url.pathname === '/api/v1/open/auth/stream') {
				return sseResponse(['event: oauth\ndata: {"status":"cancelled"}\n\n'])
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const result = await runLogin({
			credentialsPath,
			env: {},
			fetchImpl,
			openBrowser: async () => {},
			writeStdout: () => {},
			writeStderr: () => {}
		})

		expect(result.success).toBe(false)
		expect(result.status).toBe('cancelled')
		expect(await loadCredential({ filePath: credentialsPath, env: {} })).toBeNull()
	})

	it('whoami prints account info, source, scopes, and expiration (AUTH-08)', async () => {
		const credentialsPath = await createTempCredentialsPath()
		await saveCredentials(
			{ token: 'gm_pat_who12345_1234567890abcdef1234567890abcdef' },
			{ filePath: credentialsPath }
		)
		const stdout: string[] = []

		const fetchImpl: typeof fetch = vi.fn(async (_input, init) => {
			expect((init?.headers as Record<string, string>).Authorization).toBe(
				'Bearer gm_pat_who12345_1234567890abcdef1234567890abcdef'
			)
			return jsonResponse({
				code: 0,
				message: 'success',
				data: {
					userId: 'u_99',
					nickname: 'Alice',
					email: 'alice@example.com',
					token: {
						id: 't_99',
						name: 'Cursor PAT',
						source: 'cli_oauth',
						scopes: ['mind:read', 'mind:write', 'share:write'],
						expiresAt: null
					}
				}
			})
		})

		const result = await runWhoami({
			credentialsPath,
			env: {},
			fetchImpl,
			writeStdout: text => stdout.push(text),
			writeStderr: () => {}
		})

		expect(result.authenticated).toBe(true)
		expect(result.source).toBe('file')
		const text = stdout.join('')
		expect(text).toContain('Alice')
		expect(text).toContain('alice@example.com')
		expect(text).toContain('本地凭证文件')
		expect(text).toContain('mind:read, mind:write, share:write')
		expect(text).toContain('永不过期')

		const envStdout: string[] = []
		const envResult = await runWhoami({
			credentialsPath,
			env: { GIMIMIND_API_TOKEN: 'gm_pat_env99999_1234567890abcdef1234567890abcdef' },
			fetchImpl: vi.fn(async () => jsonResponse({
				code: 0,
				message: 'success',
				data: {
					userId: 'u_env',
					token: { name: 'CI Token', scopes: ['mind:read'], expiresAt: '2027-06-01T00:00:00.000Z' }
				}
			})),
			writeStdout: text => envStdout.push(text),
			writeStderr: () => {}
		})

		expect(envResult.authenticated).toBe(true)
		expect(envResult.source).toBe('env')
		expect(envStdout.join('')).toContain('环境变量 GIMIMIND_API_TOKEN')
		expect(envStdout.join('')).toContain('2027-06-01T00:00:00.000Z')
	})

	it('logout revokes PAT remotely and deletes local credentials, tolerating 401 (AUTH-09)', async () => {
		const credentialsPath = await createTempCredentialsPath()
		await saveCredentials(
			{ token: 'gm_pat_out12345_1234567890abcdef1234567890abcdef' },
			{ filePath: credentialsPath }
		)

		let revoked = false
		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/auth/revoke-self' && init?.method === 'POST') {
				revoked = true
				return jsonResponse({ code: 0, message: 'success', data: { revoked: true } })
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const firstLogout = await runLogout({
			credentialsPath,
			env: {},
			fetchImpl,
			writeStdout: () => {},
			writeStderr: () => {}
		})

		expect(revoked).toBe(true)
		expect(firstLogout.success).toBe(true)
		expect(firstLogout.revokedRemotely).toBe(true)
		expect(firstLogout.deletedLocalFile).toBe(true)
		expect(await loadCredential({ filePath: credentialsPath, env: {} })).toBeNull()

		// Now test 401 tolerance when token is already revoked/expired
		await saveCredentials(
			{ token: 'gm_pat_old12345_1234567890abcdef1234567890abcdef' },
			{ filePath: credentialsPath }
		)
		const secondLogout = await runLogout({
			credentialsPath,
			env: {},
			fetchImpl: vi.fn(async () => jsonResponse({ code: 401, errorCode: 'TOKEN_REVOKED', message: 'Token 已注销' }, 401)),
			writeStdout: () => {},
			writeStderr: () => {}
		})

		expect(secondLogout.success).toBe(true)
		expect(secondLogout.toleratedUnauthorized).toBe(true)
		expect(secondLogout.deletedLocalFile).toBe(true)
		expect(await loadCredential({ filePath: credentialsPath, env: {} })).toBeNull()
	})
})
