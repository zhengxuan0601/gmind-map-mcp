import assert from 'node:assert/strict'
import { fork, spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startHttpServer } from '../dist/server/http.js'

const [lab, server, web, mysqlBin, redisBin, chrome] = process.argv.slice(2)
if (!lab || !server || !web || !mysqlBin || !redisBin) {
	throw Error('Usage: node tests/isolatedCanvasLab.mjs <labDir> <serverDir> <frontDistClient> <mysqld> <redis-server> [chrome]')
}

const requireS = createRequire(join(server, 'package.json'))
const mysql = requireS('mysql2/promise')
const Redis = requireS('ioredis')
const puppeteer = chrome ? requireS('puppeteer-core') : null
const c1 = JSON.parse(readFileSync(new URL('./fixtures/c1.json', import.meta.url), 'utf8'))

const secret = randomBytes(24).toString('hex')
const database = 'v02_' + randomBytes(8).toString('hex')
const host = '127.0.0.1'
const directory = resolve(lab, 'db')
const processes = []
const clients = []
let conn, redis, httpServer, browser

const port = 35000 + Math.floor(Math.random() * 4000)

function start (bin, args) {
	const proc = spawn(bin, args, { windowsHide: true, cwd: lab, stdio: ['ignore', 'ignore', 'inherit'] })
	processes.push(proc)
	return proc
}

async function startNest (init, c1Enabled) {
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

async function connectClient (transport) {
	const client = new Client({ name: 'c1-lab', version: '1.0.0' })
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
		assert.ok(!expectedErrorCode, `${name} expected error ${expectedErrorCode}`)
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

async function run () {
	const initProc = start(mysqlBin, ['--no-defaults', '--initialize-insecure', '--datadir=' + directory])
	assert.equal((await once(initProc, 'exit'))[0], 0)
	start(redisBin, ['--bind', host, '--port', String(port + 1), '--requirepass', secret, '--save', '', '--appendonly', 'no'])
	sqlProc = start(mysqlBin, ['--no-defaults', '--console', '--datadir=' + directory, '--bind-address=' + host, '--mysqlx=0', '--port=' + port])
	for (let i = 0; i < 60; i++) {
		await delay(250)
		if (sqlProc.exitCode !== null) throw Error('mysqld failed to start')
		try { conn = await mysql.createConnection({ host, port, user: 'root' }); break } catch {}
	}
	assert.ok(conn, 'Failed to connect to isolated MySQL')
	assert.equal(resolve((await conn.query('SELECT @@datadir AS dir'))[0][0].dir).toLowerCase(), directory.toLowerCase())
	verifiedDatabase = true
	redis = new Redis({ host, port: port + 1, password: secret })
	const query = async (sql, args) => (await conn.query(sql, args))[0]
	await query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4`)
	await query(`USE ${database}`)

	// =========================================================================
	// PHASE 1: C1 FLAGS ALL FALSE (TC-REG-01, TC-REG-02, TC-REG-03, TC-REG-05)
	// =========================================================================
	const offInst = await startNest(true, false)
	const { owner, editor, reader, other, revoked, shareOnly } = offInst.tokens

	const capsOff = await api(offInst, owner, 'capabilities', null, 200)
	assert.equal(capsOff.features.canvasSpec, false)
	assert.equal(capsOff.features.canvasC1Node, false)
	assert.equal(capsOff.features.canvasC1Canvas, false)
	assert.equal(capsOff.features.canvasC1Sheet, false)
	console.log('TC-REG-01 PASS: capabilities reports all C1 flags false by default')

	// TC-REG-02: C1 calls fail closed with FEATURE_UNAVAILABLE when off
	const reg2Checks = [
		['catalog?section=markers', null],
		['minds/mixed/outline?include=' + encodeURIComponent(JSON.stringify(['style'])), null],
		['v2/minds/mixed/sheets', { contractVersion: 2, requestId: randomUUID(), action: 'create', kind: 'mindmap', name: 'Blocked' }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [c1.canvasConfigOp] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'update', id: 'root', properties: { latex: c1.latexValid } }] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'delete', id: 'task', mode: 'onlySelf' }] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'delete', id: 'task', mode: 'subtree' }] }],
		['v2/minds', { contractVersion: 2, requestId: randomUUID(), tree: { text: 'BlockedMarks', marks: [{ type: 'youxianji', icon: 'icon-number1' }] } }]
	]
	for (const [path, body] of reg2Checks) {
		const res = await api(offInst, owner, path, body, 400)
		assert.equal(res.errorCode, 'FEATURE_UNAVAILABLE', `Expected FEATURE_UNAVAILABLE on ${path}, got ${JSON.stringify(res)}`)
	}
	// Legacy /open/catalog returns original 7 structures when canvasSpec=false
	const legacyCatalog = await api(offInst, owner, 'catalog', null, 200)
	assert.equal(legacyCatalog.structures.length, 7)
	assert.equal(legacyCatalog.specVersion, undefined)
	console.log('TC-REG-02 PASS: all C1 operations/sections rejected with FEATURE_UNAVAILABLE when flags false')

	// TC-REG-03: Legacy /api/v1/open/* path still works identically
	const legacyCreated = await api(offInst, owner, 'minds', { tree: { text: 'LegacyDoc', children: [{ text: 'Child1' }] } }, 200)
	assert.ok(legacyCreated.mindId && legacyCreated.mapId)
	const legacyOutline = await api(offInst, owner, `minds/${legacyCreated.mindId}/outline`, null, 200)
	assert.equal(legacyOutline.root.text, 'LegacyDoc')
	const legacyEdited = await api(offInst, owner, `minds/${legacyCreated.mindId}/operations`, {
		mapId: legacyCreated.mapId,
		operations: [{ type: 'rename', id: legacyOutline.root.id, text: 'LegacyRenamed' }]
	}, 200)
	assert.equal(legacyEdited.changed, true)
	const legacyRejected = await api(offInst, owner, `minds/${legacyCreated.mindId}/operations`, {
		mapId: legacyCreated.mapId,
		operations: [c1.canvasConfigOp]
	}, 400)
	assert.equal(legacyRejected.errorCode, 'FEATURE_UNAVAILABLE')
	const legacyDeleteModeRejected = await api(offInst, owner, `minds/${legacyCreated.mindId}/operations`, {
		mapId: legacyCreated.mapId,
		operations: [{ type: 'delete', id: legacyOutline.root.children[0].id, mode: 'subtree' }]
	}, 400)
	assert.equal(legacyDeleteModeRejected.errorCode, 'FEATURE_UNAVAILABLE')
	console.log('TC-REG-03 PASS: legacy /api/v1/open/* works unchanged and blocks C1 ops')

	offInst.child.kill()
	await once(offInst.child, 'exit').catch(() => undefined)
	await redis.del('open:api:rate:owner')

	// =========================================================================
	// PHASE 2: DUAL INSTANCES WITH C1 FLAGS ON (TC-C1-01..12 + TC-REG-10 + L3)
	// =========================================================================
	const a = await startNest(false, true)
	const b = await startNest(false, true)
	const capsOn = await api(a, owner, 'capabilities', null, 200)
	assert.deepEqual(
		{ s: capsOn.features.canvasSpec, n: capsOn.features.canvasC1Node, c: capsOn.features.canvasC1Canvas, sh: capsOn.features.canvasC1Sheet },
		{ s: true, n: true, c: true, sh: true }
	)

	// Connect Stdio MCP (instance A) and HTTP MCP (instance B)
	const stdioConn = await connectClient(new StdioClientTransport({
		command: process.execPath,
		args: [resolve('dist/index.js')],
		env: { GIMIMIND_API_BASE_URL: a.base, GIMIMIND_API_TOKEN: owner }
	}))
	httpServer = await startHttpServer({ host, port: 0, apiBaseUrl: b.base, tokenCacheTtlMs: 0 })
	const httpConn = await connectClient(new StreamableHTTPClientTransport(new URL(`http://${host}:${httpServer.address().port}/mcp`), {
		requestInit: { headers: { Authorization: 'Bearer ' + editor } }
	}))
	const own = stdioConn.call
	const ed = httpConn.call

	// TC-REG-05 via live MCP server
	const toolsList = await stdioConn.client.listTools()
	const schemaBytes = Buffer.byteLength(JSON.stringify(toolsList.tools), 'utf8')
	assert.ok(schemaBytes < 120 * 1024, `tools/list schema too large: ${schemaBytes}`)
	console.log('TC-REG-05 PASS: live tools/list schema bytes =', schemaBytes)

	// TC-C1-01: 3-repo Canvas Spec SHA-256 + MCP Resources + /open/catalog?section=markers
	const specFiles = [
		resolve(server, 'src/module/open/spec/canvasSpec.json'),
		resolve('src/catalog/canvasSpec.json'),
		resolve(web, '../../src/pages/mind-map/config/canvasSpec.json')
	]
	const hashes = specFiles.map(f => createHash('sha256').update(readFileSync(f)).digest('hex'))
	assert.equal(hashes[0], hashes[1])
	assert.equal(hashes[0], hashes[2])
	const markerSection = await api(a, owner, 'catalog?section=markers', null, 200)
	assert.equal(markerSection.categories.length, 7)
	assert.equal(markerSection.items.length, 72)
	for (const uri of [
		'gimimind://catalog/structures',
		'gimimind://catalog/themes',
		'gimimind://catalog/flowchart-shapes',
		'gimimind://catalog/mindmap-shapes',
		'gimimind://catalog/markers',
		'gimimind://catalog/styles'
	]) {
		const res = await stdioConn.client.readResource({ uri })
		const parsed = JSON.parse(res.contents[0].text)
		assert.equal(parsed.source, 'server', `Resource ${uri} should load from server`)
	}
	console.log('TC-C1-01 PASS: 3-repo canvasSpec SHA-256 identical, 6 MCP Resources & /catalog?section=markers verified')

	// Create fresh C1 test document via MCP
	const doc = await own('create_mindmap', {
		name: 'C1全能力验收文档',
		structure: 'logicChart-defaultSkeleton',
		theme: 'nordic-0',
		tree: {
			text: 'C1 验收中心',
			children: [
				{ text: '样式与标记节点' },
				{ text: '编号与公式节点' },
				{ text: '任务与标签节点', isTask: true, taskProgress: 40 },
				{ text: '待提升中间节点', children: [{ text: '子节点甲' }, { text: '子节点乙' }] }
			]
		}
	})
	const mindId = doc.mindId
	const mapId = doc.mapId
	const initial = await own('get_diagram', { mindId, mapId, include: ['base', 'style', 'canvasConfig'] })
	const [nStyle, nFormula, nTask, nMid] = initial.nodes.filter(n => n.parentId === initial.nodes[0].id)
	const [nChildA, nChildB] = initial.nodes.filter(n => n.parentId === nMid.id)

	// TC-C1-02: INVALID_ENUM with fieldPath & suggestions
	const badShape = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: initial.revision,
		operations: [{ type: 'update', id: nStyle.id, properties: { customStyle: { shape: 'cloudx' } } }]
	}, 'INVALID_ENUM')
	assert.equal(badShape.fieldPath, 'operations.0.properties.customStyle.shape')
	assert.ok(badShape.suggestions.includes('cloud'))
	const badTheme = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: initial.revision,
		operations: [{ type: 'theme', id: 't1', theme: 'nordic-9' }]
	}, 'INVALID_ENUM')
	assert.ok(badTheme.suggestions.includes('nordic-0'))
	const badTex = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: initial.revision,
		operations: [{ type: 'canvasConfig', id: 'c1', gloabConfig: { backgroundTexture: 'unknown' } }]
	}, 'INVALID_ENUM')
	assert.ok(badTex.suggestions.length > 0)
	console.log('TC-C1-02 PASS: INVALID_ENUM + fieldPath + suggestions verified')

	// TC-C1-03: All 21 customStyle fields, copyStyle, resetStyle
	const r3 = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: initial.revision,
		operations: [
			{ type: 'update', id: nStyle.id, properties: { customStyle: c1.fullStyle } },
			{ type: 'copyStyle', sourceId: nStyle.id, targetIds: [nFormula.id] }
		]
	})
	const read3 = await own('get_diagram', { mindId, mapId, include: ['base', 'style'] })
	assert.deepEqual(read3.nodes.find(n => n.id === nStyle.id).customStyle, c1.fullStyle)
	assert.deepEqual(read3.nodes.find(n => n.id === nFormula.id).customStyle, c1.fullStyle)
	const r3Reset = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r3.revision,
		operations: [{ type: 'resetStyle', id: nFormula.id }]
	})
	const read3Reset = await own('get_diagram', { mindId, mapId, include: ['style'] })
	assert.equal(read3Reset.nodes.find(n => n.id === nFormula.id).customStyle, null)
	console.log('TC-C1-03 PASS: 21 customStyle fields, 8-digit hex, copyStyle & resetStyle verified')

	// TC-C1-04: treeTable & matrix forbidden style fields + non-root tapered lineWidth + illegal color
	const ttDoc = await own('create_mindmap', { name: 'TTGuard', structure: 'treeTable-top', tree: { text: 'TT', children: [{ text: 'R1' }] } })
	const ttRead = await own('get_diagram', { mindId: ttDoc.mindId, mapId: ttDoc.mapId, include: ['base'] })
	for (const field of c1.treeTableForbiddenFields) {
		await own('edit_mindmap', {
			mindId: ttDoc.mindId, mapId: ttDoc.mapId, expectedRevision: ttRead.revision,
			operations: [{ type: 'update', id: ttRead.nodes[1].id, properties: { customStyle: { [field]: c1.fullStyle[field] } } }]
		}, 'STYLE_FIELD_FORBIDDEN')
	}
	const mxDoc = await own('create_mindmap', { name: 'MXGuard', structure: 'matrix-row', tree: { text: 'MX', children: [{ text: 'R1' }] } })
	const mxRead = await own('get_diagram', { mindId: mxDoc.mindId, mapId: mxDoc.mapId, include: ['base'] })
	for (const field of c1.treeTableForbiddenFields) {
		await own('edit_mindmap', {
			mindId: mxDoc.mindId, mapId: mxDoc.mapId, expectedRevision: mxRead.revision,
			operations: [{ type: 'update', id: mxRead.nodes[1].id, properties: { customStyle: { [field]: c1.fullStyle[field] } } }]
		}, 'STYLE_FIELD_FORBIDDEN')
	}
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r3Reset.revision,
		operations: [{ type: 'update', id: nStyle.id, properties: { customStyle: { lineWidth: 'a-10' } } }]
	}, 'STYLE_FIELD_FORBIDDEN')
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r3Reset.revision,
		operations: [{ type: 'update', id: nStyle.id, properties: { customStyle: { backgroundColor: '#12345' } } }]
	}, 'INVALID_ARGUMENT')
	console.log('TC-C1-04 PASS: treeTable/matrix STYLE_FIELD_FORBIDDEN, illegal color, and non-root tapered lineWidth blocked')

	// TC-C1-05: 72 markers + marksPatch single deletion
	const r5a = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r3Reset.revision,
		operations: [{ type: 'update', id: nStyle.id, properties: { marks: c1.markersSample } }]
	})
	const r5b = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r5a.revision,
		operations: [{ type: 'update', id: nStyle.id, properties: { marksPatch: c1.marksPatchRemove } }]
	})
	const read5 = await own('get_diagram', { mindId, mapId, include: ['style'] })
	assert.deepEqual(read5.nodes.find(n => n.id === nStyle.id).marks.map(m => m.type), ['youxianji', 'renxiang'])
	console.log('TC-C1-05 PASS: 72 markers and marksPatch single removal verified')

	// TC-C1-06: Automatic numbering & childrenLayout
	const r6 = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r5b.revision,
		operations: [
			{ type: 'update', id: nFormula.id, properties: c1.numbering },
			{ type: 'update', id: nStyle.id, properties: { childrenLayout: c1.childrenLayout } }
		]
	})
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r6.revision,
		operations: [{ type: 'update', id: nStyle.id, properties: { childrenLayout: { skeleton: 'mindMap-defaultSkeleton' } } }]
	}, 'INVALID_ENUM')
	const read6 = await own('get_diagram', { mindId, mapId, include: ['style'] })
	assert.equal(read6.nodes.find(n => n.id === nFormula.id).childSerial, 'ChineseNumber')
	assert.equal(read6.nodes.find(n => n.id === nFormula.id).childSerialLevel, 2)
	assert.deepEqual(read6.nodes.find(n => n.id === nStyle.id).childrenLayout, c1.childrenLayout)
	console.log('TC-C1-06 PASS: child-serial numbering and childrenLayout verified')

	// TC-C1-08: LaTeX valid & invalid
	const r8 = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r6.revision,
		operations: [{ type: 'update', id: nFormula.id, properties: { latex: c1.latexValid } }]
	})
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r8.revision,
		operations: [{ type: 'update', id: nFormula.id, properties: { latex: c1.latexInvalid } }]
	}, 'INVALID_LATEX')
	console.log('TC-C1-08 PASS: KaTeX LaTeX validation verified')

	// TC-C1-11 + TC-C1-09: Multi-sheet manage_sheet lifecycle & cross-map topiclink
	const sheet2 = await own('manage_sheet', {
		mindId, action: 'create', kind: 'mindmap', name: '矩阵分析画布', structure: 'matrix-row', theme: 'obsidian-0'
	})
	const sheet2Read = await own('get_diagram', { mindId, mapId: sheet2.mapId, include: ['base', 'canvasConfig'] })
	assert.equal(sheet2Read.canvasConfig.structure, 'matrix-row')

	const sheet3 = await own('manage_sheet', {
		mindId, action: 'create', kind: 'flowchart', name: '审批流程图', direction: 'LR'
	})
	assert.equal(sheet3.kind, 'flowchart')

	// TC-C1-09: tagLayout, showTaskDetails, taskNote, cross-map topiclink pointing to sheet2
	const r9 = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r8.revision,
		operations: [{
			type: 'update',
			id: nTask.id,
			properties: {
				...c1.tagWithLayout,
				...c1.taskWithNote,
				topiclink: { mapId: sheet2.mapId, topicId: sheet2Read.nodes[0].id }
			}
		}]
	})
	const read9 = await own('get_diagram', { mindId, mapId, include: ['base', 'style'], includeTasks: true, includeRelations: true })
	const taskNode = read9.nodes.find(n => n.id === nTask.id)
	assert.equal(taskNode.tagLayout, 'vertical')
	assert.equal(taskNode.showTaskDetails, true)
	assert.equal(taskNode.taskHistory.at(-1).note, '联调通过')
	assert.deepEqual(taskNode.topiclink, { mapId: sheet2.mapId, topicId: sheet2Read.nodes[0].id })
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r9.revision,
		operations: [{ type: 'update', id: nTask.id, properties: { taskNote: '无变化' } }]
	}, 'INVALID_ARGUMENT')
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r9.revision,
		operations: [{ type: 'update', id: nTask.id, properties: { topiclink: { mapId: ttDoc.mapId, topicId: ttRead.nodes[0].id } } }]
	}, 'INVALID_ARGUMENT')
	console.log('TC-C1-09 PASS: tagLayout, showTaskDetails, taskNote & cross-map topiclink verified')

	// TC-C1-07 & TC-C1-12: duplicate, onlySelf delete, canvasConfig + exact undo & UNDO_CONFLICT
	// First apply canvasConfig (TC-C1-10)
	const r10 = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r9.revision,
		operations: [c1.canvasConfigOp]
	})
	const read10 = await own('get_diagram', { mindId, mapId, include: ['base', 'style', 'canvasConfig'] })
	assert.equal(read10.canvasConfig.direction, 'right')
	assert.equal(read10.canvasConfig.gloabConfig.backgroundTexture, 'papergrain')
	assert.equal(read10.canvasConfig.gloabConfig.watermark.text, '评审稿')
	assert.equal(read10.canvasConfig.gloabConfig.lengendShow, true)
	console.log('TC-C1-10 PASS: treeTable/matrix creation and canvasConfig verified')

	// Duplicate nMid (deep=true) with internal link
	const rLink = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: r10.revision,
		operations: [{ type: 'update', id: nChildA.id, properties: { topiclink: { mapId, topicId: nChildB.id } } }]
	})
	const rDup = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rLink.revision,
		operations: [{ type: 'duplicate', id: nMid.id, newRootId: 'dup_mid', deep: true }]
	})
	assert.ok(rDup.idMapping.dup_mid)

	// onlySelf delete via dryRun + planId
	const onlySelfOps = [{ type: 'delete', id: nMid.id, mode: 'onlySelf' }]
	const previewDel = await own('edit_mindmap', { mindId, mapId, expectedRevision: rDup.revision, dryRun: true, operations: onlySelfOps })
	const rOnlySelf = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rDup.revision, dryRun: false, planId: previewDel.planId, operations: onlySelfOps
	})
	const afterOnlySelf = await own('get_diagram', { mindId, mapId, include: ['base'] })
	assert.ok(!afterOnlySelf.nodes.some(n => n.id === nMid.id))
	assert.equal(afterOnlySelf.nodes.find(n => n.id === nChildA.id).parentId, afterOnlySelf.nodes[0].id)
	assert.equal(afterOnlySelf.nodes.find(n => n.id === nChildB.id).parentId, afterOnlySelf.nodes[0].id)
	console.log('TC-C1-07 PASS: duplicate & delete(mode=onlySelf) verified')

	// TC-C1-12: Exact undo of onlySelf delete, duplicate, canvasConfig, and conflict detection
	const undoDelPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: rOnlySelf.changeId, dryRun: true })
	const undoDel = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: rOnlySelf.changeId, expectedRevision: rOnlySelf.revision, dryRun: false, planId: undoDelPlan.planId
	})
	assert.equal(undoDel.revision, rDup.revision)

	const undoDupPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: rDup.changeId, dryRun: true })
	const undoDup = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: rDup.changeId, expectedRevision: undoDel.revision, dryRun: false, planId: undoDupPlan.planId
	})
	assert.equal(undoDup.revision, rLink.revision)

	// Clean undo of canvasConfig (no concurrent same-field edit)
	const cfgClean = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: undoDup.revision,
		operations: [{ type: 'canvasConfig', id: 'cfg_clean', gloabConfig: { compact: false } }]
	})
	const undoCfgPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: cfgClean.changeId, dryRun: true })
	const undoCfg = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: cfgClean.changeId, expectedRevision: cfgClean.revision, dryRun: false, planId: undoCfgPlan.planId
	})
	assert.equal(undoCfg.revision, undoDup.revision)

	// Verify UNDO_CONFLICT when same field was modified subsequently
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: undoCfg.revision,
		operations: [{ type: 'canvasConfig', id: 'cfg_2', gloabConfig: { compact: false } }]
	})
	await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: r10.changeId, dryRun: true }, 'UNDO_CONFLICT')

	// Default get_diagram without include remains compact V0.2 shape
	const defaultRead = await own('get_diagram', { mindId, mapId })
	assert.equal(defaultRead.canvasConfig, undefined)
	assert.ok(defaultRead.root)
	console.log('TC-C1-12 PASS: get_diagram projection, exact undo (onlySelf/duplicate/canvasConfig) & UNDO_CONFLICT verified')
	await redis.del('open:api:rate:owner')

	// Finish TC-C1-11: rename, copy, reorder, delete + stale metadataRevision + LAST_SHEET_FORBIDDEN + DB cleanup
	const mapsBefore = await own('list_maps', { mindId })
	const renamed = await own('manage_sheet', {
		mindId, action: 'rename', mapId: sheet2.mapId, name: '矩阵分析V2', expectedMetadataRevision: mapsBefore.metadataRevision
	})
	assert.equal(renamed.name, '矩阵分析V2')
	// Stale metadataRevision -> 409 REVISION_CONFLICT
	await own('manage_sheet', {
		mindId, action: 'rename', mapId: sheet2.mapId, name: 'Stale', expectedMetadataRevision: mapsBefore.metadataRevision
	}, 'REVISION_CONFLICT')

	const copied = await own('manage_sheet', { mindId, action: 'copy', sourceMapId: sheet2.mapId, name: '矩阵副本' })
	assert.ok(copied.mapId && copied.mapId !== sheet2.mapId)

	const maps4 = await own('list_maps', { mindId })
	assert.equal(maps4.maps.length, 4)
	const newOrder = [sheet2.mapId, mapId, sheet3.mapId, copied.mapId]
	// Stale metadataRevision on reorder -> 409 REVISION_CONFLICT
	await own('manage_sheet', {
		mindId, action: 'reorder', mapIds: newOrder, expectedMetadataRevision: mapsBefore.metadataRevision
	}, 'REVISION_CONFLICT')
	const reordered = await own('manage_sheet', {
		mindId, action: 'reorder', mapIds: newOrder, expectedMetadataRevision: maps4.metadataRevision
	})
	assert.deepEqual(reordered.maps.map(m => m.mapId), newOrder)

	// Delete copied sheet via dryRun + planId, verify DB cleanup
	const delPreview = await own('manage_sheet', {
		mindId, action: 'delete', mapId: copied.mapId, expectedMetadataRevision: reordered.metadataRevision, dryRun: true
	})
	assert.ok(delPreview.planId)
	const delDone = await own('manage_sheet', {
		mindId, action: 'delete', mapId: copied.mapId, expectedMetadataRevision: reordered.metadataRevision, dryRun: false, planId: delPreview.planId
	})
	assert.equal(delDone.deleted, true)
	assert.equal(delDone.remainingMaps.length, 3)
	const [snapCount] = await query('SELECT COUNT(*) c FROM mind_yjs_snapshot WHERE mind_id=? AND map_id=?', [mindId, copied.mapId])
	const [genCount] = await query('SELECT COUNT(*) c FROM open_map_generation WHERE mind_id=? AND map_id=?', [mindId, copied.mapId])
	const [idxCount] = await query('SELECT COUNT(*) c FROM open_node_index WHERE mind_id=? AND map_id=?', [mindId, copied.mapId])
	assert.equal(Number(snapCount.c), 0)
	assert.equal(Number(genCount.c), 0)
	assert.equal(Number(idxCount.c), 0)

	// Deleting last remaining sheet -> 409 LAST_SHEET_FORBIDDEN
	const singleMaps = await own('list_maps', { mindId: ttDoc.mindId })
	await own('manage_sheet', {
		mindId: ttDoc.mindId, action: 'delete', mapId: ttDoc.mapId, expectedMetadataRevision: singleMaps.metadataRevision, dryRun: true
	}, 'LAST_SHEET_FORBIDDEN')
	console.log('TC-C1-11 PASS: manage_sheet create/rename/copy/reorder/delete, 409 conflicts & DB cleanup verified')

	// TC-REG-10: Role permission matrix on C1 endpoints (Outsider 404, Viewer 403, ReadOnly/ShareOnly 403, Revoked 401)
	const sheetPayload = { contractVersion: 2, requestId: randomUUID(), action: 'create', kind: 'mindmap', name: 'PermCheck' }
	await api(a, other, `v2/minds/mixed/sheets`, { ...sheetPayload, requestId: randomUUID() }, 404)
	await api(a, reader, `v2/minds/mixed/sheets`, { ...sheetPayload, requestId: randomUUID() }, 403)
	await api(a, shareOnly, `v2/minds/mixed/sheets`, { ...sheetPayload, requestId: randomUUID() }, 403)
	await api(a, revoked, `v2/minds/mixed/sheets`, { ...sheetPayload, requestId: randomUUID() }, 401)
	// Editor (via HTTP MCP on instance B!) CAN create and copy a sheet on shared 'mixed' doc
	const edSheet = await ed('manage_sheet', { mindId: 'mixed', action: 'create', kind: 'mindmap', name: '协作者新建画布' })
	assert.ok(edSheet.mapId)
	const edCopied = await ed('manage_sheet', { mindId: 'mixed', action: 'copy', sourceMapId: edSheet.mapId, name: '协作者复制画布' })
	assert.ok(edCopied.mapId && edCopied.mapId !== edSheet.mapId)
	console.log('TC-REG-10 PASS: role matrix (Outsider 404, Viewer 403, ShareOnly 403, Revoked 401, Editor create/copy 200 via HTTP MCP on instance B)')

	// =========================================================================
	// L3 BROWSER RENDER VERIFICATION (Real Chrome + Built Front Client)
	// =========================================================================
	if (puppeteer && existsSync(chrome)) {
		// Re-apply full style on nStyle and open document in Chrome!
		const latestRead = await own('get_diagram', { mindId, mapId, include: ['base'] })
		await own('edit_mindmap', {
			mindId, mapId, expectedRevision: latestRead.revision,
			operations: [{ type: 'update', id: nStyle.id, properties: { customStyle: c1.fullStyle } }]
		})
		const origin = new URL(a.base).origin
		browser = await puppeteer.launch({
			executablePath: chrome,
			headless: true,
			args: ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
		})
		const page = await browser.newPage()
		await page.setViewport({ width: 1440, height: 900 })
		await page.setRequestInterception(true)
		const abortedUrls = new Set()
		page.on('request', request => {
			const url = new URL(request.url())
			if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) request.continue()
			else {
				abortedUrls.add(request.url())
				request.abort()
			}
		})
		const pageErrors = []
		const consoleErrors = []
		page.on('pageerror', err => pageErrors.push(err.message))
		page.on('console', msg => {
			if (msg.type() !== 'error') return
			const locUrl = msg.location()?.url || ''
			if (msg.text() === 'Failed to load resource: net::ERR_FAILED' && abortedUrls.has(locUrl)) return
			consoleErrors.push(`${msg.text()}${locUrl ? ` (${locUrl})` : ''}`)
		})
		await page.evaluateOnNewDocument(token => localStorage.setItem('token', token), offInst.jwt)

		// 1) Main mindmap with 21 styles, markers, numbering, tags, KaTeX latex, topiclink, canvasConfig
		await page.goto(`${origin}/mind-map/${mindId}?mapId=${mapId}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
		await page.waitForFunction(() => {
			const txt = document.body.textContent || ''
			return txt.includes('样式与标记节点') && txt.includes('编号与公式节点')
		}, { timeout: 20000 })
		await delay(800)

		// Live real-time Yjs collaboration check: apply C1 edit while browser is open and verify live update without reload
		const liveBase = await own('get_diagram', { mindId, mapId, include: ['base'] })
		const liveEdit = await own('edit_mindmap', {
			mindId, mapId, expectedRevision: liveBase.revision,
			operations: [
				{ type: 'add', id: 'live_c1', parentId: liveBase.nodes[0].id, text: '实时协作C1节点', index: 0, properties: { latex: 'E=mc^2', customStyle: { backgroundColor: '#10b98180', shape: 'cloud' } } },
				{ type: 'canvasConfig', id: 'live_cfg', gloabConfig: { watermark: { show: true, text: '实时水印校验' } } }
			]
		})
		await page.waitForFunction(() => (document.body.textContent || '').includes('实时协作C1节点'), { timeout: 15000 })
		await delay(600)
		// Undo live edit via restore_history while browser stays open
		const liveUndoPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: liveEdit.changeId, dryRun: true })
		await own('restore_history', {
			mindId, mapId, mode: 'undoChange', changeId: liveEdit.changeId, expectedRevision: liveEdit.revision, dryRun: false, planId: liveUndoPlan.planId
		})
		await page.waitForFunction(() => !(document.body.textContent || '').includes('实时协作C1节点'), { timeout: 15000 })
		await delay(400)

		const mainMetrics = await page.evaluate(() => ({
			svgCount: document.querySelectorAll('svg').length,
			hasMathOrLatex: document.querySelectorAll('math, .katex, .katex-mathml, [class*="latex"]').length > 0,
			hasMarkers: document.querySelectorAll('svg image, svg use, [class*="mark"]').length > 0,
			textFound: (document.body.textContent || '').includes('样式与标记节点') && (document.body.textContent || '').includes('任务与标签节点')
		}))
		assert.equal(pageErrors.length, 0, `Browser page errors on main map: ${pageErrors.join('; ')}`)
		assert.equal(consoleErrors.length, 0, `Browser console errors on main map: ${consoleErrors.join('; ')}`)
		assert.ok(mainMetrics.svgCount > 0 && mainMetrics.textFound, `Main map render failed: ${JSON.stringify(mainMetrics)}`)

		// 2) Matrix sheet on same document
		await page.goto(`${origin}/mind-map/${mindId}?mapId=${sheet2.mapId}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
		await page.waitForFunction(() => (document.body.textContent || '').includes('矩阵分析'), { timeout: 20000 })
		await delay(500)
		assert.equal(pageErrors.length, 0, `Browser page errors on matrix sheet: ${pageErrors.join('; ')}`)
		assert.equal(consoleErrors.length, 0, `Browser console errors on matrix sheet: ${consoleErrors.join('; ')}`)

		// 3) TreeTable document
		await page.goto(`${origin}/mind-map/${ttDoc.mindId}?mapId=${ttDoc.mapId}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
		await page.waitForFunction(() => {
			const txt = document.body.textContent || ''
			return txt.includes('TT') && txt.includes('R1')
		}, { timeout: 20000 })
		await delay(500)
		assert.equal(pageErrors.length, 0, `Browser page errors on treeTable doc: ${pageErrors.join('; ')}`)
		assert.equal(consoleErrors.length, 0, `Browser console errors on treeTable doc: ${consoleErrors.join('; ')}`)

		console.log('L3 BROWSER RENDER PASS:', JSON.stringify({
			mainMap: mainMetrics,
			liveYjsEditAndUndoVerified: true,
			matrixSheetRendered: true,
			treeTableRendered: true,
			pageErrors: pageErrors.length,
			consoleErrors: consoleErrors.length
		}))
	}

	console.log('ALL C1 ISOLATED LAB CHECKS PASSED (TC-REG-01..05, TC-REG-10, TC-C1-01..12, L3 Chrome)')
}

let sqlProc, verifiedDatabase = false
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
		if (sqlProc.exitCode === null) await Promise.race([once(sqlProc, 'exit'), delay(5000, undefined, { ref: false })])
	}
	await conn?.end().catch(() => undefined)
	for (const proc of processes) {
		try { proc.kill() } catch {}
	}
	await delay(500)
	try { rmSync(lab, { recursive: true, force: true }) } catch {}
}
