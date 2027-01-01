import { FLOWCHART_SHAPES, FLOWCHART_SHAPE_NAMES } from '../src/catalog/defaultCatalog.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PACKAGE_NAME, PACKAGE_VERSION } from '../src/config.js'
import { saveCredentials } from '../src/auth/credentials.js'
import { createGimiMindServer, type CreateGimiMindServerOptions } from '../src/server/createServer.js'

const tempDirs: string[] = []

it.each(['https://b.invalid/api/v1', 'https://a.invalid/other', 'http://a.invalid/api/v1'])('refuses file PAT at %s', async target => {
	const credentialsPath = await createMissingCredentialsPath()
	await saveCredentials({ token: 'file-only', apiBaseUrl: 'https://a.invalid/api/v1/' }, { filePath: credentialsPath })
	const fetchImpl = vi.fn(async () => jsonResponse({ code: 0, data: {} }))
	const { client, close } = await createConnectedClient({ credentialsPath, env: { GIMIMIND_API_BASE_URL: target }, fetchImpl })
	try {
		const result = await client.callTool({ name: 'gimimind_list_diagrams', arguments: {} })
		expect(result.isError).toBe(true)
		expect(getFirstText(result)).toContain('签发地址')
		expect(fetchImpl).not.toHaveBeenCalled()
	} finally {
		await close()
	}
})

it('reports legacy share errors instead of returning undefined URLs', async () => {
	const { client, close } = await createConnectedClient({
		token: 'explicit',
		fetchImpl: async () => jsonResponse({ code: 'SHARE_EXPIRY_INVALID', message: '有效期无效', data: null })
	})
	try {
		const result = await client.callTool({ name: 'gimimind_share_diagram', arguments: { mindId: 'id' } })
		expect(result.isError).toBe(true)
		expect(getFirstText(result)).toContain('SHARE_EXPIRY_INVALID')
		expect(getFirstText(result)).not.toContain('undefined')
	} finally {
		await close()
	}
})

it('stops ambiguous arguments before sending them and rejects incomplete success data', async () => {
	const fetchImpl = vi.fn(async () => jsonResponse({ code: 0, data: {} }))
	const { client, close } = await createConnectedClient({ token: 'test', fetchImpl })
	try {
		for (const [name, args] of [
			['share_diagram', { mindId: 'id', expiresAt: '2035-01-01', expiresInDays: 1 }],
			['create_flowchart', { mermaid: 'flowchart LR\\nA --> B', edges: [] }]
		] as const) {
			const result = await client.callTool({ name: 'gimimind_' + name, arguments: args })
			expect(result.isError).toBe(true)
		}
		expect(fetchImpl).not.toHaveBeenCalled()
		for (const [name, args] of [
			['create_mindmap', { tree: { text: 'Title' } }],
			['export_diagram', { mindId: 'id', format: 'png' }],
			['get_diagram', { mindId: 'id' }],
			['list_diagrams', {}]
		] as const) {
			const result = await client.callTool({ name: 'gimimind_' + name, arguments: args })
			expect(result.isError).toBe(true)
			expect(getFirstText(result)).not.toContain('undefined')
		}
		const resource = await client.readResource({ uri: 'gimimind://catalog/themes' })
		const item = resource.contents[0]
		if (!('text' in item)) throw new Error('Expected a text catalog')
		expect(JSON.parse(item.text).source).toBe('fallback')
	} finally {
		await close()
	}
})

it('propagates SDK tool cancellation to the upstream request', async () => {
	let started!: () => void
	const ready = new Promise<void>(resolve => { started = resolve })
	let signal: AbortSignal | null | undefined
	const { client, close } = await createConnectedClient({
		token: 'test',
		fetchImpl: async (_, init) => {
			signal = init?.signal
			started()
			return new Promise<Response>(() => {})
		}
	})
	try {
		const controller = new AbortController()
		const pending = client.callTool({ name: 'gimimind_list_diagrams', arguments: {} }, undefined, { signal: controller.signal })
		await ready
		controller.abort()
		await expect(pending).rejects.toThrow()
		await vi.waitFor(() => expect(signal?.aborted).toBe(true))
	} finally {
		await close()
	}
})

async function createMissingCredentialsPath(): Promise<string> {
	const dir = await mkdtemp(path.join(os.tmpdir(), 'gimimind-mcp-test-'))
	tempDirs.push(dir)
	return path.join(dir, 'nonexistent-credentials.json')
}

type ToolContentItem =
	| { type: 'text'; text: string }
	| { type: 'image'; data: string; mimeType: string }

function getToolContent(result: Record<string, unknown>): ToolContentItem[] {
	return result.content as ToolContentItem[]
}

function getFirstText(result: Record<string, unknown>): string {
	const first = getToolContent(result)[0]
	if (!first || first.type !== 'text') {
		throw new Error(`Expected text content, got ${first?.type}`)
	}
	return first.text
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	})
}

async function createConnectedClient(options: CreateGimiMindServerOptions) {
	const server = createGimiMindServer(options)
	const client = new Client({ name: 'test-client', version: '1.0.0' })
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
	await server.connect(serverTransport)
	await client.connect(clientTransport)
	return {
		client,
		server,
		close: async () => {
			await client.close()
			await server.close()
		}
	}
}

afterEach(async () => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!
		await rm(dir, { recursive: true, force: true })
	}
})

describe('GimiMind MCP Server (MCP-01 ~ MCP-05)', () => {
	it('keeps runtime PACKAGE_NAME and PACKAGE_VERSION synced with package.json', async () => {
		const pkg = JSON.parse(
			await readFile(new URL('../package.json', import.meta.url), 'utf8')
		) as { name: string; version: string }

		expect(PACKAGE_NAME).toBe(pkg.name)
		expect(PACKAGE_VERSION).toBe(pkg.version)

		const credentialsPath = await createMissingCredentialsPath()
		const { client, close } = await createConnectedClient({ credentialsPath, env: {} })
		try {
			expect(client.getServerVersion()).toEqual({
				name: pkg.name,
				version: pkg.version
			})
		} finally {
			await close()
		}
	})

	it('MCP-01: exposes the original 8 tools plus V0.2 tools, 3 resources, and 3 prompts with valid JSON Schemas', async () => {
		const credentialsPath = await createMissingCredentialsPath()
		const { client, close } = await createConnectedClient({ credentialsPath, env: {} })

		try {
			const toolsResult = await client.listTools()
			const toolNames = toolsResult.tools.map(tool => tool.name)
			expect(toolNames.slice(0, 8)).toEqual([
				'gimimind_create_mindmap',
				'gimimind_create_flowchart',
				'gimimind_edit_mindmap',
				'gimimind_edit_flowchart',
				'gimimind_get_diagram',
				'gimimind_list_diagrams',
				'gimimind_share_diagram',
				'gimimind_export_diagram'
			])

			for (const tool of toolsResult.tools) {
				expect(tool.description?.trim().length).toBeGreaterThan(10)
				expect(tool.inputSchema.type).toBe('object')
				expect(tool.inputSchema.properties).toBeDefined()
			}

			const resourcesResult = await client.listResources()
			expect(resourcesResult.resources.map(res => res.uri).slice(0, 3)).toEqual([
				'gimimind://catalog/structures',
				'gimimind://catalog/themes',
				'gimimind://catalog/flowchart-shapes'
			])
			expect(resourcesResult.resources.map(res => res.uri)).toEqual(expect.arrayContaining([
				'gimimind://catalog/mindmap-shapes',
				'gimimind://catalog/markers',
				'gimimind://catalog/styles'
			]))

			const promptsResult = await client.listPrompts()
			expect(promptsResult.prompts.map(prompt => prompt.name)).toEqual([
				'codebase-to-architecture',
				'doc-to-mindmap',
				'process-to-swimlane'
			])

			const promptContent = await client.getPrompt({
				name: 'process-to-swimlane',
				arguments: {
					processName: '电商下单支付',
					actors: '用户端, 订单服务, 支付网关',
					steps: '下单 -> 锁库存 -> 支付 -> 回调'
				}
			})
			expect(promptContent.messages.length).toBe(1)
			expect(promptContent.messages[0].content.type).toBe('text')
			const architecture = await client.getPrompt({
				name: 'codebase-to-architecture',
				arguments: { projectName: '订单服务', summary: '异步消息', diagramType: 'flowchart' }
			})
			for (const response of [promptContent, architecture]) {
				for (const key of ['timer', 'doubleCircle', 'horizontalCylinder', 'messageEnvelope', 'flowchartTree']) {
					expect(JSON.stringify(response.messages)).toContain(key)
				}
			}
		} finally {
			await close()
		}
	})

	it('MCP-02: returns friendly login guidance with isError=true when unauthenticated', async () => {
		const credentialsPath = await createMissingCredentialsPath()
		const { client, close } = await createConnectedClient({ credentialsPath, env: {} })

		try {
			const createRes = await client.callTool({
				name: 'gimimind_create_mindmap',
				arguments: { markdown: '# 架构' }
			})
			expect(createRes.isError).toBe(true)
			const createText = getFirstText(createRes)
			expect(createText).toContain('npx -y @gimimind/mcp-server login')
			expect(createText).toContain('GIMIMIND_API_TOKEN')

			const listRes = await client.callTool({
				name: 'gimimind_list_diagrams',
				arguments: {}
			})
			expect(listRes.isError).toBe(true)
			const listText = getFirstText(listRes)
			expect(listText).toContain('npx -y @gimimind/mcp-server login')
		} finally {
			await close()
		}
	})

	it('MCP-03: validates flowchart arguments with self-correcting error and succeeds after fix', async () => {
		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/capabilities') return capabilitiesResponse()
			if (url.pathname === '/api/v1/open/v2/flowcharts' && init?.method === 'POST') {
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						mindId: 'flow_1',
						mapId: 'map_1', revision: 'r', requestId: JSON.parse(String(init?.body)).requestId,
						editUrl: 'https://gimimind.com/mind-map/flow_1',
						nodeCount: 2
					}
				})
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const { client, close } = await createConnectedClient({
			token: 'gm_pat_valid123_1234567890abcdef1234567890abcdef',
			fetchImpl
		})

		try {
			const invalidRes = await client.callTool({
				name: 'gimimind_create_flowchart',
				arguments: { name: '缺少节点的流程图' }
			})
			expect(invalidRes.isError).toBe(true)
			const invalidText = getFirstText(invalidRes)
			expect(invalidText).toContain('nodes')
			expect(invalidText).toContain('mermaid')

			const validRes = await client.callTool({
				name: 'gimimind_create_flowchart',
				arguments: {
					name: '审批流程',
					direction: 'LR',
					nodes: [
						{ id: 'n1', text: '提交申请', shape: 'ellipticRect' },
						{ id: 'n2', text: '主管审批', shape: 'diamond' }
					],
					edges: [{ from: 'n1', to: 'n2', label: '送审' }]
				}
			})
			expect(validRes.isError).toBeFalsy()
			const validText = getFirstText(validRes)
			expect(validText).toContain('flow_1')
			expect(validText).toContain('https://gimimind.com/mind-map/flow_1')
		} finally {
			await close()
		}
	})

	it('uses the same shape metadata offline and accepts the full catalog through MCP tools', async () => {
		const offline = await createConnectedClient({ env: {}, credentialsPath: await createMissingCredentialsPath() })
		try {
			const resource = await offline.client.readResource({ uri: 'gimimind://catalog/flowchart-shapes' })
			const data = JSON.parse((resource.contents[0] as { text: string }).text)
			expect(data).toMatchObject({ source: 'fallback', flowchartShapes: FLOWCHART_SHAPE_NAMES, shapes: FLOWCHART_SHAPES })
		} finally {
			await offline.close()
		}
		const sent: unknown[] = []
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl: async (input, init) => {
			if (String(input).endsWith('/capabilities')) return capabilitiesResponse()
			const body = JSON.parse(String(init?.body))
			sent.push(body)
			const target = { mindId: 'demo', mapId: 'map', revision: 'base', nodeCount: FLOWCHART_SHAPES.length, requestId: body.requestId }
			return jsonResponse({ code: 0, data: body.operations
				? { ...target, dryRun: true, planId: 'plan', expiresInSeconds: 600, changed: true, appliedCount: 0, idMapping: {}, changes: {} }
				: { ...target, editUrl: 'https://gimimind.com/mind-map/demo' } })
		} })
		try {
			const nodes = FLOWCHART_SHAPES.map(({ label, shape }) => ({ text: label, id: shape, shape }))
			const operations = nodes.flatMap(node => [{ type: 'addNode', ...node, id: 'new_' + node.id }, { type: 'updateNode', ...node }])
			expect((await client.callTool({ name: 'gimimind_create_flowchart', arguments: { nodes } })).isError).toBeFalsy()
			expect((await client.callTool({ name: 'gimimind_edit_flowchart', arguments: { mindId: 'demo', mapId: 'map', operations } })).isError).toBeFalsy()
			expect(sent).toEqual([
				{ nodes, contractVersion: 2, requestId: expect.any(String) },
				{ operations, mapId: 'map', dryRun: true, contractVersion: 2, requestId: expect.any(String) }
			])
		} finally {
			await close()
		}
	})

	it('MCP-04: reads dynamic catalog resources synced with server /open/catalog', async () => {
		const mockThemes = ['rainbow', 'energy', 'dancing', 'dawn', 'forest', 'aurora', 'graphite', 'paper', 'ocean', 'code', 'sakura', 'kimono', 'innocence', 'mint', 'retro', 'terminal', 'dessert', 'vanilla', 'candy', 'neon', 'hearth', 'wisteria', 'iris', 'classicsPrimary']
			.flatMap(family => Array.from({ length: 6 }, (_, i) => `${family}-${i}`))
		const mockCatalog = {
			structures: ['mindMap', 'logicChart', 'orgChart', 'fishBone', 'timeLineMap', 'braceMap', 'treeMap'],
			themes: mockThemes,
			flowchartShapes: [...FLOWCHART_SHAPE_NAMES].reverse(),
			directions: ['TB', 'LR', 'BT', 'RL']
		}

		const fetchImpl: typeof fetch = vi.fn(async input => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/catalog') {
				return jsonResponse({ code: 0, message: 'success', data: mockCatalog })
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const { client, close } = await createConnectedClient({
			token: 'gm_pat_valid123_1234567890abcdef1234567890abcdef',
			fetchImpl
		})

		try {
			const structuresRes = await client.readResource({ uri: 'gimimind://catalog/structures' })
			const structuresData = JSON.parse((structuresRes.contents[0] as { text: string }).text)
			expect(structuresData.source).toBe('server')
			expect(structuresData.structureFamilies).toEqual(mockCatalog.structures)

			const themesRes = await client.readResource({ uri: 'gimimind://catalog/themes' })
			const themesData = JSON.parse((themesRes.contents[0] as { text: string }).text)
			expect(themesData.source).toBe('server')
			expect(themesData.totalFamilies).toBe(24)
			expect(themesData.themes).toHaveLength(144)

			const shapesRes = await client.readResource({ uri: 'gimimind://catalog/flowchart-shapes' })
			const shapesData = JSON.parse((shapesRes.contents[0] as { text: string }).text)
			expect(shapesData.source).toBe('server')
			expect(shapesData.flowchartShapes).toEqual(mockCatalog.flowchartShapes)
			expect(shapesData.shapes).toEqual([...FLOWCHART_SHAPES].reverse())
			expect(shapesData.shapes).toContainEqual(expect.objectContaining({ shape: 'horizontalCylinder', category: 'data', usage: expect.stringContaining('Kafka') }))
			expect(shapesData.directions).toEqual(['TB', 'LR', 'BT', 'RL'])
		} finally {
			await close()
		}
	})

	it('MCP-05: survives 429, 502, and timeout errors without crashing or writing to stdout', async () => {
		const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
		const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

		let callCount = 0
		const fetchImpl: typeof fetch = vi.fn(async (_input, init) => {
			callCount++
			if (callCount === 1) {
				return jsonResponse(
					{ code: 429, errorCode: 'RATE_LIMITED', message: '请求过于频繁', retryAfter: 60 },
					429
				)
			}
			if (callCount === 2) {
				return new Response('Bad Gateway', { status: 502 })
			}
			return new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => {
					const err = new Error('aborted')
					err.name = 'AbortError'
					reject(err)
				})
			})
		})

		const { client, close } = await createConnectedClient({
			token: 'gm_pat_valid123_1234567890abcdef1234567890abcdef',
			timeoutMs: 30,
			fetchImpl
		})

		try {
			const res429 = await client.callTool({ name: 'gimimind_list_diagrams', arguments: {} })
			expect(res429.isError).toBe(true)
			expect(getFirstText(res429)).toContain('60 秒')

			const res502 = await client.callTool({ name: 'gimimind_list_diagrams', arguments: {} })
			expect(res502.isError).toBe(true)
			expect(getFirstText(res502)).toContain('HTTP 502')

			const resTimeout = await client.callTool({ name: 'gimimind_list_diagrams', arguments: {} })
			expect(resTimeout.isError).toBe(true)
			expect(getFirstText(resTimeout)).toContain('超时')

			expect(stdoutSpy).not.toHaveBeenCalled()
			expect(stderrSpy).toHaveBeenCalled()
		} finally {
			stdoutSpy.mockRestore()
			stderrSpy.mockRestore()
			await close()
		}
	})

	it('returns MCP image + text content blocks for PNG export and preserves relative expiresInDays on share', async () => {
		const fakePngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
		let receivedShareBody: Record<string, unknown> | undefined

		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/minds/m_1/export' && init?.method === 'POST') {
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						format: 'png',
						mimeType: 'image/png',
						data: fakePngBase64
					}
				})
			}
			if (url.pathname === '/api/v1/open/capabilities') return capabilitiesResponse()
			if (url.pathname === '/api/v1/open/v2/minds/m_1/share' && init?.method === 'POST') {
				receivedShareBody = JSON.parse(String(init.body)) as Record<string, unknown>
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						shareUrl: 'https://mind.zdxblog.cn/share/m_1?shareToken=abc',
						embedUrl: 'https://mind.zdxblog.cn/share/m_1?shareToken=abc&embed=1',
						embedHtml: '<iframe src="https://mind.zdxblog.cn/share/m_1?shareToken=abc&embed=1"></iframe>',
						mindId: 'm_1', requestId: receivedShareBody.requestId, exists: true, status: 'active', hasPassword: true, shareRevision: 's1'
					}
				})
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const { client, close } = await createConnectedClient({
			token: 'gm_pat_valid123_1234567890abcdef1234567890abcdef',
			fetchImpl
		})

		try {
			const exportRes = await client.callTool({
				name: 'gimimind_export_diagram',
				arguments: { mindId: 'm_1', format: 'png' }
			})
			expect(exportRes.isError).toBeFalsy()
			const exportContent = getToolContent(exportRes)
			expect(exportContent).toHaveLength(2)
			expect(exportContent[0]).toEqual({
				type: 'image',
				data: fakePngBase64,
				mimeType: 'image/png'
			})
			expect(exportContent[1].type).toBe('text')
			expect((exportContent[1] as { type: 'text'; text: string }).text).toContain('PNG')

			const shareRes = await client.callTool({
				name: 'gimimind_share_diagram',
				arguments: { mindId: 'm_1', permission: 1, expiresInDays: 30, password: 'secret123' }
			})
			expect(shareRes.isError).toBeFalsy()
			expect(receivedShareBody?.expiresInDays).toBe(30)
			expect(receivedShareBody?.contractVersion).toBe(2)
			expect(receivedShareBody?.password).toBe('secret123')
			expect(getFirstText(shareRes)).toContain('embed=1')
		} finally {
			await close()
		}
	})

	it('normalizes swimlane orientation, passes createPublicShare and folderId, and isolates local credentials when disabled', async () => {
		let receivedFlowchartBody: Record<string, unknown> | undefined
		let receivedListUrl: URL | undefined

		const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
			const url = new URL(String(input))
			if (url.pathname === '/api/v1/open/capabilities') return capabilitiesResponse()
			if (url.pathname === '/api/v1/open/v2/flowcharts' && init?.method === 'POST') {
				receivedFlowchartBody = JSON.parse(String(init.body)) as Record<string, unknown>
				return jsonResponse({
					code: 0,
					message: 'success',
					data: {
						mindId: 'fc_1',
						mapId: 'map_1', revision: 'r', requestId: JSON.parse(String(init?.body)).requestId,
						editUrl: 'https://mind.zdxblog.cn/mind-map/fc_1',
						shareUrl: 'https://mind.zdxblog.cn/share/fc_1?shareToken=xyz',
						nodeCount: 2
					}
				})
			}
			if (url.pathname === '/api/v1/open/minds' && init?.method === 'GET') {
				receivedListUrl = url
				return jsonResponse({
					code: 0,
					message: 'success',
					data: { list: [], total: 0, page: 1, pageSize: 20 }
				})
			}
			throw new Error(`Unexpected request: ${url.pathname}`)
		})

		const authed = await createConnectedClient({
			token: 'gm_pat_valid123_1234567890abcdef1234567890abcdef',
			fetchImpl
		})
		try {
			const fcRes = await authed.client.callTool({
				name: 'gimimind_create_flowchart',
				arguments: {
					name: '泳道测试',
					createPublicShare: true,
					swimlane: {
						title: '跨部门流程',
						direction: 'horizontal',
						lanes: [{ id: 'l1', title: '前端' }]
					},
					nodes: [{ id: 'n1', text: '发起', laneId: 'l1' }],
					edges: []
				}
			})
			expect(fcRes.isError).toBeFalsy()
			expect(receivedFlowchartBody?.createPublicShare).toBe(true)
			expect((receivedFlowchartBody?.swimlane as Record<string, unknown>)?.orientation).toBe('horizontal')
			expect((receivedFlowchartBody?.swimlane as Record<string, unknown>)?.direction).toBeUndefined()
			expect(getFirstText(fcRes)).toContain('https://mind.zdxblog.cn/share/fc_1?shareToken=xyz')

			const listRes = await authed.client.callTool({
				name: 'gimimind_list_diagrams',
				arguments: { folderId: 'folder_9', kind: 'flowchart' }
			})
			expect(listRes.isError).toBeFalsy()
			expect(receivedListUrl?.searchParams.get('folderId')).toBe('folder_9')
		} finally {
			await authed.close()
		}

		const isolated = await createConnectedClient({
			allowLocalCredentials: false,
			env: { GIMIMIND_API_TOKEN: 'gm_pat_host1234_1234567890abcdef1234567890abcdef' },
			fetchImpl
		})
		try {
			const unauthRes = await isolated.client.callTool({
				name: 'gimimind_list_diagrams',
				arguments: {}
			})
			expect(unauthRes.isError).toBe(true)
			expect(getFirstText(unauthRes)).toContain('npx -y @gimimind/mcp-server login')
		} finally {
			await isolated.close()
		}
	})
})

function capabilitiesResponse() {
	return jsonResponse({ code: 0, data: { contractVersion: 2, features: { '02B': true, '02D': true, edit: true }, limits: {}, scopes: ['mind:write', 'share:write'], formatsByKind: {} } })
}

describe('V0.2 boundary', () => {
	it('rejects unknown fields and empty mutations before even probing', async () => {
		const fetchImpl = vi.fn(async () => capabilitiesResponse())
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl })
		try {
			const fixture = JSON.parse(await readFile('tests/fixtures/v02.json', 'utf8'))
			const cases = [
				['edit_flowchart', fixture.invalidRequest],
				['edit_flowchart', { ...fixture.request, force: true }],
				['edit_flowchart', { mindId: 'm', operations: [{ type: 'updateEdge', from: 'a', edgeId: 'e' }] }],
				['edit_mindmap', { mindId: 'm', operations: [{ type: 'update', id: 'a', properties: { taskProgress: 101 } }] }],
				['create_mindmap', { tree: { text: 'a', children: [{ text: 'b', customStyle: { x: 1 } }] } }],
				['create_flowchart', { nodes: [{ id: 'a', text: 'a' }], groups: [{ nodeIds: ['a'], x: 1 }] }],
				['create_flowchart', { nodes: [{ id: 'a', text: 'a' }], swimlane: { lanes: [{ id: 'l', title: 'a' }], orientation: 'vertical', direction: 'horizontal' } }],
				['share_diagram', { mindId: 'm', action: 'revoke', expectedShareRevision: 's', permission: 1 }]
			] as const
			for (const [name, args] of cases) {
				const result = await client.callTool({ name: 'gimimind_' + name, arguments: args })
				expect(result.isError).toBe(true)
				const error = JSON.parse(getFirstText(result))
				expect(error).toMatchObject({ fieldPath: expect.any(String), requestId: expect.any(String) })
				if (args === fixture.invalidRequest) expect(error).toMatchObject({ operationIndex: 0, fieldPath: 'operations.0.x', errorCode: 'UNSUPPORTED_FIELD' })
			}
			expect(fetchImpl).not.toHaveBeenCalled()
		} finally { await close() }
	})

	it.each([404, 401, 429, 503])('fails closed when discovery returns %s', async status => {
		const fetchImpl = vi.fn(async () => jsonResponse({ code: status, errorCode: 'UPSTREAM' }, status))
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl })
		try {
			const fixture = JSON.parse(await readFile('tests/fixtures/v02.json', 'utf8'))
			const result = await client.callTool({ name: 'gimimind_edit_flowchart', arguments: fixture.request })
			expect(JSON.parse(getFirstText(result)).errorCode).toBe(status === 404 ? 'FEATURE_UNAVAILABLE' : 'UPSTREAM')
			expect(fetchImpl).toHaveBeenCalledTimes(1)
			expect(fetchImpl).toHaveBeenCalledWith(expect.stringMatching(/\/capabilities$/), expect.objectContaining({ method: 'GET' }))
		} finally { await close() }
	})

	it('requires positive edit support before sending a preview', async () => {
		const fetchImpl = vi.fn(async () => jsonResponse({ code: 0, data: {
			contractVersion: 2, features: { '02B': true }, scopes: ['mind:write'], limits: {}, formatsByKind: {}
		} }))
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl })
		try {
			const fixture = JSON.parse(await readFile('tests/fixtures/v02.json', 'utf8'))
			const result = await client.callTool({ name: 'gimimind_edit_flowchart', arguments: fixture.request })
			expect(fetchImpl).toHaveBeenCalledTimes(1)
			expect(JSON.parse(getFirstText(result)).errorCode).toBe('FEATURE_UNAVAILABLE')
		} finally { await close() }
	})

	it.each([{}, { limit: 1 }])('rejects the wrong sheet in an outline %j', async extra => {
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl: async url => {
			const data = String(url).endsWith('/capabilities')
				? { contractVersion: 2, features: { '02C': true, workspaceRead: true }, scopes: ['mind:read'], limits: {}, formatsByKind: {} }
				: { kind: 'flowchart', mindId: 'mixed', mapId: 'first', revision: 'wrong', nodes: [], edges: [], hasMore: false, totalNodeCount: 0, returnedNodeCount: 0 }
			return jsonResponse({ code: 0, data })
		} })
		try {
			const result = await client.callTool({ name: 'gimimind_get_diagram', arguments: { mindId: 'mixed', mapId: 'refund', ...extra } })
			expect(result.isError).toBe(true)
			expect(JSON.parse(getFirstText(result)).errorCode).toBe('INVALID_API_RESPONSE')
		} finally { await close() }
	})

	it.each([{ appliedCount: 1 }, { revision: 'another' }, { expiresInSeconds: 0 }])('rejects inconsistent preview receipts %j', async override => {
		const fixture = JSON.parse(await readFile('tests/fixtures/v02.json', 'utf8'))
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl: async url =>
			String(url).endsWith('/capabilities') ? capabilitiesResponse() : jsonResponse({ code: 0, data: { ...fixture.response, ...override } })
		})
		try {
			const result = await client.callTool({ name: 'gimimind_edit_flowchart', arguments: { ...fixture.request, expectedRevision: 'base' } })
			expect(result.isError).toBe(true)
			expect(JSON.parse(getFirstText(result)).errorCode).toBe('INVALID_API_RESPONSE')
		} finally { await close() }
	})

	it.each([{ mindId: 'elsewhere' }, { shareUrl: 'secret-link' }, { token: 'secret-token' }])('never forwards an invalid default share lookup %j', async override => {
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl: async url =>
			String(url).endsWith('/capabilities') ? capabilitiesResponse() : jsonResponse({ code: 0, data: {
				mindId: 'mixed', exists: true, status: 'active', permission: 3, hasPassword: false, shareRevision: 's', expiresAt: null, ...override
			} })
		})
		try {
			const result = await client.callTool({ name: 'gimimind_get_share', arguments: { mindId: 'mixed' } })
			expect(result.isError).toBe(true)
			expect(JSON.parse(getFirstText(result)).errorCode).toBe('INVALID_API_RESPONSE')
			expect(getFirstText(result)).not.toContain('secret-')
		} finally { await close() }
	})

	it('keeps versioned results and errors separate', async () => {
		const fixture = JSON.parse(await readFile('tests/fixtures/v02.json', 'utf8'))
		const queue = [jsonResponse({ code: 0, data: fixture.response }), jsonResponse(fixture.error, 409),
			jsonResponse({ code: 0, data: fixture.invalidResponse }), jsonResponse(fixture.invalidError, 409)]
		const { client, close } = await createConnectedClient({ token: 'test', fetchImpl: async (url, init) => {
			if (String(url).endsWith('/capabilities')) return capabilitiesResponse()
			expect(String(url)).toMatch(/\/open\/v2\/flowcharts\/mixed\/operations$/)
			expect(JSON.parse(String(init?.body))).toMatchObject({ contractVersion: 2, dryRun: true })
			return queue.shift()!
		} })
		try {
			const run = () => client.callTool({ name: 'gimimind_edit_flowchart', arguments: fixture.request })
			expect((await run()).structuredContent).toMatchObject(fixture.response)
			expect(JSON.parse(getFirstText(await run()))).toMatchObject({ currentRevision: 'new', operationIndex: 0, fieldPath: 'operations.0' })
			expect((await run()).isError).toBe(true)
			expect(getFirstText(await run())).not.toContain('redacted')
		} finally { await close() }
	})
})
