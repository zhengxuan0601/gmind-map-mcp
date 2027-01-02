import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'))
const c1 = fixture('c1')
const c2 = fixture('c2')
const c3 = fixture('c3')
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const include = ['base', 'style', 'canvasConfig', 'richText', 'media', 'overlays', 'geometry', 'containers']

async function legacyClients (a, owner, connectClient) {
	// Use local client snapshots with the same SDK.
	const sizes = {}
	for (const rev of ['v0.2.0', 'cd747b7', 'fb303db', 'v0.3.1']) {
		const { call, client } = await connectClient(new StdioClientTransport({
			command: process.execPath, args: ['--import', 'tsx', resolve(process.env.LAB_CLIENTS, rev, 'src/index.ts')],
			env: { GIMIMIND_API_BASE_URL: a.base, GIMIMIND_API_TOKEN: owner }
		}))
		for (const kind of ['mindmap', 'flowchart']) {
			const flow = kind === 'flowchart'
			const { mindId, mapId } = await call('create_' + kind, flow
				? { nodes: [{ id: 'start', text: 'Legacy' }] }
				: { tree: { text: 'Legacy' } })
			const doc = { mindId, mapId }
			const before = await call('get_diagram', doc)
			assert.equal(before.kind, kind)
			const { id } = flow ? before.nodes[0] : before.root
			const result = await call('edit_' + kind, {
				...doc, expectedRevision: before.revision,
				operations: [{ type: flow ? 'updateNode' : 'rename', id, text: rev }]
			})
			assert.ok(result.changed)
			const after = await call('get_diagram', doc)
			assert.equal((flow ? after.nodes.find(n => n.id === id) : after.root).text, rev)
			assert.equal(after.revision, result.revision)
			assert.equal(after.containers, undefined)
		}
		const { tools } = await client.listTools()
		sizes[rev] = bytes(tools)
		console.log('Release legacy Stdio create/read/edit/reread mindmap + flowchart PASS', rev, tools.length)
		await client.close()
	}
	assert.ok(sizes.fb303db <= sizes.cd747b7 * 1.25, 'TC-REG-05 C1 tools/list growth')
	console.log('Release historical tools bytes', JSON.stringify(sizes))
}

export async function releaseMatrix ({ a, tokens, api, ipc, effects, redis, connectClient, ownerMcp, uploadPersonal }) {
	const { owner, reader, other, revoked, readOnly, shareOnly } = tokens
	const read = mapId => api(a, owner, 'minds/mixed/outline?mapId=' + mapId, null)
	const mind = await read('first')
	const flow = await read('refund')
	const op = (operation, isFlow = false) => [
		'v2/' + (isFlow ? 'flowcharts' : 'minds') + '/mixed/operations',
		{ mapId: isFlow ? 'refund' : 'first', expectedRevision: isFlow ? flow.revision : mind.revision, operations: [operation] }
	]
	const update = properties => op({ type: 'update', id: 'task', properties })
	const probes = {
		canvasSpec: ['catalog?section=markers', null],
		canvasC1Node: update({ latex: 'x+y' }),
		canvasC1Canvas: op({ type: 'canvasConfig', id: 'cfg', gloabConfig: { compact: true } }),
		canvasC1Sheet: ['v2/minds/mixed/sheets', { action: 'create', kind: 'mindmap', name: '检测画布' }],
		canvasC2RichText: update({ textRuns: [{ text: '退款阻塞任务', style: { fontWeight: 'bold' } }] }),
		canvasC2Media: update({ image: { source: 'sticker', assetKey: 'sticker:business/target' } }),
		canvasC2Overlay: op({ type: 'updateAnnotation', id: 'task', text: '标注' }),
		canvasC3FreeTopic: op({ type: 'addFreeTopic', id: 'ft', text: '独立', pos: { x: 160, y: 80 } }),
		canvasC3Container: op({ type: 'addCanvasArea', id: 'area', bounds: c3.canvasAreaSample.bounds }),
		canvasC3FlowchartFull: op({ type: 'addPool', id: 'p', title: 'Pool', orientation: 'vertical', lanes: [{ id: 'l', title: 'Lane' }] }, true)
	}
	const request = (token, key, expected, preview = false) => {
		const [path, body] = probes[key]
		return api(a, token, path, body && {
			contractVersion: 2, requestId: randomUUID(), ...body, ...(preview && body.operations ? { dryRun: true } : {})
		}, expected)
	}
	const keys = Object.keys(probes)
	const phase = key => key === 'canvasSpec' ? 1 : Number(key.match(/^canvasC([1-3])/)[1])
	const profiles = Array.from({ length: 8 }, (_, mask) => keys.filter(key => mask & (1 << (phase(key) - 1))))
	profiles.push(...keys.map(key => [key]), keys)
	let blocked = 0
	let offTools
	for (const [index, enabled] of profiles.entries()) {
		await redis.del('open:api:rate:owner')
		for (const key of keys) {
			const flag = key.replace(/[A-Z]/g, letter => '_' + letter).toUpperCase()
			await ipc(a, flag + '=' + Number(enabled.includes(key)))
		}
		const { features } = await api(a, owner, 'capabilities', null)
		for (const key of keys) assert.equal(features[key], enabled.includes(key), key)
		if (index === 0) offTools = (await ownerMcp.listTools()).tools
		if (index === 1 || index === 7) assert.deepEqual((await ownerMcp.listTools()).tools, offTools)
		const before = await effects(a, 'mixed')
		for (const key of keys.filter(k => !enabled.includes(k))) {
			const result = await request(owner, key, [400, 403])
			assert.equal(result.errorCode, 'FEATURE_UNAVAILABLE', key)
			blocked++
		}
		assert.deepEqual(await effects(a, 'mixed'), before)
		if (index === 0) {
			if (process.env.LAB_CLIENTS) await legacyClients(a, owner, connectClient)
			else console.log('Release historical clients SKIPPED: set LAB_CLIENTS to local source archives')
		}
		for (const key of enabled) {
			if (key === 'canvasC1Sheet' && enabled.length !== 1) continue
			const result = await request(owner, key, 200, true)
			if (probes[key][1]?.operations) {
				assert.ok(result.planId, key)
				// Discard this positive probe's unused preview in the isolated Redis.
				const plan = 'open:plan:' + result.planId
				await redis.zrem('open:plans:owner', plan)
				await redis.del(plan)
			}
			if (key === 'canvasC1Sheet') assert.ok(result.mapId)
		}
	}
	assert.equal(blocked, 130)
	console.log('Release switches PASS', { combinations: 8, individual: 10, blocked, offToolsBytes: bytes(offTools) })
	const before = await effects(a, 'mixed')
	for (const [token, status] of [[reader, 403], [other, 404], [revoked, 401], [readOnly, 403], [shareOnly, 403]]) {
		for (const key of keys.slice(1)) await request(token, key, status)
	}
	const prepare = () => ({ requestId: randomUUID(), contractVersion: 2, purpose: 'image', format: 'png', size: 128 })
	for (const [token, status] of [[readOnly, 403], [shareOnly, 403], [revoked, 401]]) {
		await api(a, token, 'v2/files', prepare(), status)
	}
	assert.deepEqual(await effects(a, 'mixed'), before)
	// Account-scoped prepare/finish must remain usable for personal uploads.
	for (const token of [reader, other]) {
		const file = await api(a, token, 'v2/files', prepare())
		assert.ok(file.fileId)
		await api(a, owner, 'v2/files/' + file.fileId + '/finish', { contractVersion: 2 }, 404)
	}
	const assets = []
	for (const [token, status] of [[reader, 403], [other, 404]]) {
		const file = await uploadPersonal(token)
		assert.equal(file.state, 'ready')
		assets.push({token, assetId: file.assetId})
		const checkpoint = await effects(a, 'mixed')
		const [path, body] = update({ image: { source: 'upload', assetId: file.assetId, position: 'right', width: 48 } })
		const input = { contractVersion: 2, requestId: randomUUID(), ...body }
		await api(a, token, path, input, status)
		await api(a, owner, path, { ...input, requestId: randomUUID() }, 404)
		assert.deepEqual(await effects(a, 'mixed'), checkpoint)
	}
	const after = await effects(a, 'mixed')
	assert.deepEqual(after.mind, before.mind)
	assert.deepEqual(after.updates, before.updates)
	assert.deepEqual(after.snapshots, before.snapshots)
	assert.deepEqual(after.metrics, before.metrics)
	// The same account can bind its own upload to its own newly created document.
	for (const {token, assetId} of assets) {
		const {call, client} = await connectClient(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', resolve('src/index.ts')], env: { GIMIMIND_API_BASE_URL: a.base, GIMIMIND_API_TOKEN: token } }))
		try {
			const doc = await call('create_mindmap', { tree: { text: 'Personal upload', image: { source: 'upload', assetId, position: 'right', width: 48 } } })
			const result = await call('get_diagram', { mindId: doc.mindId, mapId: doc.mapId, include: ['media'] })
			assert.ok(result.nodes.some(node => node.imageInfo?.assetId === assetId))
		} finally { await client.close() }
	}
	console.log('Release roles PASS 9 writes x 5 roles, account image upload & own-document binding allowed, restricted binding/cross-account asset denied without side effects.')
	await redis.del('open:api:rate:owner')
}

export async function releaseMind ({ own, mindId, mapId, snapshot, revision, rootId, richNodeId, uploadNodeId, assetId }) {
	const doc = { mindId, mapId }
	const read = () => own('get_diagram', { ...doc, include })
	const state = () => snapshot(mapId)
	async function edit (operations, preview = false) {
		const args = { ...doc, expectedRevision: revision, operations }
		if (preview) {
			const before = await state()
			const plan = await own('edit_mindmap', { ...args, dryRun: true })
			assert.ok(plan.planId)
			assert.deepEqual(await state(), before)
			args.planId = plan.planId
		}
		const result = await own('edit_mindmap', args)
		assert.ok(result.changed)
		revision = result.revision
		return result
	}
	async function undo (changeId) {
		const args = { ...doc, changeId, mode: 'undoChange', expectedRevision: revision }
		const { planId } = await own('restore_history', { ...args, dryRun: true })
		revision = (await own('restore_history', { ...args, dryRun: false, planId })).revision
	}
	const group = await edit([
		{ type: 'canvasConfig', id: 'cfg', gloabConfig: c1.canvasConfigOp.gloabConfig },
		{ type: 'add', id: 'styled', text: '联合验收', parentId: rootId, index: 3, properties: {
			customStyle: c1.fullStyle, childrenLayout: c1.childrenLayout, ...c1.numbering
		} },
		{ type: 'add', id: 'media', text: '附图', parentId: 'styled', index: 0, properties: {
			latex: c1.latexValid, image: { source: 'upload', assetId, position: 'left', width: 64 }
		} }
	])
	const { styled, media } = group.idMapping
	for (const operation of [{ type: 'delete', id: media }, { type: 'delete', id: styled, mode: 'onlySelf' }]) {
		const before = await state()
		await own('edit_mindmap', { ...doc, operations: [operation], expectedRevision: revision }, 'PREVIEW_REQUIRED')
		const deletion = await edit([operation], true)
		const current = await read()
		assert.ok(!current.nodes.some(n => n.id === operation.id))
		if (operation.mode) assert.equal(current.nodes.find(n => n.id === media).parentId, rootId)
		await undo(deletion.changeId)
		assert.deepEqual(await state(), before)
	}
	const border = (await read()).overlays.outBorders[0]
	const overlay = await edit([
		{ type: 'updateAnnotation', id: richNodeId, text: '审核', style: c2.annotationStyle },
		{ type: 'upsertSummary', summaryId: 'summary', startTopicId: richNodeId, endTopicId: uploadNodeId, text: '联合概要', style: c2.summaryStyle },
		{ type: 'upsertOutBorder', outBorderId: border.outBorderId, style: c2.outBorderStyle },
		{ type: 'upsertRelation', relationId: 'link', sourceId: richNodeId, targetId: uploadNodeId, text: '复核', style: c2.relationStyle1 }
	])
	const relationId = overlay.idMapping.link
	const initial = (await read()).overlays
	assert.deepEqual(initial.annotations[0].style, c2.annotationStyle)
	assert.deepEqual(initial.summaries[0].style, c2.summaryStyle)
	assert.deepEqual(initial.outBorders[0].style, c2.outBorderStyle)
	assert.deepEqual(initial.relations.find(r => r.relationId === relationId).style, c2.relationStyle1)
	await edit([{ type: 'reverseRelation', relationId }])
	const color = textColor => [{ type: 'update', id: styled, properties: { customStyle: { textColor } } }]
	const patch = await edit(color('#334455'))
	await edit([{ type: 'update', id: styled, properties: { comment: '保留后写备注' } }])
	await undo(patch.changeId)
	const restored = await read()
	const node = restored.nodes.find(n => n.id === styled)
	assert.deepEqual(node.customStyle, c1.fullStyle)
	assert.equal(node.commentMarkdown, '保留后写备注')
	assert.equal(node.childSerial, c1.numbering.childSerial)
	assert.deepEqual(node.childrenLayout, c1.childrenLayout)
	assert.equal(restored.nodes.find(n => n.id === media).latex, c1.latexValid)
	assert.equal(restored.nodes.find(n => n.id === media).imageInfo.assetId, assetId)
	const rich = restored.nodes.find(n => n.id === richNodeId)
	assert.equal(rich.textRuns[0].style.fontWeight, 'bold')
	assert.match(rich.commentMarkdown, /C3混合文档备注/)
	assert.equal(rich.imageInfo.assetKey, 'sticker:business/target')
	assert.equal(restored.canvasConfig.gloabConfig.watermark.text, '评审稿')
	const reversed = restored.overlays.relations.find(r => r.relationId === relationId)
	assert.deepEqual([reversed.sourceId, reversed.targetId], [uploadNodeId, richNodeId])
	const earlier = await edit(color('#112233'))
	await edit(color(c1.fullStyle.textColor))
	const beforeConflict = await state()
	await own('restore_history', { ...doc, changeId: earlier.changeId, mode: 'undoChange', expectedRevision: revision, dryRun: true }, 'UNDO_CONFLICT')
	assert.deepEqual(await state(), beforeConflict)
	assert.equal((await read()).revision, revision, 'mixed document revision after undo conflict')
	console.log('Release mixed PASS full style, numbering, layout, config, runs, markdown, formula, sticker, upload, 4 overlays, reverse, media/onlySelf undo, field undo and conflict')
	return revision
}

export async function releaseSizes ({ own, ownerMcp, tools, catalog, mindId, sheets }) {
	const resources = {}
	for (const { uri } of (await ownerMcp.listResources()).resources) {
		const [{ text }] = (await ownerMcp.readResource({ uri })).contents
		assert.equal(JSON.parse(text).source, 'server')
		resources[uri.split('/').at(-1)] = Buffer.byteLength(text)
	}
	assert.equal(Object.keys(resources).length, 7)
	const diagrams = {}
	for (const [name, mapId] of Object.entries(sheets)) {
		const base = await own('get_diagram', { mindId, mapId })
		const full = await own('get_diagram', { mindId, mapId, include })
		if (name === 'flow') {
			const node = full.nodes.find(n => n.text === '核心审批')
			assert.deepEqual(node.pos, { x: 310, y: 100 })
			assert.ok(Number.isInteger(node.zIndex))
			const style = { ...c3.flowchartNodeStyleSample, shape: 'rect', width: 180, flowchartHeight: 96, flowchartRotation: 45 }
			for (const [key, value] of Object.entries(style)) assert.equal(node.customStyle[key], value, key)
		}
		assert.equal(base.revision, full.revision)
		assert.equal(base.containers, undefined)
		assert.equal(base.overlays, undefined)
		assert.ok(full.containers && full.overlays && full.canvasConfig)
		assert.equal(full.hasMore, false)
		diagrams[name] = { default: bytes(base), full: bytes(full), nodes: [base.returnedNodeCount, full.returnedNodeCount] }
	}
	console.log('Release bytes', JSON.stringify({
		tools: bytes(tools), inputs: bytes(tools.map(t => t.inputSchema)), catalog: bytes(catalog), resources, diagrams
	}))
}

export async function releaseTiming (own, revision) {
	const doc = { mindId: 'bigdoc', mapId: 'big_m_sheet' }
	const samples = []
	for (let batch = 0; batch < 21; batch++) {
		const operations = Array.from({ length: 10 }, (_, i) => ({
			type: 'update', id: 'bm_' + (i + 50),
			properties: { customStyle: { textColor: batch % 2 ? '#235678' : '#324567' }, comment: '性能测试' + batch }
		}))
		const start = performance.now()
		const result = await own('edit_mindmap', { ...doc, operations, expectedRevision: revision })
		const elapsed = performance.now() - start
		assert.equal(result.changes.updatedNodes, 10)
		assert.equal(result.nodeCount, 375)
		revision = result.revision
		if (batch) samples.push(+elapsed.toFixed(2))
	}
	const check = await own('get_diagram', { ...doc, rootId: 'bm_50', include: ['richText'] })
	assert.equal(check.nodes.find(n => n.id === 'bm_50').commentMarkdown, '性能测试20')
	const sorted = [...samples].sort((a, b) => a - b)
	console.log('Release timing ms', JSON.stringify({
		samples, min: sorted[0], median: (sorted[9] + sorted[10]) / 2,
		mean: +(samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(2), p95: sorted[18], max: sorted[19]
	}))
}
