import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { CANVAS_SPEC } from '../src/catalog/canvasSpec.js'
import { GimiMindApiClient } from '../src/client/apiClient.js'
import { createGimiMindServer } from '../src/server/createServer.js'
import { toolInputs, validateIntent } from '../src/tools/schemas.js'
import { errorResult } from '../src/tools/results.js'

const c2 = JSON.parse(readFileSync(new URL('./fixtures/c2.json', import.meta.url), 'utf8'))

describe('C2 MCP Schemas, Paginated Asset Resources & Feature Gating', () => {
	it('verifies c2.json fixture matches local canvasSpec.json sha256 and covers assets + relation arrows', () => {
		expect(c2.specSha256).toBe(CANVAS_SPEC.sha256)
		expect(CANVAS_SPEC.assets.stickers.items).toHaveLength(478)
		expect(CANVAS_SPEC.assets.illustrations.items).toHaveLength(40)
		expect(CANVAS_SPEC.styles.relationPointShapes).toHaveLength(9)
	})

	it('validates all C2 tool input schemas and maps external image URL rejection to INVALID_ASSET', () => {
		const validEdit = {
			mindId: 'm1',
			mapId: 'map1',
			expectedRevision: 'rev1',
			operations: [
				{ type: 'update', id: 'n1', properties: { textRuns: c2.textRunsSample } },
				{ type: 'update', id: 'n1', properties: { commentMarkdown: c2.commentMarkdownValid } },
				{ type: 'update', id: 'n1', properties: { image: c2.stickerAsset } },
				{ type: 'delete', id: 'n2', rangePolicy: 'adjust' },
				{ type: 'updateAnnotation', id: 'n1', text: '标注', style: c2.annotationStyle },
				{ type: 'upsertSummary', startTopicId: 'n1', endTopicId: 'n2', text: '概要', style: c2.summaryStyle },
				{ type: 'upsertOutBorder', startTopicId: 'n1', endTopicId: 'n2', text: '外框', style: c2.outBorderStyle },
				{ type: 'upsertRelation', sourceId: 'n1', targetId: 'n2', text: '关系', style: c2.relationStyle1 },
				{ type: 'reverseRelation', relationId: 'r1' },
				{ type: 'deleteRelation', relationId: 'r1' },
				{ type: 'deleteSummary', summaryId: 's1' },
				{ type: 'deleteOutBorder', outBorderId: 'ob1' }
			]
		}
		expect(() => {
			const parsed = toolInputs.edit_mindmap.parse(validEdit)
			validateIntent('edit_mindmap', parsed)
		}).not.toThrow()

		// comment + commentMarkdown mutual exclusion
		expect(() => {
			const parsed = toolInputs.edit_mindmap.parse({
				mindId: 'm1',
				operations: [{ type: 'update', id: 'n1', properties: { comment: 'a', commentMarkdown: '**b**' } }]
			})
			validateIntent('edit_mindmap', parsed)
		}).toThrow()

		// prepare_file purpose=image accepts image formats and rejects pdf
		expect(() => {
			const parsed = toolInputs.prepare_file.parse({ purpose: 'image', format: 'png', size: 1024 })
			validateIntent('prepare_file', parsed)
		}).not.toThrow()
		expect(() => {
			const parsed = toolInputs.prepare_file.parse({ purpose: 'image', format: 'pdf', size: 1024 })
			validateIntent('prepare_file', parsed)
		}).toThrow()

		// External image URL (object or raw string) and invalid image prepare_file params produce INVALID_ASSET in errorResult
		const parsedRes = toolInputs.edit_mindmap.safeParse({
			mindId: 'm1',
			operations: [{ type: 'update', id: 'n1', properties: { image: { source: 'url', url: 'https://evil.test/x.png' } } }]
		})
		expect(parsedRes.success).toBe(false)
		if (!parsedRes.success) {
			const res = errorResult(parsedRes.error)
			expect(JSON.parse((res.content[0] as { text: string }).text).errorCode).toBe('INVALID_ASSET')
		}

		const stringImageRes = toolInputs.edit_mindmap.safeParse({
			mindId: 'm1',
			operations: [{ type: 'update', id: 'n1', properties: { image: 'https://evil.test/x.png' } }]
		})
		expect(stringImageRes.success).toBe(false)
		if (!stringImageRes.success) {
			const res = errorResult(stringImageRes.error)
			expect(JSON.parse((res.content[0] as { text: string }).text).errorCode).toBe('INVALID_ASSET')
		}

		const oversizedPrepare = { purpose: 'image', format: 'png', size: 20 * 1024 * 1024 }
		const oversizedRes = toolInputs.prepare_file.safeParse(oversizedPrepare)
		expect(oversizedRes.success).toBe(false)
		if (!oversizedRes.success) {
			const res = errorResult(oversizedRes.error, undefined, { tool: 'prepare_file', raw: oversizedPrepare })
			expect(JSON.parse((res.content[0] as { text: string }).text).errorCode).toBe('INVALID_ASSET')
		}

		const badFormatPrepare = { purpose: 'image', format: 'svg', size: 1024 }
		const badFormatRes = toolInputs.prepare_file.safeParse(badFormatPrepare)
		expect(badFormatRes.success).toBe(false)
		if (!badFormatRes.success) {
			const res = errorResult(badFormatRes.error, undefined, { tool: 'prepare_file', raw: badFormatPrepare })
			expect(JSON.parse((res.content[0] as { text: string }).text).errorCode).toBe('INVALID_ASSET')
		}

		try {
			const pdfImg = toolInputs.prepare_file.parse({ purpose: 'image', format: 'pdf', size: 1024 })
			validateIntent('prepare_file', pdfImg)
			throw new Error('Expected error')
		} catch (err) {
			const res = errorResult(err, undefined, { tool: 'prepare_file', raw: { purpose: 'image', format: 'pdf', size: 1024 } })
			expect(JSON.parse((res.content[0] as { text: string }).text).errorCode).toBe('INVALID_ASSET')
		}
	})

	it('serves gimimind://catalog/assets and paginated template gimimind://catalog/assets/{kind}/{category} with canvasC2Media gating', async () => {
		const offline = createGimiMindServer({ allowLocalCredentials: false, env: {} })
		const offlineClient = new Client({ name: 'c2-offline', version: '1.0.0' })
		const [c1, s1] = InMemoryTransport.createLinkedPair()
		await offline.connect(s1)
		await offlineClient.connect(c1)
		try {
			const summaryRes = await offlineClient.readResource({ uri: 'gimimind://catalog/assets' })
			const summary = JSON.parse((summaryRes.contents[0] as { text: string }).text)
			expect(summary.source).toBe('fallback')
			expect(summary.stickers.total).toBe(478)
			expect(summary.illustrations.total).toBe(40)

			const catRes = await offlineClient.readResource({ uri: 'gimimind://catalog/assets/sticker/business?page=1&pageSize=10' })
			const cat = JSON.parse((catRes.contents[0] as { text: string }).text)
			expect(cat.source).toBe('fallback')
			expect(cat.kind).toBe('sticker')
			expect(cat.category).toBe('business')
			expect(cat.items).toHaveLength(10)
			expect(cat.hasMore).toBe(true)

			const toolsList = await offlineClient.listTools()
			const schemaBytes = Buffer.byteLength(JSON.stringify(toolsList.tools), 'utf8')
			expect(schemaBytes).toBeLessThan(120 * 1024)
			expect(JSON.stringify(toolsList.tools)).not.toContain('sticker:business/target')
		} finally {
			await offlineClient.close()
			await offline.close()
		}

		const makeOnline = async (canvasSpec: boolean, canvasC2Media: boolean) => {
			const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
				const url = String(input)
				if (url.endsWith('/open/capabilities')) {
					return new Response(JSON.stringify({ code: 0, data: { features: { canvasSpec, canvasC2Media } } }), {
						status: 200, headers: { 'Content-Type': 'application/json' }
					})
				}
				return new Response(JSON.stringify({ code: 400, errorCode: 'FEATURE_UNAVAILABLE', message: 'off' }), { status: 400 })
			})
			const server = createGimiMindServer({ token: 'gm_pat_test', fetchImpl })
			const client = new Client({ name: 'c2-gate', version: '1.0.0' })
			const [c, s] = InMemoryTransport.createLinkedPair()
			await server.connect(s)
			await client.connect(c)
			return { client, close: async () => { await client.close(); await server.close() } }
		}

		const off = await makeOnline(true, false)
		try {
			const { resources } = await off.client.listResources()
			expect(resources.map(r => r.uri)).not.toContain('gimimind://catalog/assets')
			const { resourceTemplates } = await off.client.listResourceTemplates()
			expect(resourceTemplates).toHaveLength(0)
		} finally {
			await off.close()
		}

		const on = await makeOnline(true, true)
		try {
			const { resources } = await on.client.listResources()
			expect(resources.map(r => r.uri)).toContain('gimimind://catalog/assets')
			const { resourceTemplates } = await on.client.listResourceTemplates()
			expect(resourceTemplates.map(t => t.uriTemplate)).toContain('gimimind://catalog/assets/{kind}/{category}')
		} finally {
			await on.close()
		}
	})

	it('gates C2 client invocations cleanly when server capabilities flags are false', async () => {
		const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
			code: 0,
			data: {
				contractVersion: 2,
				scopes: ['mind:read', 'mind:write'],
				features: {
					'02A': true, '02B': true, '02C': true, edit: true, workspaceRead: true,
					canvasSpec: true, canvasC1Node: true, canvasC1Canvas: true,
					canvasC2RichText: false, canvasC2Media: false, canvasC2Overlay: false
				},
				limits: {},
				formatsByKind: { mindmap: ['json'], flowchart: ['json'] }
			}
		}), { status: 200, headers: { 'Content-Type': 'application/json' } }))
		const client = new GimiMindApiClient({ baseUrl: 'http://127.0.0.1:9999/api/v1', token: 'gm_pat_test', fetchImpl })

		await expect(client.invoke('get_diagram', { mindId: 'm1', include: ['richText'] }, 'req1')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('get_diagram', { mindId: 'm1', include: ['media'] }, 'req2')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('get_diagram', { mindId: 'm1', include: ['overlays'] }, 'req3')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('prepare_file', { purpose: 'image', format: 'png', size: 1024 }, 'req4')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_mindmap', {
			mindId: 'm1', mapId: 'map1', expectedRevision: 'r1',
			operations: [{ type: 'update', id: 'n1', properties: { textRuns: c2.textRunsSample } }]
		}, 'req5')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_mindmap', {
			mindId: 'm1', mapId: 'map1', expectedRevision: 'r1',
			operations: [{ type: 'updateAnnotation', id: 'n1', text: 'note', style: c2.annotationStyle }]
		}, 'req6')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
	})
})
