import assert from 'node:assert/strict'
import { fork, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startHttpServer } from '../dist/server/http.js'

const mode = process.argv.slice(2).find(arg => ['--v03', '--capacity', '--matrix', '--soak', '--recovery'].includes(arg))
const capacity = mode === '--capacity'
const [lab, server, web, mysqlBin, redisBin, chrome, legacyServer, legacyMcp] = process.argv.slice(2).filter(arg => arg !== mode)
if (!lab || !server || !web || !mysqlBin || !redisBin) throw Error('Supply isolated lab, S and F client paths and database binaries')
const requireS = createRequire(join(server, 'package.json'))
const mysql = requireS('mysql2/promise')
const secret = randomBytes(24).toString('hex')
const database = 'v02_' + randomBytes(8).toString('hex')
const host = '127.0.0.1'
const directory = resolve(lab, 'db')
const processes = [], clients = []
let conn, http, browser, isolated = false
const port = 34000 + Math.floor(Math.random() * 5000)
function start(bin, args) {
	const process = spawn(bin, args, { windowsHide: true, cwd: lab, stdio: ['ignore', 'ignore', 'inherit'] })
	processes.push(process)
	return process
}
async function instance(init, source = server) {
	const child = fork(resolve(server, 'test/open/v02Lab.ts'), [], {
		execArgv: ['-r', requireS.resolve('ts-node/register/transpile-only'), '-r', requireS.resolve('tsconfig-paths/register')],
		cwd: lab, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
		env: { ...process.env, TS_NODE_PROJECT: join(source, 'tsconfig.json'), LAB_LEGACY: source === server ? '0' : '1', LAB_INIT: init ? '1' : '0', LAB_DB: database,
			LAB_CAPACITY: capacity ? '1' : '0',
			LAB_MODE: mode === '--v03' ? '' : mode || '',
			...(mode === '--v03' ? {
				LAB_V03: '1', MCP_03A: '1', MCP_03B: '1', MCP_03C: '1', MCP_03D: '1', MCP_03E: '1',
				MCP_INDEX_WORKER: '1', MCP_INDEX_READ: '1', MCP_INDEX_READY: '1', MCP_STORE: join(lab, 'private'),
				MCP_JOB_WORKER: '1', MCP_CHROME: chrome, MCP_XMIND: '1', MCP_PDF: '1'
			} : {}),
			LAB_MYSQL: String(port), LAB_REDIS: String(port + 1), LAB_WEB: web, LAB_CHROME: chrome, LAB_SECRET: secret, MIND_FRONT_URL: 'http://127.0.0.1',
			MCP_02B: '1', MCP_02C: '1', MCP_02D: '1', MCP_LARGE_EDIT: '1' }
	})
	processes.push(child)
	const done = once(child, 'exit').then(() => { throw Error('Nest host exited') })
	const [info] = await Promise.race([once(child, 'message'), done])
	return { ...info, child, async command(name) { child.send(name); return (await Promise.race([once(child, 'message', { signal: AbortSignal.timeout(15000) }), done]))[0] } }
}
async function connect(transport) {
	const client = new Client({ name: 'v02-test', version: '1' })
	clients.push(client)
	await client.connect(transport)
	return async (name, args = {}, expected) => {
		const response = await client.callTool({ name: 'gimimind_' + name, arguments: args })
		if (response.isError) {
			const error = JSON.parse(response.content[0].text)
			if (error.errorCode !== expected) throw Error(name + ' failed: ' + JSON.stringify(error))
			return error
		}
		assert.ok(!expected, name + ' expected ' + expected)
		assert.ok(response.structuredContent)
		return response.structuredContent
	}
}
async function run() {
	mkdirSync(lab, { recursive: true })
	if (existsSync(directory)) throw Error('Use a fresh lab directory')
	const init = start(mysqlBin, ['--no-defaults', '--initialize-insecure', '--datadir=' + directory])
	assert.equal((await once(init, 'exit'))[0], 0)
	const startCache = () => start(redisBin, ['--bind', host, '--port', String(port + 1), '--requirepass', secret, '--save', '', '--appendonly', 'no'])
	const cache = startCache()
	const sqlServer = start(mysqlBin, ['--no-defaults', '--console', '--datadir=' + directory, '--bind-address=' + host, '--mysqlx=0', '--port=' + port])
	for (let i = 0; i < 60; i++) {
		await delay(250)
		if (sqlServer.exitCode !== null || cache.exitCode !== null) throw Error('Local database failed to start')
		try { conn = await mysql.createConnection({ host, port, user: 'root' }); break } catch {}
	}
	assert.ok(conn)
	const query = async (sql, args) => (await conn.query(sql, args))[0]
	assert.equal(resolve((await query('SELECT @@datadir AS dir'))[0].dir).toLowerCase(), directory.toLowerCase())
	isolated = true
	await query('CREATE DATABASE ' + database + ' CHARACTER SET utf8mb4')
	await query('USE ' + database)
	const a = await instance(true), b = await instance(false)
	console.log('Two isolated Nest processes. Initial DDL and first backfill ms', a.migrationMs)
	const { owner, editor, reader, other, revoked, shareOnly } = a.tokens
	const api = async (instance, token, path, body, expected = 200) => {
		const response = await fetch(instance.base + '/open/' + path, {
			method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
			body: body && JSON.stringify(body)
		})
		const raw = await response.text()
		const json = JSON.parse(raw)
		api.observe?.(response.status, json.errorCode, Buffer.byteLength(raw))
		if (![expected].flat().some(code => (code === 200 && response.ok) || response.status === code)) throw Error(path + ' ' + response.status + ' ' + json.errorCode + ' ' + json.message)
		return response.ok ? json.data : json
	}
	if (mode && mode !== '--v03' && !capacity) {
		const { exercise } = await import('./v02Stress.mjs')
		return exercise(mode, { a, b, api, query, instance, cache, startCache, web, requireS })
	}
	if (capacity) {
		assert.ok(legacyServer, 'Provide the isolated old server source for comparison')
		const { runCapacity } = await import('./v02Capacity.mjs')
		return runCapacity({
			a, b, api, query, server, oldServer: () => instance(false, legacyServer),
			connectDb: () => mysql.createConnection({ host, port, user: 'root', database })
		})
	}
	const stdio = await connect(new StdioClientTransport({
		command: process.execPath, args: [resolve('dist/index.js')], env: { GIMIMIND_API_BASE_URL: a.base, GIMIMIND_API_TOKEN: editor }
	}))
	let lost = false
	http = await startHttpServer({ host, port: 0, apiBaseUrl: b.base, tokenCacheTtlMs: 0, fetchImpl: async (url, options) => {
		const response = await fetch(url, options)
		if (!lost && response.ok && options.headers['X-Request-Id'] === 'lost' && options.method === 'POST') {
			lost = true
			await response.body.cancel()
			throw new Error('response connection lost after commit')
		}
		return response
	} })
	const remote = token => connect(new StreamableHTTPClientTransport(new URL('http://' + host + ':' + http.address().port + '/mcp'), {
		requestInit: { headers: { authorization: 'Bearer ' + token } }
	}))
	const httpEdit = await remote(editor)
	const own = await remote(owner)
	if (mode === '--v03') {
		const { exercise } = await import('./v03Lab.mjs')
		return exercise({ a, b, api, query, instance, remote, stdio, httpEdit, own, requireS, chrome, lab, server, web })
	}
	const target = { mindId: 'mixed', mapId: 'refund' }
	console.log('Transport contracts', (await stdio('get_capabilities')).contractVersion, (await httpEdit('get_capabilities')).contractVersion)
	const mind = { mindId: 'mixed', mapId: 'first' }
	const bad = { type: 'updateNode', id: 'reject', x: 11, y: 0 }
	const edit = { ...target, operations: [{ type: 'addNode', id: 'appeal', text: '申诉' }, { type: 'addEdge', from: 'reject', to: 'appeal' }] }
	if (legacyServer) {
		const legacy = await instance(false, legacyServer)
		const oldApi = await connect(new StdioClientTransport({
			command: process.execPath, args: [resolve('dist/index.js')], env: { GIMIMIND_API_BASE_URL: legacy.base, GIMIMIND_API_TOKEN: editor }
		}))
		await oldApi('edit_flowchart', { ...edit, dryRun: true }, 'FEATURE_UNAVAILABLE')
		await oldApi('edit_mindmap', { ...mind, operations: [{ type: 'rename', id: 'task', text: '预演' }], dryRun: true }, 'FEATURE_UNAVAILABLE')
		assert.deepEqual(await legacy.command('traffic'), Array(2).fill('GET /api/v1/open/capabilities'))
		console.log('02-01 legacy server: two discovery GETs, zero writes')
	}
	await stdio('edit_flowchart', { ...target, operations: [bad] }, 'UNSUPPORTED_FIELD')
	await api(a, editor, 'flowcharts/mixed/operations', { operations: [bad] }, 400)
	const rejected = await api(a, editor, 'v2/flowcharts/mixed/operations', { contractVersion: 2, requestId: 'badXY', mapId: 'refund', dryRun: true, operations: [bad] }, 400)
	assert.equal(rejected.fieldPath, 'operations.0.x')
	assert.equal(rejected.operationIndex, 0)
	await api(a, editor, 'flowcharts/mixed/operations', { dryRun: true, operations: edit.operations }, 400)
	await api(a, revoked, 'capabilities', null, 401)
	assert.equal((await api(a, editor, 'capabilities?unexpected=true', null, 400)).fieldPath, 'unexpected')
	assert.equal((await api(a, editor, 'requests/key?unexpected=true', null, 400)).fieldPath, 'unexpected')
	await api(a, other, 'minds/mixed/maps', null, 404)
	await api(a, reader, 'v2/flowcharts/mixed/operations', { contractVersion: 2, mapId: 'refund', dryRun: true, operations: edit.operations, requestId: 'forbidden' }, 404)
	await api(a, shareOnly, 'minds/mixed/outline', null, 403)
	await stdio('edit_flowchart', { mindId: 'mixed', operations: edit.operations }, 'MAP_REQUIRED')
	console.log('02-01 input and authorization')
	const docs = await stdio('list_diagrams', { scope: 'shared', kind: 'flowchart', matchAnyMap: true })
	assert.equal(docs.total, 1)
	assert.equal(docs.list[0].permission, 3)
	assert.ok(!('folderId' in docs.list[0]))
	assert.equal(docs.list[0].matchedMaps[0].mapId, 'refund')
	assert.equal((await httpEdit('list_maps', { mindId: 'mixed' })).maps[1].name, '退款')
	const state = async () => ({
		documents: await query('SELECT id, SHA2(mind_json,256) AS digest, list_json_length, update_time FROM mind ORDER BY id'),
		snapshots: await query('SELECT map_id, sequence, SHA2(snapshot,256) AS digest, SHA2(state_vector,256) AS vector FROM mind_yjs_snapshot ORDER BY map_id'),
		sequences: await query('SELECT map_id, sequence, SHA2(encoded_update,256) AS digest FROM mind_yjs_update_log ORDER BY map_id, sequence'),
		generations: await query('SELECT mind_id, map_id, generation FROM open_map_generation ORDER BY mind_id, map_id'),
		a: await a.command('metrics'), b: await b.command('metrics'), rows: await query("SELECT (SELECT COUNT(*) FROM mind_history) historyCount, (SELECT COUNT(*) FROM mind_yjs_update_log) logs, (SELECT COUNT(*) FROM open_change) changesCount, (SELECT COUNT(*) FROM open_request) receipts, SHA2(mind_json,256) contentHash FROM mind WHERE id='mixed'") })
	const parentId = (await query("SELECT JSON_UNQUOTE(JSON_EXTRACT(mind_json,'$[0].rootTopic._id')) AS rootId FROM mind WHERE id='mixed'"))[0].rootId
	const before = await state()
	assert.equal(before.snapshots.length, 0)
	const task = { ...mind, operations: [{ type: 'update', id: 'task', properties: { taskValue: false } }] }
	const preview = await stdio('edit_flowchart', edit)
	assert.ok(preview.confirmationRequired && preview.changed && preview.planId)
	assert.equal(preview.changes.addedEdges, 1)
	const edge = preview.changes.items.find(item => item.key === 'edges')
	assert.equal(edge.after.from, 'reject')
	assert.equal(edge.after.to, preview.idMapping.appeal)
	const mindEdit = { ...mind, operations: [{ type: 'add', id: 'appeal', text: '申诉', index: 1, parentId }] }
	await httpEdit('edit_mindmap', { ...mindEdit, dryRun: true })
	await stdio('edit_flowchart', { ...edit, dryRun: true })
	assert.deepEqual(await state(), before)
	const confirm = (args, plan, requestId) => ({ ...args, expectedRevision: plan.revision, planId: plan.planId, requestId, dryRun: false })
	console.log('02-02 cold previews: snapshots, sequences, generations, history, receipts, changes, content, covers and broadcasts unchanged')
	for (const prefix of ['', 'v2/']) {
		const invalid = await api(a, owner, prefix + 'flowcharts/mixed/operations?dryRun=true', {
			mapId: 'refund', operations: edit.operations, ...(prefix ? { contractVersion: 2, expectedRevision: preview.revision, requestId: 'query' } : {})
		}, 400)
		assert.equal(invalid.fieldPath, 'dryRun')
	}
	await api(a, owner, 'minds/MIXED/outline?mapId=refund', null, 404)
	await api(a, owner, 'minds/MIXED/maps', null, 404)
	assert.deepEqual(await state(), before)
	const mindPlan = await stdio('edit_mindmap', mindEdit)
	const saved = await httpEdit('edit_mindmap', confirm(mindEdit, mindPlan, 'saveMind'))
	assert.deepEqual(saved.idMapping, mindPlan.idMapping)
	assert.equal((await stdio('get_diagram', mind)).revision, saved.revision)
	const warm = await state()
	await api(b, owner, 'v2/minds/mixed/operations', { contractVersion: 2, requestId: 'warm', mapId: 'first', dryRun: true, operations: task.operations })
	assert.deepEqual(await state(), warm)
	const noop = await httpEdit('edit_mindmap', { ...task, expectedRevision: saved.revision })
	assert.equal(noop.changed, false)
	assert.equal((await state()).rows[0].logs, 1)
	const linked = await own('edit_mindmap', { ...mind, expectedRevision: saved.revision, operations: [{ type: 'update', id: 'task', properties: { topiclink: { mapId: 'first', topicId: parentId } } }] })
	const unlink = { ...mind, expectedRevision: linked.revision, operations: [{ type: 'update', id: 'task', properties: { topiclink: null } }] }
	await own('edit_mindmap', unlink, 'PREVIEW_REQUIRED')
	const unlinkPlan = await own('edit_mindmap', { ...unlink, dryRun: true })
	assert.equal(unlinkPlan.changes.items[0].before.topiclink.topicId, parentId)
	assert.ok((await own('edit_mindmap', confirm(unlink, unlinkPlan, 'unlink'))).changed)
	console.log('02-02 mind preview and 02-07 no-op')
	await a.command('restore')
	await httpEdit('edit_flowchart', confirm(edit, preview, 'stale'), 'REVISION_CONFLICT')
	const fresh = await stdio('get_diagram', target)
	assert.notEqual(fresh.revision, preview.revision)
	const discarded = await stdio('edit_flowchart', edit)
	await a.command('expirePlans')
	await stdio('edit_flowchart', confirm(edit, discarded, 'expired'), 'PLAN_EXPIRED')
	const plan = await stdio('edit_flowchart', { ...edit, dryRun: true, expectedRevision: fresh.revision })
	const submit = confirm(edit, plan, 'retry')
	await stdio('edit_flowchart', { ...submit, autoRelayout: true }, 'PREVIEW_MISMATCH')
	const [left, right] = await Promise.all([stdio('edit_flowchart', submit), httpEdit('edit_flowchart', submit)])
	assert.equal(left.changeId, right.changeId)
	assert.deepEqual(left.idMapping, plan.idMapping)
	assert.equal((await state()).rows[0].logs, 1)
	assert.equal((await query("SELECT COUNT(*) AS n FROM open_request WHERE request_id='retry'"))[0].n, 1)
	assert.equal((await query("SELECT COUNT(*) AS n FROM open_change WHERE mind_id='mixed' AND map_id='refund'"))[0].n, 1)
	assert.deepEqual((await state()).sequences.map(row => [row.map_id, row.sequence]), [['refund', 1]])
	const replay = await httpEdit('get_request_result', { requestId: 'retry' })
	assert.equal(replay.result.revision, left.revision)
	assert.equal((await stdio('get_diagram', target)).revision, left.revision)
	await httpEdit('edit_flowchart', { ...submit, autoRelayout: true }, 'REQUEST_ID_REUSED')
	await api(a, owner, 'requests/retry', null, 404)
	assert.equal((await stdio('get_diagram', mind)).root.children.length, 1)
	console.log('02-02 flow preview, 02-03 reset, 02-04 race')
	const large = { mindId: 'mixed', mapId: 'large' }
	const old = await stdio('get_diagram', large)
	assert.equal(old.totalNodeCount, 301)
	assert.ok(old.truncated)
	const firstPage = await stdio('get_diagram', { ...large, limit: 3 })
	assert.equal(firstPage.returnedNodeCount, 3)
	const branch = await stdio('get_diagram', { ...large, rootId: 'd1', maxDepth: 7 })
	assert.equal(branch.returnedNodeCount, 7)
	await stdio('edit_mindmap', { ...large, dryRun: true, operations: [{ type: 'add', parentId: old.root.id, id: 'growth', index: 0, text: '超限新增' }] }, 'UNSUPPORTED_CONTENT')
	await stdio('edit_mindmap', { ...large, expectedRevision: old.revision, operations: [{ type: 'rename', id: 'd1', text: '更名' }] })
	await httpEdit('get_diagram', { ...large, limit: 3, cursor: firstPage.nextCursor }, 'CURSOR_STALE')
	const neighborhood = await httpEdit('get_diagram', { ...target, nodeIds: ['reject'], hops: 0 })
	assert.equal(neighborhood.boundaryEdges.length, 1)
	console.log('02-05 mixed, BFS, depth and large edit')
	const folder = await own('manage_folder', { action: 'create', name: '根目录' })
	const child = await own('manage_folder', { action: 'create', name: '子目录', parentId: folder.id })
	await own('manage_folder', { action: 'move', folderId: folder.id, parentId: child.id, expectedMetadataRevision: folder.metadataRevision }, 'INVALID_ARGUMENT')
	assert.equal((await own('list_folders')).list[0].id, folder.id)
	const copy = await own('manage_diagram', { mindId: 'mixed', action: 'copy', parentId: child.id, name: '临时副本', requestId: 'copy' })
	assert.ok(copy.mapMapping.refund && copy.mapMapping.refund !== 'refund')
	const moved = await own('manage_diagram', { mindId: copy.mindId, action: 'move', parentId: null, expectedMetadataRevision: copy.metadataRevision })
	assert.equal(moved.folderId, null)
	const newMind = await own('create_mindmap', { tree: { text: '新建' }, folderId: folder.id, createPublicShare: true })
	assert.ok(newMind.shareUrl)
	assert.equal(newMind.revision, (await own('get_diagram', { mindId: newMind.mindId })).revision)
	const newFlow = await own('create_flowchart', { nodes: [{ id: 'x', text: '审批' }] })
	assert.equal(newFlow.revision, (await own('get_diagram', { mindId: newFlow.mindId })).revision)
	console.log('02-07 folder, copy, create')
	const doc = { mindId: 'mixed' }
	const upgraded = await own('get_share', doc)
	assert.equal(upgraded.permission, 3)
	assert.ok(upgraded.shareRevision && !upgraded.shareUrl)
	assert.equal((await own('share_diagram', doc)).permission, 3)
	await own('share_diagram', { ...doc, permission: 1 }, 'SHARE_CONFIRMATION_REQUIRED')
	const initial = await own('share_diagram', { ...doc, action: 'update', expectedShareRevision: upgraded.shareRevision, permission: 3, password: 'test123', requestId: 'share' })
	assert.equal(initial.permission, 3)
	await api(a, owner, 'minds/mixed/share', { permission: 1 }, 409)
	const existing = await own('share_diagram', doc)
	await own('share_diagram', { ...doc, action: 'revoke', expectedShareRevision: upgraded.shareRevision }, 'REVISION_CONFLICT')
	await api(a, editor, 'minds/mixed/share?includeUrl=true', null, 404)
	assert.equal(existing.shareRevision, initial.shareRevision)
	assert.equal(existing.permission, 3)
	assert.equal((await own('get_share', doc)).shareUrl, undefined)
	await query("UPDATE mind_public_share SET expires_at='2020-01-01' WHERE mind_id='mixed'")
	const expired = await own('share_diagram', doc)
	await api(a, owner, 'minds/mixed/share', {}, 410)
	assert.equal(expired.status, 'expired')
	assert.equal(expired.shareUrl, undefined)
	const active = await own('share_diagram', { ...doc, action: 'update', expectedShareRevision: existing.shareRevision, password: null, expiresAt: null })
	assert.equal(active.hasPassword, false)
	assert.equal(active.status, 'active')
	const io = createRequire(resolve(web, '../../package.json'))('socket.io-client').io
	const joinShare = async (url, event) => {
		const socket = io(new URL(a.base).origin + '/mind-collaboration', { transports: ['websocket'], auth: { shareToken: new URL(url).searchParams.get('shareToken') }, forceNew: true, reconnection: false })
		socket.once('mind:ready', () => socket.emit('mind:join', Buffer.from(JSON.stringify(doc))))
		await once(socket, event, { signal: AbortSignal.timeout(4000) })
		return socket
	}
	const guest = await joinShare(active.shareUrl, 'mind:joined')
	const denied = once(guest, 'mind:permission', { signal: AbortSignal.timeout(4000) })
	const rotated = await own('share_diagram', { ...doc, action: 'rotate', expectedShareRevision: active.shareRevision })
	assert.notEqual(rotated.shareUrl, active.shareUrl)
	assert.equal((await denied)[0].permission, 0)
	guest.close()
	;(await joinShare(active.shareUrl, 'mind:error')).close()
	const guest2 = await joinShare(rotated.shareUrl, 'mind:joined')
	const notification = once(guest2, 'mind:permission', { signal: AbortSignal.timeout(4000) })
	await own('share_diagram', { ...doc, action: 'revoke', expectedShareRevision: rotated.shareRevision })
	assert.equal((await notification)[0].permission, 0)
	const blocked = once(guest2, 'mind:yjs:error', { signal: AbortSignal.timeout(4000) })
	guest2.emit('mind:yjs:join', Buffer.from(JSON.stringify(target)))
	assert.equal((await blocked)[0].mapId, 'refund')
	guest2.close()
	;(await joinShare(rotated.shareUrl, 'mind:error')).close()
	assert.equal((await own('get_share', doc)).exists, false)
	assert.equal((await own('get_request_result', { requestId: 'share' })).result.shareUrl, undefined)
	console.log('02-06 expiry, password, rotate, revoke, cross-instance session')
	if (chrome) {
		const puppeteer = requireS('puppeteer-core')
		browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
		const page = await browser.newPage()
		await page.setViewport({ width: 1440, height: 900 })
		const origin = new URL(a.base).origin
		await page.setRequestInterception(true)
		page.on('request', request => {
			const url = new URL(request.url())
			if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) request.continue()
			else request.abort()
		})
		page.on('pageerror', error => console.log('browser error', error.message.slice(0, 150)))
		page.on('response', response => { if (response.status() >= 400) console.log('browser request', new URL(response.url()).pathname, response.status()) })
		await page.evaluateOnNewDocument(token => localStorage.setItem('token', token), a.jwt)
		await page.goto(origin + '/mind-map/mixed?mapId=refund', { waitUntil: 'domcontentloaded' })
		await page.waitForFunction(() => document.body.innerText.includes('退款') && document.body.innerText.includes('申诉'), { timeout: 15000 })
			.catch(async error => {
				await page.screenshot({ path: join(lab, 'loadFailure.png') })
				throw error
			})
		assert.ok(await page.evaluate(() => document.body.innerText.includes('退款') && document.body.innerText.includes('申诉')))
		assert.equal(new URL(page.url()).pathname, '/mind-map/mixed')
		await page.waitForSelector('.gimi-tour button.ghost', { visible: true })
		await page.click('.gimi-tour button.ghost')
		await page.waitForSelector('.gimi-tour', { hidden: true })
		await delay(350)
		const firstRevision = (await api(a, reader, 'minds/mixed/outline?mapId=first')).revision
		const op = { ...target, operations: [
			{ type: 'updateNode', id: 'reject', text: '复核驳回' },
			{ type: 'addNode', id: 'review', text: '申诉复审' },
			{ type: 'addEdge', from: 'reject', to: 'review', label: '申请复审' }
		] }
		const pending = await httpEdit('edit_flowchart', op)
		const point = await page.evaluate(() => {
			const text = [...document.querySelectorAll('*')].reverse().find(item => item.textContent.trim() === '驳回' && item.getBoundingClientRect().width)
			const rect = text.getBoundingClientRect()
			return [rect.x + rect.width / 2, rect.y + rect.height / 2]
		})
		await page.mouse.click(...point, { clickCount: 2 })
		await delay(250)
		await page.keyboard.down('Control')
		await page.keyboard.press('a')
		await page.keyboard.up('Control')
		await page.keyboard.sendCharacter('浏览器驳回')
		await page.keyboard.press('Enter')
		await page.mouse.click(330, 422)
		await delay(2300)
		await page.screenshot({ path: join(lab, 'editor.png') })
		const changed = await httpEdit('get_diagram', target)
		assert.equal(changed.nodes.find(node => node.id === 'reject').text, '浏览器驳回')
		await httpEdit('edit_flowchart', confirm(op, pending, 'webConflict'), 'REVISION_CONFLICT')
		assert.equal((await api(a, reader, 'minds/mixed/outline?mapId=refund')).revision, changed.revision)
		const replanned = await httpEdit('edit_flowchart', { ...op, dryRun: true, expectedRevision: changed.revision })
		const finalCommit = confirm(op, replanned, 'webConfirm')
		const [webResult, concurrent] = await Promise.all([httpEdit('edit_flowchart', finalCommit), stdio('edit_flowchart', finalCommit)])
		assert.ok(webResult.changeId)
		assert.equal(concurrent.changeId, webResult.changeId)
		assert.deepEqual(webResult.idMapping, replanned.idMapping)
		assert.equal((await api(b, reader, 'minds/mixed/outline?mapId=first')).revision, firstRevision)
		const confirmed = await api(a, reader, 'minds/mixed/outline?mapId=refund')
		assert.equal(confirmed.nodes.filter(node => node.text === '申诉复审').length, 1)
		assert.equal(confirmed.edges.filter(edge => edge.from === 'reject' && edge.to === replanned.idMapping.review).length, 1)
		assert.equal((await stdio('edit_flowchart', finalCommit)).changeId, webResult.changeId)
		const link = await own('share_diagram', doc)
		assert.equal(link.permission, 1)
		await own('share_diagram', { ...doc, action: 'revoke', expectedShareRevision: link.shareRevision })
		assert.equal((await own('get_share', doc)).exists, false)
		await page.waitForFunction(() => document.body.innerText.includes('复核驳回'), { timeout: 5000 })
		await page.waitForFunction(() => document.body.innerText.includes('申诉复审'), { timeout: 5000 })
		await page.screenshot({ path: join(lab, 'confirmed.png') })
		console.log('G2 browser 02-03 conflict, reread, confirmed and live collaboration')

		await browser.close()
		browser = null
	}
	if (chrome) {
		await a.command('render')
		assert.ok((await stdio('get_capabilities')).formatsByKind.flowchart.includes('png'))
		for (const sheet of [mind, target]) {
			const png = await clients[0].callTool({ name: 'gimimind_export_diagram', arguments: { ...sheet, format: 'png' } })
			assert.ok(!png.isError, png.isError ? png.content[0].text : '')
			const images = png.content.filter(block => block.type === 'image')
			assert.equal(images.length, 1)
			const bytes = Buffer.from(images[0].data, 'base64')
			assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
			assert.deepEqual(png.structuredContent, { ...sheet, mimeType: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) })
			console.log('PNG', sheet.mapId, png.structuredContent.width, png.structuredContent.height)
		}
	}
	const outage = { ...target, operations: [{ type: 'addNode', id: 'late', text: '已提交' }], expectedRevision: (await httpEdit('get_diagram', target)).revision, requestId: 'lost' }
	await b.command('failRelay')
	const unknown = await httpEdit('edit_flowchart', outage, 'OUTCOME_UNKNOWN')
	assert.equal(unknown.requestId, 'lost')
	const receipt = await stdio('get_request_result', { requestId: 'lost' })
	assert.equal(receipt.result.requestId, 'lost')
	assert.equal(receipt.mapId, 'refund')
	assert.equal((await query("SELECT COUNT(*) AS n FROM open_change WHERE change_id=?", [receipt.changeId]))[0].n, 1)
	assert.deepEqual(await b.command('resync:' + receipt.changeId), target)
	// Reconnect through the other instance as an authorized editor. The
	// committed delta must be present even though the Redis relay failed.
	const reconnect = io(new URL(a.base).origin + '/mind-collaboration', {
		transports: ['websocket'], auth: { token: a.jwt }, forceNew: true, reconnection: false
	})
	const Y = requireS('yjs')
	const replica = new Y.Doc()
	try {
		const waitFor = event => once(reconnect, event, { signal: AbortSignal.timeout(4000) })
		await waitFor('mind:ready')
		const joined = waitFor('mind:joined')
		reconnect.emit('mind:join', doc)
		await joined
		const sync = waitFor('mind:yjs:sync-step2')
		reconnect.emit('mind:yjs:join', target)
		const [payload] = await sync
		assert.equal(payload.mapId, target.mapId)
		Y.applyUpdate(replica, Buffer.from(payload.update, 'base64'))
		const topics = replica.getMap('sheet').get('topics')
		assert.equal([...topics.values()].filter(row => row.get('text') === '已提交').length, 1)
		console.log('02-04 relay loss: authorized socket rejoined on peer, exactly one committed node')
	} finally {
		reconnect.close()
		replica.destroy()
	}
	console.log('02-04 async relay failure recorded against committed change')
	assert.equal((await stdio('edit_flowchart', outage)).changeId, receipt.changeId)
	assert.equal((await stdio('get_diagram', target)).nodes.filter(node => node.text === '已提交').length, 1)
	await query("UPDATE share_mind SET permission=? WHERE target_user_id='editor'", [Buffer.from([1])])
	await api(a, editor, 'requests/lost', null, 404)
	await api(b, editor, 'v2/flowcharts/mixed/operations', { contractVersion: 2, mapId: 'refund', dryRun: true, operations: edit.operations, requestId: 'denied' }, 404)
	// The expanded suite spans more than one real per-user rate window.
	// Wait for expiration, without clearing counters or raising the limit.
	const waitMs = await a.command('rateWindow')
	if (waitMs > 0) await delay(waitMs + 250)
	await b.command('02B=0')
	await own('create_mindmap', { tree: { text: '禁止创建' } }, 'FEATURE_UNAVAILABLE')
	assert.equal((await own('list_maps', doc)).maps[1].mapId, 'refund')
	await b.command('02B=1')
	await b.command('02C=0')
	await own('list_maps', doc, 'FEATURE_UNAVAILABLE')
	assert.equal((await own('get_share', doc)).exists, false)
	await b.command('02C=1')
	await b.command('02D=0')
	await own('share_diagram', doc, 'FEATURE_UNAVAILABLE')
	assert.equal((await own('get_capabilities')).features.edit, true)
	await b.command('02D=1')
	await b.command('LARGE_EDIT=0')
	await own('edit_mindmap', { ...large, dryRun: true, operations: [{ type: 'rename', id: 'd1', text: '保护' }] }, 'RESULT_TOO_LARGE')
	await a.command('cleanup')
	assert.equal((await query("SELECT JSON_LENGTH(result_ref) AS size FROM open_request WHERE request_id='copy'"))[0].size, 0)
	assert.equal((await query('SELECT COUNT(*) AS count FROM open_map_generation WHERE mind_id=?', [copy.mindId]))[0].count, 0)
	await api(a, owner, 'requests/copy', null, 404)
	console.log('Independent switches and permanent removal of isolated copy')
	const timings = [], sizes = []
	for (let round = 0; round < 12; round++) {
		await Promise.all([a, b, a, b].map(async instance => {
			const start = performance.now()
			const data = await api(instance, reader, 'minds/mixed/outline?mapId=large&limit=50')
			assert.equal(data.returnedNodeCount, 50)
			timings.push(performance.now() - start)
			sizes.push(Buffer.byteLength(JSON.stringify(data)))
		}))
	}
	timings.sort((a,b) => a-b)
	console.log('301 nodes 50 per page n=48 concurrency=4 p95(ms)', timings[45].toFixed(1), 'max payload bytes', Math.max(...sizes))
	await a.command('off')
	await b.command('off')
	await stdio('edit_flowchart', { ...edit, dryRun: true }, 'FEATURE_UNAVAILABLE')
	await own('get_share', doc, 'FEATURE_UNAVAILABLE')
	await own('list_folders', {}, 'FEATURE_UNAVAILABLE')
	await api(b, owner, 'v2/flowcharts/mixed/operations', { contractVersion: 2, mapId: 'refund', dryRun: true, operations: edit.operations, requestId: 'off' }, 400)
	assert.equal((await own('get_request_result', { requestId: 'share' })).state, 'completed')
	await api(a, owner, 'minds/mixed/operations', { mapId: 'first', operations: [{ type: 'rename', id: 'task', text: '兼容修改' }] })
	const legacy = await api(a, owner, 'minds/mixed/outline?mapId=first')
	assert.equal(legacy.root.children[0].text, '兼容修改')
	assert.equal((await query("SELECT JSON_EXTRACT(mind_json,'$[0].rootTopic.children[0].taskProgress') AS progress FROM mind WHERE id='mixed'"))[0].progress, 70)
	const oldClient = new Client({ name: 'compat', version: '0.1.0' })
	clients.push(oldClient)
	await oldClient.connect(new StdioClientTransport({
		command: process.execPath, args: ['--import', 'tsx', resolve(legacyMcp || 'node_modules/v02Baseline/src/index.ts')],
		env: { GIMIMIND_API_BASE_URL: a.base, GIMIMIND_API_TOKEN: owner }
	}))
	const original = (await oldClient.listTools()).tools.map(tool => tool.name)
	assert.equal(original.length, 8)
	for (const client of [oldClient, clients[0], clients[1]]) {
		const listed = (await client.listTools()).tools.map(tool => tool.name)
		for (const tool of original) assert.ok(listed.includes(tool))
		const { resources } = await client.listResources()
		const { prompts } = await client.listPrompts()
		assert.equal(resources.length, 3)
		assert.equal(prompts.length, 3)
		for (const { uri } of resources) assert.ok((await client.readResource({ uri })).contents.length)
		for (const prompt of prompts) {
			const args = Object.fromEntries(prompt.arguments.filter(item => item.required).map(item => [item.name, 'demo']))
			assert.ok((await client.getPrompt({ name: prompt.name, arguments: args })).messages.length)
		}
	}
	const compat = async (name, args) => {
		const result = await oldClient.callTool({ name: 'gimimind_' + name, arguments: args })
		assert.ok(!result.isError, name + ' failed')
		return result.content[0].text
	}
	await compat('list_diagrams', {})
	await compat('create_mindmap', { tree: { text: 'oldClient' } })
	await compat('create_flowchart', { nodes: [{ id: 't', text: 'legacy' }] })
	await compat('get_diagram', mind)
	await compat('edit_mindmap', task)
	const taskState = (await query("SELECT JSON_EXTRACT(mind_json,'$[0].rootTopic.children[0]') AS task FROM mind WHERE id='mixed'"))[0].task
	assert.equal(taskState.taskProgress, 70)
	assert.equal(taskState.taskStatus, 'blocked')
	assert.equal(taskState.taskValue, false)
	await compat('edit_flowchart', { ...target, operations: [{ type: 'updateNode', id: 'reject', text: '旧工具修改' }] })
	await compat('share_diagram', doc)
	await compat('export_diagram', { ...target, format: 'mermaid' })
	assert.equal((await stdio('get_diagram', target)).nodes[0].text, '旧工具修改')
	console.log('Original M 0.1.0 eight calls, resources and prompts via old and new clients')
	for (const sql of readFileSync(join(server, 'migrations/20261230_open_v02_check.sql'), 'utf8').split(';')) {
		if (!sql.trim()) continue
		const result = await query(sql)
		if (result[0]) for (const field of ['invalid', 'duplicated', 'missing']) if (field in result[0]) assert.equal(result[0][field], 0)
	}
	await query("UPDATE open_request SET expires_at=CURRENT_TIMESTAMP - INTERVAL 1 DAY WHERE request_id='copy'")
	await query("UPDATE open_change SET create_time=CURRENT_TIMESTAMP - INTERVAL 91 DAY WHERE mind_id='mixed' LIMIT 1")
	const batches = readFileSync(join(server, 'migrations/20261230_open_v02_cleanup.sql'), 'utf8').split(';').filter(s => s.trim())
	for (const sql of batches) assert.equal((await query(sql)).affectedRows, 1)
	for (const sql of batches) assert.equal((await query(sql)).affectedRows, 0)
	assert.equal((await own('get_request_result', { requestId: 'share' })).state, 'completed')
	console.log('Retention batches and unexpired receipt')
	await a.command('on')
	await b.command('on')
	await query("INSERT INTO mind(id,user_id,name,mind_json,create_time) SELECT 'caseTest','owner','test',JSON_ARRAY(mind_json->'$[0]',JSON_SET(mind_json->'$[0]','$.id','FIRST','$.rootTopic.text','Another sheet')),NOW() FROM mind WHERE id='mixed'")
	const readCase = (instance, id) => api(instance, owner, 'minds/caseTest/outline?mapId=' + id)
	const first = await readCase(a, 'first')
	const second = await readCase(a, 'FIRST')
	assert.equal(second.root.text, 'Another sheet')
	assert.notEqual(first.revision, second.revision)
	const caseWrite = (instance, mapId, expectedRevision, text) => api(instance, owner, 'v2/minds/caseTest/operations', {
		mapId, contractVersion: 2, requestId: 'case_' + mapId, expectedRevision, operations: [{ type: 'rename', id: 'task', text }]
	})
	const beforeFailure = await state()
	await query("CREATE TRIGGER fail_log BEFORE INSERT ON mind_yjs_update_log FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='isolated rollback'")
	try {
		await assert.rejects(caseWrite(b, 'FIRST', second.revision, 'changed second'), /500 INTERNAL_ERROR/)
	} finally {
		await query('DROP TRIGGER fail_log')
	}
	assert.deepEqual(await state(), beforeFailure)
	assert.deepEqual(await readCase(b, 'FIRST'), second)
	await api(b, owner, 'requests/case_FIRST', null, 404)
	console.log('02-04 failed log insert rolled back receipt, change, generation and content before same-key retry')
	await caseWrite(b, 'FIRST', second.revision, 'changed second')
	assert.deepEqual(await readCase(a, 'first'), first)
	await caseWrite(a, 'first', first.revision, 'changed first')
	assert.equal((await readCase(b, 'first')).root.children[0].text, 'changed first')
	assert.equal((await readCase(a, 'FIRST')).root.children[0].text, 'changed second')
	assert.deepEqual((await query("SELECT JSON_EXTRACT(mind_json,'$[*].id') AS ids FROM mind WHERE id='caseTest'"))[0].ids, ['first', 'FIRST'])
	for (const table of ['mind_yjs_snapshot', 'mind_yjs_update_log', 'open_map_generation']) {
		assert.equal((await query("SELECT COUNT(DISTINCT map_id) AS n FROM " + table + " WHERE mind_id='caseTest'"))[0].n, 2)
	}
	console.log('02-03/04/05 exact map IDs and request keys: first and FIRST isolated across instances')
	const legacyLink = await own('get_share', doc)
	const webShare = await fetch(a.base + '/mind/public-share', {
		method: 'POST', headers: { authorization: a.jwt, 'content-type': 'application/json' },
		body: JSON.stringify({ ...doc, permission: 3, expectedShareRevision: legacyLink.shareRevision })
	})
	assert.ok(webShare.ok)
	const updated = (await webShare.json()).data
	assert.equal(updated.permission, 3)
	assert.ok(updated.shareRevision && updated.shareRevision !== legacyLink.shareRevision)
	assert.equal((await own('get_share', doc)).shareRevision, updated.shareRevision)
	await own('share_diagram', { ...doc, action: 'revoke', expectedShareRevision: legacyLink.shareRevision }, 'REVISION_CONFLICT')
	assert.equal((await own('get_share', { ...doc, includeUrl: true })).permission, 3)
	await own('share_diagram', { ...doc, action: 'revoke', expectedShareRevision: updated.shareRevision })
	console.log('02-06 web JWT change invalidated earlier Open API share revision')
	console.log('02-04 post-commit loss, access revoked, flags off, legacy mutation, migration checks')
}
try {
	await run()
} finally {
	await browser?.close()
	for (const client of clients) await client.close().catch(() => {})
	http?.close()
	if (mode === '--v03') {
		await Promise.all(processes.filter(child => child.connected).map(async child => {
			const done = once(child, 'exit')
			child.send('close')
			await Promise.race([done,delay(3000)])
		}))
	}
	if (conn) {
		if (isolated) await conn.query('SHUTDOWN').catch(() => {})
		await conn.end().catch(() => {})
	}
	for (const child of processes.reverse()) if (child.exitCode === null && child.connected) child.send('close')
	await delay(1000)
	for (const child of processes) if (child.exitCode === null) child.kill()
}
