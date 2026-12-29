import { readFileSync } from 'node:fs'
import { defineConfig } from 'tsup'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
	name: string
	version: string
}

export default defineConfig({
	entry: ['src/index.ts', 'src/server/http.ts'],
	format: ['esm'],
	target: 'node20',
	outDir: 'dist',
	clean: true,
	dts: true,
	sourcemap: true,
	splitting: false,
	shims: false,
	define: {
		__GIMIMIND_PACKAGE_NAME__: JSON.stringify(pkg.name),
		__GIMIMIND_PACKAGE_VERSION__: JSON.stringify(pkg.version)
	}
})
