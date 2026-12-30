import { FLOWCHART_SHAPE_NAMES } from '../src/catalog/defaultCatalog.js'
import { describe, expect, it, vi } from 'vitest'
import { GimiMindApiClient } from '../src/client/apiClient.js'
import { GimiMindApiError, formatApiErrorForUser } from '../src/client/errors.js'
import { logger } from '../src/utils/logger.js'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	})
}

describe('GimiMindApiClient', () => {
	it('preserves flowchart keys on the wire and reports rejected shapes with the matching catalog', async () => {
		const nodes = [{ id: 'q', text: '队列', shape: 'horizontalCylinder' }]
		const operations = [{ type: 'addNode', id: 't', text: '定时', shape: 'timer' }, { type: 'updateNode', id: 'q', shape: 'messageEnvelope' }]
		const requests: unknown[] = []
		const client = new GimiMindApiClient({ token: 'test', fetchImpl: async (input, init) => {
			const path = new URL(String(input)).pathname
			if (path.endsWith('/catalog')) return jsonResponse({ code: 0, data: {
				structures: ['mindMap'], themes: ['forest-0'], directions: ['LR'], flowchartShapes: FLOWCHART_SHAPE_NAMES
			} })
			if (path.endsWith('/capabilities')) return jsonResponse({ code: 0, data: {
				contractVersion: 2, features: { '02B': true, edit: true }, scopes: ['mind:write'], limits: {}, formatsByKind: {}
			} })
			const body = JSON.parse(String(init?.body))
			if (body.operations?.[0]?.shape === 'bad') {
				return jsonResponse({ code: 400, errorCode: 'INVALID_FLOWCHART_SHAPE', operationIndex: 0, allowedShapes: FLOWCHART_SHAPE_NAMES }, 400)
			}
			requests.push([path, body])
			const target = { mindId: 'flow', mapId: 'map', revision: 'base', nodeCount: 1, requestId: body.requestId }
			return jsonResponse({ code: 0, data: body.operations
				? { ...target, dryRun: true, planId: 'plan', expiresInSeconds: 600, changed: true, appliedCount: 0, idMapping: {}, changes: {} }
				: { ...target, editUrl: 'https://gimimind.com/mind-map/flow' } })
		} })
		expect((await client.getCatalog()).flowchartShapes).toEqual(FLOWCHART_SHAPE_NAMES)
		await client.createFlowchart({ nodes })
		await client.editFlowchart('flow', { mapId: 'map', operations })
		expect(requests).toEqual([
			['/api/v1/open/v2/flowcharts', { nodes, contractVersion: 2, requestId: expect.any(String) }],
			['/api/v1/open/v2/flowcharts/flow/operations', { mapId: 'map', operations, dryRun: true, contractVersion: 2, requestId: expect.any(String) }]
		])
		const error = await client.editFlowchart('flow', { mapId: 'map', operations: [{ type: 'updateNode', id: 't', shape: 'bad' }] }).catch(error => error)
		expect(error).toMatchObject({ errorCode: 'INVALID_FLOWCHART_SHAPE', details: { operationIndex: 0, allowedShapes: FLOWCHART_SHAPE_NAMES } })
		expect(formatApiErrorForUser(error)).toContain('gimimind://catalog/flowchart-shapes')
	})

	it('keeps timeout and cancellation active while reading a stalled body', async () => {
		const controller = new AbortController()
		const client = new GimiMindApiClient({ timeoutMs: 30, fetchImpl: async () => new Response(new ReadableStream()) })
		await expect(client.request({ method: 'GET', path: '/test', auth: false })).rejects.toMatchObject({ isTimeout: true })
		const pending = client.request({ method: 'GET', path: '/test', auth: false, signal: controller.signal })
		setTimeout(() => controller.abort(), 1)
		await expect(pending).rejects.toThrow('请求已取消')
	})

	it('keeps upstream content and diagram IDs out of diagnostic logs', async () => {
		const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
		vi.stubEnv('GIMIMIND_DEBUG', '1')
		try {
			const client = new GimiMindApiClient({ token: 'private-pat', fetchImpl: async () => jsonResponse({
				code: 400, message: 'private-password'
			}, 400) })
			await client.shareDiagram('private-id', { password: 'private-password' }).catch(error => logger.error('share failed', error))
			const log = JSON.stringify(stderr.mock.calls)
			expect(log).toContain('GimiMindApiError')
			expect(log).not.toContain('private-')
		} finally {
			vi.unstubAllEnvs()
			stderr.mockRestore()
		}
	})

	it('refuses a success envelope that lacks share URLs', async () => {
		const client = new GimiMindApiClient({ token: 'test', fetchImpl: async () => jsonResponse({ code: 0, data: {} }) })
		await expect(client.shareDiagram('demo', {})).rejects.toMatchObject({ errorCode: 'INVALID_SHARE_RESPONSE' })
	})

	it('sends both PKCE proofs in POST bodies without forwarding them on redirects', async () => {
		const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(String(input))
			expect(url.search).toBe('')
			expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
			expect(JSON.parse(String(init?.body))).toEqual({ requestId: 'request', verifier: 'proof' })
			return jsonResponse({ code: 0, data: { status: 'pending' } })
		})
		const client = new GimiMindApiClient({ fetchImpl })
		await client.withAuthStream('request', 'proof', 1000, response => response.text())
		await client.getAuthStatus('request', 'proof')
		expect(fetchImpl).toHaveBeenCalledTimes(2)
	})

	it.each([{ code: 0, data: null }, { code: 'unknown' }, {}, null])('rejects invalid API envelopes %j', async payload => {
		const client = new GimiMindApiClient({ token: 'test', fetchImpl: async () => jsonResponse(payload) })
		await expect(client.getMe()).rejects.toBeInstanceOf(GimiMindApiError)
	})

	it('keeps the failed operation index and business code from Open API', async () => {
		const client = new GimiMindApiClient({ token: 'test', fetchImpl: async () => jsonResponse({
			code: 400, errorCode: 'INVALID_OPERATION', message: 'invalid operation', operationIndex: 0
		}, 400) })
		await expect(client.editMindmap('m', { operations: [] })).rejects.toMatchObject({
			status: 400, errorCode: 'INVALID_OPERATION', details: { operationIndex: 0 }
		})
	})

	it('normalizes GIMIMIND_API_BASE_URL and unwraps TransformInterceptor { code: 0, data } envelope', async () => {
		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			expect(String(input)).toBe('http://127.0.0.1:3000/api/v1/open/minds?keyword=%E6%9E%B6%E6%9E%84&kind=mindmap&page=1&pageSize=10')
			expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer gm_pat_test_token')
			return jsonResponse({
				code: 0,
				message: 'success',
				data: {
					list: [{ id: 'm1', name: '架构图', kind: 'mindmap' }],
					total: 1,
					page: 1,
					pageSize: 10
				}
			})
		})

		const client = new GimiMindApiClient({
			baseUrl: 'http://127.0.0.1:3000/api/v1///',
			token: 'gm_pat_test_token',
			fetchImpl
		})

		const res = await client.listDiagrams({ keyword: '架构', kind: 'mindmap', page: 1, pageSize: 10 })
		expect(res.total).toBe(1)
		expect(res.list[0].id).toBe('m1')
	})

	it('treats HTTP 200 with code !== 0 (HttpExceptionFilter 400 / TransformInterceptor 999) as GimiMindApiError', async () => {
		const client = new GimiMindApiClient({
			baseUrl: 'https://gimimind.com/api/v1',
			token: 'gm_pat_test_token',
			fetchImpl: vi.fn(async () => jsonResponse({
				code: 400,
				errorCode: 'INVALID_STRUCTURE',
				message: '不支持的画布结构',
				allowedStructures: ['mindMap-defaultSkeleton', 'logicChart-defaultSkeleton']
			}, 200))
		})

		await expect(client.createMindmap({ tree: { text: 'Root' }, structure: 'bad-1' })).rejects.toMatchObject({
			name: 'GimiMindApiError',
			status: 400,
			code: 400,
			errorCode: 'INVALID_STRUCTURE',
			message: '不支持的画布结构'
		})

		try {
			await client.createMindmap({ tree: { text: 'Root' }, structure: 'bad-1' })
		} catch (error) {
			const friendly = formatApiErrorForUser(error)
			expect(friendly).toContain('INVALID_STRUCTURE')
			expect(friendly).toContain('gimimind://catalog/structures')
		}
	})

	it('extracts errorCode and retryAfter from 429 response body or Retry-After header', async () => {
		const client = new GimiMindApiClient({
			token: 'gm_pat_test_token',
			fetchImpl: vi.fn(async () => jsonResponse(
				{ code: 429, errorCode: 'RATE_LIMITED', message: '请求过于频繁，请稍后重试', retryAfter: 45 },
				429
			))
		})

		try {
			await client.listDiagrams()
			expect.unreachable('should have thrown')
		} catch (error) {
			expect(error).toBeInstanceOf(GimiMindApiError)
			const apiErr = error as GimiMindApiError
			expect(apiErr.status).toBe(429)
			expect(apiErr.errorCode).toBe('RATE_LIMITED')
			expect(apiErr.retryAfter).toBe(45)
			expect(formatApiErrorForUser(apiErr)).toContain('45 秒')
		}

		const headerClient = new GimiMindApiClient({
			token: 'gm_pat_test_token',
			fetchImpl: vi.fn(async () => jsonResponse(
				{ code: 429, message: 'Too Many Requests' },
				429,
				{ 'Retry-After': '30' }
			))
		})

		try {
			await headerClient.listDiagrams()
			expect.unreachable('should have thrown')
		} catch (error) {
			expect((error as GimiMindApiError).retryAfter).toBe(30)
		}
	})

	it('handles non-JSON 502 gateway errors and request timeout cleanly', async () => {
		const gatewayClient = new GimiMindApiClient({
			token: 'gm_pat_test_token',
			fetchImpl: vi.fn(async () => new Response('<html>502 Bad Gateway</html>', { status: 502 }))
		})

		try {
			await gatewayClient.getMe()
			expect.unreachable('should have thrown')
		} catch (error) {
			const apiErr = error as GimiMindApiError
			expect(apiErr.status).toBe(502)
			expect(formatApiErrorForUser(apiErr)).toContain('HTTP 502')
		}

		const timeoutClient = new GimiMindApiClient({
			token: 'gm_pat_test_token',
			timeoutMs: 25,
			fetchImpl: vi.fn(async (_input, init) => new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => {
					const abortErr = new Error('The operation was aborted')
					abortErr.name = 'AbortError'
					reject(abortErr)
				})
			}))
		})

		try {
			await timeoutClient.getMe()
			expect.unreachable('should have thrown')
		} catch (error) {
			const apiErr = error as GimiMindApiError
			expect(apiErr.isTimeout).toBe(true)
			expect(formatApiErrorForUser(apiErr)).toContain('超时')
		}
	})
})
