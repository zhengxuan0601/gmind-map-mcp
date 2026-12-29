import { loadCredential, maskToken, type CredentialSource } from '../auth/credentials.js'
import { GimiMindApiClient, type AuthMeResponse } from '../client/apiClient.js'
import { buildLoginGuidanceText, formatApiErrorForUser } from '../client/errors.js'
import { getApiBaseUrl } from '../config.js'

export interface WhoamiCliOptions {
	apiBaseUrl?: string
	credentialsPath?: string
	env?: NodeJS.ProcessEnv
	fetchImpl?: typeof fetch
	writeStdout?: (text: string) => void
	writeStderr?: (text: string) => void
}

export interface WhoamiCliResult {
	authenticated: boolean
	source?: CredentialSource
	filePath?: string
	me?: AuthMeResponse
	errorMessage?: string
}

export async function runWhoami(options: WhoamiCliOptions = {}): Promise<WhoamiCliResult> {
	const env = options.env ?? process.env
	const writeStdout = options.writeStdout ?? (text => process.stdout.write(text))
	const writeStderr = options.writeStderr ?? (text => process.stderr.write(text))

	const credential = await loadCredential({
		env,
		filePath: options.credentialsPath
	})

	if (!credential) {
		const message = buildLoginGuidanceText('当前未检测到有效的 GimiMind 登录凭证。')
		writeStderr(`${message}\n`)
		return {
			authenticated: false,
			errorMessage: message
		}
	}

	const apiBaseUrl = getApiBaseUrl(options.apiBaseUrl ?? credential.apiBaseUrl, env)
	const client = new GimiMindApiClient({
		baseUrl: apiBaseUrl,
		token: credential.token,
		fetchImpl: options.fetchImpl
	})

	try {
		const me = await client.getMe()
		const sourceLabel = credential.source === 'env'
			? '环境变量 GIMIMIND_API_TOKEN'
			: `本地凭证文件 (${credential.filePath})`
		const scopes = me.token?.scopes?.length ? me.token.scopes.join(', ') : '未返回'
		const expiresAt = me.token?.expiresAt ? String(me.token.expiresAt) : '永不过期'

		const lines = [
			'GimiMind 当前登录状态：已授权',
			`用户 ID：${me.userId}`,
			...(me.nickname || me.username ? [`账号名称：${me.nickname || me.username}`] : []),
			...(me.email ? [`绑定邮箱：${me.email}`] : []),
			`凭证来源：${sourceLabel}`,
			`令牌名称：${me.token?.name || '未命名令牌'} (${me.token?.tokenPrefix || maskToken(credential.token)})`,
			`权限范围 (Scopes)：${scopes}`,
			`过期时间：${expiresAt}`,
			`服务地址：${apiBaseUrl}`
		]

		writeStdout(`${lines.join('\n')}\n`)
		return {
			authenticated: true,
			source: credential.source,
			filePath: credential.filePath,
			me
		}
	} catch (error) {
		const message = formatApiErrorForUser(error)
		writeStderr(`校验凭证失败：${message}\n`)
		return {
			authenticated: false,
			source: credential.source,
			filePath: credential.filePath,
			errorMessage: message
		}
	}
}
