import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
	credentialBaseUrl,
	deleteCredentials,
	loadCredential,
	maskToken,
	saveCredentials
} from '../src/auth/credentials.js'
import { computePkceChallenge, generatePkcePair } from '../src/auth/pkce.js'

const tempDirs: string[] = []

async function createTempCredentialsPath(): Promise<string> {
	const dir = await mkdtemp(path.join(os.tmpdir(), 'gimimind-cred-test-'))
	tempDirs.push(dir)
	return path.join(dir, '.gimimind', 'credentials.json')
}

afterEach(async () => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!
		await rm(dir, { recursive: true, force: true })
	}
})

describe('PKCE & Credentials (AUTH-10)', () => {
	it('replaces a complete credential and removes temporary files if replacement fails', async () => {
		const filePath = await createTempCredentialsPath()
		await saveCredentials({ token: 'first' }, { filePath })
		await saveCredentials({ token: 'second' }, { filePath })
		const blocked = path.join(path.dirname(filePath), 'blocked')
		await mkdir(blocked)
		await expect(saveCredentials({ token: 'unwritten' }, { filePath: blocked })).rejects.toThrow()
		expect((await loadCredential({ filePath, env: {} }))?.token).toBe('second')
		expect((await readdir(path.dirname(filePath))).sort()).toEqual(['blocked', 'credentials.json'])
	})

	it('normalizes issuer URLs and prevents retargeting legacy files', () => {
		const legacy = { source: 'file' as const, token: 'example' }
		expect(() => credentialBaseUrl(legacy, 'https://other.invalid/api/v1', {})).toThrow('签发地址')
		const custom = { ...legacy, apiBaseUrl: 'https://self.invalid/api/v1/' }
		expect(credentialBaseUrl(custom, 'https://self.invalid:443/api/v1', {})).toBe('https://self.invalid/api/v1')
		expect(credentialBaseUrl(custom, undefined, {})).toBe('https://self.invalid/api/v1')
	})

	it('generates 43-char base64url verifier and 64-char sha256 hex challenge', () => {
		const { verifier, challenge } = generatePkcePair()
		expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
		expect(challenge).toMatch(/^[a-f0-9]{64}$/)
		expect(computePkceChallenge(verifier)).toBe(challenge)
	})

	it('prioritizes GIMIMIND_API_TOKEN env var over local credentials file (AUTH-10)', async () => {
		const filePath = await createTempCredentialsPath()
		await saveCredentials(
			{
				token: 'gm_pat_file1234_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
				apiBaseUrl: 'http://localhost:3000/api/v1'
			},
			{ filePath }
		)

		const fromEnv = await loadCredential({
			filePath,
			env: { GIMIMIND_API_TOKEN: 'gm_pat_env56789_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }
		})
		expect(fromEnv).toEqual({
			token: 'gm_pat_env56789_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
			source: 'env'
		})

		const fromFile = await loadCredential({
			filePath,
			env: { GIMIMIND_API_TOKEN: '   ' }
		})
		expect(fromFile?.source).toBe('file')
		expect(fromFile?.token).toBe('gm_pat_file1234_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
		expect(fromFile?.filePath).toBe(filePath)
		expect(fromFile?.apiBaseUrl).toBe('http://localhost:3000/api/v1')
	})

	it('saves UTF-8 LF credentials JSON and handles non-Windows chmod + deletion', async () => {
		const filePath = await createTempCredentialsPath()
		const savedPath = await saveCredentials(
			{
				token: 'gm_pat_save1234_cccccccccccccccccccccccccccccccc',
				account: { userId: 'u_1', nickname: '测试用户', scopes: ['mind:read', 'mind:write'] }
			},
			{ filePath, platform: 'linux' }
		)

		expect(savedPath).toBe(filePath)
		const raw = await readFile(filePath, 'utf8')
		expect(raw.includes('\r\n')).toBe(false)
		expect(raw).toContain('测试用户')

		if (process.platform !== 'win32') {
			const fileStat = await stat(filePath)
			expect(fileStat.mode & 0o777).toBe(0o600)
		}

		expect(await deleteCredentials({ filePath })).toBe(true)
		expect(await deleteCredentials({ filePath })).toBe(false)
		expect(await loadCredential({ filePath, env: {} })).toBeNull()
	})

	it('returns null gracefully when credentials file is corrupted or missing token', async () => {
		const filePath = await createTempCredentialsPath()
		await saveCredentials({ token: 'gm_pat_temp1234_dddddddddddddddddddddddddddddddd' }, { filePath })
		await writeFile(filePath, '{ invalid json', 'utf8')
		expect(await loadCredential({ filePath, env: {} })).toBeNull()

		await writeFile(filePath, JSON.stringify({ token: '' }), 'utf8')
		expect(await loadCredential({ filePath, env: {} })).toBeNull()
	})

	it('masks token safely for display', () => {
		expect(maskToken('gm_pat_a7k9m2x4_1234567890abcdef1234567890abcdef')).toBe('gm_pat_a7k9m...cdef')
		expect(maskToken('short')).toBe('***')
	})
})
