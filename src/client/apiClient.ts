import {
	DEFAULT_REQUEST_TIMEOUT_MS,
	EXPORT_PNG_TIMEOUT_MS,
	getApiBaseUrl
} from '../config.js'
import { logger } from '../utils/logger.js'
import { GimiMindApiError, NotAuthenticatedError } from './errors.js'

export interface ApiClientOptions {
	baseUrl?: string
	token?: string
	tokenProvider?: () => Promise<string | null>
	signal?: AbortSignal
	timeoutMs?: number
	fetchImpl?: typeof fetch
}

export interface StartAuthResponse {
	requestId: string
	authorizeUrl: string
	expiresAt: number
}

export interface AuthStatusResponse {
	status: 'pending' | 'processing' | 'ready' | 'failed' | 'cancelled' | 'expired'
	expiresAt?: number
	ticket?: string
}

export type ConsumeAuthResponse =
	| string
	| {
		token: string
		item?: {
			id?: string
			name?: string
			source?: string
			scopes?: string[]
			expiresAt?: string | null
			tokenPrefix?: string
		}
	}

export interface AuthMeResponse {
	userId: string
	nickname?: string
	username?: string
	email?: string
	token?: {
		id?: string
		name?: string
		source?: string
		scopes?: string[]
		expiresAt?: string | null
		tokenPrefix?: string
	}
}

export interface OpenCatalogResponse {
	structures: string[]
	themes: string[]
	flowchartShapes: string[]
	directions: string[]
}

export interface DiagramSummary {
	id: string
	name: string
	kind: 'mindmap' | 'flowchart'
	createTime?: string
	updateTime?: string
}

export interface ListDiagramsResponse {
	list: DiagramSummary[]
	total: number
	page: number
	pageSize: number
}

export interface CreatedDiagramResponse {
	mindId: string
	mapId: string
	editUrl: string
	nodeCount: number
	shareUrl?: string
	embedUrl?: string
	embedHtml?: string
	idMapping?: Record<string, string>
}

export interface EditMindmapResponse {
	idMapping: Record<string, string>
	nodeCount: number
	dryRun: boolean
}

export interface EditFlowchartResponse {
	idMapping: Record<string, string>
	nodeCount: number
}

export interface ShareDiagramResponse {
	shareUrl: string
	embedUrl: string
	embedHtml: string
	expiresAt?: string | null
}

export interface ExportDiagramResponse {
	format?: string
	content?: string
	mimeType?: string
	data?: string
	[key: string]: unknown
}

interface EnvelopePayload {
	code?: unknown
	message?: unknown
	data?: unknown
	errorCode?: unknown
	retryAfter?: unknown
	[key: string]: unknown
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function parseRetryAfterHeader(headerValue: string | null): number | undefined {
	if (!headerValue) {
		return undefined
	}
	const parsed = Number(headerValue)
	if (Number.isFinite(parsed) && parsed >= 0) {
		return Math.ceil(parsed)
	}
	const dateMs = Date.parse(headerValue)
	if (!Number.isNaN(dateMs)) {
		return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000))
	}
	return undefined
}

function extractErrorFields(
	payload: unknown,
	httpStatus: number,
	retryAfterHeader?: number
): {
	status: number
	code?: number
	errorCode?: string
	message: string
	retryAfter?: number
	details?: Record<string, unknown>
} {
	if (!isPlainObject(payload)) {
		const fallback = typeof payload === 'string' && payload.trim()
			? payload.trim()
			: `HTTP ${httpStatus} 请求失败`
		return {
			status: httpStatus,
			message: fallback,
			retryAfter: retryAfterHeader
		}
	}

	const envelope = payload as EnvelopePayload
	const nestedMessageObj = isPlainObject(envelope.message) ? envelope.message : undefined
	const nestedDataObj = isPlainObject(envelope.data) ? envelope.data : undefined

	const numericCode = typeof envelope.code === 'number' ? envelope.code : undefined
	const resolvedStatus = httpStatus >= 400
		? httpStatus
		: numericCode && numericCode >= 400 && numericCode < 600
			? numericCode
			: 400

	const rawErrorCode = envelope.errorCode ?? nestedMessageObj?.errorCode ?? nestedDataObj?.errorCode ?? envelope.code
	const errorCode = typeof rawErrorCode === 'string' && rawErrorCode.trim() ? rawErrorCode.trim() : undefined

	const rawRetryAfter = envelope.retryAfter ?? nestedMessageObj?.retryAfter ?? nestedDataObj?.retryAfter
	const retryAfter = typeof rawRetryAfter === 'number' && Number.isFinite(rawRetryAfter)
		? rawRetryAfter
		: retryAfterHeader

	let message = ''
	if (typeof envelope.message === 'string' && envelope.message.trim()) {
		message = envelope.message.trim()
	} else if (Array.isArray(envelope.message) && typeof envelope.message[0] === 'string') {
		message = envelope.message[0]
	} else if (nestedMessageObj && typeof nestedMessageObj.message === 'string') {
		message = nestedMessageObj.message
	} else if (nestedDataObj && typeof nestedDataObj.message === 'string') {
		message = nestedDataObj.message
	} else {
		message = `服务端返回异常（code=${numericCode ?? httpStatus}）`
	}

	const details: Record<string, unknown> = {}
	for (const source of [nestedDataObj, nestedMessageObj, envelope]) {
		if (!source) continue
		for (const key of ['operationIndex', 'allowedStructures', 'allowedShapes', 'requiredScope']) {
			if (source[key] !== undefined && details[key] === undefined) {
				details[key] = source[key]
			}
		}
	}

	return {
		status: resolvedStatus,
		code: numericCode,
		errorCode,
		message,
		retryAfter,
		details: Object.keys(details).length > 0 ? details : undefined
	}
}

export function extractConsumedToken(result: ConsumeAuthResponse): {
	token: string
	item?: {
		id?: string
		name?: string
		source?: string
		scopes?: string[]
		expiresAt?: string | null
		tokenPrefix?: string
	}
} {
	if (typeof result === 'string' && result.trim()) {
		return { token: result.trim() }
	}
	if (isPlainObject(result) && typeof result.token === 'string' && result.token.trim()) {
		return {
			token: result.token.trim(),
			item: isPlainObject(result.item) ? result.item as {
				id?: string
				name?: string
				source?: string
				scopes?: string[]
				expiresAt?: string | null
				tokenPrefix?: string
			} : undefined
		}
	}
	throw new GimiMindApiError({
		status: 500,
		errorCode: 'INVALID_CONSUME_RESPONSE',
		message: '服务端未返回有效的访问令牌'
	})
}

function requireResult(valid: boolean, action: string): void {
	if (!valid) {
		throw new GimiMindApiError({ status: 502, errorCode: 'INVALID_API_RESPONSE', message: `服务端返回的${action}结果不完整` })
	}
}

function nonEmpty(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0
}

function validateCreated(result: CreatedDiagramResponse): CreatedDiagramResponse {
	requireResult([result.mindId, result.mapId, result.editUrl].every(nonEmpty) &&
		Number.isSafeInteger(result.nodeCount) && result.nodeCount > 0, '创建')
	return result
}

export class GimiMindApiClient {
	readonly baseUrl: string
	private readonly staticToken?: string
	private readonly signal?: AbortSignal
	private readonly tokenProvider?: () => Promise<string | null>
	private readonly timeoutMs: number
	private readonly fetchImpl: typeof fetch

	constructor(options: ApiClientOptions = {}) {
		this.baseUrl = getApiBaseUrl(options.baseUrl)
		this.staticToken = options.token?.trim() || undefined
		this.signal = options.signal
		this.tokenProvider = options.tokenProvider
		this.timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
		this.fetchImpl = options.fetchImpl ?? globalThis.fetch
	}

	private async resolveToken(): Promise<string> {
		if (this.staticToken) {
			return this.staticToken
		}
		if (this.tokenProvider) {
			const token = await this.tokenProvider()
			if (token?.trim()) {
				return token.trim()
			}
		}
		throw new NotAuthenticatedError()
	}

	private buildUrl(pathname: string, query?: Record<string, string | number | undefined>): string {
		const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`
		const url = new URL(`${this.baseUrl}${normalizedPath}`)
		if (query) {
			for (const [key, value] of Object.entries(query)) {
				if (value !== undefined && value !== '') {
					url.searchParams.set(key, String(value))
				}
			}
		}
		return url.toString()
	}

	private async executeFetch<T>(
		url: string,
		init: RequestInit,
		timeoutMs: number,
		read: (response: Response, signal: AbortSignal) => Promise<T>
	): Promise<T> {
		const controller = new AbortController()
		const timer = setTimeout(() => controller.abort(), timeoutMs)
		const externalSignal = init.signal
		const onExternalAbort = () => controller.abort()
		if (externalSignal) {
			if (externalSignal.aborted) {
				controller.abort()
			} else {
				externalSignal.addEventListener('abort', onExternalAbort, { once: true })
			}
		}

		try {
			const { signal } = controller
			signal.throwIfAborted()
			const aborted = new Promise<never>((_, reject) => {
				signal.addEventListener('abort', () => reject(signal.reason), { once: true })
			})
			const response = await Promise.race([this.fetchImpl(url, { ...init, redirect: 'error', signal }), aborted])
			return await Promise.race([read(response, signal), aborted])
		} catch (error) {
			if (externalSignal?.aborted) {
				throw new GimiMindApiError({
					status: 0,
					message: '请求已取消',
					isNetworkError: true,
					cause: error
				})
			}
			if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
				throw new GimiMindApiError({
					status: 0,
					errorCode: 'REQUEST_TIMEOUT',
					message: `等待响应超过 ${Math.ceil(timeoutMs / 1000)} 秒`,
					isTimeout: true,
					isNetworkError: true,
					cause: error
				})
			}
			const message = error instanceof Error ? error.message : String(error)
			throw new GimiMindApiError({
				status: 0,
				errorCode: 'NETWORK_ERROR',
				message,
				isNetworkError: true,
				cause: error
			})
		} finally {
			clearTimeout(timer)
			if (externalSignal) {
				externalSignal.removeEventListener('abort', onExternalAbort)
			}
		}
	}

	async request<T>(options: {
		method: 'GET' | 'POST' | 'PUT' | 'DELETE'
		path: string
		query?: Record<string, string | number | undefined>
		body?: unknown
		auth?: boolean
		timeoutMs?: number
		signal?: AbortSignal
	}): Promise<T> {
		const url = this.buildUrl(options.path, options.query)
		const headers: Record<string, string> = {
			Accept: 'application/json'
		}

		if (options.auth !== false) {
			const token = await this.resolveToken()
			headers.Authorization = `Bearer ${token}`
		}

		let bodyPayload: string | undefined
		if (options.body !== undefined) {
			headers['Content-Type'] = 'application/json'
			bodyPayload = JSON.stringify(options.body)
		}

		logger.debug(`HTTP ${options.method} ${options.path.replace(/(\/(?:minds|flowcharts))\/[^/]+/, '$1/:id')}`)
		const { response, rawText } = await this.executeFetch(
			url,
			{
				method: options.method,
				headers,
				body: bodyPayload,
				signal: options.signal ?? this.signal
			},
			options.timeoutMs ?? this.timeoutMs,
			async response => ({ response, rawText: await response.text() })
		)

		const retryAfterHeader = parseRetryAfterHeader(response.headers.get('retry-after'))
		let parsed: unknown = undefined

		if (rawText.trim()) {
			try {
				parsed = JSON.parse(rawText)
			} catch {
				if (!response.ok) {
					throw new GimiMindApiError({
						status: response.status,
						message: rawText.slice(0, 300) || response.statusText || `HTTP ${response.status}`,
						retryAfter: retryAfterHeader
					})
				}
				throw new GimiMindApiError({
					status: 502,
					errorCode: 'INVALID_JSON_RESPONSE',
					message: '服务端返回了非 JSON 格式响应'
				})
			}
		}

		if (!response.ok) {
			const info = extractErrorFields(parsed, response.status, retryAfterHeader)
			throw new GimiMindApiError(info)
		}

		if (isPlainObject(parsed) && 'code' in parsed) {
			if (parsed.code !== 0 && parsed.code !== '0' && parsed.code !== '00') {
				const info = extractErrorFields(parsed, response.status, retryAfterHeader)
				throw new GimiMindApiError(info)
			}
			if (parsed.data != null) return parsed.data as T
		}

		throw new GimiMindApiError({
			status: 502,
			errorCode: 'INVALID_API_RESPONSE',
			message: '服务端未返回有效的 Open API 成功响应'
		})
	}

	// ---- Auth endpoints ----

	startAuth(
		challenge: string,
		options: { clientName?: string; scopes?: string[] } = {}
	): Promise<StartAuthResponse> {
		return this.request<StartAuthResponse>({
			method: 'POST',
			path: '/open/auth/start',
			body: {
				challenge,
				...(options.clientName ? { clientName: options.clientName } : {}),
				...(options.scopes?.length ? { scopes: options.scopes } : {})
			},
			auth: false
		})
	}

	getAuthStatus(requestId: string, verifier: string, remainingMs = this.timeoutMs): Promise<AuthStatusResponse> {
		return this.request<AuthStatusResponse>({
			method: 'POST',
			path: '/open/auth/status',
			timeoutMs: Math.min(this.timeoutMs, remainingMs),
			body: { requestId, verifier },
			auth: false
		})
	}

	async withAuthStream<T>(
		requestId: string,
		verifier: string,
		remainingMs: number,
		read: (response: Response, signal: AbortSignal) => Promise<T>
	): Promise<T> {
		const url = this.buildUrl('/open/auth/stream')
		return this.executeFetch(
			url,
			{
				method: 'POST',
				body: JSON.stringify({ requestId, verifier }),
				headers: {
					'Content-Type': 'application/json',
					Accept: 'text/event-stream',
					'Cache-Control': 'no-cache'
				}
			},
			remainingMs,
			read
		)
	}

	consumeAuth(requestId: string, verifier: string, ticket: string, remainingMs = this.timeoutMs): Promise<ConsumeAuthResponse> {
		return this.request<ConsumeAuthResponse>({
			method: 'POST',
			path: '/open/auth/consume',
			timeoutMs: Math.min(this.timeoutMs, remainingMs),
			body: { requestId, verifier, ticket },
			auth: false
		})
	}

	getMe(): Promise<AuthMeResponse> {
		return this.request<AuthMeResponse>({
			method: 'GET',
			path: '/open/auth/me',
			auth: true
		})
	}

	revokeSelf(): Promise<unknown> {
		return this.request<unknown>({
			method: 'POST',
			path: '/open/auth/revoke-self',
			auth: true
		})
	}

	// ---- Diagram Open API endpoints ----

	async getCatalog(): Promise<OpenCatalogResponse> {
		const result = await this.request<OpenCatalogResponse>({
			method: 'GET',
			path: '/open/catalog',
			auth: true
		})
		requireResult([result.structures, result.themes, result.flowchartShapes, result.directions]
			.every(values => Array.isArray(values) && values.length > 0 && values.every(nonEmpty)), '目录')
		return result
	}

	async listDiagrams(params: {
		keyword?: string
		folderId?: string
		kind?: 'mindmap' | 'flowchart'
		page?: number
		pageSize?: number
	} = {}): Promise<ListDiagramsResponse> {
		const result = await this.request<ListDiagramsResponse>({
			method: 'GET',
			path: '/open/minds',
			query: {
				keyword: params.keyword,
				folderId: params.folderId,
				kind: params.kind,
				page: params.page,
				pageSize: params.pageSize
			},
			auth: true
		})
		requireResult(Array.isArray(result.list) && Number.isSafeInteger(result.total) && result.total >= 0 &&
			[result.page, result.pageSize].every(value => Number.isSafeInteger(value) && value > 0), '列表')
		return result
	}

	async createMindmap(body: Record<string, unknown>): Promise<CreatedDiagramResponse> {
		const result = await this.request<CreatedDiagramResponse>({
			method: 'POST',
			path: '/open/minds',
			body,
			auth: true
		})
		return validateCreated(result)
	}

	async createFlowchart(body: Record<string, unknown>): Promise<CreatedDiagramResponse> {
		const result = await this.request<CreatedDiagramResponse>({
			method: 'POST',
			path: '/open/flowcharts',
			body,
			auth: true
		})
		return validateCreated(result)
	}

	async getDiagramOutline(mindId: string, params: { mapId?: string; maxDepth?: number } = {}): Promise<Record<string, unknown>> {
		const result = await this.request<Record<string, unknown>>({
			method: 'GET',
			path: `/open/minds/${encodeURIComponent(mindId)}/outline`,
			query: {
				mapId: params.mapId,
				maxDepth: params.maxDepth
			},
			auth: true
		})
		requireResult((result.kind === 'mindmap' && isPlainObject(result.root)) ||
			(result.kind === 'flowchart' && Array.isArray(result.nodes) && Array.isArray(result.edges)), '大纲')
		return result
	}

	async editMindmap(
		mindId: string,
		body: { mapId?: string; operations: unknown[]; dryRun?: boolean }
	): Promise<EditMindmapResponse> {
		const result = await this.request<EditMindmapResponse>({
			method: 'POST',
			path: `/open/minds/${encodeURIComponent(mindId)}/operations`,
			body,
			auth: true
		})
		requireResult(result.dryRun === (body.dryRun ?? false) && Number.isSafeInteger(result.nodeCount) &&
			result.nodeCount >= 0 && isPlainObject(result.idMapping), '思维导图编辑')
		return result
	}

	async editFlowchart(
		mindId: string,
		body: { mapId?: string; operations: unknown[]; autoRelayout?: boolean }
	): Promise<EditFlowchartResponse> {
		const result = await this.request<EditFlowchartResponse>({
			method: 'POST',
			path: `/open/flowcharts/${encodeURIComponent(mindId)}/operations`,
			body,
			auth: true
		})
		requireResult(Number.isSafeInteger(result.nodeCount) && result.nodeCount >= 0 && isPlainObject(result.idMapping), '流程图编辑')
		return result
	}

	async shareDiagram(
		mindId: string,
		body: { permission?: number; expiresAt?: string; expiresInDays?: number; password?: string | null }
	): Promise<ShareDiagramResponse> {
		const result = await this.request<ShareDiagramResponse>({
			method: 'POST',
			path: `/open/minds/${encodeURIComponent(mindId)}/share`,
			body,
			auth: true
		})
		if (![result.shareUrl, result.embedUrl, result.embedHtml].every(value => typeof value === 'string' && value.trim())) {
			throw new GimiMindApiError({ status: 502, errorCode: 'INVALID_SHARE_RESPONSE', message: '服务端未返回有效的分享和嵌入链接' })
		}
		return result
	}

	async exportDiagram(
		mindId: string,
		body: { mapId?: string; format: 'markdown' | 'mermaid' | 'json' | 'png' }
	): Promise<ExportDiagramResponse> {
		const result = await this.request<ExportDiagramResponse>({
			method: 'POST',
			path: `/open/minds/${encodeURIComponent(mindId)}/export`,
			body,
			auth: true,
			timeoutMs: body.format === 'png' ? Math.max(this.timeoutMs, EXPORT_PNG_TIMEOUT_MS) : this.timeoutMs
		})
		if (body.format === 'png') {
			requireResult(nonEmpty(result.data) && (!result.mimeType || result.mimeType === 'image/png'), '图片导出')
		} else if (body.format === 'json') {
			requireResult(isPlainObject(result.rootTopic), 'JSON 导出')
		} else {
			requireResult(nonEmpty(result.content), '文本导出')
		}
		return result
	}
}
