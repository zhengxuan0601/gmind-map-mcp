import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { CANVAS_SPEC } from '../src/catalog/canvasSpec.js'
import { createGimiMindServer } from '../src/server/createServer.js'

describe('C1A Canvas Spec & MCP Resources', () => {
	it('verifies local canvasSpec.json integrity and completeness', () => {
		const raw = JSON.parse(readFileSync(new URL('../src/catalog/canvasSpec.json', import.meta.url), 'utf8'))
		const { sha256, ...body } = raw
		expect(createHash('sha256').update(JSON.stringify(body)).digest('hex')).toBe(sha256)
		expect(CANVAS_SPEC.sha256).toBe(sha256)
		expect(CANVAS_SPEC.structures.families).toHaveLength(9)
		expect(CANVAS_SPEC.themes.families.length).toBeGreaterThanOrEqual(30)
		expect(CANVAS_SPEC.markers.categories).toHaveLength(7)
		expect(CANVAS_SPEC.markers.items).toHaveLength(72)
		expect(CANVAS_SPEC.shapes.mindmap.length).toBeGreaterThanOrEqual(30)
	})

	it('serves mindmap-shapes, markers and styles resources offline and from server catalog sections', async () => {
		const server = createGimiMindServer({ allowLocalCredentials: false, env: {} })
		const client = new Client({ name: 'c1a-test', version: '1.0.0' })
		const [c, s] = InMemoryTransport.createLinkedPair()
		await server.connect(s)
		await client.connect(c)
		try {
			const shapesRes = await client.readResource({ uri: 'gimimind://catalog/mindmap-shapes' })
			const shapes = JSON.parse((shapesRes.contents[0] as { text: string }).text)
			expect(shapes.source).toBe('fallback')
			expect(shapes.totalShapes).toBe(CANVAS_SPEC.shapes.mindmap.length)

			const markersRes = await client.readResource({ uri: 'gimimind://catalog/markers' })
			const markers = JSON.parse((markersRes.contents[0] as { text: string }).text)
			expect(markers.source).toBe('fallback')
			expect(markers.totalCategories).toBe(7)
			expect(markers.totalItems).toBe(72)

			const stylesRes = await client.readResource({ uri: 'gimimind://catalog/styles' })
			const styles = JSON.parse((stylesRes.contents[0] as { text: string }).text)
			expect(styles.source).toBe('fallback')
			expect(styles.styles.fillPatterns).toHaveLength(5)
			expect(styles.styles.serialTypes).toHaveLength(7)
		} finally {
			await client.close()
			await server.close()
		}

		const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
			const url = new URL(String(input))
			const section = url.searchParams.get('section')
			if (section === 'markers') {
				return new Response(JSON.stringify({
					code: 0,
					data: {
						specVersion: CANVAS_SPEC.specVersion,
						sha256: CANVAS_SPEC.sha256,
						section: 'markers',
						categories: CANVAS_SPEC.markers.categories,
						items: CANVAS_SPEC.markers.items
					}
				}), { status: 200, headers: { 'Content-Type': 'application/json' } })
			}
			return new Response(JSON.stringify({ code: 400, errorCode: 'FEATURE_UNAVAILABLE', message: 'off' }), { status: 400 })
		})
		const online = createGimiMindServer({ token: 'gm_pat_test', fetchImpl })
		const onlineClient = new Client({ name: 'c1a-online', version: '1.0.0' })
		const [c2, s2] = InMemoryTransport.createLinkedPair()
		await online.connect(s2)
		await onlineClient.connect(c2)
		try {
			const markersRes = await onlineClient.readResource({ uri: 'gimimind://catalog/markers' })
			const markers = JSON.parse((markersRes.contents[0] as { text: string }).text)
			expect(markers.source).toBe('server')
			expect(markers.totalItems).toBe(72)
			await expect(onlineClient.readResource({ uri: 'gimimind://catalog/styles' })).rejects.toThrow()
		} finally {
			await onlineClient.close()
			await online.close()
		}
	})

	it('gates C1 resources in listResources based on server capabilities.features.canvasSpec', async () => {
		const makeClient = async (canvasSpec: boolean) => {
			const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
				if (String(input).endsWith('/open/capabilities')) {
					return new Response(JSON.stringify({ code: 0, data: { features: { canvasSpec } } }), {
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					})
				}
				return new Response(JSON.stringify({ code: 404, message: 'not found' }), { status: 404 })
			})
			const server = createGimiMindServer({ token: 'gm_pat_test', fetchImpl })
			const client = new Client({ name: 'c1-gate-test', version: '1.0.0' })
			const [c, s] = InMemoryTransport.createLinkedPair()
			await server.connect(s)
			await client.connect(c)
			return { client, close: async () => { await client.close(); await server.close() } }
		}

		const off = await makeClient(false)
		try {
			const { resources } = await off.client.listResources()
			expect(resources.map(r => r.uri)).toEqual([
				'gimimind://catalog/structures',
				'gimimind://catalog/themes',
				'gimimind://catalog/flowchart-shapes'
			])
		} finally {
			await off.close()
		}

		const on = await makeClient(true)
		try {
			const { resources } = await on.client.listResources()
			expect(resources).toHaveLength(6)
		} finally {
			await on.close()
		}
	})
})
