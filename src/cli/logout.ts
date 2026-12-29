import { credentialBaseUrl, deleteCredentials, loadCredential, type CredentialSource } from '../auth/credentials.js'
import { GimiMindApiClient } from '../client/apiClient.js'
import { GimiMindApiError, formatApiErrorForUser } from '../client/errors.js'

export interface LogoutCliOptions {
	apiBaseUrl?: string
	credentialsPath?: string
	env?: NodeJS.ProcessEnv
	fetchImpl?: typeof fetch
	writeStdout?: (text: string) => void
	writeStderr?: (text: string) => void
}

export interface LogoutCliResult {
	success: boolean
	revokedRemotely: boolean
	toleratedUnauthorized: boolean
	deletedLocalFile: boolean
	source?: CredentialSource
	errorMessage?: string
}

export async function runLogout(options: LogoutCliOptions = {}): Promise<LogoutCliResult> {
	const env = options.env ?? process.env
	const writeStdout = options.writeStdout ?? (text => process.stdout.write(text))
	const writeStderr = options.writeStderr ?? (text => process.stderr.write(text))

	const credential = await loadCredential({
		env,
		filePath: options.credentialsPath
	})

	let revokedRemotely = false
	let toleratedUnauthorized = false

	if (credential) {
		try {
			const client = new GimiMindApiClient({
				baseUrl: credentialBaseUrl(credential, options.apiBaseUrl, env),
				token: credential.token,
				fetchImpl: options.fetchImpl
			})
			await client.revokeSelf()
			revokedRemotely = true
		} catch (error) {
			if (error instanceof GimiMindApiError && error.status === 401) {
				toleratedUnauthorized = true
				writeStderr('当前令牌在服务端已失效或已注销，将继续清理本地凭证。\n')
			} else {
				const message = formatApiErrorForUser(error)
				writeStderr(`远程注销令牌失败，未删除本地凭证：${message}\n`)
				return { success: false, revokedRemotely, toleratedUnauthorized, deletedLocalFile: false, source: credential.source, errorMessage: message }
			}
		}
	}

	const deletedLocalFile = credential?.source === 'file' && await deleteCredentials({
		env,
		filePath: options.credentialsPath
	})

	if (!credential && !deletedLocalFile) {
		writeStdout('当前未检测到已登录的本地凭证或环境变量令牌。\n')
		return {
			success: true,
			revokedRemotely: false,
			toleratedUnauthorized: false,
			deletedLocalFile: false
		}
	}

	const notes: string[] = ['已退出 GimiMind 登录。']
	if (revokedRemotely) {
		notes.push('服务端访问令牌已注销。')
	} else if (toleratedUnauthorized) {
		notes.push('原访问令牌已失效（401 已忽略）。')
	}
	if (deletedLocalFile) {
		notes.push('本地凭证文件已删除。')
	}
	if (credential?.source === 'env') {
		notes.push('注意：当前凭证来自环境变量 GIMIMIND_API_TOKEN，请同步在终端或 AI 客户端配置中移除该变量。')
	}

	writeStdout(`${notes.join('\n')}\n`)
	return {
		success: true,
		revokedRemotely,
		toleratedUnauthorized,
		deletedLocalFile,
		source: credential?.source
	}
}
