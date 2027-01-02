import { releaseMatrix, releaseMind, releaseSizes, releaseTiming } from './canvasRelease.mjs'
import assert from 'node:assert/strict'
import { fork, spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { deflateSync } from 'node:zlib'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startHttpServer } from '../dist/server/http.js'

const [lab, server, web, mysqlBin, redisBin, chrome] = process.argv.slice(2)
if (!lab || !server || !web || !mysqlBin || !redisBin || !chrome || !existsSync(chrome)) {
	throw Error('Usage: node tests/isolatedCanvasC3Lab.mjs <labDir> <serverDir> <frontDistClient> <mysqld> <redis-server> <chrome>')
}

const requireS = createRequire(join(server, 'package.json'))
const mysql = requireS('mysql2/promise')
const Redis = requireS('ioredis')
const puppeteer = chrome ? requireS('puppeteer-core') : null
const c3 = JSON.parse(readFileSync(new URL('./fixtures/c3.json', import.meta.url), 'utf8'))

const secret = randomBytes(24).toString('hex')
const database = 'v02_' + randomBytes(8).toString('hex')
const host = '127.0.0.1'
const directory = resolve(lab, 'db')
const processes = []
const clients = []
let conn, redis, httpServer, browser, sqlProcess
let verifiedDatabase = false

const port = 39000 + Math.floor(Math.random() * 4000)

function makeValidPng16x16 () {
	const crcTable = new Uint32Array(256)
	for (let n = 0; n < 256; n++) {
		let c = n
		for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
		crcTable[n] = c >>> 0
	}
	const crc32 = buf => {
		let c = 0xffffffff
		for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
		return (c ^ 0xffffffff) >>> 0
	}
	const chunk = (type, data) => {
		const t = Buffer.from(type, 'ascii')
		const len = Buffer.alloc(4)
		len.writeUInt32BE(data.length, 0)
		const crc = Buffer.alloc(4)
		crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
		return Buffer.concat([len, t, data, crc])
	}
	const width = 16, height = 16
	const ihdr = Buffer.alloc(13)
	ihdr.writeUInt32BE(width, 0)
	ihdr.writeUInt32BE(height, 4)
	ihdr[8] = 8
	ihdr[9] = 6
	const raw = Buffer.alloc((width * 4 + 1) * height)
	for (let y = 0; y < height; y++) {
		const rowStart = y * (width * 4 + 1)
		raw[rowStart] = 0
		for (let x = 0; x < width; x++) {
			const off = rowStart + 1 + x * 4
			raw[off] = 37
			raw[off + 1] = 99
			raw[off + 2] = 235
			raw[off + 3] = 255
		}
	}
	const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function start (bin, args) {
	const proc = spawn(bin, args, { windowsHide: true, cwd: lab, stdio: ['ignore', 'ignore', 'inherit'] })
	processes.push(proc)
	return proc
}

async function startNest (init, c1Enabled, c2Enabled, c3Enabled) {
	const child = fork(resolve(server, 'test/open/v02Lab.ts'), [], {
		execArgv: ['-r', requireS.resolve('ts-node/register/transpile-only'), '-r', requireS.resolve('tsconfig-paths/register')],
		cwd: lab,
		windowsHide: true,
		stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
		env: {
			...process.env,
			TS_NODE_PROJECT: join(server, 'tsconfig.json'),
			LAB_LEGACY: '0',
			LAB_INIT: init ? '1' : '0',
			LAB_DB: database,
			LAB_V03: '1',
			LAB_C1: c1Enabled ? '1' : '0',
			LAB_C2: c2Enabled ? '1' : '0',
			LAB_C3: c3Enabled ? '1' : '0',
			LAB_STORE: join(lab, 'private'),
			LAB_MYSQL: String(port),
			LAB_REDIS: String(port + 1),
			LAB_WEB: web,
			LAB_CHROME: chrome || '',
			LAB_SECRET: secret,
			MIND_FRONT_URL: 'http://127.0.0.1'
		}
	})
	processes.push(child)
	const done = once(child, 'exit').then(() => { throw Error('Nest host exited prematurely') })
	const [info] = await Promise.race([once(child, 'message'), done])
	return { ...info, child }
}

async function ipc (inst, msg) {
	inst.child.send(msg)
	const [reply] = await once(inst.child, 'message')
	return reply
}

async function connectClient (transport) {
	const client = new Client({ name: 'c3-lab', version: '1.0.0' })
	clients.push(client)
	await client.connect(transport)
	const call = async (name, args = {}, expectedErrorCode) => {
		const response = await client.callTool({ name: 'gimimind_' + name, arguments: args })
		if (response.isError) {
			const err = JSON.parse(response.content[0].text)
			if (err.errorCode !== expectedErrorCode) {
				throw Error(`${name} failed unexpectedly: ${JSON.stringify(err)}`)
			}
			return err
		}
		assert.ok(!expectedErrorCode, `${name} expected error ${expectedErrorCode}, got success`)
		assert.ok(response.structuredContent, `${name} missing structuredContent`)
		return response.structuredContent
	}
	return { client, call }
}

const api = async (inst, token, path, body, expected = 200) => {
	const response = await fetch(inst.base + '/open/' + path, {
		method: body !== null ? 'POST' : 'GET',
		headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
		body: body !== null ? JSON.stringify(body) : undefined
	})
	const raw = await response.text()
	const json = JSON.parse(raw)
	const allowed = [expected].flat()
	if (!allowed.some(code => (code === 200 && response.ok) || response.status === code)) {
		throw Error(`${path} status=${response.status} expected=${JSON.stringify(allowed)} body=${raw}`)
	}
	return response.ok ? json.data : json
}

async function uploadPng (inst, token, bytes) {
	const digest = createHash('sha256').update(bytes).digest('hex')
	const prep = await api(inst, token, 'v2/files', {
		contractVersion: 2,
		requestId: randomUUID(),
		purpose: 'image',
		format: 'png',
		size: bytes.length,
		digest
	}, 200)
	const chunkSize = prep.chunkSize || 524288
	for (let part = 0; part * chunkSize < bytes.length; part++) {
		const slice = bytes.subarray(part * chunkSize, (part + 1) * chunkSize)
		const putRes = await fetch(`${inst.base}/open/v2/files/${prep.fileId}/parts/${part}`, {
			method: 'PUT',
			headers: { authorization: 'Bearer ' + token, 'content-type': 'application/octet-stream' },
			body: slice
		})
		assert.equal(putRes.status, 200, `part ${part} upload failed: ${await putRes.text()}`)
	}
	const finished = await api(inst, token, `v2/files/${prep.fileId}/finish`, { contractVersion: 2 }, 200)
	assert.ok(finished.assetId)
	return finished
}

async function run () {
	const initProc = start(mysqlBin, ['--no-defaults', '--initialize-insecure', '--datadir=' + directory])
	assert.equal((await once(initProc, 'exit'))[0], 0)
	sqlProcess = start(mysqlBin, ['--no-defaults', '--datadir=' + directory, '--port=' + port, '--bind-address=' + host, '--mysqlx=0', '--console'])
	start(redisBin, ['--port', String(port + 1), '--bind', host, '--requirepass', secret, '--save', '', '--appendonly', 'no'])
	for (let i = 0; i < 60; i++) {
		try {
			conn = await mysql.createConnection({ host, port, user: 'root' })
			break
		} catch {
			await delay(500)
		}
	}
	assert.ok(conn, 'MySQL failed to start')
	assert.equal(resolve((await conn.query('SELECT @@datadir AS dir'))[0][0].dir).toLowerCase(), directory.toLowerCase())
	verifiedDatabase = true
	await conn.query('CREATE DATABASE ' + database)
	redis = new Redis({ host, port: port + 1, password: secret })
	assert.equal(await redis.ping(), 'PONG')

	// =========================================================================
	// PHASE 1: C3 OFF (C1=ON, C2=ON, C3=OFF) — TC-REG-01, TC-REG-02, TC-REG-03, TC-REG-09
	// =========================================================================
	const offInst = await startNest(true, true, true, false)
	const { owner, editor, reader, other, revoked, shareOnly, readOnly } = offInst.tokens
	const capsOff = await api(offInst, owner, 'capabilities', null, 200)
	assert.equal(capsOff.features.canvasC3FreeTopic, false)
	assert.equal(capsOff.features.canvasC3Container, false)
	assert.equal(capsOff.features.canvasC3FlowchartFull, false)

	const effects = async (inst, id) => {
		const query = async (sql, params) => (await conn.query(sql, params))[0]
		return {
			mind: await query('SELECT SHA2(mind_json,256) digest FROM ' + database + '.mind WHERE id=?', [id]),
			snapshots: await query('SELECT map_id, sequence, SHA2(snapshot,256) digest, SHA2(state_vector,256) vector FROM ' + database + '.mind_yjs_snapshot WHERE mind_id=? ORDER BY map_id', [id]),
			updates: await query('SELECT map_id, sequence, SHA2(encoded_update,256) digest FROM ' + database + '.mind_yjs_update_log WHERE mind_id=? ORDER BY map_id, sequence', [id]),
			counts: await Promise.all(['open_request', 'open_change', 'open_change_patch', 'mind_history', 'open_file'].map(table => query('SELECT COUNT(*) n FROM ' + database + '.' + table))),
			metrics: await ipc(inst, 'metrics')
		}
	}
	// TC-REG-02: all C3 ops & projections rejected with FEATURE_UNAVAILABLE when C3=OFF
	const offGeo = await api(offInst, owner, `minds/mixed/outline?mapId=first&include=${encodeURIComponent(JSON.stringify(['geometry']))}`, null, 400)
	assert.equal(offGeo.errorCode, 'FEATURE_UNAVAILABLE')
	const offCont = await api(offInst, owner, `minds/mixed/outline?mapId=first&include=${encodeURIComponent(JSON.stringify(['containers']))}`, null, 400)
	assert.equal(offCont.errorCode, 'FEATURE_UNAVAILABLE')
	const baseMindOutline = await api(offInst, owner, 'minds/mixed/outline?mapId=first', null, 200)
	const offFree = await api(offInst, owner, 'v2/minds/mixed/operations', {
		contractVersion: 2, requestId: randomUUID(), mapId: 'first', expectedRevision: baseMindOutline.revision,
		operations: [{ type: 'addFreeTopic', id: 'ft1', text: '独立', pos: { x: 100, y: 100 } }]
	}, 400)
	assert.equal(offFree.errorCode, 'FEATURE_UNAVAILABLE')
	const offArea = await api(offInst, owner, 'v2/minds/mixed/operations', {
		contractVersion: 2, requestId: randomUUID(), mapId: 'first', expectedRevision: baseMindOutline.revision,
		operations: [{ type: 'addCanvasArea', id: 'a1', bounds: c3.canvasAreaSample.bounds }]
	}, 400)
	assert.equal(offArea.errorCode, 'FEATURE_UNAVAILABLE')

	const baseFlowOutline = await api(offInst, owner, 'minds/mixed/outline?mapId=refund', null, 200)
	const offPool = await api(offInst, owner, 'v2/flowcharts/mixed/operations', {
		contractVersion: 2, requestId: randomUUID(), mapId: 'refund', expectedRevision: baseFlowOutline.revision,
		operations: [{ type: 'addPool', id: 'p1', title: 'P', orientation: 'vertical', lanes: [{ id: 'l1', title: 'L1' }] }]
	}, 400)
	assert.equal(offPool.errorCode, 'FEATURE_UNAVAILABLE')

	const disabled = async (inst, doc, mind, flow) => {
		const before = await effects(inst, doc)
		const areas = [
			{ type: 'addCanvasArea', id: 'area', bounds: c3.canvasAreaSample.bounds },
			{ type: 'updateCanvasArea', id: 'area', title: 'T' },
			{ type: 'deleteCanvasArea', id: 'area' }
		]
		const pos = { x: 1, y: 2 }
		const cases = [
			['minds', mind, [
				{ type: 'addFreeTopic', id: 't', text: 'T', pos }, { type: 'updateFreeTopic', id: 't', pos },
				{ type: 'attachFreeTopic', id: 't', parentId: 'p', index: 0 }, { type: 'detachToFreeTopic', id: 't', pos },
				{ type: 'matrixHeader', id: 'h', headerIndex: 0, action: 'delete' }, ...areas
			]],
			['flowcharts', flow, [
				...areas, { type: 'duplicateNode', id: 't', newId: 'n' }, { type: 'copyNodeStyle', sourceId: 't', targetIds: ['n'] },
				{ type: 'reverseEdge', edgeId: 'e', from: 't' }, { type: 'resetEdgeRoute', edgeId: 'e', from: 't' },
				{ type: 'deleteStepAndReconnect', id: 't' }, { type: 'addCompartmentNode', id: 'c', text: 'C' },
				{ type: 'updateCompartment', nodeId: 'c', stereotype: 'T' },
				{ type: 'addPool', id: 'p', title: 'P', orientation: 'vertical', lanes: [{ id: 'l', title: 'L' }] },
				{ type: 'updatePool', poolId: 'p', title: 'Q' }, { type: 'deletePool', poolId: 'p' },
				{ type: 'updateLane', laneId: 'l', collapsed: true }, { type: 'reorderLanes', poolId: 'p', laneIds: ['l'] },
				{ type: 'addLane', id: 'l', title: 'L', size: 100 }, { type: 'addNode', id: 'n', text: 'N', pos },
				{ type: 'updateNode', id: 't', rotation: 45 }, { type: 'addEdge', from: 't', to: 'n', sourcePort: 'top' },
				{ type: 'updateEdge', edgeId: 'e', from: 't', style: { isAnimated: true } }
			]]
		]
		for (const [kind, target, ops] of cases) {
			for (const op of ops) {
				const error = await api(inst, owner, 'v2/' + kind + '/' + doc + '/operations', {
					contractVersion: 2, requestId: randomUUID(), ...target, operations: [op]
				}, 400)
				assert.equal(error.errorCode, 'FEATURE_UNAVAILABLE', JSON.stringify(op))
			}
		}
		assert.deepEqual(await effects(inst, doc), before)
		console.log('C3 disabled, no persisted changes or broadcasts:', cases[0][2].length + cases[1][2].length)
	}
	await disabled(offInst, 'mixed', { mapId: 'first', expectedRevision: baseMindOutline.revision }, { mapId: 'refund', expectedRevision: baseFlowOutline.revision })
	await redis.del('open:api:rate:owner')
	// TC-REG-09: legacy single-pool flowchart ops (addLane without poolId, renameLane, addGroup, updateGroup, deleteGroup, deleteLane) 100% compatible with C3 OFF!
	const legacyFlow1 = await api(offInst, owner, 'v2/flowcharts/mixed/operations', {
		contractVersion: 2, requestId: randomUUID(), mapId: 'refund', expectedRevision: baseFlowOutline.revision,
		operations: [
			{ type: 'addLane', id: 'leg_l1', title: '旧泳道1' },
			{ type: 'addLane', id: 'leg_l2', title: '旧泳道2' },
			{ type: 'renameLane', id: 'leg_l1', title: '旧泳道1改' },
			{ type: 'addGroup', id: 'leg_g1', title: '旧分组', nodeIds: ['reject'] },
			{ type: 'updateGroup', id: 'leg_g1', title: '旧分组改' }
		]
	}, 200)
	assert.equal(legacyFlow1.changed, true)
	const legacyFlowDelPlan = await api(offInst, owner, 'v2/flowcharts/mixed/operations', {
		contractVersion: 2, requestId: randomUUID(), mapId: 'refund', expectedRevision: legacyFlow1.revision, dryRun: true,
		operations: [
			{ type: 'deleteGroup', id: legacyFlow1.idMapping.leg_g1 },
			{ type: 'deleteLane', id: legacyFlow1.idMapping.leg_l2 },
			{ type: 'deleteLane', id: legacyFlow1.idMapping.leg_l1 }
		]
	}, 200)
	await api(offInst, owner, 'v2/flowcharts/mixed/operations', {
		contractVersion: 2, requestId: randomUUID(), mapId: 'refund', expectedRevision: legacyFlow1.revision, planId: legacyFlowDelPlan.planId,
		operations: [
			{ type: 'deleteGroup', id: legacyFlow1.idMapping.leg_g1 },
			{ type: 'deleteLane', id: legacyFlow1.idMapping.leg_l2 },
			{ type: 'deleteLane', id: legacyFlow1.idMapping.leg_l1 }
		]
	}, 200)

	// TC-REG-03: legacy /api/v1/open/* path still rejects C3 ops cleanly
	const legacyPathRes = await api(offInst, owner, 'minds/mixed/operations', {
		mapId: 'first', operations: [{ type: 'addFreeTopic', id: 'ft', text: 'x', pos: { x: 0, y: 0 } }]
	}, 400)
	assert.equal(legacyPathRes.errorCode, 'FEATURE_UNAVAILABLE')

	console.log('TC-REG-01, TC-REG-02, TC-REG-03, TC-REG-09 (C3 OFF) PASS')
	offInst.child.kill()
	await once(offInst.child, 'exit').catch(() => undefined)
	await redis.del('open:api:rate:owner')

	// =========================================================================
	// PHASE 2: DUAL INSTANCES WITH C1+C2+C3 ON + STDIO/HTTP MCP + L3 CHROME
	// =========================================================================
	const a = await startNest(false, true, true, true)
	const b = await startNest(false, true, true, true)

	// Three-repo SHA-256 verification of canvasSpec.json and c3.json
	const hashFile = p => createHash('sha256').update(readFileSync(p)).digest('hex')
	const frontRoot = resolve(web, '../..')
	const mcpRoot = resolve(import.meta.dirname, '..')
	const specHashes = [
		hashFile(join(frontRoot, 'src/pages/mind-map/config/canvasSpec.json')),
		hashFile(join(server, 'src/module/open/spec/canvasSpec.json')),
		hashFile(join(mcpRoot, 'src/catalog/canvasSpec.json'))
	]
	assert.equal(specHashes[0], specHashes[1])
	assert.equal(specHashes[1], specHashes[2])
	const c3Hashes = [
		hashFile(join(frontRoot, 'tests/c3.json')),
		hashFile(join(server, 'test/open/c3.json')),
		hashFile(join(mcpRoot, 'tests/fixtures/c3.json'))
	]
	assert.equal(c3Hashes[0], c3Hashes[1])
	assert.equal(c3Hashes[1], c3Hashes[2])
	console.log('THREE-REPO SHA256 VERIFIED:', { canvasSpec: specHashes[0], c3Fixture: c3Hashes[0] })

	const stdioTransport = new StdioClientTransport({
		command: process.execPath,
		args: [resolve(mcpRoot, 'dist/index.js')],
		env: { ...process.env, GIMIMIND_API_BASE_URL: a.base, GIMIMIND_API_TOKEN: owner }
	})
	const { client: ownerMcp, call: own } = await connectClient(stdioTransport)

	httpServer = await startHttpServer({ host, port: 0, apiBaseUrl: b.base, tokenCacheTtlMs: 0 })
	const httpAddr = httpServer.address()
	const httpTransport = new StreamableHTTPClientTransport(new URL(`http://${host}:${httpAddr.port}/mcp`), {
		requestInit: { headers: { Authorization: 'Bearer ' + editor } }
	})
	const { call: ed } = await connectClient(httpTransport)

	await releaseMatrix({ a, tokens: offInst.tokens, api, ipc, effects, redis, connectClient, ownerMcp, uploadPersonal: token => uploadPng(a, token, makeValidPng16x16()) })

	// Verify that a second legacy addLane also resolves the single pool with C3 on.
	const legacyOn = await own('get_diagram', { mindId: 'mixed', mapId: 'refund' })
	await own('edit_flowchart', {
		mindId: 'mixed', mapId: 'refund', expectedRevision: legacyOn.revision,
		operations: [{ type: 'addLane', id: 'oldA', title: 'A' }, { type: 'addLane', id: 'oldB', title: 'B' }]
	})
	const legacyPools = (await own('get_diagram', { mindId: 'mixed', mapId: 'refund', include: ['containers'] })).containers.swimlanes
	assert.equal(legacyPools.length, 1)
	assert.deepEqual(legacyPools[0].lanes.map(l => l.title), ['A', 'B'])
	console.log('TC-REG-09: legacy addLane without poolId, C3 on, one pool / two lanes')

	// TC-REG-05: tools/list schema size < 120 KiB
	const { tools } = await ownerMcp.listTools()
	const schemaBytes = Buffer.byteLength(JSON.stringify(tools), 'utf8')
	assert.ok(schemaBytes < 120 * 1024, `tools/list schema too large: ${schemaBytes}`)
	console.log('TC-REG-05 PASS:', { toolCount: tools.length, schemaBytes })

	// Upload a real PNG via prepare_file(purpose='image') for TC-C3-06 & TC-C3-12
	const pngBytes = makeValidPng16x16()
	const uploadedPng = await uploadPng(a, owner, pngBytes)

	// =========================================================================
	// CREATE MIXED 3-SHEET DOCUMENT FOR TC-C3-01..09 & TC-C3-12
	// Sheet 1: Mindmap (FreeTopic + CanvasArea + C2 Rich/Media/Overlays)
	// Sheet 2: Matrix (matrix-row)
	// Sheet 3: Flowchart (2 pools + CompartmentBlock + Rotated Rich Node + Styled Edge)
	// =========================================================================
	const createdDoc = await own('create_mindmap', {
		name: 'C3全能力混合验证文档',
		structure: 'mindMap-defaultSkeleton',
		theme: 'nordic-0',
		tree: {
			text: 'C3总控中心',
			children: [
				{
					text: '可脱离分支',
					customStyle: { backgroundColor: '#fef3c7' },
					childrenLayout: { skeleton: 'orgChart-defaultSkeleton' },
					children: [{ text: '分支子项1', customStyle: { textColor: '#2563eb' } }, { text: '分支子项2' }]
				},
				{
					text: '富内容基准节点',
					textRuns: [{ text: '富内容', style: { fontWeight: 'bold', color: '#2563eb' } }, { text: '基准节点' }],
					commentMarkdown: '**C3混合文档备注**\n\n- 覆盖自由主题与分区',
					image: { source: 'sticker', assetKey: 'sticker:business/target', position: 'left' }
				},
				{
					text: '上传图节点',
					image: { source: 'upload', assetId: uploadedPng.assetId, position: 'right', width: 96 }
				}
			]
		}
	})
	const mindId = createdDoc.mindId
	const sheet1Id = createdDoc.mapId
	const snapshot = mapId => ipc(a, 'c3Snapshot:' + mindId + ':' + mapId)
	let metaRev = createdDoc.metadataRevision
	let s1Rev = createdDoc.revision

	// Create Sheet 2 (Matrix row) & Sheet 3 (Flowchart) & Sheet 4 (Matrix column)
	const sheet2 = await own('manage_sheet', { mindId, action: 'create', kind: 'mindmap', name: 'C3矩阵画布', structure: 'matrix-row', theme: 'forest-0' })
	metaRev = sheet2.metadataRevision
	const sheet2Id = sheet2.mapId
	let s2Rev = sheet2.revision

	const sheet3 = await own('manage_sheet', { mindId, action: 'create', kind: 'flowchart', name: 'C3完整流程图', theme: 'code-0', direction: 'TB' })
	metaRev = sheet3.metadataRevision
	const sheet3Id = sheet3.mapId
	let s3Rev = sheet3.revision

	const sheet4 = await own('manage_sheet', { mindId, action: 'create', kind: 'mindmap', name: 'C3列矩阵验证', structure: 'matrix-column', theme: 'nordic-0' })
	metaRev = sheet4.metadataRevision
	const sheet4Id = sheet4.mapId
	let s4Rev = sheet4.revision

	// =========================================================================
	// TC-C3-01 & TC-C3-02: Free Topic create, update, detach, attach, undo & anti-cases
	// =========================================================================
	const s1Read = await own('get_diagram', { mindId, mapId: sheet1Id, include: ['base', 'style', 'geometry'] })
	const rootId = s1Read.nodes[0].id
	const detachBranchId = s1Read.nodes.find(n => n.text === '可脱离分支').id
	const richNodeId = s1Read.nodes.find(n => n.text === '富内容基准节点').id
	const uploadNodeId = s1Read.nodes.find(n => n.text === '上传图节点').id

	// Add free topic + child + update pos/direction + overlay on Sheet 1
	const ftStep = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [
			{
				type: 'addFreeTopic',
				id: 'ft_main',
				text: c3.freeTopicSample.text,
				pos: c3.freeTopicSample.pos,
				skeleton: c3.freeTopicSample.skeleton,
				direction: c3.freeTopicSample.direction
			},
			{ type: 'add', id: 'ft_sub', parentId: 'ft_main', text: '自由主题子项', index: 0 },
			{
				type: 'updateFreeTopic',
				id: 'ft_main',
				pos: c3.freeTopicSample.updatedPos,
				direction: c3.freeTopicSample.updatedDirection
			},
			{ type: 'updateAnnotation', id: richNodeId, text: 'C3标注气泡', style: { backgroundColor: '#fef3c7' } },
			{ type: 'upsertOutBorder', startTopicId: richNodeId, endTopicId: uploadNodeId, text: '富内容组', style: { lineStyle: 'dashed', backgroundColor: '#2563eb' } }
		]
	})
	s1Rev = ftStep.revision
	const ftMainId = ftStep.idMapping.ft_main

	// Detach ordinary branch -> free topic -> attach back -> undo detach
	const branch = async () => (await snapshot(sheet1Id)).rootTopic.children.find(n => n._id === detachBranchId)
	const originalBranch = await branch()
	assert.equal(originalBranch.children.length, 2)
	const detachStep = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'detachToFreeTopic', id: detachBranchId, pos: { x: -380, y: 220 } }]
	})
	s1Rev = detachStep.revision
	const afterDetachGeo = await own('get_diagram', { mindId, mapId: sheet1Id, include: ['geometry', 'style'] })
	const detachedProj = afterDetachGeo.nodes.find(n => n.id === detachBranchId)
	assert.equal(detachedProj.isFreeTopic, true)
	assert.equal(detachedProj.skeleton, 'orgChart-defaultSkeleton')
	assert.equal(detachedProj.childrenLayout, null)
	assert.deepEqual((await branch()).children, originalBranch.children)
	assert.deepEqual((await branch()).customStyle, originalBranch.customStyle)

	const attachStep = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'attachFreeTopic', id: detachBranchId, parentId: rootId, index: 0 }]
	})
	s1Rev = attachStep.revision
	const afterAttachGeo = await own('get_diagram', { mindId, mapId: sheet1Id, include: ['geometry', 'style'] })
	const attachedProj = afterAttachGeo.nodes.find(n => n.id === detachBranchId)
	assert.equal(attachedProj.isFreeTopic, false)
	assert.deepEqual(attachedProj.childrenLayout, { skeleton: 'orgChart-defaultSkeleton' })

	// Undo attach -> restores detached state, then re-attach cleanly
	const undoAttachPlan = await own('restore_history', { mindId, mapId: sheet1Id, changeId: attachStep.changeId, mode: 'undoChange', dryRun: true, expectedRevision: s1Rev })
	const undoAttachDone = await own('restore_history', { mindId, mapId: sheet1Id, changeId: attachStep.changeId, mode: 'undoChange', dryRun: false, expectedRevision: s1Rev, planId: undoAttachPlan.planId })
	s1Rev = undoAttachDone.revision
	const afterUndoAttach = await own('get_diagram', { mindId, mapId: sheet1Id, include: ['geometry'] })
	assert.equal(afterUndoAttach.nodes.find(n => n.id === detachBranchId).isFreeTopic, true)
	const reattach = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'attachFreeTopic', id: detachBranchId, parentId: rootId, index: 0 }]
	})
	s1Rev = reattach.revision
	assert.deepEqual(await branch(), originalBranch)

	// TC-C3-02 anti-cases via MCP & HTTP API
	await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'addFreeTopic', id: 'bad_ft', text: '越界', pos: { x: 999999, y: 0 } }]
	}, 'INVALID_ARGUMENT')
	await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'updateFreeTopic', id: detachBranchId, pos: { x: 10, y: 10 } }]
	}, 'INVALID_ARGUMENT')
	await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'detachToFreeTopic', id: rootId, pos: { x: 10, y: 10 } }]
	}, 'INVALID_ARGUMENT')
	console.log('TC-C3-01 & TC-C3-02 PASS')

	// =========================================================================
	// TC-C3-03: Mindmap CanvasArea style, layering, delete (preview) & undo
	// =========================================================================
	const areaCreate = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [
			{ type: 'addCanvasArea', id: 'ca_bg', title: '底区', bounds: { x: 50, y: 50, width: 200, height: 150 } },
			{ type: 'addCanvasArea', id: 'ca_main', title: c3.canvasAreaSample.title, bounds: c3.canvasAreaSample.bounds }
		]
	})
	s1Rev = areaCreate.revision
	const caMainId = areaCreate.idMapping.ca_main

	const areaUpdate = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{
			type: 'updateCanvasArea',
			id: caMainId,
			style: c3.canvasAreaSample.style,
			layerAction: 'bottom'
		}]
	})
	s1Rev = areaUpdate.revision

	// deleteCanvasArea without planId -> PREVIEW_REQUIRED
	await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'deleteCanvasArea', id: caMainId }]
	}, 'PREVIEW_REQUIRED')

	const areaDelPlan = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev, dryRun: true,
		operations: [{ type: 'deleteCanvasArea', id: caMainId }]
	})
	const areaDelCommit = await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev, planId: areaDelPlan.planId,
		operations: [{ type: 'deleteCanvasArea', id: caMainId }]
	})
	s1Rev = areaDelCommit.revision

	// Undo deleteCanvasArea -> restores styled area for Chrome rendering
	const areaUndoPlan = await own('restore_history', { mindId, mapId: sheet1Id, changeId: areaDelCommit.changeId, mode: 'undoChange', dryRun: true, expectedRevision: s1Rev })
	const areaUndoCommit = await own('restore_history', { mindId, mapId: sheet1Id, changeId: areaDelCommit.changeId, mode: 'undoChange', dryRun: false, expectedRevision: s1Rev, planId: areaUndoPlan.planId })
	s1Rev = areaUndoCommit.revision
	const s1Containers = await own('get_diagram', { mindId, mapId: sheet1Id, include: ['containers'] })
	const restoredArea = s1Containers.containers.canvasAreas.find(item => item.id === caMainId)
	assert.ok(restoredArea)
	assert.equal(restoredArea.style.strokeStyle, 'dashed-dot')
	assert.equal(restoredArea.style.isAnimated, true)
	console.log('TC-C3-03 PASS')
	await redis.del('open:api:rate:owner')
	s1Rev = await releaseMind({
		own, mindId, mapId: sheet1Id, snapshot, revision: s1Rev, rootId, richNodeId, uploadNodeId, assetId: uploadedPng.assetId
	})
	await redis.del('open:api:rate:owner')

	// =========================================================================
	// TC-C3-04: Matrix row & column header lifecycle, delete+undo & boundary protection
	// =========================================================================
	const s2Outline = await own('get_diagram', { mindId, mapId: sheet2Id, include: ['containers'] })
	const s2RootId = s2Outline.nodes[0].id
	const s2Init = await own('edit_mindmap', {
		mindId, mapId: sheet2Id, expectedRevision: s2Rev,
		operations: [
			{ type: 'add', id: 'm_row1', parentId: s2RootId, text: '产品线A', index: 0 },
			{ type: 'add', id: 'm_cell1', parentId: 'm_row1', text: '需求评审', index: 0 },
			{ type: 'add', id: 'm_cell2', parentId: 'm_row1', text: '研发实现', index: 1 },
			{ type: 'matrixHeader', id: 'mh_ins_b', action: 'insertBefore', headerIndex: 0, title: '前置准备' },
			{ type: 'matrixHeader', id: 'mh_ins_a', action: 'insertAfter', headerIndex: 1, title: c3.matrixHeadersSample.row.insertTitle },
			{ type: 'matrixHeader', id: 'mh_ren', action: 'rename', headerIndex: 2, title: c3.matrixHeadersSample.row.renamedTitle },
			{ type: 'matrixHeader', id: 'mh_mv1', action: 'movePrev', headerIndex: 2 },
			{ type: 'matrixHeader', id: 'mh_mv2', action: 'moveNext', headerIndex: 1 }
		]
	})
	s2Rev = s2Init.revision
	const s2AfterHeaders = await own('get_diagram', { mindId, mapId: sheet2Id, include: ['containers'] })
	assert.equal(s2AfterHeaders.containers.matrix.orientation, 'row')
	assert.equal(s2AfterHeaders.containers.matrix.headers.length, 5)
	assert.equal(s2AfterHeaders.containers.matrix.headers[2].title, c3.matrixHeadersSample.row.renamedTitle)

	// matrixHeader delete requires dryRun + planId
	await own('edit_mindmap', {
		mindId, mapId: sheet2Id, expectedRevision: s2Rev,
		operations: [{ type: 'matrixHeader', id: 'mh_del', action: 'delete', headerIndex: 0 }]
	}, 'PREVIEW_REQUIRED')
	const mhDelPlan = await own('edit_mindmap', {
		mindId, mapId: sheet2Id, expectedRevision: s2Rev, dryRun: true,
		operations: [{ type: 'matrixHeader', id: 'mh_del', action: 'delete', headerIndex: 0 }]
	})
	const mhDelCommit = await own('edit_mindmap', {
		mindId, mapId: sheet2Id, expectedRevision: s2Rev, planId: mhDelPlan.planId,
		operations: [{ type: 'matrixHeader', id: 'mh_del', action: 'delete', headerIndex: 0 }]
	})
	s2Rev = mhDelCommit.revision
	const mhUndoPlan = await own('restore_history', { mindId, mapId: sheet2Id, changeId: mhDelCommit.changeId, mode: 'undoChange', dryRun: true, expectedRevision: s2Rev })
	const mhUndoDone = await own('restore_history', { mindId, mapId: sheet2Id, changeId: mhDelCommit.changeId, mode: 'undoChange', dryRun: false, expectedRevision: s2Rev, planId: mhUndoPlan.planId })
	s2Rev = mhUndoDone.revision

	// On matrix-column sheet4: delete down to 1 header and verify last header delete -> INVALID_MATRIX_OPERATION
	const columnDoc = { mindId, mapId: sheet4Id }
	const inserted = await own('edit_mindmap', {
		...columnDoc, expectedRevision: s4Rev,
		operations: [
			{ type: 'matrixHeader', id: 'col_insert', action: 'insertAfter', headerIndex: 0, title: c3.matrixHeadersSample.column.insertTitle },
			{ type: 'matrixHeader', id: 'col_move', action: 'movePrev', headerIndex: 1 }
		]
	})
	const columns = await own('get_diagram', { ...columnDoc, include: ['containers'] })
	assert.equal(columns.containers.matrix.headers[0].title, c3.matrixHeadersSample.column.insertTitle)
	const removeColumn = { ...columnDoc, expectedRevision: inserted.revision, operations: [{ type: 'matrixHeader', id: 'col_delete', action: 'delete', headerIndex: 0 }] }
	const planned = await own('edit_mindmap', { ...removeColumn, dryRun: true })
	s4Rev = (await own('edit_mindmap', { ...removeColumn, planId: planned.planId })).revision
	assert.equal((await own('get_diagram', { ...columnDoc, include: ['containers'] })).containers.matrix.headers.length, 3)
	console.log('Release matrix-column insert/move/delete PASS')
	const s4DelPlan = await own('edit_mindmap', {
		mindId, mapId: sheet4Id, expectedRevision: s4Rev, dryRun: true,
		operations: [
			{ type: 'matrixHeader', id: 'c_del1', action: 'delete', headerIndex: 0 },
			{ type: 'matrixHeader', id: 'c_del2', action: 'delete', headerIndex: 0 }
		]
	})
	const s4DelCommit = await own('edit_mindmap', {
		mindId, mapId: sheet4Id, expectedRevision: s4Rev, planId: s4DelPlan.planId,
		operations: [
			{ type: 'matrixHeader', id: 'c_del1', action: 'delete', headerIndex: 0 },
			{ type: 'matrixHeader', id: 'c_del2', action: 'delete', headerIndex: 0 }
		]
	})
	s4Rev = s4DelCommit.revision
	await own('edit_mindmap', {
		mindId, mapId: sheet4Id, expectedRevision: s4Rev, dryRun: true,
		operations: [{ type: 'matrixHeader', id: 'c_del3', action: 'delete', headerIndex: 0 }]
	}, 'INVALID_MATRIX_OPERATION')

	const columnTitle = c3.matrixHeadersSample.column.renamedTitle
	const namedColumn = await own('edit_mindmap', {
		mindId, mapId: sheet4Id, expectedRevision: s4Rev,
		operations: [{ type: 'matrixHeader', id: 'rename_last', headerIndex: 0, action: 'rename', title: columnTitle }]
	})
	s4Rev = namedColumn.revision
	// Non-matrix Sheet 1 rejects matrixHeader with INVALID_MATRIX_OPERATION
	await own('edit_mindmap', {
		mindId, mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'matrixHeader', id: 'bad_mh', action: 'insertAfter', headerIndex: 0 }]
	}, 'INVALID_MATRIX_OPERATION')
	console.log('TC-C3-04 PASS')

	// =========================================================================
	// TC-C3-05, TC-C3-06, TC-C3-07, TC-C3-08, TC-C3-09 on Sheet 3 (Flowchart)
	// =========================================================================
	const flowBuild = await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [
			// TC-C3-09: 2 pools (vertical + horizontal)
			{
				type: 'addPool',
				id: 'pool_v',
				title: '业务纵向泳池',
				orientation: 'vertical',
				pos: { x: 0, y: 0 },
				lanes: [
					{ id: 'vl1', title: '需求方', size: 240 },
					{ id: 'vl2', title: '研发方', size: 240 },
					{ id: 'vl3', title: '测试方', size: 220 }
				],
				style: c3.poolStyleSample
			},
			{
				type: 'addPool',
				id: 'pool_h',
				title: '外围横向泳池',
				orientation: 'horizontal',
				lanes: [
					{ id: 'hl1', title: '消息队列', size: 150 },
					{ id: 'hl2', title: '对象存储', size: 150 }
				]
			},
			// TC-C3-05 & TC-C3-06: rich flowchart nodes with exact pos, width, height, rotation, styles & rich content
			{
				type: 'addNode',
				id: 'fn_start',
				text: '流程启动',
				shape: 'ellipticRect',
				laneId: 'vl1',
				pos: { x: 80, y: 100 },
				width: 150,
				height: 60
			},
			{
				type: 'addNode',
				id: 'fn_mid',
				text: '核心审批',
				shape: 'rect',
				laneId: 'vl2',
				pos: { x: 310, y: 100 },
				width: 180,
				height: 96,
				rotation: 45,
				layerAction: 'top',
				customStyle: c3.flowchartNodeStyleSample,
				textRuns: [{ text: '核心', style: { fontWeight: 'bold', color: '#e53935' } }, { text: '审批' }],
				commentMarkdown: '**流程图节点备注**\n\n1. 核对风控分数',
				annotation: { text: '重点环节', customStyle: { backgroundColor: '#fef3c7' } },
				tag: 'P0;审批',
				tagLayout: 'vertical',
				marks: [{ type: 'youxianji', icon: 'icon-number1' }],
				isTask: true,
				taskProgress: 75,
				showTaskDetails: true,
				taskNote: '风控通过',
				latex: '\\frac{x+y}{2}',
				image: { source: 'upload', assetId: uploadedPng.assetId, position: 'left', width: 48 }
			},
			{
				type: 'addNode',
				id: 'fn_end',
				text: '归档完成',
				shape: 'ellipticRect',
				laneId: 'vl2',
				pos: { x: 320, y: 290 },
				width: 160,
				height: 60
			},
			{ type: 'duplicateNode', id: 'fn_end', newId: 'fn_dup', offset: { x: 20, y: 100 } },
			{ type: 'copyNodeStyle', sourceId: 'fn_mid', targetIds: ['fn_end'] },
			// TC-C3-07: styled edge with explicit ports & controllers
			{
				type: 'addEdge',
				id: 'fe_1',
				from: 'fn_start',
				to: 'fn_mid',
				label: '提交审批',
				sourcePort: 'right',
				targetPort: 'left',
				sourceController: { x: 20, y: 0 },
				style: c3.flowchartEdgeStyleSample
			},
			{
				type: 'addEdge',
				id: 'fe_2',
				from: 'fn_mid',
				to: 'fn_end',
				label: '审批通过',
				sourcePort: 'bottom',
				targetPort: 'top'
			},
			// TC-C3-08: Compartment block node
			{
				type: 'addCompartmentNode',
				id: 'comp_1',
				text: 'OrderEntity',
				preset: 'sysmlBlock',
				pos: { x: 100, y: 360 },
				sections: [
					{ id: 'cg1', type: 'group', text: c3.compartmentSample.groupTitle },
					{ id: 'cr1', type: 'row', text: c3.compartmentSample.row1.text, height: c3.compartmentSample.row1.height, customStyle: c3.compartmentSample.row1.customStyle }
				]
			},
			{
				type: 'updateCompartment',
				nodeId: 'comp_1',
				sectionOps: [
					{ op: 'addSection', id: 'cr2', type: 'row', text: c3.compartmentSample.row2.text, height: c3.compartmentSample.row2.height, customStyle: c3.compartmentSample.row2.customStyle },
					{ op: 'updateSection', sectionId: 'cr1', height: 38, customStyle: { backgroundColor: '#e0f2fe', align: 'flex-start' } },
					{ op: 'moveSection', sectionId: 'cr2', index: 1 },
					{ op: 'addSection', id: 'cg2', type: 'group', text: 'operations' },
					{ op: 'addSection', id: 'cr3', type: 'row', text: 'approve()', height: 32, customStyle: { backgroundColor: '#fef3c7', fontWeight: 'bold' } }
				]
			},
			// Update pool & lane styles + collapse vl3 + reorder lanes + addCanvasArea on flowchart
			{ type: 'updatePool', poolId: 'pool_h', style: { headerFill: '#0f766e', radius: 8 } },
			{ type: 'updateLane', laneId: 'vl3', size: 200, collapsed: true, style: c3.laneStyleSample },
			{ type: 'addLane', id: 'hl3', title: '日志审计', poolId: 'pool_h', index: 1, size: 140 },
			{ type: 'reorderLanes', poolId: 'pool_h', laneIds: ['hl1', 'hl3', 'hl2'] },
			{ type: 'addCanvasArea', id: 'fca1', title: '核心交易区', bounds: { x: 50, y: 70, width: 470, height: 290 }, style: c3.canvasAreaSample.style }
		]
	})
	s3Rev = flowBuild.revision
	const fnStartId = flowBuild.idMapping.fn_start
	const fnMidId = flowBuild.idMapping.fn_mid
	const fnEndId = flowBuild.idMapping.fn_end
	const fe1Id = flowBuild.idMapping.fe_1
	const comp1Id = flowBuild.idMapping.comp_1
	const poolVId = flowBuild.idMapping.pool_v
	const poolHId = flowBuild.idMapping.pool_h

	await redis.del('open:api:rate:owner')
	const effectsBefore = await effects(a, mindId)
	const unchanged = [sheet1Id, sheet3Id, sheet4Id]
	const originals = []
	for (const mapId of unchanged) originals.push(await snapshot(mapId))
	// A syntactically valid JSON number can overflow to Infinity when parsed.
	const overflow = await fetch(a.base + '/open/v2/flowcharts/' + mindId + '/operations', {
		method: 'POST', headers: { authorization: 'Bearer ' + owner, 'content-type': 'application/json' },
		body: JSON.stringify({
			contractVersion: 2, requestId: randomUUID(), mapId: sheet3Id, expectedRevision: s3Rev,
			operations: [{ type: 'updateNode', id: fnMidId, rotation: 'overflow' }]
		}).replace('"overflow"', '1e999')
	})
	assert.equal(overflow.status, 400)
	assert.equal((await overflow.json()).errorCode, 'INVALID_ARGUMENT')
	const invalidFlow = [
		{ pos: { x: 50001, y: 0 } }, { pos: { x: null, y: 0 } }, { width: -1 }, { height: -1 },
		{ rotation: 405 }, { rotation: -361 }, { customStyle: { flowchartRotation: 361 } }
	]
	for (const fields of invalidFlow) {
		const error = await api(a, owner, 'v2/flowcharts/' + mindId + '/operations', {
			contractVersion: 2, requestId: randomUUID(), mapId: sheet3Id, expectedRevision: s3Rev,
			operations: [{ type: 'updateNode', id: fnStartId, text: '不应保存' }, { type: 'updateNode', id: fnMidId, ...fields }]
		}, 400)
		assert.equal(error.errorCode, 'INVALID_ARGUMENT')
		assert.match(error.fieldPath ?? error.errorDetails?.fieldPath, /^operations\.1\./)
	}
	for (const [kind, mapId, expectedRevision, op, code] of [
		['minds', sheet1Id, s1Rev, { type: 'matrixHeader', id: 'h', action: 'delete', headerIndex: 0 }, 'INVALID_MATRIX_OPERATION'],
		['minds', sheet4Id, s4Rev, { type: 'matrixHeader', id: 'h', action: 'delete', headerIndex: 0 }, 'INVALID_MATRIX_OPERATION'],
		['flowcharts', sheet3Id, s3Rev, { type: 'updateCompartment', nodeId: fnMidId, stereotype: 'bad' }, 'INVALID_COMPARTMENT_OPERATION']
	]) {
		const error = await api(a, owner, 'v2/' + kind + '/' + mindId + '/operations', {
			contractVersion: 2, requestId: randomUUID(), mapId, expectedRevision, operations: [op]
		}, 400)
		assert.equal(error.errorCode, code)
	}
	for (const [i, mapId] of unchanged.entries()) assert.deepEqual(await snapshot(mapId), originals[i])
	assert.deepEqual(await effects(a, mindId), effectsBefore)
	console.log('Invalid geometry/matrix/compartment: DB, Yjs, logs, receipts, patches and broadcasts unchanged')

	// TC-C3-07: reverseEdge + resetEdgeRoute + deleteStepAndReconnect + undo
	const flowData = async () => {
		const { rootTopic, swimlanes, canvasAreas } = await snapshot(sheet3Id)
		return { rootTopic, swimlanes, canvasAreas }
	}
	const beforeReverse = await flowData()
	const reverse = { mindId, mapId: sheet3Id, expectedRevision: s3Rev, operations: [{ type: 'reverseEdge', edgeId: fe1Id, from: fnStartId }] }
	const preview = await own('edit_flowchart', { ...reverse, dryRun: true })
	assert.ok(preview.planId)
	assert.deepEqual(await flowData(), beforeReverse)
	const reversed = await own('edit_flowchart', { ...reverse, planId: preview.planId })
	const reversedEdge = (await flowData()).rootTopic.children.find(n => n._id === fnMidId).relations.find(r => r.relationId === fe1Id)
	assert.equal(reversedEdge.targetInfo.id, fnStartId)
	assert.deepEqual(reversedEdge.targetInfo.controller, { x: 20, y: 0 })
	const undo = { mindId, mapId: sheet3Id, expectedRevision: reversed.revision, mode: 'undoChange', changeId: reversed.changeId }
	const reversePlan = await own('restore_history', { ...undo, dryRun: true })
	s3Rev = (await own('restore_history', { ...undo, dryRun: false, planId: reversePlan.planId })).revision
	assert.deepEqual(await flowData(), beforeReverse)
	const edgeOps = await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [
			{ type: 'reverseEdge', edgeId: fe1Id, from: fnStartId },
			{ type: 'resetEdgeRoute', edgeId: fe1Id, from: fnMidId },
			{ type: 'reverseEdge', edgeId: fe1Id, from: fnMidId }
		]
	})
	s3Rev = edgeOps.revision

	const beforeDelete = await flowData()
	// deleteStepAndReconnect requires preview
	await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'deleteStepAndReconnect', id: fnMidId }]
	}, 'PREVIEW_REQUIRED')
	const delStepPlan = await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev, dryRun: true,
		operations: [{ type: 'deleteStepAndReconnect', id: fnMidId }]
	})
	assert.deepEqual(await flowData(), beforeDelete)
	const delStepCommit = await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev, planId: delStepPlan.planId,
		operations: [{ type: 'deleteStepAndReconnect', id: fnMidId }]
	})
	s3Rev = delStepCommit.revision
	const afterDelStep = await own('get_diagram', { mindId, mapId: sheet3Id, include: ['geometry'] })
	assert.equal(afterDelStep.nodes.find(n => n.id === fnMidId), undefined)
	assert.ok(afterDelStep.edges.some(e => e.from === fnStartId && e.to === fnEndId))

	// Undo deleteStepAndReconnect -> restores fnMid and both edges
	const undoStepPlan = await own('restore_history', { mindId, mapId: sheet3Id, changeId: delStepCommit.changeId, mode: 'undoChange', dryRun: true, expectedRevision: s3Rev })
	const undoStepDone = await own('restore_history', { mindId, mapId: sheet3Id, changeId: delStepCommit.changeId, mode: 'undoChange', dryRun: false, expectedRevision: s3Rev, planId: undoStepPlan.planId })
	s3Rev = undoStepDone.revision
	assert.deepEqual(await flowData(), beforeDelete)
	console.log('Yjs preview and undo exact: reverseEdge, deleteStepAndReconnect')

	// TC-C3-08 anti-case: updateCompartment on non-compartment rect node -> INVALID_COMPARTMENT_OPERATION
	await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'updateCompartment', nodeId: fnStartId, stereotype: 'bad' }]
	}, 'INVALID_COMPARTMENT_OPERATION')

	// TC-C3-09 anti-case: multi-pool addLane without poolId fails; deletePool requires preview & undoes cleanly
	await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'addLane', id: 'no_pool_lane', title: '无泳池归属' }]
	}, 'INVALID_FLOWCHART_OPERATION')
	const delPoolPlan = await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev, dryRun: true,
		operations: [{ type: 'deletePool', poolId: poolHId }]
	})
	const delPoolCommit = await own('edit_flowchart', {
		mindId, mapId: sheet3Id, expectedRevision: s3Rev, planId: delPoolPlan.planId,
		operations: [{ type: 'deletePool', poolId: poolHId }]
	})
	s3Rev = delPoolCommit.revision
	const undoPoolPlan = await own('restore_history', { mindId, mapId: sheet3Id, changeId: delPoolCommit.changeId, mode: 'undoChange', dryRun: true, expectedRevision: s3Rev })
	const undoPoolDone = await own('restore_history', { mindId, mapId: sheet3Id, changeId: delPoolCommit.changeId, mode: 'undoChange', dryRun: false, expectedRevision: s3Rev, planId: undoPoolPlan.planId })
	s3Rev = undoPoolDone.revision
	assert.deepEqual(await flowData(), beforeDelete)
	console.log('TC-C3-05, TC-C3-06, TC-C3-07, TC-C3-08, TC-C3-09 PASS')
	await redis.del('open:api:rate:owner')

	// =========================================================================
	// TC-C3-10: geometry/containers projections vs default + 126 KiB adaptive pagination
	// =========================================================================
	const defaultFlow = await own('get_diagram', { mindId, mapId: sheet3Id })
	assert.equal(defaultFlow.containers, undefined)
	const fullFlow = await own('get_diagram', { mindId, mapId: sheet3Id, include: ['geometry', 'containers', 'style', 'richText', 'media'] })
	assert.equal(fullFlow.containers.swimlanes.length, 2)
	assert.equal(fullFlow.containers.canvasAreas.length, 1)
	const midNodeProj = fullFlow.nodes.find(n => n.id === fnMidId)
	assert.equal(midNodeProj.rotation, 45)
	assert.equal(midNodeProj.width, 180)
	assert.equal(midNodeProj.height, 96)
	assert.equal(midNodeProj.imageInfo.assetId, uploadedPng.assetId)
	const compNodeProj = fullFlow.nodes.find(n => n.id === comp1Id)
	assert.equal(compNodeProj.compartmentBlock.stereotype, '«block»')
	assert.equal(compNodeProj.compartmentBlock.sections.length, 5)

	await releaseSizes({
		own, ownerMcp, tools, catalog: await api(a, owner, 'catalog', null),
		mindId, sheets: { mind: sheet1Id, row: sheet2Id, flow: sheet3Id, column: sheet4Id }
	})
	await redis.del('open:api:rate:owner')
	// Adaptive >126 KiB paging check on a dense 2-pool + 3-area + 25-node flowchart with large comments
	const denseDoc = await own('create_flowchart', {
		name: 'TC-C3-10分页测试图',
		nodes: Array.from({ length: 25 }, (_, i) => ({ id: `dn_${i}`, text: `密集节点_${i}`, shape: 'rect' })),
		edges: []
	})
	const denseRead0 = await own('get_diagram', { mindId: denseDoc.mindId, mapId: denseDoc.mapId, include: ['base'] })
	const longNote = '详'.repeat(1800)
	let denseRev = denseRead0.revision
	for (let start = 0; start < denseRead0.nodes.length; start += 8) {
		const slice = denseRead0.nodes.slice(start, start + 8)
		const batch = await own('edit_flowchart', {
			mindId: denseDoc.mindId, mapId: denseDoc.mapId, expectedRevision: denseRev,
			operations: slice.map(n => ({ type: 'updateNode', id: n.id, comment: longNote }))
		})
		assert.equal(batch.changed, true)
		denseRev = batch.revision
	}
	const denseEnrich = await own('edit_flowchart', {
		mindId: denseDoc.mindId, mapId: denseDoc.mapId, expectedRevision: denseRev,
		operations: [
			{ type: 'addPool', id: 'dp1', title: 'P1', orientation: 'vertical', lanes: [{ id: 'dl1', title: 'L1' }] },
			{ type: 'addPool', id: 'dp2', title: 'P2', orientation: 'horizontal', lanes: [{ id: 'dl2', title: 'L2' }] },
			{ type: 'addCanvasArea', id: 'da1', title: 'A1', bounds: { x: 0, y: 0, width: 200, height: 200 } },
			{ type: 'addCanvasArea', id: 'da2', title: 'A2', bounds: { x: 240, y: 0, width: 200, height: 200 } },
			{ type: 'addCanvasArea', id: 'da3', title: 'A3', bounds: { x: 480, y: 0, width: 200, height: 200 } }
		]
	})
	assert.equal(denseEnrich.changed, true)
	const densePage1 = await own('get_diagram', {
		mindId: denseDoc.mindId, mapId: denseDoc.mapId, limit: 50,
		fields: ['text', 'comment', 'customStyle'],
		include: ['geometry', 'containers', 'style', 'richText']
	})
	assert.equal(densePage1.hasMore, true, 'Dense >126KiB projection should auto-paginate')
	assert.ok(densePage1.nextCursor)
	assert.ok(Buffer.byteLength(JSON.stringify(densePage1), 'utf8') <= 131072)
	const densePage2 = await own('get_diagram', {
		mindId: denseDoc.mindId, mapId: denseDoc.mapId, limit: 50, cursor: densePage1.nextCursor,
		fields: ['text', 'comment', 'customStyle'],
		include: ['geometry', 'containers', 'style', 'richText']
	})
	assert.ok(densePage2.returnedNodeCount > 0)
	console.log('TC-C3-10 PASS:', { page1Nodes: densePage1.returnedNodeCount, page2Nodes: densePage2.returnedNodeCount })

	// =========================================================================
	// TC-REG-10: Role permission matrix on C3 endpoints + Editor via HTTP MCP (instance B)
	// =========================================================================
	await redis.del('open:api:rate:owner')
	const readOnlyRead = await api(a, readOnly, `minds/${mindId}/outline?mapId=${sheet3Id}&include=${encodeURIComponent(JSON.stringify(['geometry', 'containers']))}`, null, 200)
	assert.equal(readOnlyRead.containers.swimlanes.length, 2)
	await api(a, readOnly, `v2/flowcharts/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'updateNode', id: fnStartId, rotation: 15 }]
	}, 403)
	await api(a, other, `v2/flowcharts/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'updateNode', id: fnStartId, rotation: 15 }]
	}, 404)
	await api(a, revoked, `v2/flowcharts/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'updateNode', id: fnStartId, rotation: 15 }]
	}, 401)
	await api(a, shareOnly, `v2/flowcharts/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'updateNode', id: fnStartId, rotation: 15 }]
	}, 403)
	// On shared 'mixed' doc: reader (Viewer) can read with 200 and gets 403 on C3 write; editor via HTTP MCP (instance B) succeeds!
	const mixedFlow = await api(b, editor, 'minds/mixed/outline?mapId=refund', null, 200)
	await api(a, reader, `minds/mixed/outline?mapId=refund&include=${encodeURIComponent(JSON.stringify(['geometry', 'containers']))}`, null, 200)
	await api(a, reader, 'v2/flowcharts/mixed/operations', {
		contractVersion: 2, requestId: randomUUID(), mapId: 'refund', expectedRevision: mixedFlow.revision,
		operations: [{ type: 'updateNode', id: 'reject', rotation: 30 }]
	}, 403)
	for (const [token, mapId, expected] of [[other, 'refund', 404], [reader, 'missing', 404], [reader, 'refund', 404]]) {
		const fields = token === reader && mapId === 'refund' ? { text: 'legacy' } : { rotation: 30 }
		await api(a, token, 'v2/flowcharts/mixed/operations', {
			contractVersion: 2, requestId: randomUUID(), mapId, expectedRevision: mixedFlow.revision,
			operations: [{ type: 'updateNode', id: 'reject', ...fields }]
		}, expected)
	}
	const editorCrossInst = await ed('edit_flowchart', {
		mindId: 'mixed', mapId: 'refund', expectedRevision: mixedFlow.revision,
		operations: [{ type: 'updateNode', id: 'reject', pos: { x: 120, y: 120 }, rotation: 30 }]
	})
	assert.equal(editorCrossInst.changed, true)
	console.log('TC-REG-10 PASS (cross-instance HTTP MCP Editor=200, ReadOnly=403/200, Viewer=403/200, legacy Viewer=404, Outsider=404, Revoked=401, ShareOnly=403)')

	// =========================================================================
	// TC-C3-11: Oversized canvas largeEdit tiered policy (350-node mindmap + 150-node flowchart)
	// =========================================================================
	await redis.del('open:api:rate:owner')
	const bigMindMap = {
		name: '超限导图350',
		id: 'big_m_sheet',
		skeleton: 'mindMap-defaultSkeleton',
		theme: 'rainbow-0',
		eventTransform: null,
		gloabConfig: { showComments: false, flowchartMode: false, backgroundTexture: 'none' },
		createTime: new Date().toISOString(),
		rootTopic: {
			_id: 'bm_root', text: '大导图根', isRoot: true, expand: true, childCount: 349, customStyle: null,
			children: Array.from({ length: 349 }, (_, i) => ({
				_id: `bm_${i}`, text: `大节点${i}`, children: [], expand: true, childCount: 0, isRoot: false, customStyle: { fontFamily: null }
			}))
		}
	}
	const bigFlowMap = {
		name: '超限流程图150',
		id: 'big_f_sheet',
		skeleton: 'flowchart-defaultSkeleton',
		theme: 'code-0',
		flowchartDirection: 'TB',
		eventTransform: null,
		gloabConfig: { showComments: false, flowchartMode: true, centerTopicHidden: true, backgroundTexture: 'engineering-grid' },
		createTime: new Date().toISOString(),
		rootTopic: {
			_id: 'bf_root', text: '大流程图', isRoot: true, expand: true, childCount: 150, customStyle: null,
			children: Array.from({ length: 150 }, (_, i) => ({
				_id: `bf_${i}`, text: `步${i}`, children: [], expand: true, childCount: 0, isRoot: false,
				pos: { x: (i % 15) * 180, y: Math.floor(i / 15) * 100 }, zIndex: i + 1,
				customStyle: { shape: 'rect', width: 128, widthMode: 'outer', flowchartMinWidth: 128, flowchartMinHeight: 56 },
				relations: []
			}))
		}
	}
	await conn.query(
		`INSERT INTO ${database}.mind (id, user_id, name, mind_json, delete_flag, create_time, update_time) VALUES ('bigdoc', 'owner', '超限验证文档', ?, 0, NOW(), NOW())`,
		[JSON.stringify([bigMindMap, bigFlowMap])]
	)
	const bigMRead = await own('get_diagram', { mindId: 'bigdoc', mapId: 'big_m_sheet', limit: 10 })
	assert.equal(bigMRead.totalNodeCount, 350)
	const start15 = performance.now()
	// ① 10 style+comment updates + 5 adds -> succeeds!
	const bigOk = await own('edit_mindmap', {
		mindId: 'bigdoc', mapId: 'big_m_sheet', expectedRevision: bigMRead.revision,
		operations: [
			...Array.from({ length: 10 }, (_, i) => ({ type: 'update', id: `bm_${i}`, properties: { customStyle: { backgroundColor: '#eff6ff' }, comment: '局部备注' } })),
			...Array.from({ length: 5 }, (_, i) => ({ type: 'add', id: `bm_add_${i}`, parentId: 'bm_root', text: `增量${i}`, index: i }))
		]
	})
	const batch15 = performance.now() - start15
	assert.equal(bigOk.changed, true)
	assert.equal(bigOk.nodeCount, 355)
	const start50 = performance.now()
	const atLimit = await own('edit_mindmap', {
		mindId: 'bigdoc', mapId: 'big_m_sheet', expectedRevision: bigOk.revision,
		operations: [
			...Array.from({ length: 30 }, (_, i) => ({ type: 'update', id: 'bm_' + i, properties: { customStyle: { textColor: '#123456' } } })),
			...Array.from({ length: 20 }, (_, i) => ({ type: 'add', id: 'limit_' + i, parentId: 'bm_root', text: '上限' + i, index: i }))
		]
	})
	console.log('Release 15/50 ops ms', batch15.toFixed(2), (performance.now() - start50).toFixed(2))
	assert.equal(atLimit.nodeCount, 375)
	await own('edit_mindmap', {
		mindId: 'bigdoc', mapId: 'big_m_sheet', expectedRevision: atLimit.revision,
		operations: [{ type: 'structure', id: 'all', skeleton: 'orgChart-defaultSkeleton' }]
	}, 'UNSUPPORTED_CONTENT')
	// ② 51 ops -> rejected (413 RESULT_TOO_LARGE)
	await own('edit_mindmap', {
		mindId: 'bigdoc', mapId: 'big_m_sheet', expectedRevision: atLimit.revision,
		operations: Array.from({ length: 51 }, (_, i) => ({ type: 'rename', id: `bm_${i}`, text: `改${i}` }))
	}, 'RESULT_TOO_LARGE')
	// ③ Net +21 nodes -> rejected (422 UNSUPPORTED_CONTENT)
	await own('edit_mindmap', {
		mindId: 'bigdoc', mapId: 'big_m_sheet', expectedRevision: atLimit.revision,
		operations: Array.from({ length: 21 }, (_, i) => ({ type: 'add', id: `bm_over_${i}`, parentId: 'bm_root', text: `超增${i}`, index: i }))
	}, 'UNSUPPORTED_CONTENT')
	// ④ 150-node flowchart autoRelayout=true -> rejected (413 RESULT_TOO_LARGE)
	const bigFRead = await own('get_diagram', { mindId: 'bigdoc', mapId: 'big_f_sheet', limit: 10 })
	await own('edit_flowchart', {
		mindId: 'bigdoc', mapId: 'big_f_sheet', expectedRevision: bigFRead.revision, autoRelayout: true,
		operations: [{ type: 'updateNode', id: 'bf_0', text: '重排尝试' }]
	}, 'RESULT_TOO_LARGE')
	assert.equal((await own('get_diagram', { mindId: 'bigdoc', mapId: 'big_m_sheet', limit: 1 })).revision, atLimit.revision)
	await redis.del('open:api:rate:owner')
	await releaseTiming(own, atLimit.revision)
	console.log('TC-C3-11 PASS: 350 -> 355 -> 375; rejected structure, 51, +21, autoRelayout')

	// =========================================================================
	// TC-C3-12: L3 REAL CHROME RENDERING (Sheet1 Mindmap + Sheet2 Matrix + Sheet3 Flowchart) + LIVE YJS SYNC + PNG EXPORT
	// =========================================================================
	{
		const origin = new URL(a.base).origin
		browser = await puppeteer.launch({
			executablePath: chrome,
			headless: true,
			args: ['--no-sandbox', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
		})
		const page = await browser.newPage()
		await page.setViewport({ width: 1440, height: 900 })
		const pageErrors = []
		const consoleErrors = []
		const abortedUrls = new Set()
		let assetImg200 = 0
		page.on('pageerror', err => pageErrors.push(err.message))
		page.on('console', msg => {
			if (msg.type() !== 'error') return
			const locUrl = msg.location()?.url || ''
			if (msg.text() === 'Failed to load resource: net::ERR_FAILED' && abortedUrls.has(locUrl)) return
			consoleErrors.push(`${msg.text()}${locUrl ? ` (${locUrl})` : ''}`)
		})
		page.on('response', res => {
			if (res.url().includes('/api/v1/open/assets/') && res.status() === 200) assetImg200++
		})
		await page.setRequestInterception(true)
		page.on('request', req => {
			const url = req.url()
			if (url.startsWith(origin) || url.startsWith('data:') || url.startsWith('blob:')) req.continue()
			else {
				abortedUrls.add(url)
				req.abort()
			}
		})
		await page.evaluateOnNewDocument(token => { localStorage.setItem('token', token) }, offInst.jwt)

		const preChrome = await snapshot(sheet1Id)
		assert.equal((await own('get_diagram', { mindId, mapId: sheet1Id })).revision, s1Rev, 'before opening browser')
		// 1) Open Sheet 1 (Mindmap: free topic + animated CanvasArea + rich text + uploaded PNG)
		await page.goto(`${origin}/mind-map/${mindId}?mapId=${sheet1Id}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
		await page.waitForFunction(() => (document.body.textContent || '').includes('独立架构视角'), { timeout: 15000 })
		await page.waitForSelector('.gimi-tour button.ghost', { visible: true })
		await page.click('.gimi-tour button.ghost')
		await page.waitForSelector('.gimi-tour', { hidden: true })
		await delay(500)
		const s1Metrics = await page.evaluate(() => ({
			hasCanvasAreas: document.querySelectorAll('.mind-map-canvas-area').length >= 2,
			hasFreeTopicText: (document.body.textContent || '').includes('独立架构视角'),
			hasFreeChildText: (document.body.textContent || '').includes('自由主题子项'),
			hasSummary: !!document.querySelector('.mind-map-summarybox g[id^="summary-path-"]'),
			hasAnnotation: !!document.querySelector('.gimimind-node-annotation'),
			hasFormula: !!document.querySelector('math, .katex, .katex-mathml, [class*="latex"]'),
			hasRelation: !!document.querySelector('g[id^="relation-"]'),
			hasOutBorder: document.querySelectorAll('.mind-map-outborder g[id^="outborder-"]').length > 0
		}))
		assert.equal(s1Metrics.hasCanvasAreas, true, 'Sheet 1 should render canvasAreas')
		assert.equal(s1Metrics.hasFreeTopicText, true, 'Sheet 1 should render free topic')
		assert.equal(s1Metrics.hasFreeChildText, true, 'Sheet 1 should render free topic child')

		for (const [key, rendered] of Object.entries(s1Metrics)) assert.ok(rendered, key)
		const branchBoxes = await page.evaluate(ids => ids.map(id => {
			const rect = document.getElementById(id).getBoundingClientRect()
			return [rect.left, rect.top, rect.width, rect.height]
		}), [detachBranchId, ...originalBranch.children.map(c => c._id)])
		assert.ok(branchBoxes.every(box => box.every(Number.isFinite) && box[2] > 0 && box[3] > 0))
		for (const [i, [x, y, w, h]] of branchBoxes.entries()) {
			for (const [a, b, c, d] of branchBoxes.slice(i + 1)) assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, JSON.stringify(branchBoxes))
		}
		console.log('Reattached branch and children bounds', branchBoxes)
		assert.deepEqual(await snapshot(sheet1Id), preChrome)
		// Repeat the actual conversion with the editor attached.
		const liveDetach = await own('edit_mindmap', {
			mindId, mapId: sheet1Id, expectedRevision: s1Rev,
			operations: [{ type: 'detachToFreeTopic', id: detachBranchId, pos: { x: -380, y: 220 } }]
		})
		await page.waitForFunction((id, left) => Math.abs(document.getElementById(id)?.getBoundingClientRect().left - left) > 100,
			{ timeout: 4000 }, detachBranchId, branchBoxes[0][0])
		const liveAttach = await own('edit_mindmap', {
			mindId, mapId: sheet1Id, expectedRevision: liveDetach.revision,
			operations: [{ type: 'attachFreeTopic', id: detachBranchId, parentId: rootId, index: 0 }]
		})
		s1Rev = liveAttach.revision
		await page.waitForFunction((ids, boxes) => ids.every((id, i) => {
			const rect = document.getElementById(id)?.getBoundingClientRect()
			return rect && Math.abs(rect.left - boxes[i][0]) < 1 && Math.abs(rect.top - boxes[i][1]) < 1
		}), { timeout: 4000 }, [detachBranchId, ...originalBranch.children.map(c => c._id)], branchBoxes)
		assert.deepEqual(await branch(), originalBranch)
		console.log('Live detach/attach: three SVG positions restored within 1px')
		// Hydrating the sidebar must not emit a change. User clicks should only change the watermark.
		const beforeClick = await snapshot(sheet1Id)
		assert.equal((await own('get_diagram', { mindId, mapId: sheet1Id })).revision, s1Rev, 'before watermark click')
		const sidebar = '.slider-button-group button[aria-label="样式与画布"]'
		await page.click(sidebar)
		const checkbox = '.watermark-modal .el-checkbox'
		await page.waitForSelector(checkbox, { visible: true, timeout: 5000 })
		await delay(400)
		const config = preChrome.gloabConfig
		assert.deepEqual((await snapshot(sheet1Id)).gloabConfig, config)
		for (const show of [false, true]) {
			await page.click(checkbox)
			let current
			for (let i = 0; i < 50; i++) {
				await delay(100)
				current = (await snapshot(sheet1Id)).gloabConfig
				if (current.watermark.show === show) break
			}
			assert.deepEqual(current, { ...config, watermark: { ...config.watermark, show } })
		}
		assert.deepEqual(await snapshot(sheet1Id), beforeClick)
		assert.equal((await own('get_diagram', { mindId, mapId: sheet1Id })).revision, s1Rev)
		console.log('Release Chrome hydration unchanged, watermark off/on preserves legend, layout and revision PASS')
		// 2) Open Sheet 2 (Matrix with edited headers)
		await page.goto(`${origin}/mind-map/${mindId}?mapId=${sheet2Id}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
		await page.waitForFunction(title => (document.body.textContent || '').includes(title), { timeout: 15000 }, c3.matrixHeadersSample.row.renamedTitle)
		await delay(600)
		const s2Metrics = await page.evaluate(title => ({
			hasRenamedHeader: (document.body.textContent || '').includes(title),
			hasRowCell: (document.body.textContent || '').includes('产品线A')
		}), c3.matrixHeadersSample.row.renamedTitle)
		assert.equal(s2Metrics.hasRenamedHeader, true)
		assert.equal(s2Metrics.hasRowCell, true)

		await page.goto(origin + '/mind-map/' + mindId + '?mapId=' + sheet4Id, { waitUntil: 'domcontentloaded' })
		await page.waitForFunction(title => document.body.textContent.includes(title), { timeout: 15000 }, columnTitle)
		console.log('Chrome matrix-row and single-header matrix-column rendered')
		// 3) Open Sheet 3 (Flowchart: 2 pools + collapsed lane + compartmentBlock + rotated 45° rich node + animated edge)
		await page.goto(`${origin}/mind-map/${mindId}?mapId=${sheet3Id}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
		await page.waitForFunction(() => (document.body.textContent || '').includes('核心审批') && (document.body.textContent || '').includes('OrderEntity'), { timeout: 15000 })
		await delay(1000)

		const s3Metrics = await page.evaluate((midId) => {
			const midEl = document.getElementById(midId)
			const transform = midEl?.getAttribute('transform') || ''
			const pools = document.querySelectorAll('.mind-map-swimlane-pool').length
			const areas = document.querySelectorAll('.mind-map-canvas-area').length
			const hasRotated45 = transform.includes('rotate(45')
			const hasCompText = (document.body.textContent || '').includes('id: string') && (document.body.textContent || '').includes('status: enum')
			const hasLatex = document.querySelectorAll('math, .katex, .katex-mathml, [class*="latex"]').length > 0
			const hasRelations = document.querySelectorAll('g[id^="relation-"]').length >= 2
			return { pools, areas, hasRotated45, hasCompText, hasLatex, hasRelations, transform }
		}, fnMidId)
		assert.equal(s3Metrics.pools, 2, 'The standalone compartment must retain its node and section IDs')
		assert.ok(s3Metrics.areas >= 1, 'Flowchart CanvasArea should render')
		assert.equal(s3Metrics.hasRotated45, true, `Expected rotate(45...) on mid node, got ${s3Metrics.transform}`)
		assert.equal(s3Metrics.hasCompText, true, 'Compartment block rows should render')
		assert.equal(s3Metrics.hasLatex, true, 'Flowchart node LaTeX should render')
		assert.equal(s3Metrics.hasRelations, true, 'Flowchart styled edges should render')

		const details = await page.evaluate((mid, comp, eid, lane, pool) => {
			const rich = document.getElementById(mid)
			const collapsed = document.querySelector('[data-lane-body="' + lane + '"]')
			const path = document.querySelector('.real-relation-path[marker-end="url(#end-' + eid + ')"]')
			return {
				collapsedWidth: collapsed?.getAttribute('width'),
				laneFill: collapsed?.getAttribute('fill'),
				header: !!document.getElementById(pool)?.querySelector('[fill="#1e40af"]'),
				sections: document.getElementById(comp)?.querySelectorAll('rect[data-compartment-section]').length,
				styledRow: !!document.querySelector('[fill="#e0f2fe"]'),
				task: !!rich.querySelector('.node-task-details'),
				image: !!rich.querySelector('.gimimind-node-image'),
				animated: path?.classList.contains('is-animated'),
				dash: path?.getAttribute('stroke-dasharray'),
				arrow: !!document.getElementById('end-' + eid)?.childElementCount
			}
		}, fnMidId, comp1Id, fe1Id, flowBuild.idMapping.vl3, poolVId)
		assert.deepEqual(details, {
			collapsedWidth: '36', laneFill: '#eff6ff', header: true, sections: 5, styledRow: true,
			task: true, image: true, animated: true, dash: '10, 5', arrow: true
		})
		console.log('SVG details', details)
		// Live Yjs sync check on Sheet 3: MCP updates pool title & adds a new node while Chrome is open
		await redis.del('open:api:rate:owner')
		const liveStart = Date.now()
		const liveFlowEdit = await own('edit_flowchart', {
			mindId, mapId: sheet3Id, expectedRevision: s3Rev,
			operations: [
				{ type: 'updatePool', poolId: poolVId, title: '实时协同泳池标题' },
				{ type: 'addNode', id: 'live_n', text: '实时协同新步骤', shape: 'diamond', pos: { x: 640, y: 220 } }
			]
		})
		s3Rev = liveFlowEdit.revision
		await page.waitForFunction(() => (document.body.textContent || '').includes('实时协同新步骤'), { timeout: 3000 })
		const liveSyncMs = Date.now() - liveStart
		await delay(400)
		const drag = async (id, dx, dy) => {
			const point = await page.evaluate(id => {
				const group = document.getElementById(id)
				const header = group.querySelector('.node-compartment-header')
				const box = (header || group).getBoundingClientRect()
				return { x: box.x + (header ? 12 : box.width / 2), y: box.y + (header ? 12 : box.height / 2) }
			}, id)
			await page.mouse.move(point.x, point.y)
			await page.mouse.down()
			await page.mouse.move(point.x + dx, point.y + dy, { steps: 16 })
			await page.mouse.up()
			await delay(2100)
			const state = await flowData()
			const node = state.rootTopic.children.find(n => n._id === id)
			assert.ok(node, 'drag must retain the node ID')
			assert.equal(Object.keys(state.swimlanes).length, 2)
			console.log('Chrome drag persisted', node.text, node.pos)
			return node
		}
		const dragged = await drag(fnStartId, 10, 50)
		assert.ok(dragged.pos.y > 100)
		const block = await drag(comp1Id, -50, 40)
		assert.ok(block.pos.x < 100 && block.pos.y > 360)
		assert.deepEqual(block.compartmentBlock, beforeDelete.rootTopic.children.find(n => n._id === comp1Id).compartmentBlock)
		const rowEdit = {
			mindId, mapId: sheet3Id, expectedRevision: s3Rev,
			operations: [{ type: 'updateCompartment', nodeId: comp1Id, sectionOps: [
				{ op: 'updateSection', sectionId: flowBuild.idMapping.cr3, text: 'approvedBy(user)' }
			] }]
		}
		await own('edit_flowchart', rowEdit, 'REVISION_CONFLICT')
		const synced = await own('get_diagram', { mindId, mapId: sheet3Id, include: ['geometry', 'containers'] })
		assert.deepEqual(synced.nodes.find(n => n.id === comp1Id).pos, block.pos)
		const request = { ...rowEdit, expectedRevision: synced.revision, requestId: randomUUID() }
		const rowResult = await own('edit_flowchart', request)
		s3Rev = rowResult.revision
		assert.equal((await own('edit_flowchart', request)).replayed, true)
		await page.waitForFunction(id => document.getElementById(id)?.textContent.includes('approvedBy(user)'), { timeout: 4000 }, comp1Id)
		assert.deepEqual((await flowData()).rootTopic.children.find(n => n._id === comp1Id).pos, block.pos)
		console.log('Chrome drag -> conflict -> reread -> row edit -> replay PASS')

		assert.equal(pageErrors.length, 0, `Browser pageErrors: ${pageErrors.join('; ')}`)
		assert.equal(consoleErrors.length, 0, `Browser consoleErrors: ${consoleErrors.join('; ')}`)
		assert.ok(assetImg200 >= 1, 'Browser should load uploaded PNG asset with HTTP 200')

		// Check the oversized sheet in the same Chrome session.
		await page.goto(origin + '/mind-map/bigdoc?mapId=big_m_sheet', { waitUntil: 'domcontentloaded' })
		await page.waitForFunction(() => document.body.textContent.includes('上限19') && document.body.textContent.includes('增量4'), { timeout: 15000 })
		assert.ok(await page.evaluate(() => document.getElementById('bm_0')?.querySelector('[fill="#eff6ff"]')))
		assert.deepEqual(pageErrors, [])
		assert.deepEqual(consoleErrors, [])
		// PNG export check on Sheet 3
		await ipc(a, 'render')
		const pngRes = await api(a, owner, `minds/${mindId}/export`, { mapId: sheet3Id, format: 'png' }, 200)
		assert.ok(typeof pngRes.data === 'string' && pngRes.data.length > 500, 'PNG export should return non-empty base64 image')

		console.log('Large mindmap in Chrome: styled node and both batches visible')
		console.log('TC-C3-12 & L3 CHROME + PNG EXPORT PASS:', JSON.stringify({
			s1Metrics, s2Metrics, s3Metrics, liveSyncMs, assetImg200,
			pngBytes: Buffer.from(pngRes.data, 'base64').length,
			pageErrors: pageErrors.length, consoleErrors: consoleErrors.length
		}))
	}

	// =========================================================================
	// RUNTIME SWITCH-OFF ROLLBACK VERIFICATION
	// =========================================================================
	await redis.del('open:api:rate:owner')
	await ipc(a, 'CANVAS_C3_FREE_TOPIC=0')
	await ipc(a, 'CANVAS_C3_CONTAINER=0')
	await ipc(a, 'CANVAS_C3_FLOWCHART_FULL=0')
	await disabled(a, mindId, { mapId: sheet1Id, expectedRevision: s1Rev }, { mapId: sheet3Id, expectedRevision: s3Rev })
	const offAfterToggle1 = await api(a, owner, `v2/minds/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId: sheet1Id, expectedRevision: s1Rev,
		operations: [{ type: 'addFreeTopic', id: 'ft_off', text: '关', pos: { x: 0, y: 0 } }]
	}, 400)
	assert.equal(offAfterToggle1.errorCode, 'FEATURE_UNAVAILABLE')
	const offAfterToggle2 = await api(a, owner, `v2/flowcharts/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId: sheet3Id, expectedRevision: s3Rev,
		operations: [{ type: 'updateNode', id: fnStartId, rotation: 90 }]
	}, 400)
	assert.equal(offAfterToggle2.errorCode, 'FEATURE_UNAVAILABLE')
	console.log('RUNTIME C3 SWITCH-OFF ROLLBACK PASS')

	console.log('ALL C3 ISOLATED LAB CHECKS PASSED (TC-REG-01..03, 05, 09, 10, TC-C3-01..12, L3 Chrome + PNG)')
}

// Only clean a directory created exclusively for this run.
mkdirSync(lab)
try {
	await run()
} finally {
	await browser?.close().catch(() => undefined)
	for (const client of clients) await client.close().catch(() => undefined)
	await new Promise(resolveClose => httpServer ? httpServer.close(() => resolveClose()) : resolveClose())
	await Promise.all(processes.filter(proc => proc.connected).map(async proc => {
		const exited = once(proc, 'exit')
		proc.send('close')
		await Promise.race([exited, delay(3000, undefined, { ref: false })])
	}))
	await redis?.quit().catch(() => undefined)
	if (verifiedDatabase) {
		// On Windows the launcher may own a separate mysqld process.
		await conn.query('SHUTDOWN').catch(() => undefined)
		if (sqlProcess.exitCode === null) await Promise.race([once(sqlProcess, 'exit'), delay(5000, undefined, { ref: false })])
	}
	await conn?.end().catch(() => undefined)
	for (const proc of processes) {
		try { proc.kill() } catch {}
	}
	await delay(500)
	rmSync(lab, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
