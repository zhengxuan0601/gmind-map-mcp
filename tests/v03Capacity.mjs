import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function performanceRun ({ a, b, api, query }) {
	const start = Date.now()
	const source = (await query("SELECT mind_json FROM mind WHERE id='mixed'"))[0].mind_json[0]
	const p95 = values => [...values].sort((a,b) => a-b)[Math.ceil(values.length*.95)-1]
	for (let i=0; i<1000; i++) {
		const children = Array.from({ length:999 }, (_, k) => ({ _id:'item'+k, text:k === 0 && i%10===0 ? '退款审核' : '项目', children:[] }))
		const map = { ...source, rootTopic:{ ...source.rootTopic, children } }
		await query("INSERT INTO mind(id,name,user_id,mind_json,create_time) VALUES(?,?,'owner',?,NOW())",['bench'+i, '合成'+i, JSON.stringify([map])])
	}
	console.log('seeded',Date.now()-start)
	for (let i=0;i<900;i++) {
		const [state] = await query("SELECT COUNT(*) pending,MAX(attempts) attempts FROM open_index_queue WHERE dirty_counter<>applied_counter")
		if (!state.pending) break
		if (state.attempts > 2 || i===899) throw Error('worker '+JSON.stringify(state))
		if (i%15===0) console.log('pending',state.pending,Date.now()-start)
		await delay(1000)
	}
	const [size] = await query("SELECT COUNT(*) nodes FROM open_node_index WHERE mind_id LIKE 'bench%'")
	assert.equal(size.nodes, 1000000)
	console.log('indexed ms',Date.now()-start,size)
	const latencies = [], chars = [], lag = []
	const { owner,editor } = a.tokens
	const run = async (i,q='退款') => {
		const clock = performance.now()
		const response = await api(i%2?a:b, owner, 'search/nodes', {q,limit:20})
		const ms = performance.now()-clock
		assert.equal(response.items.length,20)
		assert.equal(response.complete,true)
		if (i>=0) {
			latencies.push(ms)
			chars.push(JSON.stringify(response).length)
		}
	}
	await run(-1)
	for (let batch=0;batch<8;batch++) await Promise.all(Array.from({length:10},(_,i)=>run(i)))
	console.log('hot search', { concurrency:10,n:latencies.length,p95:p95(latencies),charsP95:p95(chars),max:Math.max(...latencies) })
	latencies.length = 0
	for (let batch=0;batch<3;batch++) await Promise.all(Array.from({length:10},(_,i)=>run(i,'项目')))
	console.log('common search', {concurrency:10,n:latencies.length,p95:p95(latencies),max:Math.max(...latencies)})
	const target = { mindId:'mixed', mapId:'first' }
	for(let i=0;i<20;i++) {
		const {revision} = await api(a,editor,'minds/mixed/outline?mapId=first')
		const at = Date.now()
		const res = await api(a,editor,'v2/minds/mixed/operations',{contractVersion:2,requestId:'lag'+i,mapId:target.mapId,expectedRevision:revision,operations:[{type:'rename',id:'task',text:'修改'+i}]})
		while (!(await query('SELECT id FROM open_index_queue WHERE mind_id=? AND map_id=? AND revision=?',[target.mindId,target.mapId,res.revision])).length) {
			if (Date.now()-at>30000) throw Error('index lag')
			await delay(25)
		}
		lag.push(Date.now()-at)
	}
	console.log('index lag ms', {n:lag.length,p95:p95(lag),max:Math.max(...lag)})
	console.log('storage',await query("SELECT table_name, data_length,index_length FROM information_schema.tables WHERE table_schema=database() AND table_name LIKE 'open_node_%'"))
}
