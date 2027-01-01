import { OPEN_CONTRACT_VERSION } from '../config.js'
import { z } from 'zod'
import type { Tool } from './schemas.js'

const id = z.string().min(1)
const count = z.number().int().nonnegative()
const obj = z.object({}).passthrough()
const target = { mindId: id, mapId: id, revision: id }
const created = z.object({ ...target, editUrl: id, nodeCount: count, requestId: id }).passthrough()
const edited = z.object({
	...target, changed: z.boolean(), requestId: id, dryRun: z.boolean(),
	nodeCount: count, idMapping: z.record(id), changes: obj
}).passthrough()
const share = z.object({ exists: z.boolean(), status: z.enum(['active', 'expired', 'revoked', 'missing']), shareRevision: id.nullable(), hasPassword: z.boolean() }).passthrough()
const page = z.object({ items: z.array(obj), nextCursor: id.nullable() }).passthrough()
const search = page.extend({
	items: z.array(z.object({ ...target, nodeId: id, path: z.array(obj), matchedFields: z.array(id), snippet: z.string() }).passthrough()),
	complete: z.boolean(), asOf: id, indexLagMs: count, timeZone: id
})
const planned = z.object({ requestId: id, dryRun: z.boolean(), warnings: z.array(z.string()) }).passthrough()
const job = z.object({ jobId: id, state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled', 'expired']) }).passthrough()
export const outputs: Record<Tool, z.AnyZodObject> = {
	search_nodes: search, query_tasks: search, list_history: page, compare_history: page,
	restore_history: planned, compose_mindmaps: planned, prepare_file: z.object({ fileId: id, uploadUrl: id, requestId: id }).passthrough(),
	get_job: job, cancel_job: job, import_diagram: job,
	create_mindmap: created, create_flowchart: created, edit_mindmap: edited, edit_flowchart: edited,
	get_capabilities: z.object({
		contractVersion: z.literal(OPEN_CONTRACT_VERSION), features: z.record(z.boolean()), scopes: z.array(id),
		limits: obj, formatsByKind: z.record(z.array(id))
	}).passthrough(),
	get_request_result: z.object({ requestId: id, action: id, state: id, result: obj, expiresAt: id }).passthrough(),
	list_maps: z.object({ maps: z.array(z.object({ mapId: id, name: z.string(), kind: id, index: count, isDefault: z.boolean() }).passthrough()) }).passthrough(),
	list_folders: z.object({ list: z.array(z.object({ id, name: id, path: z.array(z.string()), metadataRevision: id }).passthrough()), hasMore: z.boolean() }).passthrough(),
	manage_folder: z.object({ requestId: id, id, metadataRevision: id, path: z.array(z.string()) }).passthrough(),
	manage_diagram: z.object({ requestId: id, mindId: id, metadataRevision: id }).passthrough(),
	manage_sheet: z.object({ requestId: id, mindId: id }).passthrough(),
	list_diagrams: z.object({ list: z.array(z.object({ id, name: z.string(), kind: z.enum(['mindmap', 'flowchart']) }).passthrough()), total: count, page: count.positive(), pageSize: count.positive() }).passthrough(),
	get_diagram: z.object({ kind: z.enum(['mindmap', 'flowchart']) }).passthrough(),
	get_share: share, share_diagram: share.extend({ requestId: id }),
	export_diagram: obj
}

export const descriptions: Record<Tool, string> = {
	search_nodes: '按标题、标签、备注搜索。返回画布、节点路径和版本。complete=false 时指定单画布 live=true 复核。',
	query_tasks: '查询任务或按状态、优先级、文档统计。日期左闭右开，请指定 IANA timeZone。',
	list_history: '分别列出文档快照 snapshot 或 AI 变更 change，撤销前检查 canUndo。',
	compare_history: '按画布与节点比较快照或单次变更，提供当前 revision。',
	restore_history: '先 dryRun=true 预演，再携带 planId 提交。同字段冲突须重读，文档快照仅恢复为副本。',
	compose_mindmaps: '合并或拆分本人导图到新文档。先预演，确认引用与损失后保持来源和版本提交。',
	prepare_file: '申请本人短期 PDF/XMind 导入或本地图片（png/jpeg/webp/gif，最大 5 MiB）上传会话。',
	import_diagram: '先预演，轮询 get_job 展示转换损失，再按 planId 导入新文档。',
	get_job: '查询作业阶段、转换损失、计划或文件链接。',
	cancel_job: '取消未完成的转换作业，提交成功后不能取消。',
	create_mindmap: '创建思维导图，tree 与 markdown 二选一。可传 requestId 供断线查询。',
	create_flowchart: '创建流程图、泳道或分区图，nodes/edges 与 mermaid 二选一。',
	edit_mindmap: '原子编辑思维导图。先读 revision，缺版本仅预演。确认差异后原样提交 operations、mapId、expectedRevision 和 planId。',
	edit_flowchart: '编辑流程图。dryRun 预演，确认后保持操作和布局参数不变，携带 mapId、expectedRevision 和 planId 提交。',
	get_diagram: '读取大纲，导图按 rootId 先序分页，流程图用 nodeIds 与 hops 读取邻域。boundaryEdges 指向局部范围外。',
	list_diagrams: '分页查询文档，默认本人，scope=all 包含共享，matchAnyMap 按全部画布匹配。',
	share_diagram: '公开整份文档。ensure 保留现有配置。更新、轮换或撤销影响已有持有者，先展示前后权限并确认版本。',
	export_diagram: '导出 Markdown、Mermaid、JSON 或 PNG。PDF 和 XMind 提供 mapId、revision 后返回 jobId，请轮询 get_job。',
	get_capabilities: '读取当前凭据的可用功能、权限、配额和格式。',
	get_request_result: '断线后用同一凭据查询原 requestId。未查到不能证明未提交。',
	list_maps: '按文档顺序查找画布 ID、名称和类型。',
	list_folders: '分页查询本人目录，省略 parentId 返回根目录。',
	manage_folder: '创建、重命名或移动本人目录。移动到根传 parentId=null。',
	manage_diagram: '重命名、移动或复制本人文档。复制不继承公开链接。',
	manage_sheet: '在文档内创建、重命名、复制、排序或删除画布（Sheet）。删除须先 dryRun=true 预演并保留至少一张画布。',
	get_share: '查询整份文档的分享权限和版本。仅 includeUrl=true 返回有效链接。'
}
