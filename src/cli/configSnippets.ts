import { DEFAULT_API_BASE_URL, PACKAGE_NAME } from '../config.js'

export interface ClientConfigSnippets {
	cursor: string
	claudeDesktop: string
	codex: string
	antigravity: string
}

export function buildClientConfigSnippets(apiBaseUrl?: string): ClientConfigSnippets {
	const customBaseUrl = apiBaseUrl && apiBaseUrl !== DEFAULT_API_BASE_URL ? apiBaseUrl : undefined
	const envSection = customBaseUrl ? { GIMIMIND_API_BASE_URL: customBaseUrl } : undefined

	const mcpServerEntry = {
		command: 'npx',
		args: ['-y', PACKAGE_NAME],
		...(envSection ? { env: envSection } : {})
	}

	const jsonConfig = JSON.stringify(
		{
			mcpServers: {
				gimimind: mcpServerEntry
			}
		},
		null,
		2
	)

	const codexLines = [
		'[mcp_servers.gimimind]',
		'command = "npx"',
		`args = ["-y", "${PACKAGE_NAME}"]`
	]
	if (customBaseUrl) {
		codexLines.push('', '[mcp_servers.gimimind.env]', `GIMIMIND_API_BASE_URL = "${customBaseUrl}"`)
	}

	return {
		cursor: jsonConfig,
		claudeDesktop: jsonConfig,
		codex: codexLines.join('\n'),
		antigravity: jsonConfig
	}
}

export function formatClientConfigGuide(apiBaseUrl?: string): string {
	const snippets = buildClientConfigSnippets(apiBaseUrl)
	return [
		'=== AI 客户端 MCP 配置片段 ===',
		'',
		'[Cursor] (~/.cursor/mcp.json 或项目 .cursor/mcp.json)',
		snippets.cursor,
		'',
		'[Claude Desktop] (claude_desktop_config.json)',
		snippets.claudeDesktop,
		'',
		'[Codex] (~/.codex/config.toml)',
		snippets.codex,
		'',
		'[Antigravity] (mcp_config.json)',
		snippets.antigravity,
		'',
		'提示：已自动保存本地凭证，上述配置无需明文写入 Token；如需在 CI/无头环境覆盖，可设置环境变量 GIMIMIND_API_TOKEN。'
	].join('\n')
}
