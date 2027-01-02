import { randomUUID } from 'node:crypto'
import { AI_MIND_NODE_SHAPES, type Tool } from '../tools/schemas.js'
import { outputs } from '../tools/contracts.js'
import { ALL_THEMES, STRUCTURE_FAMILIES } from '../catalog/defaultCatalog.js'
import { CANVAS_SPEC } from '../catalog/canvasSpec.js'
import {
	DEFAULT_REQUEST_TIMEOUT_MS,
	OPEN_CONTRACT_VERSION,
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
	specVersion?: string
	sha256?: string
	structures: string[]
	themes: string[]
	flowchartShapes: string[]
	directions: string[]
}

export interface OpenCatalogSectionResponse {
	specVersion?: string
	sha256?: string
	section?: string
	[key: string]: unknown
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
		for (const key of ['fieldPath', 'currentRevision', 'requestId', 'operationIndex', 'allowedStructures', 'allowedShapes', 'requiredScope', 'suggestions']) {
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

const LEGACY_STRUCTURES = new Set(STRUCTURE_FAMILIES.flatMap(item => item.variants.map(variant => `${item.family}-${variant}`)))
const LEGACY_THEMES = new Set(ALL_THEMES)
const LEGACY_SHAPES = new Set<string>(AI_MIND_NODE_SHAPES)
const LEGACY_STYLE_FIELDS = new Set(['fontSize', 'fontWeight', 'textColor', 'backgroundColor', 'strokeColor', 'lineColor', 'lineWidth', 'shape'])
const LEGACY_MARKER_KEYS = new Set([
	...[1, 2, 3, 4, 5].map(n => `youxianji:icon-number${n}`),
	'renwu:icon-weikaishi1', 'renwu:icon-circular-pie-3', 'renwu:icon-wancheng',
	'qizhi:icon-flag_circle_fill', 'qizhi:icon-a-flag_circle_fill3',
	'xingxing:icon-star-circle',
	'fuhao:icon-alert-circle', 'fuhao:icon-wenhao', 'fuhao:icon-dianzan1-mianxing', 'fuhao:icon-pencil-circle'
])
const C1_NODE_PROP_KEYS = new Set(['marksPatch', 'childSerial', 'childSerialLevel', 'childrenLayout', 'latex', 'tagLayout', 'showTaskDetails', 'taskNote'])
const SPEC_STRUCTURES = new Set(CANVAS_SPEC.structures.all)
const SPEC_THEMES = new Set(CANVAS_SPEC.themes.all)
const SPEC_SHAPES = new Set(CANVAS_SPEC.shapes.mindmap.map(item => item.key))
const SPEC_MARKER_KEYS = new Set(CANVAS_SPEC.markers.items.map(item => `${item.type}:${item.icon}`))
const COLOR_STYLE_FIELDS = new Set(['backgroundColor', 'textColor', 'strokeColor', 'lineColor'])

function hasC1NodeProps(props: Record<string, unknown> | undefined): boolean {
	if (!props || typeof props !== 'object') return false
	for (const key of Object.keys(props)) {
		if (C1_NODE_PROP_KEYS.has(key)) return true
	}
	if (Array.isArray(props.marks)) {
		for (const mark of props.marks as Array<Record<string, unknown>>) {
			if (mark && typeof mark === 'object') {
				const key = `${mark.type}:${mark.icon}`
				if (!LEGACY_MARKER_KEYS.has(key) && SPEC_MARKER_KEYS.has(key)) return true
			}
		}
	}
	if (props.customStyle && typeof props.customStyle === 'object') {
		for (const [field, val] of Object.entries(props.customStyle as Record<string, unknown>)) {
			if (!LEGACY_STYLE_FIELDS.has(field)) return true
			if (val === null || val === undefined) continue
			if (COLOR_STYLE_FIELDS.has(field) && typeof val === 'string' && /^#[0-9a-fA-F]{8}$/.test(val)) return true
			if (field === 'fontSize' && typeof val === 'number' && (val < 10 || val > 48)) return true
			if (field === 'lineWidth' && (typeof val === 'string' || (typeof val === 'number' && val > 6))) return true
			if (field === 'shape' && typeof val === 'string' && !LEGACY_SHAPES.has(val) && SPEC_SHAPES.has(val)) return true
		}
	}
	return false
}

function hasC1TreeProps(node: Record<string, unknown> | undefined): boolean {
	if (!node || typeof node !== 'object') return false
	if ('marks' in node) return true
	if (hasC1NodeProps(node)) return true
	if (Array.isArray(node.children)) {
		for (const child of node.children as Array<Record<string, unknown>>) {
			if (hasC1TreeProps(child)) return true
		}
	}
	return false
}

function detectClientC1Usage(tool: Tool, args: Record<string, any>): { needsC1Node: boolean; needsC1Canvas: boolean } {
	let needsC1Node = false
	let needsC1Canvas = false
	if (tool === 'create_mindmap') {
		if (args.structure && !LEGACY_STRUCTURES.has(args.structure) && SPEC_STRUCTURES.has(args.structure)) needsC1Canvas = true
		if (args.theme && !LEGACY_THEMES.has(args.theme) && SPEC_THEMES.has(args.theme)) needsC1Canvas = true
		if (hasC1TreeProps(args.tree)) needsC1Node = true
	} else if (tool === 'create_flowchart') {
		if (args.theme && !LEGACY_THEMES.has(args.theme) && SPEC_THEMES.has(args.theme)) needsC1Canvas = true
	} else if (tool === 'manage_sheet' && args.action === 'create') {
		if (args.structure && !LEGACY_STRUCTURES.has(args.structure) && SPEC_STRUCTURES.has(args.structure)) needsC1Canvas = true
		if (args.theme && !LEGACY_THEMES.has(args.theme) && SPEC_THEMES.has(args.theme)) needsC1Canvas = true
		if (args.kind === 'mindmap' && args.direction !== undefined) needsC1Canvas = true
	} else if (tool === 'edit_mindmap' || tool === 'edit_flowchart') {
		for (const op of (args.operations || []) as Array<Record<string, any>>) {
			if (!op || typeof op !== 'object') continue
			if (op.type === 'canvasConfig') needsC1Canvas = true
			else if (op.type === 'structure' && op.skeleton && !LEGACY_STRUCTURES.has(op.skeleton) && SPEC_STRUCTURES.has(op.skeleton)) needsC1Canvas = true
			else if (op.type === 'theme' && op.theme && !LEGACY_THEMES.has(op.theme) && SPEC_THEMES.has(op.theme)) needsC1Canvas = true
			else if (['duplicate', 'resetStyle', 'copyStyle'].includes(op.type)) needsC1Node = true
			else if (op.type === 'delete' && op.mode !== undefined) needsC1Node = true
			else if ((op.type === 'add' || op.type === 'update' || op.type === 'addFreeTopic') && op.properties) {
				if (hasC1NodeProps(op.properties)) needsC1Node = true
				if (op.properties.topiclink && args.mapId && op.properties.topiclink.mapId !== args.mapId) needsC1Node = true
			}
		}
	}
	return { needsC1Node, needsC1Canvas }
}

const C2_RICH_TEXT_PROP_KEYS = new Set(['textRuns', 'commentMarkdown'])
const C2_MEDIA_PROP_KEYS = new Set(['image'])
const C2_OVERLAY_OPS = new Set([
	'updateAnnotation',
	'upsertSummary',
	'deleteSummary',
	'upsertOutBorder',
	'deleteOutBorder',
	'upsertRelation',
	'reverseRelation',
	'deleteRelation'
])

function inspectC2Props(props: Record<string, unknown> | undefined): { needsC2RichText: boolean; needsC2Media: boolean } {
	let needsC2RichText = false
	let needsC2Media = false
	if (!props || typeof props !== 'object') return { needsC2RichText, needsC2Media }
	for (const key of Object.keys(props)) {
		if (C2_RICH_TEXT_PROP_KEYS.has(key)) needsC2RichText = true
		if (C2_MEDIA_PROP_KEYS.has(key)) needsC2Media = true
	}
	return { needsC2RichText, needsC2Media }
}

function inspectC2Tree(node: Record<string, unknown> | undefined): { needsC2RichText: boolean; needsC2Media: boolean } {
	let needsC2RichText = false
	let needsC2Media = false
	if (!node || typeof node !== 'object') return { needsC2RichText, needsC2Media }
	const self = inspectC2Props(node)
	needsC2RichText ||= self.needsC2RichText
	needsC2Media ||= self.needsC2Media
	if (Array.isArray(node.children)) {
		for (const child of node.children as Array<Record<string, unknown>>) {
			const hit = inspectC2Tree(child)
			needsC2RichText ||= hit.needsC2RichText
			needsC2Media ||= hit.needsC2Media
		}
	}
	return { needsC2RichText, needsC2Media }
}

function detectClientC2Usage(tool: Tool, args: Record<string, any>): { needsC2RichText: boolean; needsC2Media: boolean; needsC2Overlay: boolean } {
	let needsC2RichText = false
	let needsC2Media = false
	let needsC2Overlay = false
	if (tool === 'create_mindmap' && args.tree) {
		const hit = inspectC2Tree(args.tree)
		needsC2RichText = hit.needsC2RichText
		needsC2Media = hit.needsC2Media
	} else if (tool === 'prepare_file' && args.purpose === 'image') {
		needsC2Media = true
	} else if (tool === 'edit_mindmap') {
		for (const op of (args.operations || []) as Array<Record<string, any>>) {
			if (!op || typeof op !== 'object') continue
			if (C2_OVERLAY_OPS.has(op.type)) needsC2Overlay = true
			if ((op.type === 'move' || op.type === 'delete') && op.rangePolicy !== undefined) needsC2Media = true
			if ((op.type === 'add' || op.type === 'update' || op.type === 'addFreeTopic') && op.properties) {
				const hit = inspectC2Props(op.properties)
				needsC2RichText ||= hit.needsC2RichText
				needsC2Media ||= hit.needsC2Media
			}
		}
	}
	return { needsC2RichText, needsC2Media, needsC2Overlay }
}

const C3_FREE_TOPIC_OPS = new Set(['addFreeTopic', 'updateFreeTopic', 'detachToFreeTopic', 'attachFreeTopic'])
const C3_CONTAINER_OPS = new Set(['addCanvasArea', 'updateCanvasArea', 'deleteCanvasArea', 'matrixHeader'])
const C3_FLOWCHART_OPS = new Set([
	'duplicateNode', 'copyNodeStyle', 'reverseEdge', 'resetEdgeRoute', 'deleteStepAndReconnect',
	'addCompartmentNode', 'updateCompartment', 'addPool', 'updatePool', 'deletePool', 'updateLane', 'reorderLanes'
])
const C3_FLOWCHART_NODE_KEYS = new Set([
	'pos', 'width', 'height', 'rotation', 'zIndex', 'layerAction', 'customStyle', 'resetStyle',
	'textRuns', 'comment', 'commentMarkdown', 'annotation', 'tag', 'tagLayout', 'link',
	'marks', 'marksPatch', 'isTask', 'taskValue', 'taskStatus', 'taskPriority',
	'taskProgress', 'taskStartAt', 'taskDueAt', 'showTaskDetails', 'taskNote', 'latex', 'image', 'topiclink'
])
const C3_FLOWCHART_EDGE_KEYS = new Set(['style', 'resetStyle', 'sourcePort', 'targetPort', 'sourceController', 'targetController'])
const C3_ADD_LANE_KEYS = new Set(['poolId', 'index', 'size'])

function detectClientC3Usage(tool: Tool, args: Record<string, any>): {
	needsC3FreeTopic: boolean
	needsC3Container: boolean
	needsC3FlowchartFull: boolean
} {
	let needsC3FreeTopic = false
	let needsC3Container = false
	let needsC3FlowchartFull = false
	if (tool !== 'edit_mindmap' && tool !== 'edit_flowchart') {
		return { needsC3FreeTopic, needsC3Container, needsC3FlowchartFull }
	}
	for (const op of (args.operations || []) as Array<Record<string, any>>) {
		if (!op || typeof op !== 'object') continue
		if (C3_FREE_TOPIC_OPS.has(op.type)) needsC3FreeTopic = true
		if (C3_CONTAINER_OPS.has(op.type)) needsC3Container = true
		if (tool === 'edit_flowchart') {
			if (C3_FLOWCHART_OPS.has(op.type)) needsC3FlowchartFull = true
			if (op.type === 'addNode' || op.type === 'updateNode') {
				if (op.shape === 'text' || op.shape === 'title') needsC3FlowchartFull = true
				for (const key of Object.keys(op)) {
					if (C3_FLOWCHART_NODE_KEYS.has(key)) needsC3FlowchartFull = true
				}
			}
			if (op.type === 'addEdge' || op.type === 'updateEdge') {
				if (op.lineStyle !== undefined && op.lineStyle !== 'solid' && op.lineStyle !== 'dashed') needsC3FlowchartFull = true
				for (const key of Object.keys(op)) {
					if (C3_FLOWCHART_EDGE_KEYS.has(key)) needsC3FlowchartFull = true
				}
			}
			if (op.type === 'addLane') {
				for (const key of Object.keys(op)) {
					if (C3_ADD_LANE_KEYS.has(key)) needsC3FlowchartFull = true
				}
			}
		}
	}
	return { needsC3FreeTopic, needsC3Container, needsC3FlowchartFull }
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

		if (this.toolName) headers['X-MCP-Tool'] = 'gimimind_' + this.toolName
		if (this.correlationId) headers['X-Request-Id'] = this.correlationId
		let bodyPayload: string | undefined
		if (options.body !== undefined) {
			headers['Content-Type'] = 'application/json'
			bodyPayload = JSON.stringify(options.body)
		}

		logger.debug(`HTTP ${options.method} ${options.path.replace(/(\/(?:minds|flowcharts|files|jobs|requests))\/[^/]+/, '$1/:id')}`)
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

	private toolName?: Tool
	private correlationId?: string

	async invoke(tool: Tool, args: Record<string, any>, requestId?: string): Promise<Record<string, any>> {
		this.toolName = tool
		this.correlationId = requestId
		const validate = (key: Tool, value: unknown) => {
			const result = outputs[key].safeParse(value)
			if (!result.success) throw new GimiMindApiError({ status: 502, errorCode: 'INVALID_API_RESPONSE', message: '服务端返回结果不完整' })
			return result.data as Record<string, any>
		}
		const get = async (key: Tool, path: string, query?: Record<string, any>) => validate(key, await this.request({ method: 'GET', path: '/open/' + path, query }))
		const { mindId, ...body } = args
		const target = 'minds/' + encodeURIComponent(mindId)
		const binary = tool === 'export_diagram' && ['pdf', 'xmind'].includes(args.format)
		if (tool === 'export_diagram' && !binary) return this.exportDiagram(mindId, { mapId: args.mapId, format: args.format })

		const partial = ['rootId', 'includeTasks', 'includeRelations', 'include', 'historyOffset', 'fields', 'cursor', 'limit', 'nodeIds', 'hops', 'direction'].some(key => key in args) || args.maxDepth > 12
		if (tool === 'get_diagram' && !partial) return this.getDiagramOutline(mindId, body)
		if (tool === 'list_diagrams' && !('scope' in args || 'matchAnyMap' in args)) return validate(tool, await this.listDiagrams(args))

		const unavailable = () => new GimiMindApiError({ status: 400, errorCode: 'FEATURE_UNAVAILABLE', message: '当前服务或权限未启用该能力，请升级或检查授权' })
		const caps = await get('get_capabilities', 'capabilities').catch(error => {
			if (error instanceof GimiMindApiError && error.status === 404) throw unavailable()
			throw error
		})
		if (tool === 'get_capabilities') return caps
		if (tool === 'get_request_result') {
			const receipt = await get(tool, 'requests/' + requestId)
			requireResult(receipt.requestId === requestId, '请求查询')
			return receipt
		}
		const paths: Partial<Record<Tool, [string, string]>> = {
			search_nodes: ['03A', 'search/nodes'], query_tasks: ['03B', 'search/tasks'],
			list_history: ['historyRead', target + '/history'], compare_history: ['historyRead', target + '/history/compare'],
			restore_history: ['03C', target + '/history/restore'], compose_mindmaps: ['03D', 'minds/compose'],
			prepare_file: ['03E', 'files'], import_diagram: ['03E', 'imports'], export_diagram: ['03E', target + '/export'],
			get_job: ['jobs', 'jobs/' + encodeURIComponent(args.jobId)], cancel_job: ['jobs', 'jobs/' + encodeURIComponent(args.jobId) + '/cancel']
		}
		const route = tool === 'prepare_file' && args.purpose === 'image'
			? ['canvasC2Media', 'files'] as [string, string]
			: paths[tool]
		if (route) {
			const enabled = caps.features[route[0]] ?? (route[0] === 'historyRead' && caps.features['03C'])
			if (!enabled || (args.format && args.purpose !== 'image' && !caps.features[args.format])) throw unavailable()
			if (tool === 'list_history') return get(tool, route[1], body)
			if (tool === 'get_job') {
				const result = await get(tool, route[1])
				requireResult(result.jobId === args.jobId, '作业')
				return result
			}
			if (['search_nodes', 'query_tasks', 'compare_history'].includes(tool)) {
				const data = validate(tool, await this.request({ method: 'POST', path: '/open/' + route[1], body }))
				if (args.mode === 'stats') requireResult(Number.isInteger(data.stats?.denominator), '任务统计')
				return data
			}
		}
		if (['create_mindmap', 'edit_mindmap', 'get_diagram'].includes(tool) &&
			(args.includeTasks || args.timeZone || args.tree && /"taskDueAt"\s*:/.test(JSON.stringify(args.tree)) ||
				args.fields?.some((field: string) => ['taskPriority', 'taskStartAt'].includes(field)) || /"(taskStartAt|taskPriority|taskProgress|taskStatus)"\s*:/.test(JSON.stringify(body))) && !caps.features['03B']) throw unavailable()
		if (tool === 'get_diagram' && args.include?.length) {
			const c1Enabled = Boolean(caps.features.canvasSpec || caps.features.canvasC1Node || caps.features.canvasC1Canvas)
			const c3GeoEnabled = Boolean(caps.features.canvasC3FreeTopic || caps.features.canvasC3FlowchartFull)
			const c3ContEnabled = Boolean(caps.features.canvasC3Container || caps.features.canvasC3FlowchartFull)
			const anyProj = c1Enabled || Boolean(caps.features.canvasC2RichText || caps.features.canvasC2Media || caps.features.canvasC2Overlay) || c3GeoEnabled || c3ContEnabled
			if (args.include.includes('base') && !anyProj) throw unavailable()
			if ((args.include.includes('style') || args.include.includes('canvasConfig')) && !c1Enabled) throw unavailable()
			if (args.include.includes('richText') && !caps.features.canvasC2RichText) throw unavailable()
			if (args.include.includes('media') && !caps.features.canvasC2Media) throw unavailable()
			if (args.include.includes('overlays') && !caps.features.canvasC2Overlay) throw unavailable()
			if (args.include.includes('geometry') && !c3GeoEnabled) throw unavailable()
			if (args.include.includes('containers') && !c3ContEnabled) throw unavailable()
		}
		if (['create_mindmap', 'create_flowchart', 'edit_mindmap', 'edit_flowchart', 'manage_sheet'].includes(tool)) {
			const c1 = detectClientC1Usage(tool, args)
			if (c1.needsC1Node && !caps.features.canvasC1Node) throw unavailable()
			if (c1.needsC1Canvas && !caps.features.canvasC1Canvas) throw unavailable()
		}
		if (['create_mindmap', 'edit_mindmap', 'prepare_file'].includes(tool)) {
			const c2 = detectClientC2Usage(tool, args)
			if (c2.needsC2RichText && !caps.features.canvasC2RichText) throw unavailable()
			if (c2.needsC2Media && !caps.features.canvasC2Media) throw unavailable()
			if (c2.needsC2Overlay && !caps.features.canvasC2Overlay) throw unavailable()
		}
		if (tool === 'edit_mindmap' || tool === 'edit_flowchart') {
			const c3 = detectClientC3Usage(tool, args)
			if (c3.needsC3FreeTopic && !caps.features.canvasC3FreeTopic) throw unavailable()
			if (c3.needsC3Container && !caps.features.canvasC3Container) throw unavailable()
			if (c3.needsC3FlowchartFull && !caps.features.canvasC3FlowchartFull) throw unavailable()
		}
		const feature = route ? route[0] : tool === 'manage_sheet' ? 'canvasC1Sheet' : tool.includes('share') ? '02D' : /^(create|edit)_/.test(tool) ? '02B' : '02C'
		if (tool.startsWith('edit_') && caps.features.edit !== true) throw unavailable()
		if (!caps.features[feature] || (args.createPublicShare && !caps.features['02D'])) throw unavailable()
		const listMaps = async () => {
			if (caps.features.workspaceRead !== true) throw unavailable()
			const data = await get('list_maps', target + '/maps')
			requireResult(data.mindId === mindId, '画布列表')
			return data
		}
		if (tool === 'list_maps') return listMaps()
		if (tool === 'get_share') {
			const data = await get(tool, target + '/share', body)
			const withUrl = body.includeUrl === true && data.status === 'active'
			requireResult(data.mindId === mindId && data.exists === ['active', 'expired'].includes(data.status) &&
				!['token', 'password', 'passwordHash'].some(key => key in data) &&
				(withUrl ? nonEmpty(data.shareUrl) : !['shareUrl', 'embedUrl', 'embedHtml'].some(key => key in data)), '分享状态')
			return data
		}
		if (tool === 'list_folders') return get(tool, 'folders', body)
		if (tool === 'list_diagrams' || tool === 'get_diagram') {
			const list = tool === 'list_diagrams'
			for (const key of ['fields', 'nodeIds', 'include']) if (body[key]) body[key] = JSON.stringify(body[key])
			const data = await get(tool, list ? 'minds' : target + '/outline', body)
			requireResult(list ? data.contractVersion === 2 && data.list.every((item: any) => Array.isArray(item.matchedMaps) && Number.isInteger(item.permission)) :
				data.mindId === mindId && nonEmpty(data.mapId) && (!body.mapId || data.mapId === body.mapId) &&
				nonEmpty(data.revision) && Array.isArray(data.nodes) && data.returnedNodeCount === data.nodes.length &&
				typeof data.hasMore === 'boolean' && (!data.hasMore || nonEmpty(data.nextCursor)) && Number.isInteger(data.totalNodeCount), '局部读取')
			return data
		}
		const flow = tool.endsWith('_flowchart')
		let path = flow ? 'flowcharts' : 'minds'
		const edit = tool.startsWith('edit_')
		if (edit) {
			path += '/' + encodeURIComponent(mindId) + '/operations'
			if (!body.mapId) {
				const { maps } = await listMaps()
				if (maps.length !== 1) throw new GimiMindApiError({ status: 400, errorCode: 'MAP_REQUIRED', message: '请明确选择目标画布 mapId' })
				body.mapId = maps[0].mapId
			}
			if (!body.expectedRevision) body.dryRun = true
		}
		if (tool === 'share_diagram') path = target + '/share'
		if (tool === 'manage_diagram') path = target + '/manage'
		if (tool === 'manage_sheet') path = target + '/sheets'
		if (tool === 'manage_folder') path = 'folders/operations'
		if (route) path = route[1]
		if (tool === 'cancel_job') delete body.jobId
		if (body.swimlane?.direction) {
			body.swimlane.orientation = body.swimlane.direction
			delete body.swimlane.direction
		}
		try {
			const data = validate(tool, await this.request({ method: 'POST', path: '/open/v2/' + path, body: { ...body, contractVersion: OPEN_CONTRACT_VERSION, requestId } }))
			requireResult(data.requestId === requestId, '请求标识')
			if (route) {
				if (binary || tool === 'import_diagram' || tool === 'cancel_job') requireResult(nonEmpty(data.jobId) && nonEmpty(data.state) && (!args.jobId || data.jobId === args.jobId), '作业')
				else if (tool !== 'prepare_file') requireResult(data.dryRun === args.dryRun && (args.dryRun ? nonEmpty(data.planId) : !!data.changeId || !!data.documents?.length), '预演或提交')
				return data
			}
			if (tool === 'share_diagram') {
				const withUrl = data.status === 'active' && !data.replayed
				requireResult(data.mindId === mindId && !['token', 'password', 'passwordHash'].some(key => key in data) &&
					['shareUrl', 'embedUrl', 'embedHtml'].every(key => withUrl ? nonEmpty(data[key]) : !(key in data)), '分享链接')
			}
			if (edit) {
				requireResult(data.mapId === body.mapId && data.mindId === mindId && data.dryRun === !!body.dryRun &&
					(data.dryRun ? nonEmpty(data.planId) && data.appliedCount === 0 &&
						Number.isSafeInteger(data.expiresInSeconds) && data.expiresInSeconds > 0 &&
						(!body.expectedRevision || data.revision === body.expectedRevision)
						: data.appliedCount === body.operations.length && (!data.changed || nonEmpty(data.changeId))), '编辑')
				if (data.dryRun) data.confirmationRequired = true
			}
			return data
		} catch (error) {
			if (!body.dryRun && error instanceof GimiMindApiError && (error.isNetworkError || error.status >= 500)) {
				throw new GimiMindApiError({ status: 0, errorCode: 'OUTCOME_UNKNOWN', message: '提交结果未知，请先用 get_request_result 查询，再以原键和原参数重放' })
			}
			throw error
		}
	}

	// ---- Diagram Open API endpoints ----

	async getCapabilities(): Promise<{ features?: Record<string, boolean> }> {
		const result = await this.request<{ features?: Record<string, boolean> }>({
			method: 'GET',
			path: '/open/capabilities',
			auth: true
		})
		requireResult(isPlainObject(result), '能力')
		return result
	}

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

	async getCatalogSection(section: string): Promise<OpenCatalogSectionResponse> {
		const result = await this.request<OpenCatalogSectionResponse>({
			method: 'GET',
			path: '/open/catalog',
			query: { section },
			auth: true
		})
		requireResult(isPlainObject(result), '目录分段')
		return result
	}

	async getCatalogAssetsCategory(kind: string, category: string, page?: number, pageSize?: number): Promise<OpenCatalogSectionResponse> {
		const result = await this.request<OpenCatalogSectionResponse>({
			method: 'GET',
			path: `/open/catalog/assets/${encodeURIComponent(kind)}/${encodeURIComponent(category)}`,
			query: { page, pageSize },
			auth: true
		})
		requireResult(isPlainObject(result), '资产分类目录')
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
		return validateCreated(await this.invoke('create_mindmap', body, randomUUID()) as CreatedDiagramResponse)
	}

	async createFlowchart(body: Record<string, unknown>): Promise<CreatedDiagramResponse> {
		return validateCreated(await this.invoke('create_flowchart', body, randomUUID()) as CreatedDiagramResponse)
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
		requireResult((result.mindId === undefined || result.mindId === mindId) &&
			(!params.mapId || result.mapId === params.mapId), '画布标识')
		requireResult((result.kind === 'mindmap' && isPlainObject(result.root)) ||
			(result.kind === 'flowchart' && Array.isArray(result.nodes) && Array.isArray(result.edges)), '大纲')
		return result
	}

	async editMindmap(
		mindId: string,
		body: { mapId?: string; operations: unknown[]; dryRun?: boolean }
	): Promise<EditMindmapResponse> {
		return await this.invoke('edit_mindmap', { ...body, mindId }, randomUUID()) as EditMindmapResponse
	}

	async editFlowchart(
		mindId: string,
		body: { mapId?: string; operations: unknown[]; autoRelayout?: boolean }
	): Promise<EditFlowchartResponse> {
		return await this.invoke('edit_flowchart', { ...body, mindId }, randomUUID()) as EditFlowchartResponse
	}

	async shareDiagram(
		mindId: string,
		body: { permission?: number; expiresAt?: string; expiresInDays?: number; password?: string | null }
	): Promise<ShareDiagramResponse> {
		try {
			const result = await this.invoke('share_diagram', { ...body, mindId }, randomUUID())
			requireResult([result.shareUrl, result.embedUrl, result.embedHtml].every(nonEmpty), '分享链接')
			return result as ShareDiagramResponse
		} catch (error) {
			if (error instanceof GimiMindApiError && error.errorCode === 'INVALID_API_RESPONSE') {
				throw new GimiMindApiError({ status: 502, errorCode: 'INVALID_SHARE_RESPONSE', message: '服务端未返回有效的分享和嵌入链接' })
			}
			throw error
		}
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
