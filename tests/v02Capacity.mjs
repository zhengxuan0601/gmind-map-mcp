// Called only by isolatedV02.mjs after it has verified the temporary MySQL datadir.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { group, ms } from './v02Metrics.mjs'

const tables = ['mind_yjs_snapshot', 'mind_yjs_update_log', 'open_map_generation']
const binary = 'utf8mb4_0900_bin'
const maxBytes = 5 * 1024 * 1024
const bytes = value => Buffer.byteLength(JSON.stringify(value))
export { sheet, seed, path, rename, edit, maxBytes }
const statements = (server, suffix) => readFileSync(join(server, 'migrations', '20261230_open_v02_' + suffix + '.sql'), 'utf8')
	.split(';').filter(sql => sql.trim())

function sheet(count, depth = 2, size = 0, id = 'bench') {
	const nodes = Array.from({ length: count }, (_, i) => ({ _id: 'n' + i, text: 'N' + i, children: [] }))
	const map = { id, skeleton: 'mindMap-defaultSkeleton', theme: 'rainbow-0', rootTopic: nodes[0] }
	nodes[0].isRoot = true
	for (let i = 1; i < count; i++) nodes[i < depth ? i - 1 : 0].children.push(nodes[i])
	if (size) {
		for (const node of nodes) node.comment = ''
		let remaining = size - bytes(map)
		for (let i = 0; i < count; i++) {
			nodes[i].comment = 'x'.repeat(Math.floor(remaining / (count - i)))
			remaining -= nodes[i].comment.length
		}
		assert.equal(bytes(map), size)
	}
	return map
}

async function seed(query, id, actor, ...maps) {
	const json = JSON.stringify(maps)
	await query('INSERT INTO mind(id,user_id,name,mind_json,list_json_length,create_time) VALUES (?,?,?,?,?,NOW())', [id, actor, id, json, json.length])
}

const path = id => 'minds/' + id + '/outline?mapId=bench'
const rename = (i, prefix) => ({ type: 'rename', id: 'n' + i, text: prefix + i })
const edit = (api, instance, token, id, key, operations, params, status) =>
	api(instance, token, 'v2/minds/' + id + '/operations', { contractVersion: 2, mapId: 'bench', requestId: key, operations, ...params }, status)

async function fingerprint(query) {
	const result = []
	const fields = ['sequence, SHA2(snapshot,256), SHA2(state_vector,256)', 'sequence, SHA2(encoded_update,256), user_id, client_id', 'generation']
	for (const [i, table] of tables.entries()) {
		const rows = await query('SELECT id,mind_id,map_id,create_time,' + fields[i] + ' FROM ' + table + ' ORDER BY id')
		const keys = await query('SELECT index_name AS idx,non_unique AS isNonUnique,seq_in_index AS positionInKey,column_name AS fieldName FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? ORDER BY index_name,seq_in_index', [table])
		assert.ok(keys.some(key => !key.isNonUnique && key.fieldName === 'map_id'))
		result.push({ table, count: rows.length, hash: createHash('sha256').update(JSON.stringify([rows, keys])).digest('hex') })
	}
	return result
}

async function rehearse({ a, b, api, query, connectDb, server }) {
	const token = a.tokens.owner
	await seed(query, 'origin', 'owner', sheet(301))
	let revision = (await api(a, token, path('origin') + '&limit=1')).revision
	for (let i = 1; i <= 8; i++) {
		const saved = await edit(api, a, token, 'origin', 'seed' + i, [rename(i, 'M')], { expectedRevision: revision })
		assert.ok(saved.changed)
		revision = saved.revision
	}
	// Replicate actual snapshot, vector and eight successive Yjs deltas for DDL load.
	await query('CREATE TEMPORARY TABLE copies(id VARCHAR(16) PRIMARY KEY)')
	await query('INSERT INTO copies VALUES ?', [Array.from({ length: 1024 }, (_, i) => ['copy' + i])])
	await query("INSERT INTO mind(id,user_id,name,mind_json,list_json_length,create_time) SELECT c.id,user_id,c.id,mind_json,list_json_length,NOW() FROM mind CROSS JOIN copies c WHERE mind.id='origin'")
	const payload = ['sequence,snapshot,state_vector', 'sequence,encoded_update,user_id', 'generation']
	for (const [i, table] of tables.entries()) {
		const fields = 'map_id,create_time,update_time,' + payload[i]
		await query("INSERT INTO " + table + "(mind_id," + fields + ") SELECT c.id," + fields + " FROM " + table + " CROSS JOIN copies c WHERE mind_id='origin'")
	}
	await query("INSERT INTO mind_public_share(mind_id,token,permission,create_time) SELECT id,REPLACE(UUID(),'-',''),3,NOW() FROM copies")
	const collations = async () => Promise.all(tables.map(async table => (await query(
		"SELECT collation_name AS name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name='map_id'", [table]))[0].name))
	const before = await fingerprint(query)
	assert.deepEqual(before.map(row => row.count), [1025, 8200, 1025])
	const old = await collations()
	assert.ok(old.every(name => name !== binary))
	const [preflight] = statements(server, 'map_id_conflicts')
	assert.deepEqual(await query(preflight), [])
	await seed(query, 'historic', 'owner', sheet(3))
	await seed(query, 'trailing', 'owner', sheet(3), sheet(3, 2, 0, 'bench '))
	await query('INSERT INTO mind_history(id,user_id,mind_id,mind_json,create_time,update_time) VALUES (?,?,?,?,NOW(),NOW())',
		['oldCase', 'owner', 'historic', JSON.stringify([sheet(3, 2, 0, 'BÉNCH')])])
	assert.deepEqual((await query(preflight)).map(row => row.mind_id), ['historic', 'trailing'])
	console.log('migration preflight identified history-only and trailing-space collisions, no false positives on copies')
	assert.equal((await query("SELECT COUNT(*) n FROM mind_yjs_snapshot WHERE mind_id='origin' AND map_id='BENCH'"))[0].n, 1)
	const volume = (await query('SELECT SUM(OCTET_LENGTH(snapshot)+OCTET_LENGTH(state_vector)) + (SELECT SUM(OCTET_LENGTH(encoded_update)) FROM mind_yjs_update_log) AS bytes FROM mind_yjs_snapshot'))[0]
	console.log('migration input', JSON.stringify({ old, volume, before }))
	const ddl = statements(server, 'map_ids')
	assert.equal(ddl.length, tables.length)
	const timings = []
	const migrate = async i => {
		const start = performance.now()
		await query(ddl[i])
		timings.push(ms(start))
	}
	await migrate(0)
	const lock = await connectDb()
	try {
		await lock.beginTransaction()
		await lock.query('SELECT id FROM mind_yjs_update_log LIMIT 1')
		await query('SET SESSION lock_wait_timeout = 1')
		const start = performance.now()
		await assert.rejects(query(ddl[1]), { errno: 1205 })
		console.log('interrupted DDL errno 1205 ms', ms(start))
	} finally {
		await lock.rollback()
		await lock.end()
		await query('SET SESSION lock_wait_timeout = DEFAULT')
	}
	const partial = await collations()
	assert.deepEqual(partial, [binary, old[1], old[2]])
	for (const [i, name] of partial.entries()) if (name !== binary) await migrate(i)
	assert.ok((await collations()).every(name => name === binary))
	assert.deepEqual(await fingerprint(query), before)
	assert.equal((await query("SELECT COUNT(*) n FROM mind_yjs_snapshot WHERE mind_id='origin' AND map_id='BENCH'"))[0].n, 0)
	const [backfill, ...checks] = statements(server, 'check')
	const batches = []
	for (let i = 0; i < 4; i++) batches.push((await query(backfill)).affectedRows)
	assert.deepEqual(batches, [500, 500, 24, 0])
	for (const sql of checks) {
		const [row] = await query(sql)
		for (const key of ['invalid', 'missing', 'duplicated']) if (key in row) assert.equal(row[key], 0)
	}
	assert.equal((await query('SELECT COUNT(DISTINCT share_revision) n FROM mind_public_share WHERE permission=3'))[0].n, 1025)
	const reloaded = await api(b, token, path('origin') + '&limit=10')
	assert.equal(reloaded.revision, revision)
	assert.equal(reloaded.nodes[8].text, 'M8')
	for (const id of ['copy0', 'copy511', 'copy1023']) {
		const copy = await api(b, token, path(id) + '&limit=10')
		assert.deepEqual(copy.nodes, reloaded.nodes)
	}
	await seed(query, 'exact', 'owner', ...['bench', 'BENCH', 'bénch', 'bench '].map(id => sheet(3, 2, 0, id)))
	for (const [i, mapId] of ['bench', 'BENCH', 'bénch', 'bench '].entries()) {
		const data = await api(a, token, 'minds/exact/outline?mapId=' + encodeURIComponent(mapId))
		await edit(api, a, token, 'exact', 'variant' + i, [rename(1, 'variant' + i)], { mapId, expectedRevision: data.revision })
	}
	for (const table of tables) assert.equal((await query("SELECT COUNT(DISTINCT map_id) n FROM " + table + " WHERE mind_id='exact'"))[0].n, 4)
	for (const [i, mapId] of ['bench', 'BENCH', 'bénch', 'bench '].entries()) {
		const data = await api(b, token, 'minds/exact/outline?mapId=' + encodeURIComponent(mapId))
		assert.equal(data.root.children[0].text, 'variant' + i + '1')
	}
	console.log('migration verified', JSON.stringify({ timings, partial, batches, rowsAndIndexesEqual: true, variants: 4 }))
}

function samples(name, concurrency) {
	const timings = []
	let maxPayload = 0
	let started
	let finished
	return {
		async time(work) {
			const start = performance.now()
			started ??= start
			const data = await work()
			finished = performance.now()
			timings.push(ms(start))
			maxPayload = Math.max(maxPayload, bytes(data))
			return data
		},
		report(expected) {
			assert.equal(timings.length, expected)
			timings.sort((a, b) => a - b)
			const p = fraction => timings[Math.ceil(timings.length * fraction) - 1]
			console.log('pressure', JSON.stringify({ name, concurrency, n: expected, p50: p(.5), p95: p(.95), p99: p(.99), max: p(1), maxPayload, elapsedMs: Number((finished - started).toFixed(1)) }))
		}
	}
}

async function readLoad({ a, b, api, query, oldServer }) {
	const old = await oldServer()
	const docs = [
		['control', 'load0', sheet(301)],
		['small', 'load1', sheet(301)],
		['wide', 'load1', sheet(2000)],
		['deep', 'load2', sheet(2000, 32)],
		['full', 'load2', sheet(2000, 32, maxBytes)]
	]
	for (const [id, user, map] of docs) {
		await seed(query, id, user, map)
		console.log('read fixture', id, bytes(map))
	}
	async function measure(name, id, user, hosts, full, count) {
		const get = instance => api(instance, a.tokens[user], path(id) + (full ? '' : '&limit=50'))
		const baseline = await get(hosts[0])
		for (const host of hosts.slice(1)) {
			const other = await get(host)
			// Signed cursors include their creation time. Check resumption on the peer below.
			const { nextCursor, ...rest } = other
			const { nextCursor: firstCursor, ...first } = baseline
			assert.deepEqual(rest, first)
			assert.ok(nextCursor && firstCursor)
		}
		if (full) assert.equal(baseline.root.children.length, 300)
		else {
			assert.equal(baseline.totalNodeCount, count)
			assert.equal(baseline.returnedNodeCount, 50)
			assert.ok(baseline.nextCursor && baseline.hasMore)
		}
		const stats = samples(name, 4)
		await group({ query, api, servers: hosts }, name, 4, time => Promise.all(Array.from({ length: 4 }, async (_, i) => {
			for (let j = 0; j < 12; j++) {
				const data = await stats.time(() => time('read', () => get(hosts[i % hosts.length])))
				if (full) assert.deepEqual(data.root, baseline.root)
				else {
					assert.equal(data.revision, baseline.revision)
					assert.deepEqual(data.nodes, baseline.nodes)
					assert.ok(bytes(data) <= 128 * 1024)
				}
			}
		})))
		stats.report(48)
		return baseline
	}
	const original = await measure('legacy-full-301', 'control', 'load0', [old], true)
	const current = await measure('v2-full-301', 'control', 'load0', [a], true)
	assert.deepEqual(original.root, current.root)
	for (const [id, user] of docs.slice(1)) await measure('page-' + id, id, user, [a, b], false, id === 'small' ? 301 : 2000)
}

async function boundaries({ a, b, api, query }) {
	const token = a.tokens.owner
	const read = id => api(a, token, path(id) + '&limit=1')
	const tooLarge = async (id, operations, key = id) => {
		const before = await read(id)
		const result = await edit(api, a, token, id, key, operations, { dryRun: true }, 413)
		assert.equal(result.errorCode, 'RESULT_TOO_LARGE')
		assert.equal((await read(id)).revision, before.revision)
	}
	for (const [id, map] of [['extraNode', sheet(2001)], ['extraLevel', sheet(2000, 33)], ['extraByte', sheet(2000, 32, maxBytes + 1)]]) {
		await seed(query, id, 'owner', map)
		await tooLarge(id, [rename(1, 'A')])
	}
	await seed(query, 'batch', 'owner', sheet(2000, 32))
	await tooLarge('batch', Array.from({ length: 101 }, (_, i) => rename(i + 1, 'B')), 'extraOp')
	await a.command('LARGE_EDIT=0')
	await tooLarge('batch', [rename(1, 'F')], 'flag')
	await a.command('LARGE_EDIT=1')
	for (const op of [{ type: 'add', parentId: 'n0', id: 'extra', index: 0, text: 'extra' }, { type: 'move', parentId: 'n1', id: 'n32', index: 0 }]) {
		const err = await edit(api, a, token, 'batch', op.type, [op], { dryRun: true }, 422)
		assert.equal(err.errorCode, 'UNSUPPORTED_CONTENT')
	}
	const rejected = await query("SELECT COUNT(*) n FROM mind_yjs_update_log WHERE mind_id IN ('extraNode','extraLevel','extraByte','batch')")
	assert.equal(rejected[0].n, 0)
	const full = a.tokens.load2
	const fields = encodeURIComponent(JSON.stringify(['comment']))
	const page = await api(a, full, path('full') + '&limit=200&fields=' + fields)
	assert.ok(bytes(page) <= 128 * 1024 && page.returnedNodeCount < 200 && page.returnedNodeCount > 0)
	const next = await api(b, full, path('full') + '&limit=200&fields=' + fields + '&cursor=' + page.nextCursor)
	assert.equal(next.revision, page.revision)
	assert.equal(next.nodes[0].id, 'n' + page.returnedNodeCount)
	const plan = await edit(api, a, full, 'full', 'exactPlan', [rename(1, 'P')], { dryRun: true })
	const result = await edit(api, b, full, 'full', 'exactCommit', [rename(1, 'P')], { expectedRevision: plan.revision, planId: plan.planId })
	assert.ok(result.changed)
	const saved = await api(a, full, path('full') + '&limit=2')
	assert.equal(saved.revision, result.revision)
	assert.equal(saved.nodes[1].text, 'P1')
	const oversized = await edit(api, a, full, 'full', 'grew', [rename(1, 'XX')], { dryRun: true }, 413)
	assert.equal(oversized.errorCode, 'RESULT_TOO_LARGE')
	console.log('boundary 2001 nodes / 33 levels / 5MiB+1 / 101 ops / flag off / growth / move rejected; exact 5MiB committed', page.returnedNodeCount, bytes(page))
}

async function parallelWrites({ a, b, api, query }, size, rounds) {
	const group = size ? 'limit' : 'stream'
	const prefix = j => size ? String.fromCharCode(65 + j) : 'round' + j + '-'
	const previews = samples(group + '-preview-2000x100', 4)
	const commits = samples(group + '-commit-2000x100', 4)
	await Promise.all(Array.from({ length: 4 }, async (_, lane) => {
		const user = 'load' + (3 + lane)
		const token = a.tokens[user]
		const instance = lane % 2 ? a : b
		const id = group + lane
		await seed(query, id, user, sheet(2000, 32, size))
		let revision = (await api(instance, token, path(id) + '&limit=1')).revision
		for (let j = 0; j < rounds; j++) {
			const ops = Array.from({ length: 100 }, (_, i) => rename(i + 1, prefix(j)))
			const plan = await previews.time(() => edit(api, instance, token, id, group + 'pre' + j, ops, { dryRun: true, expectedRevision: revision }))
			assert.equal(plan.changes.total, 100)
			assert.equal(plan.changes.items.length, 50)
			assert.equal(plan.changes.truncated, true)
			const saved = await commits.time(() => edit(api, instance, token, id, group + 'commit' + j, ops, { planId: plan.planId, expectedRevision: revision }))
			assert.ok(saved.changeId && saved.changed)
			assert.equal(saved.appliedCount, 100)
			assert.notEqual(saved.revision, revision)
			revision = saved.revision
		}
		const remote = await api(instance === a ? b : a, token, path(id) + '&limit=101')
		assert.equal(remote.revision, revision)
		assert.equal(remote.nodes.length, 101)
		assert.ok(remote.nodes.slice(1).every(node => node.text === prefix(rounds - 1) + node.id.slice(1)))
	}))
	previews.report(4 * rounds)
	commits.report(4 * rounds)
	for (const table of ['mind_yjs_update_log', 'open_change']) {
		const rows = await query('SELECT mind_id, COUNT(*) AS n FROM ' + table + ' WHERE mind_id LIKE ? GROUP BY mind_id', [group + '%'])
		assert.equal(rows.length, 4)
		assert.ok(rows.every(row => row.n === rounds))
	}
}

async function compact({ a, b, api, query }) {
	const token = a.tokens.load7
	await seed(query, 'compact', 'load7', sheet(2000, 32))
	const read = instance => api(instance, token, path('compact') + '&limit=2')
	let revision = (await read(a)).revision
	const stats = samples('steady-2000', 1)
	for (let i = 1; i <= 101; i++) {
		const saved = await stats.time(() => edit(api, a, token, 'compact', 'steady' + i, [rename(1, 'r' + i + '-')], { expectedRevision: revision }))
		assert.ok(saved.changed)
		revision = saved.revision
		if (i === 99 || i === 100 || i === 101) {
			const seen = await read(b)
			assert.equal(seen.revision, revision)
			assert.equal(seen.nodes[1].text, 'r' + i + '-1')
		}
	}
	stats.report(101)
	const sequence = async table => (await query("SELECT sequence FROM " + table + " WHERE mind_id='compact'")).map(row => Number(row.sequence))
	assert.deepEqual(await sequence('mind_yjs_snapshot'), [100])
	assert.deepEqual(await sequence('mind_yjs_update_log'), [101])
	console.log('compact sequence 100 + 101 cross-instance read verified')
}

async function verifyStoredPatch({ a, b, api, query }) {
	const id = 'persisted', token = a.tokens.owner
	const untouched = sheet(3, 2, 0, 'BENCH')
	const target = sheet(1000, 12, maxBytes - 4096)
	await seed(query, id, 'owner', untouched, target)
	let revision = (await api(a, token, path(id) + '&limit=2')).revision
	for (const [i, prefix] of ['first', "中文'\\$1?😀", 'X'].entries()) {
		const result = await edit(api, a, token, id, 'store' + i, [rename(1, prefix)], { expectedRevision: revision })
		const [row] = await query('SELECT mind_json, list_json_length FROM mind WHERE id=?', [id])
		target.rootTopic.children[0].text = prefix + '1'
		target.collaborationVersion = i + 1
		assert.deepEqual(row.mind_json, [untouched, target])
		assert.equal(+row.list_json_length, JSON.stringify(row.mind_json).length)
		const remote = await api(b, token, path(id) + '&limit=2')
		assert.equal(remote.nodes[1].text, prefix + '1')
		assert.equal(remote.revision, result.revision)
		revision = result.revision
	}
	console.log('verified exact stored second sheet, Unicode, escapes, length, peer and version')
}

export async function runCapacity(lab) {
	assert.match((await lab.query('SELECT DATABASE() AS db'))[0].db, /^v02_[a-f0-9]{16}$/)
	await rehearse(lab)
	const memory = async label => console.log('memory MiB', label, JSON.stringify(await Promise.all([lab.a, lab.b].map(host => host.command('memory')))))
	await memory('before')
	await readLoad(lab)
	await memory('after reads')
	await boundaries(lab)
	try {
		await group(lab, 'stream', 4, () => parallelWrites(lab, 0, 16))
		await group(lab, 'limit', 4, () => parallelWrites(lab, maxBytes, 8))
		await memory('after parallel writes')
		await group(lab, 'steady', 1, () => compact(lab))
	} catch (error) {
		const [{ Status }] = await lab.query('SHOW ENGINE INNODB STATUS')
		const deadlock = Status.split('LATEST DETECTED DEADLOCK')[1]?.split('TRANSACTIONS')[0]
		if (deadlock) console.log('deadlock', deadlock.split('\n').filter(line => /^(\*\*\*|RECORD LOCKS|INSERT|UPDATE|SELECT)/.test(line)).map(line => line.split('VALUES')[0].slice(0, 240)).join('\n'))
		throw error
	}
	await memory('after writes')
	const [locks] = await lab.query("SELECT COUNT AS deadlocks, STATUS AS state FROM information_schema.innodb_metrics WHERE NAME='lock_deadlocks'")
	assert.equal(locks?.state, 'enabled')
	assert.equal(Number(locks.deadlocks), 0)
	await delay(15000)
	await memory('idle 15s')
	await verifyStoredPatch(lab)
	console.log('final InnoDB deadlocks', locks.deadlocks)
}
