module.exports = {
	apps: [
		{
			name: 'gimimind-mcp-http',
			script: './dist/index.js',
			args: '--http',
			instances: 1,
			exec_mode: 'fork',
			autorestart: true,
			watch: false,
			max_memory_restart: '256M',
			kill_timeout: 10000,
			env: {
				NODE_ENV: 'production',
				GIMIMIND_MCP_HOST: '127.0.0.1',
				GIMIMIND_MCP_PORT: '3100',
				GIMIMIND_MCP_PATH: '/mcp,/mcp-server',
				// gmind-map-server 端口需按生产实际端口调整（项目 example.yml 默认为 6060）
				GIMIMIND_API_BASE_URL: 'http://127.0.0.1:6060/api/v1',
				GIMIMIND_OAUTH_RESOURCE_METADATA_URL: 'https://mind.zdxblog.cn/.well-known/oauth-protected-resource',
				GIMIMIND_MCP_CORS_ORIGIN: '*',
				GIMIMIND_MCP_MAX_BODY_BYTES: '2097152'
			}
		}
	]
}
