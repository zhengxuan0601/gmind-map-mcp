import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { loadCredential } from '../auth/credentials.js'
import { GimiMindApiClient } from '../client/apiClient.js'
import { getApiBaseUrl, PACKAGE_NAME, PACKAGE_VERSION } from '../config.js'
import { registerPrompts } from '../prompts/registerPrompts.js'
import { registerResources } from '../resources/registerResources.js'
import { registerTools } from '../tools/registerTools.js'

export interface CreateGimiMindServerOptions {
	apiBaseUrl?: string
	credentialsPath?: string
	env?: NodeJS.ProcessEnv
	fetchImpl?: typeof fetch
	timeoutMs?: number
	token?: string
	allowLocalCredentials?: boolean
}

export function createGimiMindServer(options: CreateGimiMindServerOptions = {}): McpServer {
	const env = options.env ?? process.env
	const allowLocalCredentials = options.allowLocalCredentials ?? true

	const server = new McpServer(
		{
			name: PACKAGE_NAME,
			version: PACKAGE_VERSION
		},
		{
			capabilities: {
				tools: { listChanged: true },
				resources: { listChanged: true },
				prompts: { listChanged: true }
			}
		}
	)

	const getClient = async (): Promise<GimiMindApiClient | null> => {
		if (options.token?.trim()) {
			return new GimiMindApiClient({
				baseUrl: getApiBaseUrl(options.apiBaseUrl, env),
				token: options.token.trim(),
				timeoutMs: options.timeoutMs,
				fetchImpl: options.fetchImpl
			})
		}

		if (!allowLocalCredentials) {
			return null
		}

		const credential = await loadCredential({
			env,
			filePath: options.credentialsPath
		})
		if (!credential) {
			return null
		}

		const effectiveBaseUrl = options.apiBaseUrl
			?? env.GIMIMIND_API_BASE_URL
			?? credential.apiBaseUrl

		return new GimiMindApiClient({
			baseUrl: getApiBaseUrl(effectiveBaseUrl, env),
			token: credential.token,
			timeoutMs: options.timeoutMs,
			fetchImpl: options.fetchImpl
		})
	}

	registerTools(server, { getClient })
	registerResources(server, { getClient })
	registerPrompts(server)

	return server
}
