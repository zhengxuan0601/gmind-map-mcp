import { logger } from '../utils/logger.js'
import { randomUUID } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { zodToJsonSchema } from 'zod-to-json-schema'
import type { GimiMindApiClient } from '../client/apiClient.js'
import { NotAuthenticatedError } from '../client/errors.js'
import { toolInputs, validateIntent, type Tool } from './schemas.js'
import { descriptions, outputs } from './contracts.js'
import { errorResult, success } from './results.js'

export interface ToolRegistryDependencies {
	getClient: (signal?: AbortSignal) => Promise<GimiMindApiClient | null>
}

const writable = (tool: Tool) => /^(create|edit|manage|share|restore|compose|prepare|cancel|import|export)_/.test(tool)

// Own the SDK request boundary so validation failures also have structured text and a correlation ID.
export function registerTools(server: McpServer, deps: ToolRegistryDependencies): void {
	const tools = (Object.keys(toolInputs) as Tool[]).map(tool => ({
		name: 'gimimind_' + tool, description: descriptions[tool],
		inputSchema: { ...zodToJsonSchema(toolInputs[tool]), type: 'object' as const },
		outputSchema: { ...zodToJsonSchema(outputs[tool]), type: 'object' as const },
		annotations: { readOnlyHint: !writable(tool), destructiveHint: writable(tool) && !tool.startsWith('create_'), idempotentHint: !writable(tool) }
	}))
	server.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
	server.server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
		const tool = params.name.slice('gimimind_'.length) as Tool
		if (!params.name.startsWith('gimimind_') || !Object.hasOwn(toolInputs, tool)) return errorResult(new Error('未知工具'))
		const raw = params.arguments ?? {}
		const requestId = typeof raw.requestId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.requestId) ? raw.requestId : writable(tool) && (tool !== 'export_diagram' || ['pdf', 'xmind'].includes(String(raw.format))) ? randomUUID() : undefined
		try {
			const args = toolInputs[tool].parse(raw)
			validateIntent(tool, args)
			const client = await deps.getClient(signal)
			if (!client) throw new NotAuthenticatedError()
			const data = await client.invoke(tool, args, requestId)
			return success(tool, args, data)
		} catch (error) {
			logger.error('Tool ' + tool + ' failed', error)
			return errorResult(error, requestId, { tool, raw })
		}
	})
}
