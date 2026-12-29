import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DEFAULT_API_BASE_URL, getApiBaseUrl, getCredentialsFilePath } from '../config.js'
import { NotAuthenticatedError } from '../client/errors.js'

export type CredentialSource = 'env' | 'file'

export interface CredentialAccountSummary {
	userId?: string
	nickname?: string
	email?: string
	tokenId?: string
	tokenName?: string
	tokenPrefix?: string
	scopes?: string[]
	expiresAt?: string | null
}

export interface StoredCredentials {
	token: string
	apiBaseUrl?: string
	savedAt: string
	account?: CredentialAccountSummary
}

export interface ResolvedCredential {
	token: string
	source: CredentialSource
	filePath?: string
	apiBaseUrl?: string
	savedAt?: string
	account?: CredentialAccountSummary
}

export interface LoadCredentialOptions {
	env?: NodeJS.ProcessEnv
	filePath?: string
}

export interface SaveCredentialOptions {
	filePath?: string
	env?: NodeJS.ProcessEnv
	platform?: NodeJS.Platform
}

export function credentialBaseUrl(credential: ResolvedCredential, override?: string, env = process.env): string {
	if (credential.source === 'env') return getApiBaseUrl(override, env)
	// Older credential files without an issuer were created for the official service.
	const issuer = getApiBaseUrl(credential.apiBaseUrl || DEFAULT_API_BASE_URL, {})
	const target = getApiBaseUrl(override?.trim() || env.GIMIMIND_API_BASE_URL?.trim() || issuer, env)
	if (new URL(issuer).href !== new URL(target).href) {
		throw new NotAuthenticatedError('本地凭证的签发地址与当前 API 地址不一致，已停止发送令牌。请核对 GIMIMIND_API_BASE_URL。')
	}
	return issuer
}

export async function readCredentialsFile(options: LoadCredentialOptions = {}): Promise<StoredCredentials | null> {
	const targetPath = getCredentialsFilePath(options.filePath, options.env)
	try {
		const raw = await readFile(targetPath, 'utf8')
		const parsed = JSON.parse(raw) as Partial<StoredCredentials>
		if (!parsed || typeof parsed.token !== 'string' || !parsed.token.trim()) {
			return null
		}
		return {
			token: parsed.token.trim(),
			apiBaseUrl: typeof parsed.apiBaseUrl === 'string' ? parsed.apiBaseUrl : undefined,
			savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
			account: parsed.account && typeof parsed.account === 'object' ? parsed.account : undefined
		}
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code
		if (code === 'ENOENT') {
			return null
		}
		return null
	}
}

export async function loadCredential(options: LoadCredentialOptions = {}): Promise<ResolvedCredential | null> {
	const env = options.env ?? process.env
	const envToken = env.GIMIMIND_API_TOKEN?.trim()
	if (envToken) {
		return {
			token: envToken,
			source: 'env'
		}
	}

	const filePath = getCredentialsFilePath(options.filePath, env)
	const stored = await readCredentialsFile({ env, filePath })
	if (!stored) {
		return null
	}

	return {
		token: stored.token,
		source: 'file',
		filePath,
		apiBaseUrl: stored.apiBaseUrl,
		savedAt: stored.savedAt,
		account: stored.account
	}
}

export async function saveCredentials(
	input: Omit<StoredCredentials, 'savedAt'> & { savedAt?: string },
	options: SaveCredentialOptions = {}
): Promise<string> {
	const targetPath = getCredentialsFilePath(options.filePath, options.env)
	const platform = options.platform ?? process.platform
	const dir = path.dirname(targetPath)
	await mkdir(dir, { recursive: true, mode: 0o700 })

	const payload: StoredCredentials = {
		token: input.token.trim(),
		apiBaseUrl: input.apiBaseUrl,
		savedAt: input.savedAt ?? new Date().toISOString(),
		...(input.account ? { account: input.account } : {})
	}

	const content = `${JSON.stringify(payload, null, 2)}\n`
	const temporary = path.join(dir, `.credentials-${randomUUID()}.tmp`)
	try {
		await writeFile(temporary, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
		if (platform !== 'win32') await chmod(temporary, 0o600)
		await rename(temporary, targetPath)
	} catch (error) {
		await unlink(temporary).catch(() => undefined)
		throw error
	}

	return targetPath
}

export async function deleteCredentials(options: LoadCredentialOptions = {}): Promise<boolean> {
	const targetPath = getCredentialsFilePath(options.filePath, options.env)
	try {
		await unlink(targetPath)
		return true
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code
		if (code === 'ENOENT') {
			return false
		}
		throw error
	}
}

export function maskToken(token: string): string {
	const trimmed = token.trim()
	if (trimmed.length <= 12) {
		return '***'
	}
	return `${trimmed.slice(0, 12)}...${trimmed.slice(-4)}`
}
