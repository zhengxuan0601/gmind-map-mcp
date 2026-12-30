import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

declare const __GIMIMIND_PACKAGE_NAME__: string | undefined
declare const __GIMIMIND_PACKAGE_VERSION__: string | undefined

interface PackageMetadata {
	name: string
	version: string
}

function readPackageMetadataFallback(): PackageMetadata {
	const fallback: PackageMetadata = {
		name: '@gimimind/mcp-server',
		version: '0.0.0'
	}

	try {
		let dir = path.dirname(fileURLToPath(import.meta.url))
		for (let depth = 0; depth < 5; depth++) {
			const candidate = path.join(dir, 'package.json')
			if (existsSync(candidate)) {
				const parsed = JSON.parse(readFileSync(candidate, 'utf8')) as Partial<PackageMetadata>
				if (typeof parsed.name === 'string' && typeof parsed.version === 'string') {
					return { name: parsed.name, version: parsed.version }
				}
			}
			const parent = path.dirname(dir)
			if (parent === dir) {
				break
			}
			dir = parent
		}
	} catch {
		// Fall back to static defaults when running in restricted environments
	}

	return fallback
}

const resolvedPackageMetadata =
	typeof __GIMIMIND_PACKAGE_NAME__ === 'string' && typeof __GIMIMIND_PACKAGE_VERSION__ === 'string'
		? { name: __GIMIMIND_PACKAGE_NAME__, version: __GIMIMIND_PACKAGE_VERSION__ }
		: readPackageMetadataFallback()

export const PACKAGE_NAME = resolvedPackageMetadata.name
export const PACKAGE_VERSION = resolvedPackageMetadata.version
export const OPEN_CONTRACT_VERSION = 2 as const
export const DEFAULT_API_BASE_URL = 'https://mind.zdxblog.cn/api/v1'
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
export const EXPORT_PNG_TIMEOUT_MS = 60_000
export const AUTH_POLL_INTERVAL_MS = 1_500

export function normalizeBaseUrl(url: string): string {
	return url.trim().replace(/\/+$/, '')
}

export function getApiBaseUrl(override?: string, env: NodeJS.ProcessEnv = process.env): string {
	const raw = override?.trim() || env.GIMIMIND_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL
	return normalizeBaseUrl(raw)
}

export function getCredentialsFilePath(override?: string, env: NodeJS.ProcessEnv = process.env): string {
	if (override?.trim()) {
		return override.trim()
	}
	if (env.GIMIMIND_CREDENTIALS_PATH?.trim()) {
		return env.GIMIMIND_CREDENTIALS_PATH.trim()
	}
	return path.join(os.homedir(), '.gimimind', 'credentials.json')
}
