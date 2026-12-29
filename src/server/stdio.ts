import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { logger } from '../utils/logger.js'
import { createGimiMindServer, type CreateGimiMindServerOptions } from './createServer.js'

export async function startStdioServer(options: CreateGimiMindServerOptions = {}): Promise<void> {
	const server = createGimiMindServer(options)
	const transport = new StdioServerTransport()

	const shutdown = async (signal: string) => {
		logger.debug(`Received ${signal}, closing GimiMind MCP Stdio server`)
		try {
			await server.close()
		} catch (error) {
			logger.error('Error while closing MCP server', error)
		}
		process.exit(0)
	}

	process.once('SIGINT', () => {
		void shutdown('SIGINT')
	})
	process.once('SIGTERM', () => {
		void shutdown('SIGTERM')
	})

	await server.connect(transport)
	logger.debug('GimiMind MCP Server started on stdio transport')
}
