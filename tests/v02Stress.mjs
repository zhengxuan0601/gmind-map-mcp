import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { sheet, seed, path, rename, edit, maxBytes } from './v02Capacity.mjs'
import { log, hosts, metric, group, ms } from './v02Metrics.mjs'

const parallel = (n, work) => Promise.all(Array.from({ length: n }, (_, i) => work(i)))

async function matrix(lab) {
	const { a, b, query, api } = lab
	const cases = [[301, 12, 0, 1], [1000, 32, 0, 100], [2000, 12, 0, 1], [2000, 32, maxBytes, 100]]
	for (const [k, [count, depth, size, batch]] of cases.entries()) {
		let offset = 0
		for (const c of [1, 4, 8, 16]) {
			const name = [count, depth, size, batch, c].join('-')
			const lanes = await parallel(c, async i => {
				const user = 'load' + (16 * k + i)
				const token = a.tokens[user], id = 'm' + k + 'c' + c + 'u' + i
				const host = i % 2 ? a : b, peer = i % 2 ? b : a
				await seed(query, id, user, sheet(count, depth, size))
				const { revision } = await api(host, token, path(id) + '&limit=1')
				return { host, peer, id, token, revision }
			})
			await group(lab, name + '-read', c, time => parallel(c, async i => {
				const { host, id, token, revision } = lanes[i]
				for (let j = 0; j < 8; j++) {
					const page = await time('page', () => api(host, token, path(id) + '&limit=50'))
					assert.equal(page.revision, revision)
					assert.equal(page.returnedNodeCount, 50)
					assert.equal(page.totalNodeCount, count)
				}
			}))
			const rounds = c === 4 ? 8 : 6
			await group(lab, name + '-write', c, time => parallel(c, async i => {
				const lane = lanes[i]
				const { host, id, token } = lane
				for (let j = 0; j < rounds; j++) {
					const ops = Array.from({ length: batch }, (_, n) => rename(n + 1, String.fromCharCode(65 + j)))
					const expectedRevision = lane.revision
					const plan = await time('preview', () => edit(api, host, token, id, id + 'p' + j, ops, { dryRun: true, expectedRevision }))
					assert.equal(plan.changes.total, batch)
					const result = await time('commit', () => edit(api, host, token, id, id + 'w' + j, ops, { planId: plan.planId, expectedRevision }))
					assert.ok(result.changed && result.changeId)
					assert.equal(result.appliedCount, batch)
					lane.revision = result.revision
				}
			}))
			for (const { peer, id, token, revision } of lanes) {
				const page = await api(peer, token, path(id) + '&limit=101')
				assert.equal(page.revision, revision)
				const [row] = await query('SELECT mind_json, list_json_length FROM mind WHERE id=?', [id])
				assert.equal(JSON.stringify(row.mind_json).length, Number(row.list_json_length))
				assert.deepEqual(row.mind_json, [sheet(count, depth, size)].map(map => {
					const visit = node => {
						if (+node._id.slice(1) > 0 && +node._id.slice(1) <= batch) node.text = String.fromCharCode(64 + rounds) + node._id.slice(1)
						node.children.forEach(visit)
					}
					visit(map.rootTopic)
					return { ...map, collaborationVersion: rounds }
				}))
			}
			offset += rounds
			assert.ok(offset <= 30)
		}
	}
	log('idle15', await delay(15000).then(() => metric(lab)))
}

async function until(check, timeout = 10000) {
	const start = performance.now()
	while (!await check()) {
		assert.ok(ms(start) < timeout, 'isolation barrier timed out')
		await delay(20)
	}
}

async function compaction(lab) {
	const { a, b, api, query } = lab
	const id = 'interleave', token = a.tokens.load0
	await seed(query, id, 'load0', sheet(2000, 32))
	const read = host => api(host, token, path(id) + '&limit=2')
	let revision = (await read(a)).revision
	const write = (host, i, expectedRevision) => edit(api, host, token, id, 'seq' + i, [rename(1, 's' + i + '-')], { expectedRevision })
	await group(lab, 'compact-prefix', 1, async time => {
		for (let i = 1; i < 100; i++) revision = (await time('commit', () => write(a, i, revision))).revision
	})
	const [plan] = await query("EXPLAIN SELECT sequence FROM mind_yjs_update_log WHERE mind_id='interleave' AND map_id='bench' ORDER BY sequence DESC LIMIT 1")
	assert.equal(plan.key, 'mind_yjs_update_log_mind_map_sequence')
	log('logIndex', { key: plan.key, type: plan.type, extra: plan.Extra })
	await a.command('pauseCompact')
	await group(lab, 'compact-overlap', 2, async time => {
		const hundred = time('compact', () => write(a, 100, revision))
		let peer, hundredOne
		try {
			await until(() => a.command('paused'))
			peer = await time('readDuring', () => read(b))
			assert.equal(peer.nodes[1].text, 's100-1')
			hundredOne = time('writeDuring', () => write(b, 101, peer.revision))
			await until(async () => (await query('SELECT COUNT(*) n FROM performance_schema.data_lock_waits'))[0].n > 0)
		} finally {
			await a.command('resume')
		}
		assert.equal((await hundred).revision, peer.revision)
		const saved = await hundredOne
		assert.equal((await time('reread', () => read(a))).revision, saved.revision)
	})
	for (const [table, expected] of [['mind_yjs_snapshot', 100], ['mind_yjs_update_log', 101]]) {
		const rows = await query('SELECT sequence FROM ' + table + ' WHERE mind_id=?', [id])
		assert.deepEqual(rows.map(r => +r.sequence), [expected])
	}
}

async function recovery(lab) {
	const { a, b, query, api, instance, cache, startCache } = lab
	await compaction(lab)
	const token = a.tokens.load1, id = 'race'
	await seed(query, id, 'load1', sheet(301, 12))
	const read = host => api(host, token, path(id) + '&limit=2')
	const rev = (await read(a)).revision
	assert.equal((await read(b)).revision, rev)
	const write = (host, key, expectedRevision, status, planId) =>
		edit(api, host, token, id, key, [rename(1, key)], { expectedRevision, planId }, status)
	const count = async () => (await query("SELECT COUNT(*) n FROM open_change WHERE mind_id='race'"))[0].n
	await group(lab, 'same-map', 8, async time => {
		const race = await parallel(8, i => time('race', () => write(i % 2 ? a : b, 'win' + i, rev, [200, 409])))
		assert.equal(race.filter(r => r.changed).length, 1)
		assert.equal(race.filter(r => r.errorCode === 'REVISION_CONFLICT').length, 7)
		assert.equal(await count(), 1)
	})
	const winner = await read(a)
	assert.equal((await read(b)).revision, winner.revision)
	const editor = a.tokens.editor
	const ops = [{ type: 'rename', id: 'task', text: 'revoked' }]
	const attempt = (host, body, status) => api(host, editor, 'v2/minds/mixed/operations',
		{ contractVersion: 2, mapId: 'first', requestId: 'denied', operations: ops, ...body }, status)
	const plan = await attempt(a, { dryRun: true })
	await query("UPDATE share_mind SET permission=? WHERE target_user_id='editor'", [Buffer.from([1])])
	const denied = await attempt(b, { expectedRevision: plan.revision, planId: plan.planId }, 404)
	assert.equal(denied.errorCode, 'RESOURCE_NOT_FOUND')
	assert.equal((await query("SELECT COUNT(*) n FROM open_request WHERE request_id='denied'"))[0].n, 0)
	console.log('revoked after preview: denied, no receipt')
	await query("UPDATE share_mind SET permission=? WHERE target_user_id='editor'", [Buffer.from([3])])
	const current = await api(b, editor, 'minds/mixed/outline?mapId=first')
	const next = await attempt(b, { dryRun: true, expectedRevision: current.revision })
	await group(lab, 'locked-revocation', 1, async time => {
		await query('START TRANSACTION')
		let pending
		try {
			await query("SELECT id FROM mind WHERE id='mixed' FOR UPDATE")
			await query("UPDATE share_mind SET permission=? WHERE target_user_id='editor'", [Buffer.from([1])])
			pending = time('commit', () => attempt(b, { expectedRevision: next.revision, planId: next.planId }, 404))
			await until(async () => (await query('SELECT COUNT(*) n FROM performance_schema.data_lock_waits'))[0].n > 0)
			await query('COMMIT')
		} catch (error) {
			await query('ROLLBACK')
			throw error
		}
		assert.equal((await pending).errorCode, 'RESOURCE_NOT_FOUND')
	})
	assert.equal((await api(a, editor, 'minds/mixed/outline?mapId=first')).revision, current.revision)
	assert.equal((await query("SELECT COUNT(*) n FROM open_request WHERE request_id='denied'"))[0].n, 0)

	const child = await instance(false)
	await child.command('crashAfterCommit')
	const exit = once(child.child, 'exit')
	const start = performance.now()
	await assert.rejects(write(child, 'lost', winner.revision), /fetch failed|terminated/)
	assert.equal((await exit)[0], 86)
	const receipt = await api(a, token, 'requests/lost')
	assert.equal(receipt.state, 'completed')
	const replay = await write(b, 'lost', winner.revision)
	assert.ok(replay.replayed && replay.changeId === receipt.changeId)
	assert.equal(await count(), 2)
	assert.equal((await read(b)).nodes[1].text, 'lost1')
	log('crash', { recoveredMs: ms(start), exactlyOnce: true })
	const before = (await read(a)).revision
	const pre = host => edit(api, host, token, id, 'plan', [rename(1, 'recover')], { expectedRevision: before, dryRun: true })
	const discarded = await pre(a)
	const stopped = once(cache, 'exit')
	cache.kill()
	await stopped
	const outage = performance.now()
	const waiting = api(b, token, 'requests/lost')
	await delay(1500)
	const restarted = startCache()
	const resumed = performance.now()
	assert.equal((await waiting).changeId, receipt.changeId)
	assert.equal(restarted.exitCode, null)
	assert.equal((await write(b, 'recover', before, 410, discarded.planId)).errorCode, 'PLAN_EXPIRED')
	assert.equal(await count(), 2)
	const fresh = await pre(b)
	const saved = await write(a, 'recover', before, 200, fresh.planId)
	assert.ok(saved.changed)
	assert.equal(await count(), 3)
	log('redis', { durationMs: ms(outage), fromRestartMs: ms(resumed), oldPlanRejected: true, receiptRetained: true })

	// Preserve both real quotas and wait for natural expiration, including the plan index.
	const burstStart = performance.now()
	await group(lab, 'burst', 16, async time => {
		let limited = 0
		await parallel(16, async i => {
			for (let j = 0; j < 8; j++) {
				const data = await time('burst', () => api(i % 2 ? a : b, a.tokens.owner, 'capabilities', null, [200, 429]))
				if (data.errorCode === 'RATE_LIMITED') limited++
			}
		})
		assert.equal(limited, 8)
	})
	const t = a.tokens.load5
	await seed(query, 'plans', 'load5', sheet(301, 12))
	const preview = (key, status) => edit(api, a, t, 'plans', key, [rename(1, 'P')], { dryRun: true }, status)
	let first
	const planStart = performance.now()
	await group(lab, 'plans', 1, async time => {
		for (let i = 0; i < 30; i++) {
			const plan = await time('preview', () => preview('pre' + i))
			assert.ok(plan.planId)
			first ??= plan
		}
		assert.equal((await time('overflow', () => preview('blocked', 429))).errorCode, 'RATE_LIMITED')
	})
	const active = await a.command('plans')
	assert.equal(active.count, 30)
	assert.ok(active.ttl > 0 && active.ttl <= 600)
	await delay(Math.max(0, await a.command('rateWindow')) + 250)
	await group(lab, 'drained', 4, time => parallel(4, () => time('normal', () => api(a, a.tokens.owner, 'capabilities'))))
	log('windowRecovered', { ms: ms(burstStart) })
	await delay(Math.max(0, 601000 - ms(planStart)))
	assert.equal((await b.command('plans')).count, 0)
	const expired = await edit(api, b, t, 'plans', 'expired', [rename(1, 'P')], { expectedRevision: first.revision, planId: first.planId }, 410)
	assert.equal(expired.errorCode, 'PLAN_EXPIRED')
	assert.ok((await preview('restored')).planId)
	assert.equal((await query("SELECT COUNT(*) n FROM open_change WHERE mind_id='plans'"))[0].n, 0)
	log('plansRecovered', { ms: ms(planStart), active })
}

async function coldPeer({ a, b, api, web, requireS, query }) {
	const { io } = createRequire(resolve(web, '../../package.json'))('socket.io-client')
	const Y = requireS('yjs')
	const id = 'coldPeer'
	await seed(query, id, 'owner', sheet(301, 12))
	const socket = io(new URL(a.base).origin + '/mind-collaboration', {
		transports: ['websocket'], auth: { token: a.jwt }, forceNew: true, reconnection: false
	})
	const replica = new Y.Doc()
	const target = { mindId: id, mapId: 'bench' }
	const call = async (event, body, response) => {
		const result = once(socket, response, { signal: AbortSignal.timeout(5000) })
		socket.emit(event, body)
		return (await result)[0]
	}
	try {
		await once(socket, 'mind:ready', { signal: AbortSignal.timeout(5000) })
		await call('mind:join', { mindId: id }, 'mind:joined')
		const sync = await call('mind:yjs:join', target, 'mind:yjs:sync-step2')
		Y.applyUpdate(replica, Buffer.from(sync.update, 'base64'))
		const vector = Y.encodeStateVector(replica)
		replica.getMap('sheet').get('topics').get('n1').set('text', 'socket')
		const update = Buffer.from(Y.encodeStateAsUpdate(replica, vector)).toString('base64')
		await call('mind:yjs:update', { ...target, update, updateId: 'u1', clientId: 'browser' }, 'mind:yjs:ack')
		const seen = await api(b, a.tokens.owner, path(id) + '&limit=2')
		assert.equal(seen.nodes[1].text, 'socket')
		const metrics = await metric({ a, b })
		assert.equal(metrics[0].timers, 1)
		assert.equal(metrics[1].dirty, 1)
		assert.equal(metrics[1].timers, 0)
		log('beforeFlush', metrics)
		await until(async () => (await query("SELECT JSON_UNQUOTE(JSON_EXTRACT(mind_json,'$[0].rootTopic.children[0].text')) title FROM mind WHERE id='coldPeer'"))[0].title === 'socket')
	} finally {
		socket.close()
		replica.destroy()
	}
}

async function soak(lab) {
	const { a, b, query, api } = lab
	await coldPeer(lab)
	const read = (host, token, id) => api(host, token, path(id) + '&limit=50')
	// Leave clean documents untouched for a real 30 minute TTL and one 5 minute sweep.
	await group(lab, 'cold-open', 2, time => parallel(2, async i => {
		for (let j = 0; j < 12; j++) {
			const id = 'cold' + i + 'x' + j
			await seed(query, id, 'owner', sheet(1000, 12))
			const result = await time('open', () => read(hosts(lab)[i], a.tokens.owner, id))
			assert.equal(result.totalNodeCount, 1000)
		}
	}))
	const lanes = await parallel(16, async i => {
		const user = 'load' + i
		const token = a.tokens[user], id = 'soak' + i
		const count = [301, 1000, 2000, 2000][i % 4]
		await seed(query, id, user, sheet(count, i % 4 < 2 ? 12 : 32, i === 15 ? maxBytes : 0))
		const host = i % 2 ? a : b, peer = i % 2 ? b : a
		const { revision } = await read(host, token, id)
		return { id, token, host, peer, revision, sequence: 0 }
	})
	const start = performance.now()
	let tick = 0
	for (let minute = 1; minute <= 36; minute++) {
		await group(lab, 'minute-' + minute, 4, async time => {
			while (performance.now() < start + minute * 60000) {
				const first = (tick++ % 4) * 4
				await parallel(4, async i => {
					const lane = lanes[first + i]
					const { id, token, host, peer, revision: expectedRevision } = lane
					const seq = ++lane.sequence
					const prefix = String.fromCharCode(65 + seq % 12)
					const ops = Array.from({ length: i % 2 ? 100 : 1 }, (_, j) => rename(j + 1, prefix))
					const params = { expectedRevision }
					if (seq % 4 === 1) {
						const plan = await time('preview', () => edit(api, host, token, id, 'p' + seq, ops, { dryRun: true, expectedRevision }))
						assert.equal(plan.changes.total, ops.length)
						params.planId = plan.planId
					}
					const saved = await time('commit', () => edit(api, host, token, id, 'w' + seq, ops, params))
					assert.ok(saved.changed && saved.changeId)
					const seen = await time('peer', () => read(peer, token, id))
					assert.equal(seen.revision, saved.revision)
					assert.equal(seen.nodes[1].text, prefix + '1')
					lane.revision = seen.revision
				})
				await delay(Math.max(0, start + tick * 2500 - performance.now()))
			}
		})
	}
	const duration = ms(start)
	assert.ok(duration >= 30 * 60000)
	log('stopped', { duration, tick, sequences: lanes.map(l => l.sequence) })
	const idle = performance.now()
	for (const seconds of [15, 60, 120]) {
		await delay(Math.max(0, idle + seconds * 1000 - performance.now()))
		const servers = await metric(lab)
		log('idle', { seconds, servers })
		assert.ok(servers.every(s => !s.cold && !s.dirty && !s.pending && !s.loads && !s.timers))
	}
	for (const { id, sequence } of lanes) {
		const [snapshot] = await query('SELECT sequence FROM mind_yjs_snapshot WHERE mind_id=?', [id])
		const logs = await query('SELECT sequence FROM mind_yjs_update_log WHERE mind_id=? ORDER BY sequence', [id])
		assert.ok(sequence >= 200)
		assert.equal(Number(snapshot.sequence), Math.floor(sequence / 100) * 100)
		assert.deepEqual(logs.map(row => Number(row.sequence)), Array.from({ length: sequence % 100 }, (_, i) => Number(snapshot.sequence) + i + 1))
		assert.equal((await query('SELECT COUNT(*) n FROM open_change WHERE mind_id=?', [id]))[0].n, sequence)
	}
	for (let i = 0; i < 2; i++) {
		const result = await read(hosts(lab)[i], a.tokens.owner, 'cold' + i + 'x0')
		assert.equal(result.totalNodeCount, 1000)
	}
	assert.equal((await read(b, a.tokens.owner, 'coldPeer')).nodes[1].text, 'socket')
	assert.equal((await query("SELECT COUNT(*) n FROM mind_yjs_update_log WHERE mind_id='coldPeer'"))[0].n, 1)
	log('reopened', await metric(lab))
}

export async function exercise(mode, lab) {
	assert.match((await lab.query('SELECT DATABASE() db'))[0].db, /^v02_[a-f0-9]{16}$/)
	log('settings', await lab.query('SELECT VERSION() mysql, @@innodb_redo_log_capacity redo, @@innodb_buffer_pool_size pool, @@innodb_flush_log_at_trx_commit flushLog'))
	if (mode === '--matrix') return matrix(lab)
	if (mode === '--soak') return soak(lab)
	return recovery(lab)
}
