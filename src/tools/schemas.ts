import { z } from 'zod'
import { FLOWCHART_DIRECTIONS, FLOWCHART_SHAPE_NAMES } from '../catalog/defaultCatalog.js'

export const AI_MIND_NODE_SHAPES = ['default', 'circleRect', 'ellipse', 'ellipticRect', 'rect', 'diamond', 'underline', 'circle'] as const

const mindNodeStyleSchema = z.strictObject({
	fontSize: z.number().int().min(10).max(48).nullable().optional(),
	fontWeight: z.enum(['normal', 'bold']).nullable().optional(),
	textColor: z.string().regex(/^#[a-fA-F0-9]{6}$/, '颜色须为 6 位十六进制，如 #3366FF').nullable().optional(),
	backgroundColor: z.string().regex(/^#[a-fA-F0-9]{6}$/, '颜色须为 6 位十六进制').nullable().optional(),
	strokeColor: z.string().regex(/^#[a-fA-F0-9]{6}$/, '颜色须为 6 位十六进制').nullable().optional(),
	lineColor: z.string().regex(/^#[a-fA-F0-9]{6}$/, '颜色须为 6 位十六进制').nullable().optional(),
	lineWidth: z.number().int().min(1).max(6).nullable().optional(),
	shape: z.enum(AI_MIND_NODE_SHAPES).nullable().optional()
})

const mindNodePropertiesSchema = z.strictObject({
	expand: z.boolean().optional(),
	annotation: z.strictObject({ text: z.string().regex(/\S/).min(1).max(200) }).nullable().optional(),
	comment: z.string().regex(/\S/).min(1).max(2000).nullable().optional(),
	tag: z.string().regex(/\S/).min(1).max(104).nullable().optional().describe('多个标签使用英文分号 `;` 分隔，最多 5 个'),
	link: z.string().url().nullable().optional().describe('仅支持 http/https 链接'),
	marks: z.array(z.strictObject({ type: z.string(), icon: z.string() })).max(4).nullable().optional(),
	customStyle: mindNodeStyleSchema.nullable().optional(),
	isTask: z.boolean().optional(),
	taskValue: z.boolean().nullable().optional(),
	taskDueAt: z.number().int().positive().nullable().optional(),
	topiclink: z.strictObject({ mapId: z.string().regex(/\S/).min(1), topicId: z.string().regex(/\S/).min(1) }).nullable().optional()
})

export interface MindMapTreeNodeInput {
	text: string
	children?: MindMapTreeNodeInput[]
	isTask?: boolean
	taskValue?: boolean
	tag?: string
	comment?: string
	annotation?: { text: string }
	link?: string
	customStyle?: z.infer<typeof mindNodeStyleSchema>
}

export const mindMapTreeNodeSchema: z.ZodType<MindMapTreeNodeInput> = z.lazy(() =>
	z.strictObject({
		text: z.string().regex(/\S/).min(1).max(200).describe('节点标题（1-200 字符，建议 4-16 字精炼短语）'),
		children: z.array(mindMapTreeNodeSchema).optional().describe('子节点列表'),
		isTask: z.boolean().optional().describe('是否作为待办任务节点'),
		taskValue: z.boolean().optional().describe('任务完成状态（true 表示已完成）'),
		tag: z.string().max(104).optional().describe('节点标签，多个用 `;` 分隔'),
		comment: z.string().max(2000).optional().describe('节点详细备注说明'),
		annotation: z.strictObject({ text: z.string().regex(/\S/).min(1).max(200) }).optional().describe('节点批注'),
		link: z.string().optional().describe('节点超链接，仅支持 http/https'),
		customStyle: mindNodeStyleSchema.optional()
	}).strict()
)

export const createMindmapInputShape = {
	name: z.string().trim().min(1).max(64).optional().describe('导图名称，不传时默认取根节点标题'),
	folderId: z.string().regex(/\S/).min(1).optional().describe('目标文件夹 ID（可选）'),
	tree: mindMapTreeNodeSchema.optional().describe('结构化树形 JSON（与 markdown 二选一，不能同时传入）'),
	markdown: z.string().regex(/\S/).min(1).refine(value => Boolean(value.trim()), 'Markdown 不能为空').optional().describe('Markdown 标题/列表/任务文本（与 tree 二选一，不能同时传入）'),
	structure: z.string().regex(/\S/).min(1).optional().describe('画布结构，如 mindMap-defaultSkeleton、logicChart-defaultSkeleton、fishBone-defaultSkeleton；可读取 gimimind://catalog/structures 查看全量枚举'),
	theme: z.string().regex(/\S/).min(1).optional().describe('主题标识，如 forest-0、aurora-0、rainbow-0；可读取 gimimind://catalog/themes 查看全量枚举'),
	createPublicShare: z.boolean().optional().describe('是否在创建后立即生成公开分享链接与 Embed 嵌入代码（需要 share:write 权限）')
}

const flowchartShapeEnum = z.enum(FLOWCHART_SHAPE_NAMES as [string, ...string[]])
const flowchartDirectionEnum = z.enum(FLOWCHART_DIRECTIONS)

export const createFlowchartInputShape = {
	name: z.string().trim().min(1).max(64).optional().describe('流程图名称'),
	folderId: z.string().regex(/\S/).min(1).optional().describe('目标文件夹 ID（可选）'),
	nodes: z.array(z.strictObject({
		id: z.string().regex(/\S/).min(1).max(64).describe('节点临时唯一标识，如 start、validate、pay'),
		text: z.string().regex(/\S/).min(1).max(200).describe('节点文案（1-200 字符）'),
		shape: flowchartShapeEnum.optional().describe('节点形状，默认 rect；可读取 gimimind://catalog/flowchart-shapes 查看全部白名单'),
		laneId: z.string().regex(/\S/).min(1).optional().describe('所属泳道 ID（启用 swimlane 时填写）')
	})).min(1).max(120).optional().describe('声明式流程图节点列表（最多 120 个；与 mermaid 二选一）'),
	edges: z.array(z.strictObject({
		from: z.string().regex(/\S/).min(1).describe('起点节点 id'),
		to: z.string().regex(/\S/).min(1).describe('终点节点 id'),
		label: z.string().max(120).optional().describe('连线标签，如 是 / 否 / 支付成功'),
		lineStyle: z.enum(['solid', 'dashed']).optional().describe('连线样式：solid 实线（默认）或 dashed 虚线')
	})).max(240).optional().describe('声明式连线列表（最多 240 条）'),
	mermaid: z.string().regex(/\S/).min(1).max(50000).optional().describe('Mermaid flowchart 语法文本（如 flowchart LR ...；与 nodes/edges 二选一）'),
	swimlane: z.strictObject({
		title: z.string().regex(/\S/).max(100).optional().describe('泳池标题'),
		orientation: z.enum(['vertical', 'horizontal']).optional().describe('泳道方向：vertical（纵向泳道，默认）或 horizontal（横向泳道）'),
		direction: z.enum(['vertical', 'horizontal']).optional().describe('兼容别名，等同于 orientation；推荐优先使用 orientation'),
		lanes: z.array(z.strictObject({
			id: z.string().regex(/\S/).min(1).max(64).describe('泳道 ID'),
			title: z.string().regex(/\S/).min(1).max(80).describe('泳道名称，如 用户端、订单服务、支付网关')
		})).min(1).max(10).describe('泳道定义列表（1-10 条）')
	}).optional().describe('跨职能泳道配置（可选）'),
	groups: z.array(z.strictObject({
		id: z.string().regex(/\S/).min(1).max(64).optional().describe('分区框 ID（可选）'),
		title: z.string().regex(/\S/).max(100).optional().describe('分区框标题'),
		nodeIds: z.array(z.string().regex(/\S/).min(1)).min(1).describe('包含的节点 ID 列表')
	})).optional().describe('分区框（CanvasArea）列表（可选）'),
	direction: flowchartDirectionEnum.optional().describe('排版方向：TB（自上而下，默认）、LR（自左向右）、BT、RL'),
	theme: z.string().regex(/\S/).min(1).optional().describe('主题标识，默认 flowchartDefault-0'),
	createPublicShare: z.boolean().optional().describe('是否在创建后立即生成公开分享链接与 Embed 嵌入代码（需要 share:write 权限）')
}

export const mindmapOperationSchema = z.discriminatedUnion('type', [
	z.strictObject({
		type: z.literal('add'),
		id: z.string().regex(/\S/).min(1).max(128).describe('新增节点临时 ID（如 tmp_1），后续同批操作可引用'),
		parentId: z.string().regex(/\S/).min(1).max(128).describe('父节点 ID（已有节点 ID 或同批前面 add 的临时 ID）'),
		text: z.string().regex(/\S/).min(1).max(200).describe('新节点标题'),
		index: z.number().int().min(0).describe('插入位置下标（从 0 开始）'),
		properties: mindNodePropertiesSchema.optional()
	}),
	z.strictObject({
		type: z.literal('rename'),
		id: z.string().regex(/\S/).min(1).max(128),
		text: z.string().regex(/\S/).min(1).max(200)
	}),
	z.strictObject({
		type: z.literal('move'),
		id: z.string().regex(/\S/).min(1).max(128),
		parentId: z.string().regex(/\S/).min(1).max(128),
		index: z.number().int().min(0)
	}),
	z.strictObject({
		type: z.literal('delete'),
		id: z.string().regex(/\S/).min(1).max(128)
	}),
	z.strictObject({
		type: z.literal('update'),
		id: z.string().regex(/\S/).min(1).max(128),
		properties: mindNodePropertiesSchema
	}),
	z.strictObject({
		type: z.literal('theme'),
		id: z.string().regex(/\S/).min(1).max(128).describe('操作标识（如 theme_1）'),
		theme: z.string().regex(/\S/).min(1)
	}),
	z.strictObject({
		type: z.literal('structure'),
		id: z.string().regex(/\S/).min(1).max(128).describe('操作标识（如 structure_1）'),
		skeleton: z.string().regex(/\S/).min(1)
	}),
	z.strictObject({
		type: z.literal('summary'),
		id: z.string().regex(/\S/).min(1).max(128).describe('起始节点 ID'),
		endTopicId: z.string().regex(/\S/).min(1).max(128).describe('结束节点 ID'),
		text: z.string().regex(/\S/).min(1).max(200).nullable().describe('概要文案，null 表示删除')
	}),
	z.strictObject({
		type: z.literal('outBorder'),
		id: z.string().regex(/\S/).min(1).max(128).describe('起始节点 ID'),
		endTopicId: z.string().regex(/\S/).min(1).max(128).describe('结束节点 ID'),
		text: z.string().regex(/\S/).min(1).max(200).nullable().describe('外框文案，null 表示删除')
	}),
	z.strictObject({
		type: z.literal('relate'),
		id: z.string().regex(/\S/).min(1).max(128).describe('源节点 ID'),
		targetId: z.string().regex(/\S/).min(1).max(128).describe('目标节点 ID'),
		text: z.string().regex(/\S/).min(1).max(200).nullable().describe('关联线文案，null 表示删除')
	})
])

export const editMindmapInputShape = {
	mindId: z.string().regex(/\S/).min(1).describe('导图 ID（可先通过 gimimind_list_diagrams 或创建返回获取）'),
	mapId: z.string().regex(/\S/).min(1).optional().describe('画布 ID（多画布必填）'),
	operations: z.array(mindmapOperationSchema).min(1).max(1000).describe('原子批量编辑操作列表，任一失败整批回滚'),
	dryRun: z.boolean().optional().describe('设为 true 时仅预校验操作合法性，不落库')
}

export const flowchartOperationSchema = z.discriminatedUnion('type', [
	z.strictObject({
		type: z.literal('addNode'),
		id: z.string().regex(/\S/).min(1).max(128).describe('新增节点临时 ID（如 tmp_retry）'),
		text: z.string().regex(/\S/).min(1).max(200).describe('节点文案'),
		shape: flowchartShapeEnum.optional().describe('节点形状，默认 rect'),
		laneId: z.string().regex(/\S/).min(1).optional().describe('所属泳道 ID')
	}),
	z.strictObject({
		type: z.literal('updateNode'),
		id: z.string().regex(/\S/).min(1).max(128).describe('节点 ID'),
		text: z.string().regex(/\S/).min(1).max(200).optional(),
		shape: flowchartShapeEnum.optional(),
		laneId: z.string().regex(/\S/).min(1).nullable().optional().describe('传 null 解除泳道关联')
	}),
	z.strictObject({
		type: z.literal('deleteNode'),
		id: z.string().regex(/\S/).min(1).max(128).describe('待删除节点 ID（将自动级联清理相关连线）')
	}),
	z.strictObject({
		type: z.literal('addEdge'),
		id: z.string().regex(/\S/).min(1).max(128).optional().describe('临时连线 ID，同批可通过 edgeId 引用'),
		from: z.string().regex(/\S/).min(1).max(128).describe('起点节点 ID（支持同批 addNode 的临时 ID）'),
		to: z.string().regex(/\S/).min(1).max(128).describe('终点节点 ID（支持同批 addNode 的临时 ID）'),
		label: z.string().max(120).optional(),
		lineStyle: z.enum(['solid', 'dashed']).optional()
	}),
	z.strictObject({
		type: z.literal('updateEdge'),
		edgeId: z.string().regex(/\S/).min(1).max(128).describe('连线 ID'),
		from: z.string().regex(/\S/).min(1).max(128).describe('起点节点 ID'),
		to: z.string().regex(/\S/).min(1).max(128).optional().describe('终点节点 ID'),
		label: z.string().max(120).optional(),
		lineStyle: z.enum(['solid', 'dashed']).optional()
	}),
	z.strictObject({
		type: z.literal('deleteEdge'),
		edgeId: z.string().regex(/\S/).min(1).max(128).describe('连线 ID'),
		from: z.string().regex(/\S/).min(1).max(128).describe('起点节点 ID')
	}),
	z.strictObject({
		type: z.literal('addLane'),
		id: z.string().regex(/\S/).min(1).max(64),
		title: z.string().regex(/\S/).min(1).max(80)
	}),
	z.strictObject({
		type: z.literal('renameLane'),
		id: z.string().regex(/\S/).min(1).max(64),
		title: z.string().regex(/\S/).min(1).max(80)
	}),
	z.strictObject({
		type: z.literal('deleteLane'),
		id: z.string().regex(/\S/).min(1).max(64)
	}),
	z.strictObject({
		type: z.literal('addGroup'),
		id: z.string().regex(/\S/).min(1).max(64).optional(),
		title: z.string().regex(/\S/).max(100).optional(),
		nodeIds: z.array(z.string().regex(/\S/).min(1)).min(1)
	}),
	z.strictObject({
		type: z.literal('updateGroup'),
		id: z.string().regex(/\S/).min(1).max(64),
		title: z.string().regex(/\S/).max(100).optional(),
		nodeIds: z.array(z.string().regex(/\S/).min(1)).min(1).optional()
	}),
	z.strictObject({
		type: z.literal('deleteGroup'),
		id: z.string().regex(/\S/).min(1).max(64)
	}),
	z.strictObject({
		type: z.literal('relayout'),
		direction: flowchartDirectionEnum.optional()
	})
])

export const editFlowchartInputShape = {
	mindId: z.string().regex(/\S/).min(1).describe('流程图对应的导图 ID'),
	mapId: z.string().regex(/\S/).min(1).optional().describe('画布 ID（可选）'),
	operations: z.array(flowchartOperationSchema).min(1).max(1000).describe('流程图原子批量编辑操作列表'),
	autoRelayout: z.boolean().optional().describe('编辑完成后是否自动重排防重叠（新增/调整较多节点时推荐 true）')
}

export const getDiagramInputShape = {
	mindId: z.string().regex(/\S/).min(1).describe('导图或流程图 ID'),
	mapId: z.string().regex(/\S/).min(1).optional().describe('画布 ID（可选）'),
	maxDepth: z.number().int().min(1).max(32).optional().describe('思维导图最大返回深度（1-32，默认 6）')
}

export const listDiagramsInputShape = {
	keyword: z.string().max(100).optional().describe('按名称关键词模糊筛选'),
	folderId: z.string().regex(/\S/).min(1).optional().describe('按目标文件夹 ID 筛选（可选）'),
	kind: z.enum(['mindmap', 'flowchart']).optional().describe('按类型筛选：mindmap（思维导图）或 flowchart（流程图）'),
	page: z.number().int().safe().min(1).optional().describe('页码，默认 1'),
	pageSize: z.number().int().min(1).max(100).optional().describe('每页条数（1-100），默认 20')
}

export const shareDiagramInputShape = {
	mindId: z.string().regex(/\S/).min(1).describe('要生成分享/嵌入链接的导图 ID'),
	permission: z.union([z.literal(1), z.literal(3)]).optional().describe('访问权限：1=只读（默认），3=可编辑'),
	expiresAt: z.string().regex(/\S/).min(1).nullable().optional().describe('过期时间 ISO 字符串（与 expiresInDays 二选一，均不传则按服务端默认策略）'),
	expiresInDays: z.number().int().min(1).max(3650).optional().describe('有效天数（如 30 表示 30 天后过期）'),
	password: z.string().min(4).max(64).refine(value => Buffer.byteLength(value) <= 72).nullable().optional().describe('访问密码（可选，4-64 字符；null 表示取消密码）')
}

export const exportDiagramInputShape = {
	mindId: z.string().regex(/\S/).min(1).describe('导图或流程图 ID'),
	mapId: z.string().regex(/\S/).min(1).optional().describe('画布 ID（可选）'),
	format: z.enum(['markdown', 'mermaid', 'json', 'png']).describe('导出格式：markdown、mermaid、json 或 png')
}

const id = z.string().regex(/^(?!\.{1,2}$)\S{1,128}$/)
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const write = { requestId: requestId.optional() }
const edit = { ...write, expectedRevision: id.optional(), planId: id.optional(), dryRun: z.boolean().optional() }
const manage = {
	...write, name: z.string().trim().min(1).max(64).optional(),
	parentId: id.nullable().optional(), expectedMetadataRevision: id.optional()
}
export const toolInputs = {
	create_mindmap: z.strictObject({ ...createMindmapInputShape, ...write }),
	create_flowchart: z.strictObject({ ...createFlowchartInputShape, ...write }),
	edit_mindmap: z.strictObject({ ...editMindmapInputShape, ...edit }),
	edit_flowchart: z.strictObject({ ...editFlowchartInputShape, ...edit }),
	get_diagram: z.strictObject({
		...getDiagramInputShape, rootId: id.optional(), cursor: z.string().max(2048).optional(),
		fields: z.array(z.enum(['text', 'comment', 'annotation', 'tag', 'isTask', 'taskValue', 'taskProgress', 'taskStatus', 'taskDueAt', 'link', 'shape', 'laneId', 'customStyle'])).min(1).optional(),
		limit: z.number().int().min(1).max(200).optional(), nodeIds: z.array(id).min(1).max(200).optional(),
		hops: z.number().int().min(0).max(3).optional(), direction: z.enum(['in', 'out', 'both']).optional()
	}),
	list_diagrams: z.strictObject({ ...listDiagramsInputShape, scope: z.enum(['owned', 'shared', 'all']).optional(), matchAnyMap: z.boolean().optional() }),
	share_diagram: z.strictObject({ ...shareDiagramInputShape, ...write, action: z.enum(['ensure', 'update', 'rotate', 'revoke']).optional(), expectedShareRevision: id.optional() }),
	export_diagram: z.strictObject(exportDiagramInputShape),
	get_capabilities: z.strictObject({}),
	get_request_result: z.strictObject({ requestId }),
	list_maps: z.strictObject({ mindId: id }),
	list_folders: z.strictObject({ parentId: id.optional(), cursor: z.string().max(2048).optional(), limit: z.number().int().min(1).max(100).optional() }),
	manage_folder: z.strictObject({ ...manage, name: manage.name.unwrap().max(24).optional(), action: z.enum(['create', 'rename', 'move']), folderId: id.optional() }),
	manage_diagram: z.strictObject({ ...manage, action: z.enum(['rename', 'move', 'copy']), mindId: id }),
	get_share: z.strictObject({ mindId: id, includeUrl: z.boolean().optional() })
}
export type Tool = keyof typeof toolInputs

export function validateIntent(tool: Tool, input: Record<string, any>) {
	const fail = (field: string, message: string) => {
		throw new z.ZodError([{ code: 'custom', path: field.split('.'), message }])
	}
	const only = (...names: string[]) => {
		for (const key of Object.keys(input)) {
			if (!['requestId', 'action', ...names].includes(key)) fail(key, '当前动作不支持该参数')
		}
	}
	if (input.mindId === '.' || input.mindId === '..') fail('mindId', '无效 ID')
	if (tool === 'create_mindmap' && !!input.tree === !!input.markdown) fail('tree', 'tree 与 markdown 必须二选一')
	if (tool === 'create_flowchart') {
		if (!!input.nodes === !!input.mermaid || (input.mermaid && input.edges)) fail('nodes', 'nodes/edges 与 mermaid 必须二选一')
		const pool = input.swimlane
		if (pool?.orientation && pool.direction && pool.orientation !== pool.direction) fail('swimlane.direction', '泳道方向冲突')
		const used = new Set<string>()
		for (const [key, list] of [['nodes', input.nodes], ['swimlane.lanes', pool?.lanes], ['groups', input.groups]] as const) {
			list?.forEach((item: any, index: number) => {
				if (!item.id) return
				if (used.has(item.id)) fail(key + '.' + index + '.id', 'ID 重复')
				used.add(item.id)
			})
		}
		const nodes = new Set(input.nodes?.map((item: any) => item.id))
		input.nodes?.forEach((item: any, i: number) => {
			if (item.laneId && !pool?.lanes.some((lane: any) => lane.id === item.laneId)) fail('nodes.' + i + '.laneId', '泳道不存在')
		})
		input.edges?.forEach((item: any, i: number) => {
			for (const key of ['from', 'to']) if (!nodes.has(item[key])) fail('edges.' + i + '.' + key, '节点不存在')
		})
		if (input.nodes) input.groups?.forEach((item: any, i: number) => {
			if (item.nodeIds.some((key: string) => !nodes.has(key)) || new Set(item.nodeIds).size !== item.nodeIds.length) fail('groups.' + i + '.nodeIds', '分区成员无效')
		})
	}
	input.operations?.forEach((op: any, i: number) => {
		const fields: Record<string, string[]> = { updateNode: ['text', 'shape', 'laneId'], updateEdge: ['to', 'label', 'lineStyle'], updateGroup: ['title', 'nodeIds'] }
		if (fields[op.type]?.every(key => op[key] === undefined) ||
			(op.properties && !Object.keys(op.properties).length) || (op.properties?.customStyle && !Object.keys(op.properties.customStyle).length)) fail('operations.' + i, '更新内容不能为空')
	})
	if (input.planId && (input.dryRun || !input.expectedRevision)) fail('planId', '提交计划须携带基准版本')
	if (tool === 'share_diagram') {
		const action = input.action ?? 'ensure'
		if (input.expiresAt !== undefined && input.expiresInDays !== undefined) fail('expiresAt', 'expiresAt 和 expiresInDays 只能指定其一')
		if (input.expiresAt != null && !Number.isFinite(Date.parse(input.expiresAt))) fail('expiresAt', '日期无效')
		if (action === 'ensure' && input.expectedShareRevision) fail('expectedShareRevision', 'ensure 不接受版本')
		if (action !== 'ensure' && !input.expectedShareRevision) fail('expectedShareRevision', '需要分享版本')
		if (['rotate', 'revoke'].includes(action)) only('mindId', 'expectedShareRevision')
		if (action === 'update' && !['permission', 'password', 'expiresAt', 'expiresInDays'].some(k => k in input)) fail('action', '更新内容不能为空')
	}
	if (tool === 'manage_folder' || tool === 'manage_diagram') {
		const target = tool === 'manage_folder' ? 'folderId' : 'mindId'
		const { action } = input
		if (action === 'create') only('name', 'parentId')
		else if (action === 'copy') only(target, 'name', 'parentId')
		else {
			only(target, 'expectedMetadataRevision', action === 'move' ? 'parentId' : 'name')
			if (!input.expectedMetadataRevision) fail('expectedMetadataRevision', '需要元数据版本')
			if (action === 'move' && input.parentId === undefined) fail('parentId', '移动到根须显式传 null')
		}
		if (action !== 'create' && !input[target]) fail(target, '缺少目标')
		if (['create', 'rename'].includes(action) && !input.name) fail('name', '缺少名称')
	}
}
