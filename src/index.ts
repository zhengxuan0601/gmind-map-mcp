#!/usr/bin/env node
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runLogin } from './cli/login.js'
import { runLogout } from './cli/logout.js'
import { runWhoami } from './cli/whoami.js'
import { PACKAGE_NAME, PACKAGE_VERSION } from './config.js'
import { startStdioServer } from './server/stdio.js'
import { logger } from './utils/logger.js'

function printHelp(): void {
	const help = [
		`${PACKAGE_NAME} v${PACKAGE_VERSION}`,
		'',
		'用法：',
		'  npx -y @gimimind/mcp-server              启动 Stdio MCP Server（供 AI 客户端调用）',
		'  npx -y @gimimind/mcp-server login        通过浏览器 PKCE 一键授权登录并保存本地凭证',
		'  npx -y @gimimind/mcp-server whoami       查看当前登录账号、凭证来源、Scopes 与过期时间',
		'  npx -y @gimimind/mcp-server logout       远程注销当前 PAT 并清除本地凭证',
		'  npx -y @gimimind/mcp-server --http       启动远程 Streamable HTTP MCP Server',
		'',
		'环境变量：',
		'  GIMIMIND_API_TOKEN      个人访问令牌（优先级高于 ~/.gimimind/credentials.json）',
		'  GIMIMIND_API_BASE_URL   自定义 Open API 地址（默认 https://mind.zdxblog.cn/api/v1）',
		'  GIMIMIND_DEBUG          设为 1 时向 stderr 输出调试日志'
	].join('\n')
	process.stdout.write(`${help}\n`)
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<number> {
	const command = argv[0]

	if (!command) {
		await startStdioServer()
		return 0
	}

	if (command === '--help' || command === '-h' || command === 'help') {
		printHelp()
		return 0
	}

	if (command === '--version' || command === '-v') {
		process.stdout.write(`${PACKAGE_VERSION}\n`)
		return 0
	}

	if (command === 'login') {
		const nameFlagIndex = argv.findIndex(arg => arg === '--name' || arg === '-n')
		const clientName = nameFlagIndex >= 0 ? argv[nameFlagIndex + 1] : undefined
		const result = await runLogin({ clientName })
		return result.success ? 0 : 1
	}

	if (command === 'whoami') {
		const result = await runWhoami()
		return result.authenticated ? 0 : 1
	}

	if (command === 'logout') {
		const result = await runLogout()
		return result.success ? 0 : 1
	}

	if (command === '--http' || command === 'http') {
		const { startHttpServer } = await import('./server/http.js')
		await startHttpServer({ registerSignalHandlers: true })
		return 0
	}

	process.stderr.write(`未知子命令：${command}\n运行 \`npx -y ${PACKAGE_NAME} --help\` 查看可用命令。\n`)
	return 1
}

function matchesCurrentModule(candidate?: string): boolean {
	if (!candidate) {
		return false
	}
	try {
		const currentPath = realpathSync(fileURLToPath(import.meta.url))
		const invokedPath = realpathSync(candidate)
		return currentPath === invokedPath
	} catch {
		return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(candidate)
	}
}

export function isExecutedDirectly(
	argv: string[] = process.argv,
	env: NodeJS.ProcessEnv = process.env
): boolean {
	return matchesCurrentModule(argv[1]) || matchesCurrentModule(env.pm_exec_path)
}

if (isExecutedDirectly()) {
	runCli()
		.then(exitCode => {
			if (exitCode !== 0) {
				process.exitCode = exitCode
			}
		})
		.catch(error => {
			logger.error('Fatal error', error)
			process.exitCode = 1
		})
}
