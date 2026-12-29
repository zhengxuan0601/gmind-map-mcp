function isDebugEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
	const flag = env.GIMIMIND_DEBUG?.trim().toLowerCase()
	return flag === '1' || flag === 'true' || flag === 'yes'
}

function formatLine(level: string, message: string, details?: unknown): string {
	const timestamp = new Date().toISOString()
	const suffix = details !== undefined ? ` ${safeSerialize(details)}` : ''
	return `[${timestamp}] [gimimind-mcp] [${level}] ${message}${suffix}\n`
}

function safeSerialize(value: unknown): string {
	if (value instanceof Error) {
		// Upstream messages may quote submitted diagram text, URLs or passwords.
		return JSON.stringify({ name: value.name, status: 'status' in value && typeof value.status === 'number' ? value.status : undefined })
	}
	try {
		return JSON.stringify(value)
	} catch {
		return String(value)
	}
}

export const logger = {
	info(message: string, details?: unknown): void {
		process.stderr.write(formatLine('INFO', message, details))
	},
	warn(message: string, details?: unknown): void {
		process.stderr.write(formatLine('WARN', message, details))
	},
	error(message: string, details?: unknown): void {
		process.stderr.write(formatLine('ERROR', message, details))
	},
	debug(message: string, details?: unknown): void {
		if (!isDebugEnabled()) {
			return
		}
		process.stderr.write(formatLine('DEBUG', message, details))
	}
}
