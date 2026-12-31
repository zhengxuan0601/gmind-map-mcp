export const ms = start => Number((performance.now() - start).toFixed(1))
export { log, hosts, metric, group }

const log = (name, value) => console.log(name, JSON.stringify(value))
const hosts = ({ a, b }) => [a, b]
const metric = lab => Promise.all((lab.servers || hosts(lab)).map(h => h.command('stressMetrics')))
const states = async query => {
	const rows = await query("SELECT VARIABLE_NAME k, VARIABLE_VALUE v FROM performance_schema.global_status WHERE VARIABLE_NAME IN ('Innodb_os_log_written','Innodb_log_waits','Innodb_row_lock_waits','Innodb_row_lock_time','Innodb_buffer_pool_wait_free','Innodb_deadlocks','Innodb_data_written')")
	const [tx] = await query("SELECT COUNT_STAR tx, SUM_TIMER_WAIT / 1e9 txMs FROM performance_schema.events_transactions_summary_global_by_event_name WHERE EVENT_NAME='transaction'")
	const [writes] = await query("SELECT COUNT_UPDATE updates FROM performance_schema.table_io_waits_summary_by_table WHERE OBJECT_SCHEMA=DATABASE() AND OBJECT_NAME='mind'")
	const [locks] = await query("SELECT COUNT n FROM information_schema.innodb_metrics WHERE NAME='lock_deadlocks' AND STATUS='enabled'")
	if (!locks) throw Error('Missing lock_deadlocks counter')
	return { deadlocks: +locks.n, ...Object.fromEntries(rows.map(({ k, v }) => [k, Number(v)])), tx: +tx.tx, txMs: Math.round(tx.txMs), updates: +writes.updates }
}

async function group(lab, name, concurrency, run) {
	const base = await states(lab.query)
	await metric(lab)
	const start = performance.now()
	const latency = {}, codes = {}
	let maxBytes = 0, bytes = 0
	lab.api.observe = (status, error, size) => {
		const key = status + (error ? '/' + error : '')
		codes[key] = (codes[key] || 0) + 1
		bytes += size
		maxBytes = Math.max(size, maxBytes)
	}
	const time = async (kind, task) => {
		const at = performance.now()
		try { return await task() } finally { (latency[kind] ??= []).push(ms(at)) }
	}
	try {
		await run(time)
	} finally {
		const elapsed = ms(start)
		delete lab.api.observe
		const stats = {}
		for (const [kind, list] of Object.entries(latency)) {
			list.sort((a, b) => a - b)
			const p = f => list[Math.ceil(list.length * f) - 1]
			stats[kind] = { n: list.length, p50: p(.5), p95: p(.95), p99: p(.99), max: p(1) }
		}
		const current = await states(lab.query)
		const db = Object.fromEntries(Object.entries(current).map(([k, v]) => [k, v - base[k]]))
		const n = Object.values(codes).reduce((a, b) => a + b, 0)
		const ok = Object.entries(codes).reduce((sum, [code, count]) => sum + (code.startsWith('2') ? count : 0), 0)
		log('group', { name, concurrency, elapsed, n, codes, success: n ? ok / n : null, rps: +(1000 * n / elapsed).toFixed(2), bytes, maxBytes, stats, db, servers: await metric(lab) })
	}
}
