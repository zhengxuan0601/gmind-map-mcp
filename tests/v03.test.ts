import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { toolInputs, validateIntent } from '../src/tools/schemas.js'
import { outputs } from '../src/tools/contracts.js'
import { errorResult } from '../src/tools/results.js'
import { GimiMindApiError } from '../src/client/errors.js'

const fixture = JSON.parse(readFileSync('tests/fixtures/v03.json', 'utf8'))
describe('V0.3 boundary', () => {
	it('accepts exact multiword tags and rejects repeated sheets and ignored history arguments', () => {
		expect(toolInputs.search_nodes.safeParse({ tags: ['退款 API'] }).success).toBe(true)
		expect(() => validateIntent('import_diagram', { dryRun: true, format: 'xmind', sheetIds: ['a','a'] })).toThrow()
		expect(() => validateIntent('restore_history', { mode: 'undoChange', changeId: 'c', mapId: 'other', dryRun: true, name: 'ignored' })).toThrow()
	})
	it('validates request, result and error envelopes separately', () => {
		expect(toolInputs.query_tasks.parse(fixture.request)).toEqual(fixture.request)
		expect(toolInputs.query_tasks.safeParse(fixture.invalidRequest).success).toBe(false)
		expect(outputs.query_tasks.safeParse(fixture.response).success).toBe(true)
		expect(outputs.query_tasks.safeParse(fixture.invalidResponse).success).toBe(false)
		const error = errorResult(new GimiMindApiError({ status: 400, message: 'conflict', errorCode: fixture.error.errorCode }), 'task')
		expect(error.isError).toBe(true)
		expect(JSON.parse((error.content[0] as { text:string }).text).errorCode).toBe(fixture.error.errorCode)
		expect(outputs.query_tasks.safeParse(fixture.invalidError).success).toBe(false)
	})
	it('rejects arbitrary files and implicit writes', () => {
		expect(toolInputs.prepare_file.safeParse({ format: 'pdf', size: 1, purpose: 'import', path: 'a.pdf' }).success).toBe(false)
		expect(() => validateIntent('query_tasks', { ...fixture.request, timeZone: undefined })).toThrow()
		expect(() => validateIntent('compose_mindmaps', { dryRun: false })).toThrow()
		expect(() => validateIntent('export_diagram', { format: 'xmind' })).toThrow()
	})
	it('accepts nine task priorities and rejects history injection', () => {
		for (const task of fixture.tasks) expect(toolInputs.create_mindmap.safeParse({ tree: { text: 'A', children: [{ ...task, text: 'B' }] } }).success).toBe(true)
		expect(toolInputs.create_mindmap.safeParse({ tree: { text: 'A', taskHistory: [] } }).success).toBe(false)
	})
})
