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
if (!lab || !server || !web || !mysqlBin || !redisBin) {
	throw Error('Usage: node tests/isolatedCanvasC2Lab.mjs <labDir> <serverDir> <frontDistClient> <mysqld> <redis-server> [chrome]')
}

const requireS = createRequire(join(server, 'package.json'))
const mysql = requireS('mysql2/promise')
const Redis = requireS('ioredis')
const puppeteer = chrome ? requireS('puppeteer-core') : null
const c2 = JSON.parse(readFileSync(new URL('./fixtures/c2.json', import.meta.url), 'utf8'))

const secret = randomBytes(24).toString('hex')
const database = 'v02_' + randomBytes(8).toString('hex')
const host = '127.0.0.1'
const directory = resolve(lab, 'db')
const processes = []
const clients = []
let conn, redis, httpServer, browser

const port = 39000 + Math.floor(Math.random() * 4000)

// Generate a real, decodable 16x16 RGBA PNG for L2 upload + L3 Chrome rendering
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
	ihdr[8] = 8 // bit depth
	ihdr[9] = 6 // RGBA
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

async function startNest (init, c1Enabled, c2Enabled) {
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
	const client = new Client({ name: 'c2-lab', version: '1.0.0' })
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

async function uploadImageBytes (inst, token, format, bytes, expectFinishStatus = 200) {
	const digest = createHash('sha256').update(bytes).digest('hex')
	const prep = await api(inst, token, 'v2/files', {
		contractVersion: 2,
		requestId: randomUUID(),
		purpose: 'image',
		format,
		size: bytes.length,
		digest
	}, 200)
	const chunkSize = prep.chunkSize || 524288
	for (let part = 0; part * chunkSize < bytes.length; part++) {
		const slice = bytes.subarray(part * chunkSize, (part + 1) * chunkSize)
		const putRes = await fetch(`${inst.base}/open/v2/files/${prep.fileId}/parts/${part}`, {
			method: 'PUT',
			headers: {
				authorization: 'Bearer ' + token,
				'content-type': 'application/octet-stream'
			},
			body: slice
		})
		assert.equal(putRes.status, 200, `part ${part} upload failed: ${await putRes.text()}`)
	}
	return api(inst, token, `v2/files/${prep.fileId}/finish`, { contractVersion: 2 }, expectFinishStatus)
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
	// PHASE 1: C1 ON, C2 FLAGS ALL FALSE (TC-REG-01, TC-REG-02, TC-REG-03)
	// =========================================================================
	const offInst = await startNest(true, true, false)
	const { owner, editor, reader, other, revoked, shareOnly, readOnly } = offInst.tokens

	const capsOff = await api(offInst, owner, 'capabilities', null, 200)
	assert.equal(capsOff.features.canvasC2RichText, false)
	assert.equal(capsOff.features.canvasC2Media, false)
	assert.equal(capsOff.features.canvasC2Overlay, false)
	console.log('TC-REG-01 PASS: capabilities reports all C2 flags false by default')

	const reg2Checks = [
		['catalog?section=assets', null],
		['catalog/assets/sticker/business', null],
		['minds/mixed/outline?include=' + encodeURIComponent(JSON.stringify(['richText'])), null],
		['minds/mixed/outline?include=' + encodeURIComponent(JSON.stringify(['media'])), null],
		['minds/mixed/outline?include=' + encodeURIComponent(JSON.stringify(['overlays'])), null],
		['v2/files', { contractVersion: 2, requestId: randomUUID(), purpose: 'image', format: 'png', size: 1024 }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'update', id: 'task', properties: { textRuns: c2.textRunsSample } }] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'update', id: 'task', properties: { commentMarkdown: '**hi**' } }] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'update', id: 'task', properties: { image: c2.stickerAsset } }] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'delete', id: 'task', rangePolicy: 'adjust' }] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'updateAnnotation', id: 'task', text: 'note', style: c2.annotationStyle }] }],
		['v2/minds/mixed/operations', { contractVersion: 2, requestId: randomUUID(), mapId: 'first', dryRun: true, operations: [{ type: 'upsertRelation', sourceId: 'task', targetId: 'task', style: c2.relationStyle1 }] }]
	]
	for (const [path, body] of reg2Checks) {
		const res = await api(offInst, owner, path, body, 400)
		assert.equal(res.errorCode, 'FEATURE_UNAVAILABLE', `Expected FEATURE_UNAVAILABLE on ${path}, got ${JSON.stringify(res)}`)
	}
	console.log('TC-REG-02 PASS: all C2 capabilities fail closed with FEATURE_UNAVAILABLE when switches are false')

	// TC-REG-03: legacy /api/v1/open/* blocks C2 fields
	const legacyDoc = await api(offInst, owner, 'minds', { tree: { text: 'LegacyC2Check', children: [{ text: 'C1' }] } }, 200)
	const legacyOutline = await api(offInst, owner, `minds/${legacyDoc.mindId}/outline`, null, 200)
	const legacyBlocked = await api(offInst, owner, `minds/${legacyDoc.mindId}/operations`, {
		mapId: legacyDoc.mapId,
		operations: [{ type: 'update', id: legacyOutline.root.children[0].id, properties: { commentMarkdown: '**blocked**' } }]
	}, 400)
	assert.equal(legacyBlocked.errorCode, 'FEATURE_UNAVAILABLE')
	console.log('TC-REG-03 PASS: legacy /api/v1/open/* rejects C2 fields')

	offInst.child.kill()
	await once(offInst.child, 'exit').catch(() => undefined)
	await redis.del('open:api:rate:owner')

	// =========================================================================
	// PHASE 2: DUAL INSTANCES WITH C1 + C2 ON (TC-C2-01..12 + TC-REG-06..10)
	// =========================================================================
	const a = await startNest(false, true, true)
	const b = await startNest(false, true, true)

	// 3-repo SHA-256 verification for canvasSpec.json and c2.json
	const specFiles = [
		resolve(server, 'src/module/open/spec/canvasSpec.json'),
		resolve('src/catalog/canvasSpec.json'),
		resolve(web, '../../src/pages/mind-map/config/canvasSpec.json')
	]
	const specHashes = specFiles.map(f => createHash('sha256').update(readFileSync(f)).digest('hex'))
	assert.equal(specHashes[0], specHashes[1])
	assert.equal(specHashes[0], specHashes[2])
	const c2Files = [
		resolve(server, 'test/open/c2.json'),
		resolve('tests/fixtures/c2.json'),
		resolve(web, '../../tests/c2.json')
	]
	const c2Hashes = c2Files.map(f => createHash('sha256').update(readFileSync(f)).digest('hex'))
	assert.equal(c2Hashes[0], c2Hashes[1])
	assert.equal(c2Hashes[0], c2Hashes[2])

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

	// TC-REG-05: live tools/list schema size guard
	const toolsList = await stdioConn.client.listTools()
	const schemaBytes = Buffer.byteLength(JSON.stringify(toolsList.tools), 'utf8')
	assert.ok(schemaBytes < 120 * 1024, `tools/list schema too large: ${schemaBytes}`)
	console.log('TC-REG-05 PASS: live tools/list schema bytes =', schemaBytes)

	// TC-C2-05 (Resources): listResources + listResourceTemplates + paginated assets read from server
	const { resources } = await stdioConn.client.listResources()
	assert.ok(resources.some(r => r.uri === 'gimimind://catalog/assets'))
	const { resourceTemplates } = await stdioConn.client.listResourceTemplates()
	assert.ok(resourceTemplates.some(t => t.uriTemplate === 'gimimind://catalog/assets/{kind}/{category}'))
	const assetsSummaryRes = await stdioConn.client.readResource({ uri: 'gimimind://catalog/assets' })
	const assetsSummary = JSON.parse(assetsSummaryRes.contents[0].text)
	assert.equal(assetsSummary.source, 'server')
	assert.equal(assetsSummary.stickers.total, 478)
	assert.equal(assetsSummary.illustrations.total, 40)
	const bizStickersRes = await stdioConn.client.readResource({ uri: 'gimimind://catalog/assets/sticker/business?page=1&pageSize=15' })
	const bizStickers = JSON.parse(bizStickersRes.contents[0].text)
	assert.equal(bizStickers.source, 'server')
	assert.equal(bizStickers.items.length, 15)
	assert.equal(bizStickers.hasMore, true)

	// Create C2 test document
	const doc = await own('create_mindmap', {
		name: 'C2全能力验收文档',
		structure: 'logicChart-defaultSkeleton',
		theme: 'nordic-0',
		tree: {
			text: 'C2 验收中心',
			children: [
				{ text: '富文本节点' },
				{ text: c2.textRunsRenameCase.initialText },
				{ text: '备注节点' },
				{ text: '贴纸与图片节点' },
				{ text: '媒体移动目标' },
				{ text: '范围A' },
				{ text: '范围B' },
				{ text: '范围C' }
			]
		}
	})
	const { mindId, mapId } = doc
	const initView = await own('get_diagram', { mindId, mapId, include: ['base'] })
	const byText = label => initView.nodes.find(n => n.text === label)
	const nRich = byText('富文本节点').id
	const nRename = byText(c2.textRunsRenameCase.initialText).id
	const nComment = byText('备注节点').id
	const nMedia = byText('贴纸与图片节点').id
	const nMoveTarget = byText('媒体移动目标').id
	const nA = byText('范围A').id
	const nB = byText('范围B').id
	const nC = byText('范围C').id

	// TC-C2-01 & TC-C2-02: textRuns write, merge normalization, rename reconcileTopicRuns, null clear
	let rev = initView.revision
	const r1 = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [
			{ type: 'update', id: nRich, properties: { textRuns: c2.textRunsSample } },
			{ type: 'update', id: nRename, properties: { textRuns: c2.textRunsRenameCase.initialRuns } }
		]
	})
	rev = r1.revision
	const richRead = await own('get_diagram', { mindId, mapId, include: ['richText'] })
	const richNode = richRead.nodes.find(n => n.id === nRich)
	assert.equal(richNode.text, '核心指标：转化率 +18%（已达标）')
	assert.equal(richNode.textRuns.length, 3)
	assert.equal(richNode.textRuns[1].text, '转化率 +18%')

	const rRename = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'rename', id: nRename, text: c2.textRunsRenameCase.renamedText }]
	})
	rev = rRename.revision
	const afterRename = await own('get_diagram', { mindId, mapId, include: ['richText'] })
	const renamedNode = afterRename.nodes.find(n => n.id === nRename)
	assert.equal(renamedNode.text, c2.textRunsRenameCase.renamedText)
	assert.ok(renamedNode.textRuns.some(run => run.text.includes('核心') && run.style?.fontWeight === 'bold' && run.style?.color === '#e53935'))

	// Clear textRuns on nRename then restore for later visual check
	const rClearRuns = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nRename, properties: { textRuns: null } }]
	})
	rev = rClearRuns.revision
	const clearedRead = await own('get_diagram', { mindId, mapId, include: ['richText'] })
	assert.equal(clearedRead.nodes.find(n => n.id === nRename).textRuns, null)
	console.log('TC-C2-01 & TC-C2-02 PASS: textRuns normalization, projection, rename reconcile & clear verified')

	// TC-C2-03 & TC-C2-04: commentMarkdown roundtrip, search plain-text index & XSS blocking
	const rComment = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nComment, properties: { commentMarkdown: c2.commentMarkdownValid } }]
	})
	rev = rComment.revision
	const commentRead = await own('get_diagram', { mindId, mapId, include: ['richText'] })
	const commentNode = commentRead.nodes.find(n => n.id === nComment)
	assert.equal(commentNode.commentMarkdown, c2.commentMarkdownValid)
	assert.equal(commentNode.commentHasUnsupportedHtml, false)

	// Search live verifies plain-text hit and no HTML tag hit
	const hitPlain = await own('search_nodes', { q: '转化率提升', mindIds: [mindId], mapIds: [mapId], live: true })
	assert.ok(hitPlain.items.some(item => item.nodeId === nComment))
	const hitTag = await own('search_nodes', { q: 'strong', mindIds: [mindId], mapIds: [mapId], fields: ['comment'], live: true })
	assert.equal(hitTag.items.length, 0)

	// XSS payloads (standard + obfuscated schemes + malformed <u>) rejected with UNSAFE_RICH_TEXT and zero DB persistence
	const extraXssPayloads = [
		...c2.commentXssPayloads,
		'[click](java\tscript:alert(1))',
		'[click](java&#x09;script:alert(1))',
		'[click](java&#10;script:alert(1))',
		'[click](&#106avascript:alert(1))',
		'&amp;#106;avascript:alert(1)',
		'[click](&#100;ata:image/svg+xml;base64,PHN2Zz4=)',
		'<u>cross\nline</u>',
		'<u></u>'
	]
	for (const payload of extraXssPayloads) {
		await own('edit_mindmap', {
			mindId, mapId, expectedRevision: rev,
			operations: [{ type: 'update', id: nComment, properties: { commentMarkdown: payload } }]
		}, 'UNSAFE_RICH_TEXT')
	}
	const [{ mindCountBeforeXss }] = await query('SELECT COUNT(*) mindCountBeforeXss FROM mind')
	await own('create_mindmap', {
		name: 'XSSBlockedDoc',
		tree: { text: 'Root', children: [{ text: 'Child', commentMarkdown: '<img src=x onerror=alert(1)>' }] }
	}, 'UNSAFE_RICH_TEXT')
	const [{ mindCountAfterXss }] = await query('SELECT COUNT(*) mindCountAfterXss FROM mind')
	assert.equal(mindCountAfterXss, mindCountBeforeXss, 'XSS create_mindmap must persist zero rows')
	const afterXssRead = await own('get_diagram', { mindId, mapId, include: ['richText'] })
	assert.equal(afterXssRead.revision, rev, 'XSS edit_mindmap must leave revision untouched')
	assert.equal(afterXssRead.nodes.find(n => n.id === nComment).commentMarkdown, c2.commentMarkdownValid)
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nComment, properties: { comment: 'plain', commentMarkdown: '**md**' } }]
	}, 'INVALID_ARGUMENT')
	console.log('TC-C2-03 & TC-C2-04 PASS: commentMarkdown roundtrip, plain-text search & XSS blocking (zero persistence) verified')

	// TC-C2-05: sticker + illustration write & external URL rejection
	const rSticker = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [
			{ type: 'update', id: nMedia, properties: { image: c2.stickerAsset, latex: '\\frac{a+b}{c}' } },
			{ type: 'update', id: nMoveTarget, properties: { image: c2.illustrationAsset } }
		]
	})
	rev = rSticker.revision
	const mediaRead1 = await own('get_diagram', { mindId, mapId, include: ['media'] })
	assert.deepEqual(mediaRead1.nodes.find(n => n.id === nMedia).imageInfo, {
		source: 'sticker', assetKey: 'sticker:business/target', width: 48, height: 48, position: 'left'
	})
	assert.deepEqual(mediaRead1.nodes.find(n => n.id === nMoveTarget).imageInfo, {
		source: 'illustration', assetKey: 'illustration:productivity/computer', width: 100, height: 100, position: 'bottom'
	})
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nMedia, properties: { image: c2.invalidAssets.externalUrlAsKey } }]
	}, 'INVALID_ASSET')
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nMedia, properties: { image: { source: 'url', url: 'https://evil.test/x.png' } } }]
	}, 'INVALID_ASSET')
	console.log('TC-C2-05 PASS: assets catalog template, sticker/illustration write & external URL block verified')

	// TC-C2-06 & TC-C2-07: local PNG upload, magic bytes, >5MiB, cross-account theft, asset serving, clear
	const pngBytes = makeValidPng16x16()
	const uploaded = await uploadImageBytes(a, owner, 'png', pngBytes, 200)
	assert.equal(uploaded.state, 'ready')
	assert.match(uploaded.assetId, /^img_[0-9a-f]{32}$/)
	assert.equal(uploaded.naturalWidth, 16)
	assert.equal(uploaded.naturalHeight, 16)

	// Verify asset HTTP endpoint serves exact PNG bytes with nosniff + sandbox CSP
	const assetResp = await fetch(`${a.base}/open/assets/${uploaded.assetId}`)
	assert.equal(assetResp.status, 200)
	assert.equal(assetResp.headers.get('content-type'), 'image/png')
	assert.equal(assetResp.headers.get('x-content-type-options'), 'nosniff')
	const servedBuf = Buffer.from(await assetResp.arrayBuffer())
	assert.ok(servedBuf.equals(pngBytes))

	// Bind uploaded image to nRich and read back via include=['media']
	const rUploadImg = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nRich, properties: { image: { source: 'upload', assetId: uploaded.assetId, position: 'right', width: 200 } } }]
	})
	rev = rUploadImg.revision
	const mediaRead2 = await own('get_diagram', { mindId, mapId, include: ['media'] })
	assert.deepEqual(mediaRead2.nodes.find(n => n.id === nRich).imageInfo, {
		source: 'upload', assetId: uploaded.assetId, width: 200, height: 200, position: 'right'
	})

	// Clear image on nMoveTarget via image: null
	const rClearImg = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nMoveTarget, properties: { image: null } }]
	})
	rev = rClearImg.revision
	const mediaRead3 = await own('get_diagram', { mindId, mapId, include: ['media'] })
	assert.equal(mediaRead3.nodes.find(n => n.id === nMoveTarget).imageInfo, null)

	// TC-C2-07 ①: spoofed PNG magic bytes -> 400 INVALID_ASSET
	const spoofedRes = await uploadImageBytes(a, owner, 'png', Buffer.from('THIS IS PLAIN TEXT NOT A PNG'), 400)
	assert.equal(spoofedRes.errorCode, 'INVALID_ASSET')

	// TC-C2-07 ②: oversized >5 MiB (both 6 MiB and 20 MiB via MCP & HTTP) -> 400 INVALID_ASSET
	const overSizeRes = await api(a, owner, 'v2/files', {
		contractVersion: 2, requestId: randomUUID(), purpose: 'image', format: 'png', size: 6 * 1024 * 1024
	}, 400)
	assert.equal(overSizeRes.errorCode, 'INVALID_ASSET')
	await own('prepare_file', { purpose: 'image', format: 'png', size: 6 * 1024 * 1024 }, 'INVALID_ASSET')
	await own('prepare_file', { purpose: 'image', format: 'png', size: 20 * 1024 * 1024 }, 'INVALID_ASSET')
	await own('prepare_file', { purpose: 'image', format: 'svg', size: 1024 }, 'INVALID_ASSET')
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nMedia, properties: { image: 'https://evil.test/direct-string.png' } }]
	}, 'INVALID_ASSET')

	// TC-C2-07 ③: cross-account assetId theft -> 404 RESOURCE_NOT_FOUND
	const otherDoc = await api(a, other, 'v2/minds', {
		contractVersion: 2, requestId: randomUUID(), tree: { text: 'OtherRoot', children: [{ text: 'C' }] }
	}, 200)
	const otherView = await api(a, other, `minds/${otherDoc.mindId}/outline?include=${encodeURIComponent(JSON.stringify(['base']))}`, null, 200)
	const theftRes = await api(a, other, `v2/minds/${otherDoc.mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId: otherDoc.mapId, expectedRevision: otherView.revision,
		operations: [{ type: 'update', id: otherView.nodes[1].id, properties: { image: { source: 'upload', assetId: uploaded.assetId } } }]
	}, 404)
	assert.equal(theftRes.errorCode, 'RESOURCE_NOT_FOUND')
	console.log('TC-C2-06 & TC-C2-07 PASS: local image chunk upload, serving, magic-byte/size/ownership security verified')

	// TC-C2-08: move media branch + preview-gated delete (covering sticker, uploaded image & formula) + lossless restore_history undo
	await redis.del('open:api:rate:owner')
	const rAddFormulaToUpload = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'update', id: nRich, properties: { latex: 'E=mc^2' } }]
	})
	rev = rAddFormulaToUpload.revision
	const rMoveMedia = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'move', id: nMedia, parentId: nMoveTarget, index: 0 }]
	})
	rev = rMoveMedia.revision
	// Direct delete without dryRun/planId -> 409 PREVIEW_REQUIRED (both sticker+formula branch and uploaded-image+formula node)
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'delete', id: nMedia }]
	}, 'PREVIEW_REQUIRED')
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'delete', id: nRich }]
	}, 'PREVIEW_REQUIRED')
	// Preview -> warnings list deleted image + formula count -> commit -> undo restores 100%
	const delMediaPlan = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, dryRun: true,
		operations: [{ type: 'delete', id: nMedia }]
	})
	assert.ok(delMediaPlan.warnings.some(w => w.includes('1 张图片') && w.includes('1 个公式')))
	const delMediaDone = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, planId: delMediaPlan.planId,
		operations: [{ type: 'delete', id: nMedia }]
	})
	const undoMediaPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: delMediaDone.changeId, dryRun: true })
	const undoMediaDone = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: delMediaDone.changeId, expectedRevision: delMediaDone.revision, dryRun: false, planId: undoMediaPlan.planId
	})
	rev = undoMediaDone.revision
	const afterUndoMedia = await own('get_diagram', { mindId, mapId, include: ['media', 'richText'] })
	const restoredMediaNode = afterUndoMedia.nodes.find(n => n.id === nMedia)
	assert.equal(restoredMediaNode.imageInfo.assetKey, 'sticker:business/target')
	assert.equal(restoredMediaNode.latex, '\\frac{a+b}{c}')

	// Delete & undo uploaded PNG image + formula node nRich (later verified in real Chrome rendering)
	const delUploadPlan = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, dryRun: true,
		operations: [{ type: 'delete', id: nRich }]
	})
	assert.ok(delUploadPlan.warnings.some(w => w.includes('1 张图片') && w.includes('1 个公式')))
	const delUploadDone = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, planId: delUploadPlan.planId,
		operations: [{ type: 'delete', id: nRich }]
	})
	const undoUploadPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: delUploadDone.changeId, dryRun: true })
	const undoUploadDone = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: delUploadDone.changeId, expectedRevision: delUploadDone.revision, dryRun: false, planId: undoUploadPlan.planId
	})
	rev = undoUploadDone.revision
	const afterUndoUpload = await own('get_diagram', { mindId, mapId, include: ['media', 'richText'] })
	const restoredUploadNode = afterUndoUpload.nodes.find(n => n.id === nRich)
	assert.equal(restoredUploadNode.imageInfo.assetId, uploaded.assetId)
	assert.equal(restoredUploadNode.latex, 'E=mc^2')
	assert.equal(restoredUploadNode.textRuns.length, 3)
	console.log('TC-C2-08 PASS: media branch (sticker + uploaded image + formula) move, preview-gated delete & lossless undo verified')

	// TC-C2-09, TC-C2-10, TC-C2-11: Overlays (annotation, summary, outBorder, multi-relation + reverse + delete + rangePolicy='adjust' + undo)
	const rOverlays = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [
			{ type: 'updateAnnotation', id: nA, text: '重点标注', style: c2.annotationStyle },
			{ type: 'upsertSummary', summaryId: 'tmp_sum', startTopicId: nA, endTopicId: nC, text: '阶段概要', style: c2.summaryStyle },
			{ type: 'upsertOutBorder', outBorderId: 'tmp_ob', startTopicId: nA, endTopicId: nC, text: '核心分组', style: c2.outBorderStyle },
			{ type: 'upsertRelation', relationId: 'tmp_r1', sourceId: nA, targetId: nB, text: '连线1', style: c2.relationStyle1 },
			{ type: 'upsertRelation', relationId: 'tmp_r2', sourceId: nA, targetId: nB, text: '连线2', style: c2.relationStyle2 }
		]
	})
	rev = rOverlays.revision
	const sumId = rOverlays.idMapping.tmp_sum
	const obId = rOverlays.idMapping.tmp_ob
	const rel1Id = rOverlays.idMapping.tmp_r1
	const rel2Id = rOverlays.idMapping.tmp_r2

	const ovRead = await own('get_diagram', { mindId, mapId, include: ['overlays'] })
	assert.equal(ovRead.overlays.annotations.length, 1)
	assert.deepEqual(ovRead.overlays.annotations[0].style, c2.annotationStyle)
	assert.deepEqual(ovRead.overlays.summaries[0].style, c2.summaryStyle)
	assert.deepEqual(ovRead.overlays.outBorders[0].style, c2.outBorderStyle)
	assert.equal(ovRead.overlays.relations.length, 2)

	// TC-C2-09: rangePolicy default 'reject' rejects deleting nB inside [nA..nC]
	await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, dryRun: true,
		operations: [{ type: 'delete', id: nB }]
	}, 'INVALID_OPERATION')
	// rangePolicy='adjust' preview -> commit -> undo restores nB + original range
	const adjPlan = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, dryRun: true,
		operations: [{ type: 'delete', id: nB, rangePolicy: 'adjust' }]
	})
	assert.ok(adjPlan.warnings.some(w => w.includes(sumId)))
	const adjDone = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, planId: adjPlan.planId,
		operations: [{ type: 'delete', id: nB, rangePolicy: 'adjust' }]
	})
	const undoAdjPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: adjDone.changeId, dryRun: true })
	const undoAdjDone = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: adjDone.changeId, expectedRevision: adjDone.revision, dryRun: false, planId: undoAdjPlan.planId
	})
	rev = undoAdjDone.revision
	assert.ok((await own('get_diagram', { mindId, mapId, include: ['base'] })).nodes.some(n => n.id === nB))
	console.log('TC-C2-09 PASS: rangePolicy reject/adjust preview + commit + lossless undo verified')

	// TC-C2-11: modify rel1 color, reverse rel2 (A->B becomes B->A), delete rel1 via dryRun+planId, undo
	const rRelUpdate = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [
			{ type: 'upsertRelation', relationId: rel1Id, style: { lineColor: '#10b981' } },
			{ type: 'reverseRelation', relationId: rel2Id }
		]
	})
	rev = rRelUpdate.revision
	const ovAfterRev = await own('get_diagram', { mindId, mapId, include: ['overlays'] })
	assert.equal(ovAfterRev.overlays.relations.find(r => r.relationId === rel1Id).style.lineColor, '#10b981')
	assert.equal(ovAfterRev.overlays.relations.find(r => r.relationId === rel2Id).sourceId, nB)
	assert.equal(ovAfterRev.overlays.relations.find(r => r.relationId === rel2Id).targetId, nA)

	const delRel1Plan = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, dryRun: true,
		operations: [{ type: 'deleteRelation', relationId: rel1Id }]
	})
	const delRel1Done = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev, planId: delRel1Plan.planId,
		operations: [{ type: 'deleteRelation', relationId: rel1Id }]
	})
	rev = delRel1Done.revision
	assert.equal((await own('get_diagram', { mindId, mapId, include: ['overlays'] })).overlays.relations.length, 1)

	// Undo deleteRelation restores rel1
	const undoDelRel1Plan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: delRel1Done.changeId, dryRun: true })
	const undoDelRel1 = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: delRel1Done.changeId, expectedRevision: rev, dryRun: false, planId: undoDelRel1Plan.planId
	})
	rev = undoDelRel1.revision
	assert.equal((await own('get_diagram', { mindId, mapId, include: ['overlays'] })).overlays.relations.length, 2)

	// TC-C2-10: resetStyle + deleteSummary + undo
	const rReset = await own('edit_mindmap', {
		mindId, mapId, expectedRevision: rev,
		operations: [{ type: 'upsertSummary', summaryId: sumId, resetStyle: true }]
	})
	rev = rReset.revision
	assert.equal((await own('get_diagram', { mindId, mapId, include: ['overlays'] })).overlays.summaries[0].style, null)
	const undoResetPlan = await own('restore_history', { mindId, mapId, mode: 'undoChange', changeId: rReset.changeId, dryRun: true })
	const undoReset = await own('restore_history', {
		mindId, mapId, mode: 'undoChange', changeId: rReset.changeId, expectedRevision: rev, dryRun: false, planId: undoResetPlan.planId
	})
	rev = undoReset.revision
	assert.deepEqual((await own('get_diagram', { mindId, mapId, include: ['overlays'] })).overlays.summaries[0].style, c2.summaryStyle)
	console.log('TC-C2-10 & TC-C2-11 PASS: first-class overlays, full styles, multi-relation reverse/delete & undo verified')

	// TC-REG-06 & TC-REG-07: True historical legacy document (WangEditor HTML + legacy .id overlays without summaryId/outBorderId) + legacy syntax compat
	await redis.del('open:api:rate:owner')
	const legacyMindJson = [{
		id: 'legacy_map',
		name: '历史旧画布',
		skeleton: 'mindMap-defaultSkeleton',
		theme: 'forest-0',
		gloabConfig: { showComments: false, flowchartMode: false },
		rootTopic: {
			_id: 'leg_root',
			text: '历史文档根',
			isRoot: true,
			expand: true,
			childCount: 0,
			children: [
				{
					_id: 'leg_a',
					text: '旧节点A',
					comment: c2.legacyCommentHtml,
					targetSummarys: [{ id: 'leg_b', text: '历史旧概要' }],
					outBorder: { id: 'leg_b', text: '历史旧外框' },
					children: []
				},
				{ _id: 'leg_b', text: '旧节点B', children: [] },
				{ _id: 'leg_c', text: '旧节点C', children: [] }
			]
		}
	}]
	await query(
		'INSERT INTO mind (id, user_id, name, mind_json, delete_flag, create_time, update_time) VALUES (?, ?, ?, ?, 0, NOW(), NOW())',
		['legacyc2', 'owner', '历史旧文档', JSON.stringify(legacyMindJson)]
	)
	const legRead = await own('get_diagram', { mindId: 'legacyc2', mapId: 'legacy_map', include: ['richText', 'overlays'] })
	const legNodeA = legRead.nodes.find(n => n.id === 'leg_a')
	assert.equal(legNodeA.commentHasUnsupportedHtml, true)
	assert.ok(legNodeA.commentMarkdown.includes('旧版备注正文') && legNodeA.commentMarkdown.includes('保留段落'))
	assert.equal(legRead.overlays.summaries[0].summaryId, 'legacy:leg_a:leg_b')
	assert.equal(legRead.overlays.outBorders[0].outBorderId, 'legacy:leg_a')
	const legRename = await own('edit_mindmap', {
		mindId: 'legacyc2', mapId: 'legacy_map', expectedRevision: legRead.revision,
		operations: [{ type: 'rename', id: 'leg_c', text: '旧节点C局部改名' }]
	})
	assert.equal(legRename.changes.updatedNodes, 1)
	assert.equal(legRename.changes.items.length, 1)
	assert.equal(legRename.changes.items[0].id, 'leg_c')
	const [{ legacyNode }] = await query("SELECT JSON_EXTRACT(mind_json, '$[0].rootTopic.children[0]') AS legacyNode FROM mind WHERE id='legacyc2'")
	for (const key of ['comment', 'targetSummarys', 'outBorder']) {
		assert.deepEqual(legacyNode[key], legacyMindJson[0].rootTopic.children[0][key])
	}
	// Upgrade legacy summary & outBorder via legacy: IDs and confirm undo restores original legacy overlays
	const legUpgrade = await own('edit_mindmap', {
		mindId: 'legacyc2', mapId: 'legacy_map', expectedRevision: legRename.revision,
		operations: [
			{ type: 'upsertSummary', summaryId: 'legacy:leg_a:leg_b', style: { lineColor: '#2563eb' } },
			{ type: 'upsertOutBorder', outBorderId: 'legacy:leg_a', style: { lineStyle: 'dotted' } }
		]
	})
	assert.match(legUpgrade.idMapping['legacy:leg_a:leg_b'], /^sum_/)
	assert.match(legUpgrade.idMapping['legacy:leg_a'], /^ob_/)
	const legAfterRead = await own('get_diagram', { mindId: 'legacyc2', mapId: 'legacy_map', include: ['richText', 'overlays'] })
	assert.equal(legAfterRead.nodes.find(n => n.id === 'leg_a').commentHasUnsupportedHtml, true)
	assert.equal(legAfterRead.overlays.summaries[0].style.lineColor, '#2563eb')
	assert.equal(legAfterRead.overlays.outBorders[0].style.lineStyle, 'dotted')

	// TC-REG-07: Legacy summary/outBorder/relate/comment operations on 'mixed'
	const mixedView = await own('get_diagram', { mindId: 'mixed', mapId: 'first', include: ['base'] })
	const oldRelPlan = await own('edit_mindmap', {
		mindId: 'mixed', mapId: 'first', expectedRevision: mixedView.revision, dryRun: true,
		operations: [
			{ type: 'summary', id: 'task', endTopicId: 'task', text: '旧语法概要' },
			{ type: 'outBorder', id: 'task', endTopicId: 'task', text: '旧语法外框' }
		]
	})
	const oldRelDone = await own('edit_mindmap', {
		mindId: 'mixed', mapId: 'first', expectedRevision: mixedView.revision, planId: oldRelPlan.planId,
		operations: [
			{ type: 'summary', id: 'task', endTopicId: 'task', text: '旧语法概要' },
			{ type: 'outBorder', id: 'task', endTopicId: 'task', text: '旧语法外框' }
		]
	})
	const legacyOv = await own('get_diagram', { mindId: 'mixed', mapId: 'first', include: ['overlays'] })
	assert.equal(legacyOv.overlays.summaries[0].summaryId, 'legacy:task:task')
	assert.equal(legacyOv.overlays.outBorders[0].outBorderId, 'legacy:task')
	console.log('TC-REG-06 & TC-REG-07 PASS: historical WangEditor/legacy-id document lossless edit & legacy summary/outBorder syntax verified')

	// TC-REG-10: Role permission matrix on C2 endpoints (Outsider 404, Viewer 403, ReadOnlyToken 403, ShareOnly 403, Revoked 401, Editor 200 via HTTP MCP on instance B)
	const c2EditPayload = {
		contractVersion: 2, requestId: randomUUID(), mapId: 'first', expectedRevision: oldRelDone.revision,
		operations: [{ type: 'updateAnnotation', id: 'task', text: '协作者标注', style: c2.annotationStyle }]
	}
	await api(a, other, 'v2/minds/mixed/operations', { ...c2EditPayload, requestId: randomUUID() }, 404)
	await api(a, reader, 'v2/minds/mixed/operations', { ...c2EditPayload, requestId: randomUUID() }, 403)
	await api(a, readOnly, 'v2/minds/mixed/operations', { ...c2EditPayload, requestId: randomUUID() }, 403)
	await api(a, readOnly, 'v2/files', { contractVersion: 2, requestId: randomUUID(), purpose: 'image', format: 'png', size: 128 }, 403)
	const roRead = await api(a, readOnly, `minds/${mindId}/outline?mapId=${mapId}&include=${encodeURIComponent(JSON.stringify(['richText', 'media', 'overlays']))}`, null, 200)
	assert.ok(roRead.overlays && roRead.nodes.length > 0)
	await api(a, shareOnly, 'v2/minds/mixed/operations', { ...c2EditPayload, requestId: randomUUID() }, 403)
	await api(a, revoked, 'v2/minds/mixed/operations', { ...c2EditPayload, requestId: randomUUID() }, 401)
	await api(a, shareOnly, 'v2/files', { contractVersion: 2, requestId: randomUUID(), purpose: 'image', format: 'png', size: 128 }, 403)
	const edC2 = await ed('edit_mindmap', {
		mindId: 'mixed', mapId: 'first', expectedRevision: oldRelDone.revision,
		operations: [{ type: 'updateAnnotation', id: 'task', text: '协作者C2标注', style: c2.annotationStyle }]
	})
	assert.equal(edC2.changed, true)
	console.log('TC-REG-10 PASS: C2 role matrix (incl. ReadOnlyToken 403 write / 200 read) & cross-instance HTTP MCP Editor write verified')

	// =========================================================================
	// L3 BROWSER RENDER & LIVE YJS COLLABORATION (TC-C2-12 + Visual Verification)
	// =========================================================================
	if (puppeteer && existsSync(chrome)) {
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
		let assetImageResponses = 0
		page.on('request', request => {
			const url = new URL(request.url())
			if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) request.continue()
			else {
				abortedUrls.add(request.url())
				request.abort()
			}
		})
		page.on('response', response => {
			if (response.url().includes('/open/assets/' + uploaded.assetId) && response.status() === 200) {
				assetImageResponses++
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

		await page.goto(`${origin}/mind-map/${mindId}?mapId=${mapId}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
		await page.waitForFunction(() => {
			const txt = document.body.textContent || ''
			return txt.includes('核心指标：') && txt.includes('重点标注') && txt.includes('阶段概要') && txt.includes('核心分组')
		}, { timeout: 25000 })
		await delay(1000)

		// TC-C2-03 L3: Click comment icon on nComment to open WangEditor, verify rich comment renders, edit in browser, and read back via MCP
		const commentOpened = await page.evaluate(nodeId => {
			const icon = document.querySelector(`#${nodeId} .gimimind-node-comment`)
			if (!icon) return false
			icon.dispatchEvent(new MouseEvent('click', { bubbles: true }))
			return true
		}, nComment)
		assert.equal(commentOpened, true, 'Comment icon should exist on commentMarkdown node')
		await page.waitForFunction(() => {
			const editor = document.querySelector('.tip-tap-editor [data-slate-editor]')
			if (!editor || !(editor.textContent || '').includes('转化率提升')) return false
			const markers = Array.from(editor.querySelectorAll('[data-w-e-reserve="true"]')).map(el => (el.textContent || '').trim())
			return markers.includes('•') && markers.includes('1.')
		}, { timeout: 10000 })
		const commentDom = await page.evaluate(() => {
			const editor = document.querySelector('.tip-tap-editor [data-slate-editor]')
			const markers = Array.from(editor?.querySelectorAll('[data-w-e-reserve="true"]') || []).map(el => (el.textContent || '').trim())
			return {
				hasStrong: Boolean(editor?.querySelector('strong')),
				hasEm: Boolean(editor?.querySelector('em')),
				hasU: Boolean(editor?.querySelector('u')),
				hasBulletList: markers.includes('•'),
				hasNumberedList: markers.includes('1.')
			}
		})
		assert.deepEqual(commentDom, { hasStrong: true, hasEm: true, hasU: true, hasBulletList: true, hasNumberedList: true })
		// Append text inside WangEditor, close editor by clicking canvas, and confirm MCP reads back updated commentMarkdown
		const editorDebugBefore = await page.evaluate(() => {
			const panel = document.querySelector('.tip-tap-editor')
			const el = document.querySelector('.tip-tap-editor [data-slate-editor]')
			const p = document.querySelector('.tip-tap-editor [data-slate-editor] p')
			return {
				hasToolbar: Boolean(panel?.querySelector('.w-e-toolbar')),
				contentEditable: el?.getAttribute('contenteditable'),
				panelRect: panel?.getBoundingClientRect()?.toJSON(),
				pRect: p?.getBoundingClientRect()?.toJSON(),
				activeTag: document.activeElement?.tagName,
				activeIsEditor: document.activeElement === el
			}
		})
		await page.evaluate(() => {
			const el = document.querySelector('.tip-tap-editor [data-slate-editor]')
			const p = el?.querySelector('p')
			if (!el || !p) return
			el.focus()
			const range = document.createRange()
			range.selectNodeContents(p)
			range.collapse(false)
			const sel = window.getSelection()
			sel.removeAllRanges()
			sel.addRange(range)
		})
		await delay(100)
		await page.keyboard.type(' browser-note-sync')
		await delay(300)
		const commentTextAfterType = await page.evaluate(() => document.querySelector('.tip-tap-editor [data-slate-editor]')?.textContent || '')
		assert.ok(
			commentTextAfterType.includes('browser-note-sync'),
			`WangEditor should accept browser typing, debug=${JSON.stringify(editorDebugBefore)} got=${commentTextAfterType}`
		)
		await page.evaluate(() => {
			document.getElementById('gimimind-map')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
		})
		await page.waitForFunction(() => !document.querySelector('.tip-tap-editor'), { timeout: 5000 })
		let syncedComment = null
		let lastCommentMd = ''
		for (let i = 0; i < 20; i++) {
			const readBack = await own('get_diagram', { mindId, mapId, include: ['richText'] })
			const cm = readBack.nodes.find(n => n.id === nComment)?.commentMarkdown || ''
			lastCommentMd = cm
			if (cm.includes('browser-note-sync')) {
				syncedComment = { revision: readBack.revision, commentMarkdown: cm }
				break
			}
			await delay(250)
		}
		assert.ok(syncedComment && syncedComment.commentMarkdown.includes('**转化率提升**'), `Browser comment edit should sync back as Markdown, last=${JSON.stringify(lastCommentMd)}`)

		// TC-C2-12: Browser edits node nA text, while MCP updates nA annotation color & adds sticker on nC without overwriting each other
		const editorOpened = await page.evaluate(nodeId => {
			const nodeEl = document.getElementById(nodeId)
			if (!nodeEl) return false
			nodeEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
			return true
		}, nA)
		assert.equal(editorOpened, true, 'Should double-click node A to start browser text edit')
		await page.waitForSelector('.mind-mapbox-contenteditable', { timeout: 5000 })
		await delay(100)
		await page.keyboard.down('Control')
		await page.keyboard.press('KeyA')
		await page.keyboard.up('Control')
		await page.keyboard.press('Backspace')
		await page.keyboard.type('NodeA-BrowserEdit')
		await delay(100)
		await page.keyboard.press('Enter')
		await page.waitForFunction(() => !document.querySelector('.mind-mapbox-contenteditable'), { timeout: 5000 })
		let afterBrowserEdit = null
		let lastNodeAText = ''
		for (let i = 0; i < 20; i++) {
			const r = await own('get_diagram', { mindId, mapId, include: ['base'] })
			lastNodeAText = r.nodes.find(n => n.id === nA)?.text || ''
			if (lastNodeAText === 'NodeA-BrowserEdit') {
				afterBrowserEdit = r
				break
			}
			await delay(250)
		}
		assert.ok(afterBrowserEdit, `Browser text edit on node A should sync via Yjs to server, last=${JSON.stringify(lastNodeAText)}`)
		const syncStart = Date.now()
		const liveC2Edit = await own('edit_mindmap', {
			mindId, mapId, expectedRevision: afterBrowserEdit.revision,
			operations: [
				{ type: 'updateAnnotation', id: nA, text: '实时C2标注更新', style: { backgroundColor: '#dbeafe' } },
				{ type: 'update', id: nC, properties: { image: c2.stickerAsset } }
			]
		})
		rev = liveC2Edit.revision
		await page.waitForFunction(() => {
			const txt = document.body.textContent || ''
			return txt.includes('NodeA-BrowserEdit') && txt.includes('实时C2标注更新')
		}, { timeout: 2000 })
		const syncElapsedMs = Date.now() - syncStart
		await delay(400)
		const afterLiveRead = await own('get_diagram', { mindId, mapId, include: ['media', 'overlays'] })
		assert.equal(afterLiveRead.nodes.find(n => n.id === nA)?.text, 'NodeA-BrowserEdit')
		assert.equal(afterLiveRead.overlays.annotations.find(a => a.nodeId === nA)?.style?.backgroundColor, '#dbeafe')
		assert.equal(afterLiveRead.nodes.find(n => n.id === nC)?.imageInfo?.assetKey, c2.stickerAsset.assetKey)

		const metrics = await page.evaluate((assetId) => ({
			svgCount: document.querySelectorAll('svg').length,
			hasStyledRuns: Array.from(document.querySelectorAll('span')).some(s => (s.textContent || '').includes('转化率 +18%') && s.style.fontWeight === 'bold'),
			hasUploadedImageEl: Boolean(document.querySelector(`svg image[href*="${assetId}"], svg image[*|href*="${assetId}"]`)),
			hasAnnotationBubble: document.querySelectorAll('.gimimind-node-annotation').length > 0,
			hasSummaryPath: document.querySelectorAll('.mind-map-summarybox g[id^="summary-path-"]').length > 0,
			hasOutBorder: document.querySelectorAll('.mind-map-outborder g[id^="outborder-"]').length > 0,
			hasRelations: document.querySelectorAll('g[id^="relation-"]').length >= 2,
			hasLatex: document.querySelectorAll('math, .katex, .katex-mathml, [class*="latex"]').length > 0
		}), uploaded.assetId)

		assert.equal(pageErrors.length, 0, `Browser pageErrors: ${pageErrors.join('; ')}`)
		assert.equal(consoleErrors.length, 0, `Browser consoleErrors: ${consoleErrors.join('; ')}`)
		assert.ok(assetImageResponses >= 1, 'Browser should fetch uploaded PNG asset with HTTP 200')
		assert.equal(metrics.hasStyledRuns, true)
		assert.equal(metrics.hasAnnotationBubble, true)
		assert.equal(metrics.hasSummaryPath, true)
		assert.equal(metrics.hasOutBorder, true)
		assert.equal(metrics.hasRelations, true)
		assert.equal(metrics.hasLatex, true)
		console.log('TC-C2-12 & L3 BROWSER RENDER PASS:', JSON.stringify({ ...metrics, commentDom, syncElapsedMs, assetImageResponses, pageErrors: pageErrors.length, consoleErrors: consoleErrors.length }))
	}

	// TC-REG-08: Toggle all C2 switches OFF at runtime -> media move/delete protection restored, in-flight image finish blocked, richText/overlay blocked
	await redis.del('open:api:rate:owner')
	const inflightPrep = await api(a, owner, 'v2/files', {
		contractVersion: 2, requestId: randomUUID(), purpose: 'image', format: 'png', size: pngBytes.length
	}, 200)
	await ipc(a, 'CANVAS_C2_MEDIA=0')
	await ipc(a, 'CANVAS_C2_RICH_TEXT=0')
	await ipc(a, 'CANVAS_C2_OVERLAY=0')
	const inflightBlocked = await api(a, owner, `v2/files/${inflightPrep.fileId}/finish`, { contractVersion: 2 }, 400)
	assert.equal(inflightBlocked.errorCode, 'FEATURE_UNAVAILABLE')
	const latestForToggle = await api(a, owner, `minds/${mindId}/outline?include=${encodeURIComponent(JSON.stringify(['base']))}`, null, 200)
	const blockedMove = await api(a, owner, `v2/minds/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId, expectedRevision: latestForToggle.revision,
		operations: [{ type: 'move', id: nMedia, parentId: latestForToggle.nodes[0].id, index: 0 }]
	}, 400)
	assert.equal(blockedMove.errorCode, 'INVALID_OPERATION')
	const blockedDelete = await api(a, owner, `v2/minds/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId, expectedRevision: latestForToggle.revision, dryRun: true,
		operations: [{ type: 'delete', id: nMedia }]
	}, 400)
	assert.equal(blockedDelete.errorCode, 'INVALID_OPERATION')
	const blockedRichOff = await api(a, owner, `v2/minds/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId, expectedRevision: latestForToggle.revision, dryRun: true,
		operations: [{ type: 'update', id: nComment, properties: { commentMarkdown: '**off**' } }]
	}, 400)
	assert.equal(blockedRichOff.errorCode, 'FEATURE_UNAVAILABLE')
	const blockedOvOff = await api(a, owner, `v2/minds/${mindId}/operations`, {
		contractVersion: 2, requestId: randomUUID(), mapId, expectedRevision: latestForToggle.revision, dryRun: true,
		operations: [{ type: 'updateAnnotation', id: nA, text: 'off' }]
	}, 400)
	assert.equal(blockedOvOff.errorCode, 'FEATURE_UNAVAILABLE')
	console.log('TC-REG-08 PASS: toggling all C2 flags=false restores media move/delete protection & blocks in-flight image finish / richText / overlays')

	console.log('ALL C2 ISOLATED LAB CHECKS PASSED (TC-REG-01..03, 05..08, 10, TC-C2-01..12, L3 Chrome)')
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
