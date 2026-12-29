import open from 'open'
import { saveCredentials, type CredentialAccountSummary } from '../auth/credentials.js'
import { generatePkcePair } from '../auth/pkce.js'
import {
	GimiMindApiClient,
	extractConsumedToken,
	type AuthStatusResponse
} from '../client/apiClient.js'
import { formatApiErrorForUser } from '../client/errors.js'
import { AUTH_POLL_INTERVAL_MS, getApiBaseUrl } from '../config.js'
import { formatClientConfigGuide } from './configSnippets.js'

export interface LoginCliOptions {
	apiBaseUrl?: string
	clientName?: string
	scopes?: string[]
	credentialsPath?: string
	env?: NodeJS.ProcessEnv
	platform?: NodeJS.Platform
	fetchImpl?: typeof fetch
	openBrowser?: (url: string) => Promise<unknown>
	pollIntervalMs?: number
	sleep?: (ms: number) => Promise<void>
	writeStdout?: (text: string) => void
	writeStderr?: (text: string) => void
}

export interface LoginCliResult {
	success: boolean
	status: 'ready' | 'cancelled' | 'expired' | 'failed'
	credentialsPath?: string
	token?: string
	account?: CredentialAccountSummary
	errorMessage?: string
}

interface AuthWaitOutcome {
	status: 'ready' | 'cancelled' | 'expired' | 'failed'
	ticket?: string
}

interface SseEventPayload {
	status?: AuthStatusResponse['status']
	ticket?: string
}

function defaultSleep(ms: number): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms))
}

function parseSseDataFrame(rawBlock: string): SseEventPayload | null {
	const dataLines: string[] = []
	for (const rawLine of rawBlock.split(/\r?\n/)) {
		const line = rawLine.trimEnd()
		if (!line || line.startsWith(':')) {
			continue
		}
		if (line.startsWith('data:')) {
			dataLines.push(line.slice(5).trimStart())
		}
	}
	if (dataLines.length === 0) {
		return null
	}
	try {
		const parsed = JSON.parse(dataLines.join('\n')) as SseEventPayload
		return parsed && typeof parsed === 'object' ? parsed : null
	} catch {
		return null
	}
}

async function waitViaSse(
	client: GimiMindApiClient,
	requestId: string,
	verifier: string
): Promise<AuthWaitOutcome | null> {
	const response = await client.openAuthStream(requestId, verifier)
	const contentType = response.headers.get('content-type') || ''
	if (!response.ok || !response.body || !contentType.toLowerCase().includes('text/event-stream')) {
		return null
	}

	const reader = response.body.getReader()
	const decoder = new TextDecoder()
	let buffer = ''

	try {
		while (true) {
			const { value, done } = await reader.read()
			if (value) {
				buffer += decoder.decode(value, { stream: true })
			}
			if (done) {
				buffer += decoder.decode()
			}

			const normalized = buffer.replace(/\r\n/g, '\n')
			const frames = normalized.split('\n\n')
			buffer = done ? '' : (frames.pop() ?? '')

			for (const frame of frames) {
				const payload = parseSseDataFrame(frame)
				if (!payload?.status) {
					continue
				}
				if (payload.status === 'ready') {
					return { status: 'ready', ticket: payload.ticket }
				}
				if (payload.status === 'cancelled' || payload.status === 'expired' || payload.status === 'failed') {
					return { status: payload.status }
				}
			}

			if (done) {
				break
			}
		}
	} finally {
		reader.releaseLock()
	}

	return null
}

async function waitViaPolling(
	client: GimiMindApiClient,
	requestId: string,
	verifier: string,
	expiresAt: number,
	pollIntervalMs: number,
	sleep: (ms: number) => Promise<void>
): Promise<AuthWaitOutcome> {
	const deadline = Number.isFinite(expiresAt) && expiresAt > Date.now()
		? expiresAt
		: Date.now() + 5 * 60 * 1000

	while (Date.now() <= deadline) {
		const statusRes = await client.getAuthStatus(requestId, verifier)
		if (statusRes.status === 'ready') {
			if (statusRes.ticket) {
				return { status: 'ready', ticket: statusRes.ticket }
			}
			try {
				const sseOutcome = await waitViaSse(client, requestId, verifier)
				if (sseOutcome?.status === 'ready' && sseOutcome.ticket) {
					return sseOutcome
				}
			} catch {
				// Ignore reconnect error and fall through to failed
			}
			return { status: 'failed' }
		}
		if (statusRes.status === 'cancelled' || statusRes.status === 'expired' || statusRes.status === 'failed') {
			return { status: statusRes.status }
		}
		await sleep(pollIntervalMs)
	}

	return { status: 'expired' }
}

export async function runLogin(options: LoginCliOptions = {}): Promise<LoginCliResult> {
	const env = options.env ?? process.env
	const apiBaseUrl = getApiBaseUrl(options.apiBaseUrl, env)
	const writeStdout = options.writeStdout ?? (text => process.stdout.write(text))
	const writeStderr = options.writeStderr ?? (text => process.stderr.write(text))
	const openBrowser = options.openBrowser ?? (url => open(url))
	const pollIntervalMs = options.pollIntervalMs ?? AUTH_POLL_INTERVAL_MS
	const sleep = options.sleep ?? defaultSleep

	const client = new GimiMindApiClient({
		baseUrl: apiBaseUrl,
		fetchImpl: options.fetchImpl
	})

	try {
		const { verifier, challenge } = generatePkcePair()
		const started = await client.startAuth(challenge, {
			clientName: options.clientName,
			scopes: options.scopes
		})

		writeStderr(`正在打开浏览器完成 GimiMind 授权...\n`)
		writeStderr(`如浏览器未自动打开，请手动复制以下链接访问：\n${started.authorizeUrl}\n\n`)

		try {
			await openBrowser(started.authorizeUrl)
		} catch {
			writeStderr('未能自动拉起系统浏览器，请手动打开上方链接完成登录与授权。\n')
		}

		writeStderr('等待浏览器确认授权...\n')

		let outcome: AuthWaitOutcome | null = null
		try {
			outcome = await waitViaSse(client, started.requestId, verifier)
		} catch {
			outcome = null
		}

		if (!outcome) {
			writeStderr('SSE 实时通道不可用，已自动降级为轮询等待授权...\n')
			outcome = await waitViaPolling(
				client,
				started.requestId,
				verifier,
				started.expiresAt,
				pollIntervalMs,
				sleep
			)
		}

		if (outcome.status === 'cancelled') {
			const message = '已在浏览器取消授权，未写入本地凭证。'
			writeStderr(`${message}\n`)
			return { success: false, status: 'cancelled', errorMessage: message }
		}

		if (outcome.status === 'expired') {
			const message = '浏览器授权已超时失效，请重新运行 `npx -y @gimimind/mcp-server login`。'
			writeStderr(`${message}\n`)
			return { success: false, status: 'expired', errorMessage: message }
		}

		if (outcome.status !== 'ready' || !outcome.ticket) {
			const message = '授权失败或未获取到有效票据，请重新发起登录。'
			writeStderr(`${message}\n`)
			return { success: false, status: 'failed', errorMessage: message }
		}

		const consumedRaw = await client.consumeAuth(started.requestId, verifier, outcome.ticket)
		const consumed = extractConsumedToken(consumedRaw)

		const account: CredentialAccountSummary = {
			tokenId: consumed.item?.id,
			tokenName: consumed.item?.name,
			tokenPrefix: consumed.item?.tokenPrefix,
			scopes: consumed.item?.scopes,
			expiresAt: consumed.item?.expiresAt
		}

		try {
			const authedClient = new GimiMindApiClient({
				baseUrl: apiBaseUrl,
				token: consumed.token,
				fetchImpl: options.fetchImpl
			})
			const me = await authedClient.getMe()
			account.userId = me.userId
			account.nickname = me.nickname ?? me.username
			account.email = me.email
			account.tokenId = me.token?.id ?? account.tokenId
			account.tokenName = me.token?.name ?? account.tokenName
			account.tokenPrefix = me.token?.tokenPrefix ?? account.tokenPrefix
			account.scopes = me.token?.scopes ?? account.scopes
			account.expiresAt = me.token?.expiresAt ?? account.expiresAt
		} catch {
			// Best-effort account metadata enrichment
		}

		const savedPath = await saveCredentials(
			{
				token: consumed.token,
				apiBaseUrl,
				account
			},
			{
				filePath: options.credentialsPath,
				env,
				platform: options.platform
			}
		)

		const accountLabel = account.nickname || account.email || account.userId || '已授权账号'
		const summaryLines = [
			'GimiMind 授权登录成功！',
			`当前账号：${accountLabel}`,
			`凭证已保存：${savedPath}`,
			account.scopes?.length ? `权限范围：${account.scopes.join(', ')}` : '',
			'',
			formatClientConfigGuide(apiBaseUrl),
			''
		].filter((line, index, arr) => line !== '' || (index > 0 && arr[index - 1] !== ''))

		writeStdout(`${summaryLines.join('\n')}\n`)
		return {
			success: true,
			status: 'ready',
			credentialsPath: savedPath,
			token: consumed.token,
			account
		}
	} catch (error) {
		const message = formatApiErrorForUser(error)
		writeStderr(`登录失败：${message}\n`)
		return {
			success: false,
			status: 'failed',
			errorMessage: message
		}
	}
}
