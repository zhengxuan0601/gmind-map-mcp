import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

async function until(fn) {
	for (let i = 0; i < 100; i++) {
		const result = await fn()
		if (result) return result
		await delay(200)
	}
	throw Error('condition timed out')
}

export async function exercise ({ a, b, api, query, instance, remote, stdio, httpEdit, own, requireS, chrome, lab, server, web }) {
	const { owner, reader, editor, other, revoked } = a.tokens
	console.log('DB', await query('SELECT VERSION(),@@character_set_database,@@collation_database'))
	if (process.env.LAB_MILLION === '1') {
		const { performanceRun } = await import('./v03Capacity.mjs')
		return performanceRun({ a, b, api, query })
	}
	const target = { mindId: 'mixed', mapId: 'first' }
	if (process.env.LAB_COMPOSE === '1') {
		const map = (await query("SELECT mind_json FROM mind WHERE id='mixed'"))[0].mind_json[0]
		map.rootTopic.children = [
			{_id:'left',text:'同名',children:[],targetSummarys:[{topicId:'summary',endTopicId:'right',text:'汇总'}]},
			{_id:'right',text:'同名',children:[],topiclink:{mapId:map.id,topicId:'left'}},
			{_id:'summary',text:'汇总',children:[],comment:'<p>汇总明细</p>',xmindSummary:{sourceId:'left',endTopicId:'right'}}
		]
		await query("INSERT INTO mind(id,name,mind_json,user_id,create_time) VALUES('summaryDoc','概要',?,'owner',NOW())",[JSON.stringify([map])])
		const src = {mindId:'summaryDoc',mapId:map.id}
		const {revision} = await own('get_diagram',src)
		const compose = async (rootIds,policy,blocked) => {
			const args = {name:'合并',mode:'merge',sources:[{...src,rootIds,revision}],externalRefsPolicy:policy}
			const preview = await own('compose_mindmaps',{...args,dryRun:true})
			assert.equal(preview.blocked,blocked)
			const submit = {...args,dryRun:false,planId:preview.planId}
			if (blocked) return own('compose_mindmaps',submit,'UNRESOLVED_REFERENCES')
			if (policy==='omit') assert.ok(preview.warnings.some(w=>w.includes('普通主题')))
			const {documents:[doc]} = await own('compose_mindmaps',submit)
			const output = await own('export_diagram',{mindId:doc.mindId,mapId:doc.sheets[0].mapId,format:'json'})
			return output.rootTopic.children
		}
		const [left,right,summary] = await compose(['left','right','summary'],'reject',false)
		assert.notEqual(left._id,right._id)
		assert.equal(right.topiclink.topicId,left._id)
		assert.equal(left.targetSummarys[0].topicId,summary._id)
		assert.equal(left.targetSummarys[0].endTopicId,right._id)
		assert.deepEqual(summary.xmindSummary,{sourceId:left._id,endTopicId:right._id})
		await compose(['left','right'],'reject',true)
		const reordered = await compose(['right','left','summary'],'omit',false)
		assert.ok(!reordered[2].xmindSummary)
		assert.equal(reordered[2].comment,'<p>汇总明细</p>')
		assert.equal((await own('get_diagram',src)).revision,revision)
		console.log('03-04 same-title rich summary roundtrip, blocked partial range, explicit omit, unchanged source')
		return
	}
	if (process.env.LAB_PATCH === '1') {
		const sheet = (await query("SELECT mind_json FROM mind WHERE id='mixed'"))[0].mind_json[0]
		const task = sheet.rootTopic.children[0]
		task.taskHistory = Array.from({length:3000},(_, i)=>({at:i+1,summary:'审核',note:'记录'.repeat(60),before:null,after:null}))
		await query("INSERT INTO mind(id,name,mind_json,user_id,create_time) VALUES('bigPatch','历史分页',?,'owner',NOW())",[JSON.stringify([sheet])])
		const doc = {mindId:'bigPatch',mapId:sheet.id}
		const read = () => own('get_diagram',{...doc,rootId:'task',includeTasks:true,historyOffset:2980})
		const original = await read()
		assert.equal(original.nodes[0].historyTotal,3000)
		assert.equal(original.nodes[0].taskHistory[19].at,3000)
		const apply = async (tool,args) => {
			const plan = await own(tool,{...args,dryRun:true})
			return api(a,owner,'v2/minds/bigPatch/'+(tool==='edit_mindmap'?'operations':'history/restore'),
				{...args,mindId:undefined,contractVersion:2,requestId:crypto.randomUUID(),dryRun:false,planId:plan.planId})
		}
		const deleted = await apply('edit_mindmap',{...doc,expectedRevision:original.revision,operations:[{type:'delete',id:'task'}]})
		const [patch] = await query('SELECT subtree_ref,field_changes FROM open_change_patch WHERE change_id=?',[deleted.changeId])
		assert.equal(patch.field_changes,null)
		const bytes = readFileSync(join(lab,'private','gimimind-v03',patch.subtree_ref)).length
		assert.ok(bytes>1048576)
		const undo = await apply('restore_history',{...doc,mode:'undoChange',changeId:deleted.changeId})
		assert.equal(undo.revision,original.revision)
		assert.deepEqual((await read()).nodes,original.nodes)
		await query("UPDATE open_change_patch SET expires_at=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE change_id=?",[undo.changeId])
		await own('restore_history',{...doc,mode:'undoChange',changeId:undo.changeId,dryRun:true},'RESOURCE_NOT_FOUND')
		console.log('03-03 large patch bytes',bytes,'3000 history items, exact restoration and expiry')
		return
	}
	if (process.env.LAB_RECEIPTS === '1') {
		await a.command('stopWorkers')
		await b.command('stopWorkers')
		const revision = (await stdio('get_diagram',target)).revision
		const queued = await stdio('export_diagram',{...target,revision,format:'xmind'})
		const cancel = { jobId:queued.jobId,requestId:'cancelShared' }
		assert.equal((await httpEdit('cancel_job',cancel)).state,'cancelled')
		assert.equal((await stdio('get_request_result',{requestId:cancel.requestId})).result.state,'cancelled')
		await query("DELETE FROM share_mind WHERE mind_id='mixed' AND target_user_id='editor'")
		await api(a,editor,'jobs/'+queued.jobId,null,404)
		await api(b,editor,'requests/'+queued.requestId,null,404)
		await api(b,editor,'requests/'+cancel.requestId,null,404)
		await stdio('cancel_job',cancel,'RESOURCE_NOT_FOUND')
		console.log('03-06 shared export cancellation and replay denied after revocation')
		return
	}
	const scripts = suffix => readFileSync(join(server, 'migrations/20261231_open_v03_' + suffix + '.sql'), 'utf8').split(';').filter(sql => sql.trim())
	const run = async (suffix) => {
		const results = []
		for (const sql of scripts(suffix)) results.push(await query(sql))
		return results
	}
	const synced = () => until(async () => {
		const rows = await query('SELECT attempts,last_error_code FROM open_index_queue WHERE dirty_counter<>applied_counter')
		if (rows.some(r => r.attempts > 1)) throw Error(JSON.stringify(rows))
		return !rows.length
	})
	await synced()
	if (process.env.LAB_RECYCLE === '1') {
		try {
			for (let i=0;i<400;i++) {
				await query("UPDATE mind SET delete_flag=1 WHERE id='mixed'")
				await delay(8)
				await query("UPDATE mind SET delete_flag=0 WHERE id='mixed'")
				await delay(8)
			}
			await synced()
			assert.equal((await api(b,reader,'search/tasks',{mindIds:['mixed'],mode:'stats'})).stats.total,1)
			console.log('03-06 recycle/restore 400 cycles, fresh task stats verified')
		} finally {
			const [engine] = await query('SHOW ENGINE INNODB STATUS')
			const deadlock = engine.Status.split('LATEST DETECTED DEADLOCK')[1]?.split('WE ROLL BACK')[0]
			if (deadlock) console.log(deadlock.split('\n').filter(line=>/^(UPDATE |SELECT |DELETE |RECORD LOCKS)/.test(line)).join('\n'))
			assert.ok(!deadlock,'no InnoDB deadlocks during worker contention')
		}
		return
	}
	const search = { q: '阻塞', scope: 'all' }
	await api(a,reader,'search/nodes',{q:'项目',unexpected:1},400)
	await api(a,reader,'v2/minds/mixed/operations',{requestId:'noedit',contractVersion:2,mapId:'first',dryRun:true,operations:[{type:'rename',id:'task',text:'不可编辑'}]},404)
	await api(a,reader,'v2/minds/mixed/export',{requestId:'noexport',contractVersion:2,mapId:'first',revision:'first',format:'pdf'},404)
	await api(a,reader,'v2/minds/compose',{requestId:'nocompose',contractVersion:2,name:'不可复制',mode:'merge',dryRun:true,sources:[{...target,rootIds:['task'],revision:'first'}]},404)
	await api(a,reader,'minds/mixed/history?source=change',null,404)
	const hit = await stdio('query_tasks', JSON.parse(readFileSync(new URL('./fixtures/v03.json',import.meta.url))).request)
	assert.equal(hit.items[0].snippet,'退款阻塞任务')
	assert.equal((await stdio('search_nodes', search)).items[0].nodeId,'task')
	assert.equal(hit.items[0].task.taskProgress, 70)
	const byTag = await httpEdit('search_nodes', { q: '财务核算', fields: ['tag'], tags: ['退款 api'] })
	assert.equal(byTag.items.length, 1)
	assert.deepEqual(byTag.items[0].matchedFields, ['tag'])
	assert.equal(byTag.items[0].nodeId, 'task')
	assert.equal((await stdio('search_nodes',{q:'财务',fields:['tag']})).items.length,0)
	assert.equal((await stdio('search_nodes',{q:'中文说明',fields:['comment']})).items[0].snippet,'中文说明')
	console.log('03-01 exact Chinese and multiword tags, partial tag rejected, plain comment verified')
	assert.equal((await api(b, other, 'search/nodes', search)).items.length, 0)
	assert.equal((await api(b, reader, 'search/nodes', search)).items.length, 1)
	await api(b, revoked, 'search/nodes', search, 401)
	const stats = await httpEdit('query_tasks', { task: { statuses: ['blocked'] }, mode: 'stats' })
	assert.equal(stats.stats.denominator, 1)
	console.log('03-01 / 02 isolated search and stats', stats.stats)
	const update = await stdio('edit_mindmap', { ...target, expectedRevision: hit.items[0].revision, operations: [{ type: 'update', id: 'task', properties: { taskProgress: 81, taskPriority: 9 } }] })
	await synced()
	assert.equal((await own('query_tasks', { q: '阻塞' })).items[0].task.taskProgress, 81)
	console.log('03-02 task refresh OK')
	const h = { mindId: 'mixed', source: 'change' }
	assert.equal((await httpEdit('list_history', h)).items[0].canUndo, true)
	const off = await a.command('INDEX_READ=0')
	assert.ok(off)
	await api(a,reader,'search/nodes',search,400)
	assert.equal((await api(a,reader,'search/nodes',{...search,mindIds:['mixed'],mapIds:['first']})).items[0].task.taskProgress,81)
	await a.command('INDEX_READ=1')
	const undo = { mindId: 'mixed', changeId: update.changeId, mode: 'undoChange' }
	const preview = await stdio('restore_history', { ...undo, dryRun: true })
	const restored = await httpEdit('restore_history', { ...undo, dryRun: false, planId: preview.planId, requestId: 'undo' })
	const live = await own('query_tasks', { mindIds: ['mixed'], mapIds: ['first'], live: true })
	assert.equal(live.items[0].task.taskProgress, 70)
	const info = await own('get_diagram', { ...target, rootId: 'task', includeTasks: true })
	assert.equal(info.nodes[0].taskHistory.at(-1).summary, '撤销 AI 任务变更')
	console.log('03-03 task undo verified')
	const split = { name: '副本', mode: 'split', sources: [{ ...target, rootIds: ['task'], revision: restored.revision }] }
	const plan = await own('compose_mindmaps', { ...split, dryRun: true })
	const submit = { ...split, dryRun: false, planId: plan.planId, requestId: 'split' }
	const copy = await own('compose_mindmaps', submit)
	const branch = await own('get_diagram', { mindId:copy.documents[0].mindId, mapId:copy.documents[0].sheets[0].mapId, includeTasks:true })
	assert.ok(!branch.nodes[0].isTask)
	assert.equal(branch.nodes[1].taskStatus,'blocked')
	assert.equal(copy.documents[0].mindId, plan.documents[0].mindId)
	assert.equal((await own('compose_mindmaps', submit)).replayed, true)
	console.log('03-04 split and replay verified')
	const wait = async (job, expected = 'succeeded') => {
		const deadline = Date.now()+60000
		let interval = 400
		while (Date.now()<deadline) {
			await delay(interval)
			const status = await api(b, owner, 'jobs/' + job.jobId)
			if (['running','queued'].includes(status.state)) {
				interval = Math.min(3000,interval*2)
				continue
			}
			assert.equal(status.state, expected, JSON.stringify(status))
			return status
		}
		throw Error('job timed out')
	}
	const upload = async (format, bytes) => {
		const file = await own('prepare_file', { purpose: 'import', size: bytes.length, format })
		const url = a.base + '/open/v2/files/' + file.fileId
		for (let offset=0;offset<bytes.length;offset+=524288) {
			const result = await fetch(url + '/parts/' + offset/524288, { method:'PUT',headers:{ authorization:'Bearer ' + owner,'content-type':'application/octet-stream' },body:bytes.subarray(offset,offset+524288) })
			assert.ok(result.ok, String(result.status))
		}
		await api(b, owner, 'v2/files/' + file.fileId + '/finish', { contractVersion:2 })
		return file.fileId
	}
	let workbook
	const sheetName = (await stdio('list_maps',{mindId:target.mindId})).maps.find(map=>map.mapId===target.mapId).name
	assert.equal(sheetName,'财务审核表')
	for (const format of ['xmind','pdf']) {
		const job = await own('export_diagram', { ...target, revision: restored.revision, format })
		const status = await wait(job)
		assert.equal((await own('get_job',{jobId:job.jobId})).state,'succeeded')
		const url = b.base + '/open/files/' + status.fileId + '/content'
		assert.equal((await fetch(url, { headers: {authorization:'Bearer ' + editor} })).status,404)
		const response = await fetch(url, { headers: {authorization:'Bearer ' + owner} })
		assert.ok(response.ok)
		const bytes = Buffer.from(await response.arrayBuffer())
		const range = await fetch(a.base + '/open/account/files/' + status.fileId + '/content',{headers:{authorization:a.jwt,range:'bytes=0-127'}})
		assert.equal(range.status,206)
		assert.deepEqual(Buffer.from(await range.arrayBuffer()),bytes.subarray(0,128))
		if (format === 'xmind') workbook = bytes
		console.log(format,'bytes',bytes.length,status.warnings)
		const fileId = await upload(format,bytes)
		const preview = await wait(await own('import_diagram',{format,fileId,dryRun:true}))
		console.log(format,preview.sheets,preview.warnings)
		const commit = await wait(await own('import_diagram',{format,fileId,dryRun:false,planId:preview.planId}))
		const doc = commit.documents[0]
		const outline = await own('get_diagram',{mindId:doc.mindId,mapId:doc.sheets[0].mapId,includeTasks:true,fields:['text','tag','annotation','comment']})
		assert.ok(JSON.stringify(outline).includes('阻塞任务'))
		if (format === 'xmind') {
			assert.equal(preview.sheets[0].name,sheetName)
			assert.equal(preview.sheets[0].root,'第一画布')
			assert.equal((await own('list_maps',{mindId:doc.mindId})).maps[0].name,sheetName)
			const task=outline.nodes[1]
			assert.equal(task.annotation.text,'核对原始订单')
			assert.equal(task.tag,'退款 API;财务核算')
			assert.equal(task.comment,'<p>中文说明</p>')
			assert.equal(task.taskStatus,'blocked')
			assert.equal(task.taskProgress,70)
			assert.equal(task.taskPriority,2)
			assert.equal(task.taskDueAt,Date.parse('2027-03-17T08:00:00Z'))
			assert.equal(task.taskHistory.at(-1).summary,'撤销 AI 任务变更')
		}
		console.log('03-05 roundtrip',format)
		await query('UPDATE open_file SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE file_id=?',[status.fileId])
		assert.equal((await fetch(url,{headers:{authorization:'Bearer '+owner}})).status,404)
	}
	console.log('G3 task search, edit, undo, loss review and both formats')
	const jwt = async (path, data) => {
		const res = await fetch(a.base + path,{headers:{authorization:a.jwt,'content-type':'application/json'}, method:data?'POST':'GET', body:data && JSON.stringify(data)})
		const json = await res.json()
		assert.equal(json.code,0,path + ' ' + json.message)
		return json.data
	}
	const JSZip = createRequire(join(web,'main.js'))('jszip')
	const zip = await JSZip.loadAsync(workbook)
	const sheets = JSON.parse(await zip.file('content.json').async('string'))
	const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aexsAAAAASUVORK5CYII='
	zip.file('resources/pixel.png',image,{base64:true})
	const extra = structuredClone(sheets[0])
	extra.id='second'
	extra.title='退款流程'
	extra.rootTopic.image = { src:'xap:resources/pixel.png',width:1,height:1 }
	extra.rootTopic.notes = { plain:{content:'备注示例'} }
	zip.file('content.json', JSON.stringify([...sheets,extra]))
	const multiSheetIds = [sheets[0].id,extra.id]
	assert.notEqual(multiSheetIds[0],multiSheetIds[1])
	const multi = await zip.generateAsync({type:'nodebuffer'})
	const file = await own('prepare_file',{purpose:'import',size:multi.length,format:'xmind'})
	const browser = await requireS('puppeteer-core').launch({executablePath:chrome,headless:true,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
	try {
		const page = await browser.newPage()
		const origin = new URL(a.base).origin
		await page.setRequestInterception(true)
		page.on('request',request=>{
			const url = new URL(request.url())
			if (url.origin === origin || ['data:','blob:'].includes(url.protocol)) request.continue()
			else request.abort()
		})
		await page.evaluateOnNewDocument(token => localStorage.setItem('token',token),a.jwt)
		await page.goto(origin+'/mind-map/mixed?mapId=first&nodeId=task')
		await page.waitForFunction(()=>document.body.innerText.includes('阻塞任务'),{timeout:15000})
		await page.screenshot({path:join(lab,'task.png')})
		await page.goto(origin+'/mcp?fileId='+file.fileId)
		const input = await page.waitForSelector('input[type=file]',{timeout:10000})
		const path = join(lab,'upload.xmind')
		writeFileSync(path,multi)
		await input.uploadFile(path)
		await page.waitForFunction(()=>document.body.innerText.includes('上传完成'),{timeout:10000})
		console.log('03-05 browser locate and authenticated upload')
		const preview = await wait(await own('import_diagram',{format:'xmind',fileId:file.fileId,dryRun:true}))
		assert.equal(preview.sheets.length,2)
		assert.ok(preview.warnings.some(w=>w.includes('外部任务历史')))
		const commit = await wait(await own('import_diagram',{format:'xmind',fileId:file.fileId,dryRun:false,planId:preview.planId}))
		const doc = commit.documents[0]
		const outline = await own('get_diagram',{mindId:doc.mindId,mapId:'second',fields:['text','comment']})
		assert.ok(outline.nodes[0].hasImage && outline.nodes[0].comment.includes('备注示例'))
		console.log('03-05 multi-sheet image and comment verified')
		const scan = await browser.newPage()
		await scan.setContent('<canvas width="600" height="300"></canvas>')
		await scan.evaluate(() => {
			const canvas = document.querySelector('canvas')
			const context = canvas.getContext('2d')
			context.font = '36px sans-serif'
			context.fillText('退款审核 2027', 40, 100)
			const raster = new Image()
			raster.src = canvas.toDataURL()
			canvas.replaceWith(raster)
			return raster.decode()
		})
		const pdf = await scan.pdf()
		const empty = await upload('pdf',pdf)
		assert.equal((await wait(await own('import_diagram',{format:'pdf',fileId:empty,dryRun:true}),'failed')).errorCode,'OCR_REQUIRED')
	} finally { await browser.close() }
	console.log('waiting for the next real rate window')
	await delay(61000)
	const badFile = await upload('xmind',Buffer.from('broken'))
	assert.equal((await wait(await own('import_diagram',{format:'xmind',fileId:badFile,dryRun:true}),'failed')).errorCode,'UNSUPPORTED_CONTENT')
	const cancelled = await own('export_diagram',{...target,revision:restored.revision,format:'pdf'})
	assert.equal((await own('cancel_job',{jobId:cancelled.jobId})).state,'cancelled')
	console.log('03-05 OCR, corrupt input, cancel OK')
	const edit = (actor, revision, op) => api(a,actor,'v2/minds/mixed/operations',{mapId:'first',contractVersion:2,requestId:crypto.randomUUID(),expectedRevision:revision,operations:[op]})
	const rename = text => ({type:'rename',id:'task',text})
	const changed = await edit(editor,restored.revision,rename('ＡpiRefund审核'))
	const noted = await edit(owner,changed.revision,{type:'update',id:'task',properties:{comment:'仅备注退款'}})
	await synced()
	const hits = await api(b,reader,'search/nodes',{q:'退款',fields:['comment']})
	assert.equal(hits.items[0].snippet,'仅备注退款')
	assert.ok((await api(b,reader,'search/nodes',{q:'apirefund'})).items.length)
	const delta = await stdio('compare_history',{...target,revision:noted.revision,changeId:changed.changeId})
	assert.equal(delta.items[0].field,'text')
	const revert = { ...undo,changeId:changed.changeId }
	const pre = await stdio('restore_history',{...revert,dryRun:true})
	const result = await httpEdit('restore_history',{...revert,dryRun:false,planId:pre.planId})
	const node = (await stdio('get_diagram',{...target,rootId:'task',fields:['text','comment']})).nodes[0]
	assert.equal(node.text,'退款阻塞任务')
	assert.ok(node.comment.includes('仅备注退款'))
	const updateField = properties => ({type:'update',id:'task',properties})
	const progress = await edit(editor,result.revision,updateField({taskProgress:73}))
	await edit(owner,progress.revision,updateField({taskPriority:8}))
	const undoProgress = {...undo,changeId:progress.changeId}
	const checked = await stdio('restore_history',{...undoProgress,dryRun:true})
	const undone = await httpEdit('restore_history',{...undoProgress,dryRun:false,planId:checked.planId})
	const current = (await stdio('get_diagram',{...target,rootId:'task',includeTasks:true})).nodes[0]
	assert.equal(current.taskPriority,8)
	assert.equal(current.taskProgress,70)
	assert.equal(current.taskHistory.at(-2).after.taskPriority,8)
	assert.equal(current.taskHistory.at(-1).summary,'撤销 AI 任务变更')
	await stdio('restore_history',{...undoProgress,dryRun:true},'UNDO_CONFLICT')
	console.log('03-03 independent priority and append-only history preserved, second undo refused')
	const planned = async (tool, args) => {
		const left = await stdio('get_diagram',target)
		const right = await httpEdit('get_diagram',target)
		assert.equal(left.revision,right.revision)
		if (args.expectedRevision) assert.equal(left.revision,args.expectedRevision)
		const preview = await stdio(tool,{...args,dryRun:true})
		return httpEdit(tool,{...args,dryRun:false,planId:preview.planId})
	}
	const relate = (text, expectedRevision) => planned('edit_mindmap',{...target,expectedRevision,
		operations:[{type:'relate',id:'task',targetId:current.parentId,text}]})
	const added = await relate('上级审核',undone.revision)
	const removed = await relate(null,added.revision)
	assert.equal(removed.revision,undone.revision)
	const reinstated = await planned('restore_history',{...undo,changeId:removed.changeId})
	assert.equal(reinstated.revision,added.revision)
	const related = await stdio('get_diagram',{...target,rootId:'task',includeRelations:true})
	assert.equal(related.nodes[0].relations[0].relationText,'上级审核')
	assert.equal((await planned('restore_history',{...undo,changeId:added.changeId})).revision,undone.revision)
	assert.equal((await stdio('get_diagram',target)).revision,undone.revision)
	console.log('03-03 Yjs relation removal and restoration, exact revisions on both instances')
	const one = await edit(editor,undone.revision,rename('退款审核'))
	const two = await edit(owner,one.revision,rename('退款审核修改'))
	await stdio('restore_history',{...revert,changeId:one.changeId,dryRun:true},'UNDO_CONFLICT')
	assert.equal((await api(b,owner,'minds/mixed/outline?mapId=first')).revision,two.revision)
	await own('compose_mindmaps',{...submit,requestId:'stale'},'SOURCE_CHANGED')
	const fixture = JSON.parse(readFileSync(new URL('./fixtures/v03.json',import.meta.url)))
	const at = Date.parse('2027-03-14T16:00:00Z')
	const due = await api(a,owner,'v2/minds',{contractVersion:2,requestId:'dates',timeZone:'Asia/Shanghai',tree:{text:'本周',children:fixture.tasks.map((task,i)=>({text:'退款', ...task, taskDueAt:i===8 ? at+7*86400000 : at}))}})
	await synced()
	const same = { q:'退款', mindIds:[due.mindId], limit:5 }
	const first = await api(a,owner,'search/nodes',same)
	assert.ok(first.nextCursor)
	const second = await api(b,owner,'search/nodes',{...same,cursor:first.nextCursor})
	assert.equal(new Set([...first.items, ...second.items].map(item=>item.nodeId)).size,9)
	assert.equal(second.nextCursor,null)
	const filters = { ...fixture.request, mindIds:[due.mindId] }
	const week = await api(a,owner,'search/tasks',filters)
	const totals = await api(b,owner,'search/tasks',{...filters,mode:'stats',groupBy:'priority'})
	assert.equal(week.items.length,1)
	assert.equal(week.items[0].task.taskPriority,3)
	assert.equal(totals.stats.denominator,week.items.length)
	const summary=await api(a,owner,'search/tasks',{mindIds:[due.mindId],mode:'stats'})
	assert.equal(summary.stats.denominator,8)
	assert.equal(summary.stats.cancelled,1)
	assert.equal(summary.stats.completionRate,1/8)
	assert.deepEqual(summary.stats.groups,{pending:2, active:2, blocked:2, review:1, completed:1, cancelled:1})
	const utc = await api(a,owner,'search/tasks',{...filters,timeZone:'UTC'})
	assert.deepEqual(utc.items.map(item=>item.task.taskPriority),[9])
	console.log('03-02 exact calendar boundaries, all priorities, statuses, summary vs list')
	const dateSearch={task:{statuses:['blocked'],overdue:false},timeZone:'Asia/Shanghai',limit:1}
	const firstPage=await api(b,owner,'search/tasks',dateSearch)
	assert.ok(firstPage.nextCursor)
	const secondPage=await api(b,owner,'search/tasks',{...dateSearch,cursor:firstPage.nextCursor})
	assert.notDeepEqual(firstPage.items,secondPage.items)
	await api(b,editor,'search/tasks',{...dateSearch,cursor:firstPage.nextCursor},409)
	const snapshots = await own('list_history',{mindId:'mixed',source:'snapshot'})
	const snapshotDiff = await own('compare_history',{...target,snapshotId:snapshots.items[0].snapshotId,revision:two.revision})
	assert.ok(snapshotDiff.items.some(item=>item.id==='task' && item.field==='text'))
	const snap = { mindId:'mixed',mode:'copySnapshot',snapshotId:snapshots.items[0].snapshotId }
	const planCopy = await own('restore_history',{...snap,dryRun:true})
	const copied = await own('restore_history',{...snap,dryRun:false,planId:planCopy.planId})
	assert.equal(copied.documents[0].sheets.length,3)
	for(let i=0;i<11;i++) await jwt('/mind-history',{mindId:'mixed'})
	assert.equal((await api(b,editor,'minds/mixed/history?source=snapshot')).items.length,10)
	assert.ok((await jwt('/open/account/changes/mixed')).items.find(r=>r.changeId===two.changeId).canUndo)
	console.log('03-03 preserved comment, refused conflict, retained patches past 11 snapshots')
	const sourceCopy = copy.documents[0]
	const merge = {name:'合并',mode:'merge',sources:[{...target,revision:two.revision,rootIds:['task']},{mindId:sourceCopy.mindId,...sourceCopy.sheets[0],rootIds:[Object.values(copy.mapping)[0].nodeId]}]}
	const p = await own('compose_mindmaps',{...merge,dryRun:true})
	const request = {...merge,dryRun:false,planId:p.planId,requestId:'merge',contractVersion:2}
	await query("CREATE TRIGGER fail_receipt BEFORE INSERT ON open_request FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='lab'")
	await api(b,owner,'v2/minds/compose',request,500)
	assert.equal((await query('SELECT id FROM mind WHERE id=?',[p.documents[0].mindId])).length,0)
	await query('DROP TRIGGER fail_receipt')
	await api(b,owner,'v2/minds/compose',request)
	assert.equal((await api(a,editor,'minds/mixed/outline?mapId=first')).revision,two.revision)
	console.log('03-04 merge rollback, retry, source stale rejection and isolation')
	const exported = await httpEdit('export_diagram',{...target,format:'xmind',revision:two.revision})
	const ready = await until(async()=>{const job = await api(a,editor,'jobs/'+exported.jobId);return job.state==='succeeded' && job})
	await synced()
	const accessQuery = { q:'退款审核修改',mindIds:['mixed'] }
	const checkAccess = async expected => {
		const filter = { ...accessQuery,tags:['财务核算'],scope:'shared' }
		assert.equal((await api(a,reader,'search/tasks',filter)).items.length,expected)
		const stats = (await api(b,reader,'search/tasks',{...filter,mode:'stats',groupBy:'mindId'})).stats
		assert.equal(stats.total,expected)
		assert.equal(stats.denominator,expected)
		assert.deepEqual(stats.groups,expected ? { mixed:1 } : {})
		assert.equal(stats.completionRate,expected ? 0 : null)
	}
	await checkAccess(1)
	assert.equal((await api(a,reader,'search/nodes',accessQuery)).items.length,1)
	await query("DELETE FROM share_mind WHERE mind_id='mixed' AND target_user_id IN ('reader','editor')")
	await checkAccess(0)
	await api(a,editor,'jobs/'+ready.jobId,null,404)
	await api(b,editor,'requests/'+exported.requestId,null,404)
	console.log('03-06 revoked task list/stats 1 -> 0, job and export receipt denied')
	assert.equal((await api(a,reader,'search/nodes',accessQuery)).items.length,0)
	const download = await fetch(a.base+'/open/files/'+ready.fileId+'/content',{headers:{authorization:'Bearer '+editor}})
	assert.equal(download.status,404)
	await query("UPDATE mind SET delete_flag=1 WHERE id='mixed'")
	assert.equal((await api(b,owner,'search/tasks',{...accessQuery,mode:'stats'})).stats.total,0)
	assert.equal((await api(a,owner,'search/nodes',{q:'退款',mindIds:['mixed']})).items.length,0)
	await query("UPDATE mind SET delete_flag=0 WHERE id='mixed'")
	await synced()
	console.log('03-01 / 06 revoked before download, recycle bin and restore')
	await api(a,owner,'v2/imports',{contractVersion:2,requestId:'duplicateSheets',format:'xmind',fileId:file.fileId,dryRun:true,sheetIds:['second','second']},400)
	await a.command('stopWorkers')
	await b.command('stopWorkers')
	await delay(700)
	const recoveryPreview = await query("SELECT job_id,target_ref FROM open_job WHERE state='succeeded' AND kind='import_diagram' AND JSON_EXTRACT(target_ref,'$.dryRun')=true ORDER BY id LIMIT 1")
	const jobArgs={...recoveryPreview[0].target_ref, requestId:'recovery', contractVersion:2, dryRun:false,planId:recoveryPreview[0].job_id}
	const recoverJob=await api(a,owner,'v2/imports',jobArgs)
	const count=Number((await query('SELECT COUNT(*) n FROM mind'))[0].n)
	await query("UPDATE open_job SET state='running',attempt=1,lease_until=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE job_id=?",[recoverJob.jobId])
	for(let i=0;i<55;i++) await query("INSERT INTO mind(id,name,mind_json,user_id,create_time) SELECT ?,name,JSON_ARRAY(JSON_EXTRACT(mind_json,'$[0]')),user_id,NOW() FROM mind WHERE id='mixed'",['resume'+i])
	await query('DELETE FROM open_node_term')
	await query('DELETE FROM open_node_index')
	await query('DELETE FROM open_index_queue')
	const backfillStart = Date.now()
	await query("SET @after_id=''")
	await run('backfill')
	const checkpoint=(await query('SELECT @after_id checkpoint'))[0].checkpoint
	assert.ok(checkpoint)
	const restarted=await instance(false)
	await query('SET @after_id=?',[checkpoint])
	await run('backfill')
	const recovered=await wait(recoverJob)
	assert.equal(recovered.attempt,2)
	assert.equal((await api(restarted,owner,'v2/imports',jobArgs)).jobId,recoverJob.jobId)
	assert.equal(Number((await query('SELECT COUNT(*) n FROM mind'))[0].n),count+56)
	console.log('03-06 fresh worker reclaimed expired lease, exactly one commit')
	await synced()
	const checks=await run('check')
	assert.equal(Number(checks[1][0].missing_sheets),0)
	assert.equal(Number(checks[2][0].dirty),0)
	assert.equal(Number(checks[2][0].retrying),0)
	assert.equal(Number(checks[3][0].stale_nodes),0)
	assert.equal(Number(checks[6][0].duplicate_undo),0)
	console.log('03-06 recovery and backfill ms', Date.now() - backfillStart)
	assert.equal((await api(a,owner,'search/nodes',{q:'退款',mindIds:['mixed']})).items.length,1)
	await query("SET @mind_id='mixed',@map_id='first'")
	await run('rebuild')
	await synced()
	console.log('03-06 rebuild checkpoint',checks[2][0])
	for(const flag of ['03A','03B','03C','03D','03E']) await a.command(flag+'=0')
	await a.command('HISTORY_READ=1')
	const retained=await api(a,owner,'minds/mixed/history?source=change')
	assert.ok(retained.items.length && retained.items.every(item=>!item.canUndo))
	await api(a,owner,'v2/minds/mixed/history/restore',{contractVersion:2,...undo,requestId:'off',dryRun:true},400)
	console.log('03-06 history readable during rollback, restore disabled')
	await a.command('HISTORY_READ=0')
	const baseline=await api(a,owner,'minds/mixed/outline?mapId=first')
	await edit(owner,baseline.revision,rename('旧文档仍可写'))
	assert.equal((await api(a,owner,'minds/mixed/outline?mapId=first')).root.children[0].text,'旧文档仍可写')
	console.log('03-06 all V0.3 gates off, V0.2 document remains writable')
}
