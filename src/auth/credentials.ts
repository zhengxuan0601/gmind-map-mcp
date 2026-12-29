import { chmod, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getCredentialsFilePath } from '../config.js'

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
	await writeFile(targetPath, content, { encoding: 'utf8', mode: 0o600 })

	if (platform !== 'win32') {
		await chmod(targetPath, 0o600)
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
