import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { CANVAS_SPEC } from '../src/catalog/canvasSpec.js'
import { toolInputs, validateIntent } from '../src/tools/schemas.js'
import { createGimiMindServer } from '../src/server/createServer.js'

const c1 = JSON.parse(readFileSync(new URL('./fixtures/c1.json', import.meta.url), 'utf8'))

function jsonResponse(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	})
}

async function connectServer(options: Parameters<typeof createGimiMindServer>[0]) {
	const server = createGimiMindServer(options)
	const client = new Client({ name: 'c1-test', version: '1.0.0' })
	const [c, s] = InMemoryTransport.createLinkedPair()
	await server.connect(s)
	await client.connect(c)
	return {
		client,
		close: async () => {
			await client.close()
			await server.close()
		}
	}
}

describe('C1 MCP contracts, schema slimness and feature gating', () => {
	it('matches shared c1.json fixture with local canvasSpec.json sha256', () => {
		expect(c1.specSha256).toBe(CANVAS_SPEC.sha256)
	})

	it('TC-REG-05: keeps tools/list JSON Schema free of large Canvas Spec enums and compact', async () => {
		const { client, close } = await connectServer({ allowLocalCredentials: false, env: {} })
		try {
			const { tools } = await client.listTools()
			const serialized = JSON.stringify(tools)
			// Must NOT inline 72 markers, 40 mindmap shapes, 55 structures, 204 themes, or 478 stickers
			expect(serialized).not.toContain('xmind-week-mon')
			expect(serialized).not.toContain('icon-number12')
			expect(serialized).not.toContain('treeTable-cuboidLeft')
			expect(serialized).not.toContain('nordic-5')
			expect(serialized).not.toContain('obsidian-4')
			expect(serialized).not.toContain('sticker:')
			expect(serialized).not.toContain('arrow-end-herringbone')
			expect(serialized).not.toContain('singleBookQuote')
			expect(tools.some(t => t.name === 'gimimind_manage_sheet')).toBe(true)
			expect(Buffer.byteLength(serialized, 'utf8')).toBeLessThan(120 * 1024)
		} finally {
			await close()
		}
	})

	it('validates C1B/C1C/C1D/C1E/C1F tool inputs and rejects invalid combinations locally', () => {
		expect(toolInputs.edit_mindmap.safeParse({
			mindId: 'm1',
			mapId: 's1',
			expectedRevision: 'r1',
			operations: [
				{
					type: 'update',
					id: 'n1',
					properties: {
						customStyle: c1.fullStyle,
						marks: c1.markersSample,
						...c1.numbering,
						childrenLayout: c1.childrenLayout,
						latex: c1.latexValid,
						...c1.tagWithLayout,
						...c1.taskWithNote
					}
				},
				{ type: 'delete', id: 'n2', mode: 'onlySelf' },
				{ type: 'duplicate', id: 'n1', newRootId: 'dup_1', deep: true },
				{ type: 'resetStyle', id: 'n1' },
				{ type: 'copyStyle', sourceId: 'n1', targetIds: ['n3'] },
				c1.canvasConfigOp
			]
		}).success).toBe(true)

		// marks & marksPatch mutual exclusion
		expect(() => validateIntent('edit_mindmap', {
			mindId: 'm1',
			operations: [{ type: 'update', id: 'n1', properties: { marks: c1.markersSample, marksPatch: c1.marksPatchRemove } }]
		})).toThrow()

		// flowchartMode forbidden in canvasConfig.gloabConfig
		expect(toolInputs.edit_mindmap.safeParse({
			mindId: 'm1',
			operations: [{ type: 'canvasConfig', id: 'cfg', gloabConfig: { flowchartMode: true } }]
		}).success).toBe(false)

		// watermark > 20 chars rejected
		expect(toolInputs.edit_mindmap.safeParse({
			mindId: 'm1',
			operations: [{ type: 'canvasConfig', id: 'cfg', gloabConfig: { watermark: { show: true, text: 'a'.repeat(21) } } }]
		}).success).toBe(false)

		// manage_sheet actions
		expect(toolInputs.manage_sheet.safeParse(c1.manageSheetCreate).success).toBe(true)
		expect(toolInputs.manage_sheet.safeParse(c1.manageSheetDeletePreview).success).toBe(true)
		expect(() => validateIntent('manage_sheet', { mindId: 'mixed', action: 'create', kind: 'flowchart', name: 'FC', structure: 'treeTable-top' })).toThrow()
		expect(() => validateIntent('manage_sheet', { mindId: 'mixed', action: 'delete', mapId: 's2', expectedMetadataRevision: 'm1', dryRun: false })).toThrow()
		expect(() => validateIntent('manage_sheet', { mindId: 'mixed', action: 'reorder', mapIds: ['a', 'a'], expectedMetadataRevision: 'm1' })).toThrow()

		// get_diagram include projection
		expect(toolInputs.get_diagram.safeParse(c1.getDiagramIncludeRequest).success).toBe(true)
	})

	it('TC-REG-02: fails closed with FEATURE_UNAVAILABLE when server capabilities disable C1 flags', async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
			if (String(input).endsWith('/capabilities')) {
				return jsonResponse({
					code: 0,
					data: {
						contractVersion: 2,
						features: { '02B': true, '02C': true, edit: true, workspaceRead: true, canvasSpec: false, canvasC1Node: false, canvasC1Canvas: false, canvasC1Sheet: false },
						scopes: ['mind:read', 'mind:write'],
						limits: {},
						formatsByKind: {}
					}
				})
			}
			throw new Error('Should not hit write endpoint when feature disabled: ' + String(input))
		})
		const { client, close } = await connectServer({ token: 'gm_pat_test', fetchImpl })
		try {
			const calls: Array<[string, Record<string, unknown>]> = [
				['manage_sheet', c1.manageSheetCreate],
				['get_diagram', c1.getDiagramIncludeRequest],
				['create_mindmap', { tree: { text: 'R' }, structure: 'treeTable-top' }],
				['create_mindmap', { tree: { text: 'R' }, theme: 'nordic-0' }],
				['create_mindmap', { tree: { text: 'R', marks: [{ type: 'youxianji', icon: 'icon-number1' }] } }],
				['create_flowchart', { nodes: [{ id: 'a', text: 'A' }], edges: [], theme: 'nordic-0' }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [c1.canvasConfigOp] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'structure', id: 's1', skeleton: 'matrix-row' }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'theme', id: 't1', theme: 'nordic-0' }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'update', id: 'n1', properties: { latex: c1.latexValid } }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'update', id: 'n1', properties: { customStyle: { backgroundColor: '#3366ff80' } } }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'update', id: 'n1', properties: { customStyle: { shape: 'cloud' } } }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'update', id: 'n1', properties: { marks: [c1.markersSample[0]] } }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'update', id: 'n1', properties: { topiclink: { mapId: 'other_sheet', topicId: 't2' } } }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'delete', id: 'n1', mode: 'onlySelf' }] }],
				['edit_mindmap', { mindId: 'm1', mapId: 's1', operations: [{ type: 'delete', id: 'n1', mode: 'subtree' }] }]
			]
			for (const [tool, args] of calls) {
				const res = await client.callTool({ name: 'gimimind_' + tool, arguments: args })
				expect(res.isError).toBe(true)
				const err = JSON.parse((res.content as Array<{ text: string }>)[0].text)
				expect(err.errorCode).toBe('FEATURE_UNAVAILABLE')
			}
		} finally {
			await close()
		}
	})

	it('routes manage_sheet, serializes get_diagram include, and surfaces INVALID_ENUM suggestions', async () => {
		const calls: Array<{ url: string; method?: string; body?: unknown }> = []
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input)
			calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
			if (url.endsWith('/capabilities')) {
				return jsonResponse({
					code: 0,
					data: {
						contractVersion: 2,
						features: { '02B': true, '02C': true, edit: true, workspaceRead: true, canvasSpec: true, canvasC1Node: true, canvasC1Canvas: true, canvasC1Sheet: true },
						scopes: ['mind:read', 'mind:write'],
						limits: {},
						formatsByKind: {}
					}
				})
			}
			if (url.includes('/open/v2/minds/mixed/sheets')) {
				const body = JSON.parse(String(init?.body))
				return jsonResponse({
					code: 0,
					data: { mindId: 'mixed', mapId: 'sheet_new', name: body.name, kind: body.kind, index: 1, revision: 'rev_1', metadataRevision: 'meta_2', requestId: body.requestId, changed: true }
				})
			}
			if (url.includes('/open/minds/mixed/outline')) {
				return jsonResponse({
					code: 0,
					data: {
						kind: 'mindmap', mindId: 'mixed', mapId: 'first', revision: 'rev_1', totalNodeCount: 1, returnedNodeCount: 1, hasMore: false, nextCursor: null,
						nodes: [{ id: 'root', parentId: null, index: 0, childCount: 0, text: 'Root', customStyle: c1.fullStyle }],
						canvasConfig: { structure: 'mindMap-defaultSkeleton', direction: null, theme: 'rainbow-0', gloabConfig: {} }
					}
				})
			}
			return jsonResponse({
				code: 400,
				errorCode: 'INVALID_ENUM',
				message: '不支持的导图节点形状',
				fieldPath: 'operations.0.properties.customStyle.shape',
				operationIndex: 0,
				suggestions: ['cloud', 'circle']
			}, 400)
		})
		const { client, close } = await connectServer({ token: 'gm_pat_test', fetchImpl })
		try {
			const created = await client.callTool({ name: 'gimimind_manage_sheet', arguments: c1.manageSheetCreate })
			expect(created.isError).toBeFalsy()
			expect(created.structuredContent).toMatchObject({ mindId: 'mixed', mapId: 'sheet_new', kind: 'mindmap' })

			const diagram = await client.callTool({ name: 'gimimind_get_diagram', arguments: c1.getDiagramIncludeRequest })
			expect(diagram.isError).toBeFalsy()
			expect((diagram.structuredContent as Record<string, any>).canvasConfig.structure).toBe('mindMap-defaultSkeleton')
			const outlineCall = calls.find(c => c.url.includes('/outline'))
			expect(outlineCall?.url).toContain('include=')

			const invalid = await client.callTool({
				name: 'gimimind_edit_mindmap',
				arguments: { mindId: 'mixed', mapId: 'first', operations: [{ type: 'update', id: 'n1', properties: { customStyle: { shape: 'cloudx' } } }] }
			})
			expect(invalid.isError).toBe(true)
			const parsed = JSON.parse((invalid.content as Array<{ text: string }>)[0].text)
			expect(parsed).toMatchObject({ errorCode: 'INVALID_ENUM', suggestions: ['cloud', 'circle'], operationIndex: 0 })
			expect(parsed.message).toContain('cloud')
		} finally {
			await close()
		}
	})
})
