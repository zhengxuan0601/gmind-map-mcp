const fs = require('fs')
const path = require('path')

const preferredNode = process.env.GIMIMIND_NODE_BIN || '/opt/node-v22/bin/node'

module.exports = {
	apps: [
		{
			name: 'gimimind-mcp-http',
			cwd: path.resolve(__dirname, '..'),
			script: './dist/index.js',
			args: '--http',
			...(fs.existsSync(preferredNode) ? { interpreter: preferredNode } : {}),
			instances: 1,
			exec_mode: 'fork',
			autorestart: true,
			watch: false,
			max_memory_restart: '256M',
			kill_timeout: 10000,
			env: {
				NODE_ENV: 'production',
				GIMIMIND_MCP_HOST: process.env.GIMIMIND_MCP_HOST || '127.0.0.1',
				GIMIMIND_MCP_PORT: process.env.GIMIMIND_MCP_PORT || '3100',
				GIMIMIND_MCP_PATH: process.env.GIMIMIND_MCP_PATH || '/mcp,/mcp-server',
				// 默认指向生产后端端口 6061，可通过环境变量 GIMIMIND_API_BASE_URL 覆盖
				GIMIMIND_API_BASE_URL: process.env.GIMIMIND_API_BASE_URL || 'http://127.0.0.1:6061/api/v1',
				GIMIMIND_OAUTH_RESOURCE_METADATA_URL:
					process.env.GIMIMIND_OAUTH_RESOURCE_METADATA_URL
					|| 'https://mind.zdxblog.cn/.well-known/oauth-protected-resource',
				GIMIMIND_MCP_CORS_ORIGIN: process.env.GIMIMIND_MCP_CORS_ORIGIN || '*',
				GIMIMIND_MCP_MAX_BODY_BYTES: process.env.GIMIMIND_MCP_MAX_BODY_BYTES || '2097152'
			}
		}
	]
}
