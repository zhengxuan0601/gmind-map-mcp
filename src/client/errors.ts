export interface GimiMindApiErrorOptions {
	status: number
	code?: number
	errorCode?: string
	message: string
	retryAfter?: number
	details?: Record<string, unknown>
	isNetworkError?: boolean
	isTimeout?: boolean
	cause?: unknown
}

export class NotAuthenticatedError extends Error {
	constructor(message = '尚未登录 GimiMind 账号或未配置访问令牌') {
		super(message)
		this.name = 'NotAuthenticatedError'
	}
}

export class GimiMindApiError extends Error {
	readonly status: number
	readonly code?: number
	readonly errorCode?: string
	readonly retryAfter?: number
	readonly details?: Record<string, unknown>
	readonly isNetworkError: boolean
	readonly isTimeout: boolean

	constructor(options: GimiMindApiErrorOptions) {
		super(options.message, { cause: options.cause })
		this.name = 'GimiMindApiError'
		this.status = options.status
		this.code = options.code
		this.errorCode = options.errorCode
		this.retryAfter = options.retryAfter
		this.details = options.details
		this.isNetworkError = Boolean(options.isNetworkError)
		this.isTimeout = Boolean(options.isTimeout)
	}
}

export function buildLoginGuidanceText(reason?: string): string {
	const prefix = reason ? `${reason}\n\n` : ''
	return [
		`${prefix}请先完成 GimiMind 账号授权后再重试：`,
		'1. 浏览器一键授权登录（推荐）：在终端运行 `npx -y @gimimind/mcp-server login`，按提示在浏览器中确认授权。',
		'2. 或手动配置 Personal Access Token（PAT）：前往 GimiMind 账号中心 `/account/tokens` 创建令牌，并设置环境变量 `GIMIMIND_API_TOKEN=gm_pat_...`。'
	].join('\n')
}

export function formatApiErrorForUser(error: unknown): string {
	if (error instanceof NotAuthenticatedError) {
		return buildLoginGuidanceText(error.message)
	}

	if (error instanceof GimiMindApiError) {
		if (error.errorCode === 'OUTCOME_UNKNOWN') return error.message
		if (error.isTimeout) {
			return `请求 GimiMind 服务超时：${error.message}。请检查网络连接或稍后重试；如使用自定义环境，请核对 GIMIMIND_API_BASE_URL 配置。`
		}
		if (error.isNetworkError) {
			return `无法连接到 GimiMind 服务：${error.message}。请检查网络状态或 GIMIMIND_API_BASE_URL 是否可达。`
		}
		if (error.status === 401 || error.errorCode === 'INVALID_TOKEN' || error.errorCode === 'TOKEN_REVOKED' || error.errorCode === 'TOKEN_EXPIRED') {
			const detail = error.errorCode === 'TOKEN_REVOKED'
				? '当前访问令牌已被注销。'
				: error.errorCode === 'TOKEN_EXPIRED'
					? '当前访问令牌已过期。'
					: `身份认证失败（${error.message}）。`
			return buildLoginGuidanceText(detail)
		}
		if (error.status === 403 || error.errorCode === 'INSUFFICIENT_SCOPE') {
			const requiredScope = typeof error.details?.requiredScope === 'string'
				? `（缺少权限范围：${error.details.requiredScope}）`
				: ''
			return `权限不足${requiredScope}：${error.message}。请重新运行 \`npx -y @gimimind/mcp-server login\` 授权所需权限，或在账号中心签发具备对应 Scope 的 PAT。`
		}
		if (error.status === 404) {
			return `未找到目标资源：${error.message}。请先调用 \`gimimind_list_diagrams\` 确认 mindId 是否正确且当前账号有访问权限。`
		}
		if (error.status === 429 || error.errorCode === 'RATE_LIMITED') {
			const waitHint = typeof error.retryAfter === 'number' && error.retryAfter > 0
				? `建议等待约 ${error.retryAfter} 秒后再重试。`
				: '请稍后降低调用频率再重试。'
			return `请求过于频繁（429 限流）：${error.message}。${waitHint}`
		}
		if (error.status >= 500) {
			return `GimiMind 服务端暂时异常（HTTP ${error.status}）：${error.message}。请稍后重试。`
		}

		const extraHints: string[] = []
		if (typeof error.details?.operationIndex === 'number') {
			extraHints.push(`出错操作序号：operationIndex=${error.details.operationIndex}`)
		}
		if (Array.isArray(error.details?.allowedStructures)) {
			extraHints.push(`可读取资源 gimimind://catalog/structures 查看全部合法结构（共 ${error.details.allowedStructures.length} 种）`)
		}
		if (Array.isArray(error.details?.allowedShapes)) {
			extraHints.push(`可读取资源 gimimind://catalog/flowchart-shapes 查看 ${error.details.allowedShapes.length} 种可用形状`)
		}
		if (Array.isArray(error.details?.suggestions) && error.details.suggestions.length > 0) {
			extraHints.push(`相近合法值：${error.details.suggestions.join(', ')}`)
		}
		const hintSuffix = extraHints.length > 0 ? `\n提示：${extraHints.join('；')}。` : ''
		const codeLabel = error.errorCode ? `[${error.errorCode}] ` : ''
		return `请求参数或业务校验失败：${codeLabel}${error.message}${hintSuffix}`
	}

	if (error instanceof Error) {
		return `执行失败：${error.message}`
	}
	return `执行失败：${String(error)}`
}
