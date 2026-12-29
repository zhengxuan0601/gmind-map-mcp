import { describe, expect, it, vi } from 'vitest'
import { GimiMindApiClient } from '../src/client/apiClient.js'
import { GimiMindApiError, formatApiErrorForUser } from '../src/client/errors.js'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	})
}

describe('GimiMindApiClient', () => {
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
