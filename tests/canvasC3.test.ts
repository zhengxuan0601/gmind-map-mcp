import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { CANVAS_SPEC } from '../src/catalog/canvasSpec.js'
import { GimiMindApiClient } from '../src/client/apiClient.js'
import { createGimiMindServer } from '../src/server/createServer.js'
import { toolInputs, validateIntent } from '../src/tools/schemas.js'

const c3 = JSON.parse(readFileSync(new URL('./fixtures/c3.json', import.meta.url), 'utf8'))

describe('C3 MCP Schemas, Geometry Guards & Feature Gating', () => {
	it('verifies c3.json fixture matches local canvasSpec.json sha256', () => {
		expect(c3.specSha256).toBe(CANVAS_SPEC.sha256)
	})

	it('keeps tools/list JSON schema size comfortably under 120 KiB budget (TC-REG-05)', async () => {
		const server = createGimiMindServer({ allowLocalCredentials: false, env: {} })
		const client = new Client({ name: 'c3-schema-size', version: '1.0.0' })
		const [c, s] = InMemoryTransport.createLinkedPair()
		await server.connect(s)
		await client.connect(c)
		try {
			const { tools } = await client.listTools()
			const bytes = Buffer.byteLength(JSON.stringify(tools), 'utf8')
			expect(bytes).toBeLessThan(120 * 1024)
			expect(JSON.stringify(tools)).not.toContain('sticker:business/target')
		} finally {
			await client.close()
			await server.close()
		}
	})

	it('validates all C3A–C3E mindmap and flowchart schemas and rejects illegal geometry (TC-C3-02)', () => {
		const mindEdit = {
			mindId: 'm1',
			mapId: 'map1',
			expectedRevision: 'rev1',
			operations: [
				{ type: 'addFreeTopic', id: 'ft1', text: c3.freeTopicSample.text, pos: c3.freeTopicSample.pos, skeleton: c3.freeTopicSample.skeleton, direction: c3.freeTopicSample.direction },
				{ type: 'updateFreeTopic', id: 'ft1', pos: c3.freeTopicSample.updatedPos, direction: c3.freeTopicSample.updatedDirection },
				{ type: 'detachToFreeTopic', id: 'n1', pos: { x: 100, y: 200 }, rangePolicy: 'adjust' },
				{ type: 'attachFreeTopic', id: 'ft1', parentId: 'root', index: 0 },
				{ type: 'addCanvasArea', id: 'a1', title: c3.canvasAreaSample.title, bounds: c3.canvasAreaSample.bounds, style: c3.canvasAreaSample.style },
				{ type: 'updateCanvasArea', id: 'a1', layerAction: 'bottom', style: c3.canvasAreaSample.style },
				{ type: 'deleteCanvasArea', id: 'a1' },
				{ type: 'matrixHeader', id: 'mh1', action: 'insertAfter', headerIndex: 0, title: c3.matrixHeadersSample.row.insertTitle }
			]
		}
		expect(() => {
			const parsed = toolInputs.edit_mindmap.parse(mindEdit)
			validateIntent('edit_mindmap', parsed)
		}).not.toThrow()

		const flowEdit = {
			mindId: 'm1',
			mapId: 'map2',
			expectedRevision: 'rev1',
			operations: [
				{
					type: 'addNode', id: 'n1', text: '步骤A', shape: 'rect',
					pos: { x: 120, y: 80 }, width: 180, height: 96, rotation: 45, layerAction: 'top',
					customStyle: c3.flowchartNodeStyleSample,
					tag: 'P0;核心', tagLayout: 'vertical', latex: '\\frac{a}{b}',
					isTask: true, taskProgress: 80, showTaskDetails: true, taskNote: '联调'
				},
				{ type: 'duplicateNode', id: 'n1', newId: 'n2', offset: { x: 40, y: 40 } },
				{ type: 'copyNodeStyle', sourceId: 'n1', targetIds: ['n2'] },
				{
					type: 'addEdge', id: 'e1', from: 'n1', to: 'n2', label: '通过',
					sourcePort: 'right', targetPort: 'left',
					sourceController: { x: 20, y: 0 }, targetController: { x: -20, y: 0 },
					style: c3.flowchartEdgeStyleSample
				},
				{ type: 'reverseEdge', edgeId: 'e1', from: 'n1' },
				{ type: 'resetEdgeRoute', edgeId: 'e1', from: 'n2' },
				{ type: 'deleteStepAndReconnect', id: 'n2' },
				{
					type: 'addCompartmentNode', id: 'c1', text: 'OrderBlock', preset: 'sysmlBlock',
					pos: { x: 400, y: 120 },
					sections: [
						{ id: 'g1', type: 'group', text: c3.compartmentSample.groupTitle },
						{ id: 'r1', type: 'row', text: c3.compartmentSample.row1.text, height: c3.compartmentSample.row1.height, customStyle: c3.compartmentSample.row1.customStyle }
					]
				},
				{
					type: 'updateCompartment', nodeId: 'c1', stereotype: '«entity»',
					sectionOps: [
						{ op: 'addSection', id: 'r2', type: 'row', text: c3.compartmentSample.row2.text, height: c3.compartmentSample.row2.height, customStyle: c3.compartmentSample.row2.customStyle },
						{ op: 'updateSection', sectionId: 'r1', height: 40, customStyle: { backgroundColor: '#e0f2fe' } },
						{ op: 'moveSection', sectionId: 'r2', index: 1 },
						{ op: 'deleteSection', sectionId: 'r2' }
					]
				},
				{
					type: 'addPool', id: 'p1', title: '订单泳池', orientation: 'vertical',
					lanes: [{ id: 'l1', title: '用户端', size: 220 }, { id: 'l2', title: '后端' }],
					style: c3.poolStyleSample
				},
				{ type: 'updatePool', poolId: 'p1', title: '订单核心泳池', style: { radius: 12 } },
				{ type: 'addLane', id: 'l3', title: '风控', poolId: 'p1', index: 1, size: 200 },
				{ type: 'updateLane', laneId: 'l1', size: 260, collapsed: true, style: c3.laneStyleSample },
				{ type: 'reorderLanes', poolId: 'p1', laneIds: ['l2', 'l3', 'l1'] },
				{ type: 'deletePool', poolId: 'p1' },
				{ type: 'addCanvasArea', id: 'fa1', title: '边界', bounds: c3.canvasAreaSample.bounds, style: c3.canvasAreaSample.style }
			]
		}
		expect(() => {
			const parsed = toolInputs.edit_flowchart.parse(flowEdit)
			validateIntent('edit_flowchart', parsed)
		}).not.toThrow()

		// get_diagram accepts geometry and containers projections
		expect(() => toolInputs.get_diagram.parse({ mindId: 'm1', include: ['geometry', 'containers'] })).not.toThrow()

		for (const fields of [{ rotation: 405 }, { rotation: -361 }, { height: -1 }, { width: Infinity },
			{ customStyle: { flowchartHeight: NaN } }, { customStyle: { flowchartRotation: 361 } }]) {
			const parsed = toolInputs.edit_flowchart.safeParse({ mindId: 'm1', operations: [{ type: 'updateNode', id: 'n1', ...fields }] })
			expect(parsed.success).toBe(false)
			if (!parsed.success) expect(parsed.error.issues[0].path.slice(0, 2)).toEqual(['operations', 0])
		}
		expect(toolInputs.edit_mindmap.safeParse({
			mindId: 'm1', operations: [{ type: 'addFreeTopic', id: 'ft', text: 'x', pos: { x: Number.NaN, y: 0 } }]
		}).success).toBe(false)
		expect(toolInputs.edit_mindmap.safeParse({
			mindId: 'm1', operations: [{ type: 'addFreeTopic', id: 'ft', text: 'x', pos: { x: Number.POSITIVE_INFINITY, y: 0 } }]
		}).success).toBe(false)
		expect(toolInputs.edit_mindmap.safeParse({
			mindId: 'm1', operations: [{ type: 'addFreeTopic', id: 'ft', text: 'x', pos: { x: 999999, y: 0 } }]
		}).success).toBe(false)
		expect(toolInputs.edit_flowchart.safeParse({
			mindId: 'm1', operations: [{ type: 'updateNode', id: 'n1', width: -10 }]
		}).success).toBe(false)
		expect(toolInputs.edit_flowchart.safeParse({
			mindId: 'm1', operations: [{ type: 'updateNode', id: 'n1', rotation: 720 }]
		}).success).toBe(false)
		expect(toolInputs.edit_flowchart.safeParse({
			mindId: 'm1', operations: [{ type: 'updateNode', id: 'n1', height: 5000 }]
		}).success).toBe(false)
		expect(() => {
			const parsed = toolInputs.edit_flowchart.parse({
				mindId: 'm1', operations: [{ type: 'updateNode', id: 'n1', zIndex: 1, layerAction: 'top' }]
			})
			validateIntent('edit_flowchart', parsed)
		}).toThrow()
		expect(() => {
			const parsed = toolInputs.edit_flowchart.parse({
				mindId: 'm1', operations: [{ type: 'reorderLanes', poolId: 'p1', laneIds: ['l1', 'l1'] }]
			})
			validateIntent('edit_flowchart', parsed)
		}).toThrow()
	})

	it('fail-closes C3 invocations when server C3 feature flags are false (TC-REG-02)', async () => {
		const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
			code: 0,
			data: {
				contractVersion: 2,
				scopes: ['mind:read', 'mind:write'],
				features: {
					'02A': true, '02B': true, '02C': true, edit: true, workspaceRead: true,
					canvasSpec: true, canvasC1Node: true, canvasC1Canvas: true,
					canvasC2RichText: true, canvasC2Media: true, canvasC2Overlay: true,
					canvasC3FreeTopic: false, canvasC3Container: false, canvasC3FlowchartFull: false
				},
				limits: {},
				formatsByKind: { mindmap: ['json'], flowchart: ['json'] }
			}
		}), { status: 200, headers: { 'Content-Type': 'application/json' } }))
		const client = new GimiMindApiClient({ baseUrl: 'http://127.0.0.1:9999/api/v1', token: 'gm_pat_test', fetchImpl })

		await expect(client.invoke('get_diagram', { mindId: 'm1', include: ['geometry'] }, 'r1')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('get_diagram', { mindId: 'm1', include: ['containers'] }, 'r2')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_mindmap', {
			mindId: 'm1', mapId: 'map1', expectedRevision: 'rev1',
			operations: [{ type: 'addFreeTopic', id: 'ft1', text: '独立', pos: { x: 100, y: 100 } }]
		}, 'r3')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_mindmap', {
			mindId: 'm1', mapId: 'map1', expectedRevision: 'rev1',
			operations: [{ type: 'addCanvasArea', id: 'a1', bounds: c3.canvasAreaSample.bounds }]
		}, 'r4')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_mindmap', {
			mindId: 'm1', mapId: 'map1', expectedRevision: 'rev1',
			operations: [{ type: 'matrixHeader', id: 'mh1', action: 'insertAfter', headerIndex: 0 }]
		}, 'r5')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_flowchart', {
			mindId: 'm1', mapId: 'map2', expectedRevision: 'rev1',
			operations: [{ type: 'addPool', id: 'p1', title: '泳池', orientation: 'vertical', lanes: [{ id: 'l1', title: '泳道1' }] }]
		}, 'r6')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_flowchart', {
			mindId: 'm1', mapId: 'map2', expectedRevision: 'rev1',
			operations: [{ type: 'updateNode', id: 'n1', rotation: 45 }]
		}, 'r7')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
		await expect(client.invoke('edit_flowchart', {
			mindId: 'm1', mapId: 'map2', expectedRevision: 'rev1',
			operations: [{ type: 'addLane', id: 'l2', title: '泳道2', poolId: 'p1' }]
		}, 'r8')).rejects.toMatchObject({ errorCode: 'FEATURE_UNAVAILABLE' })
	})
})
