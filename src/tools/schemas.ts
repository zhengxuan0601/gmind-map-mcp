import { z } from 'zod'
import { FLOWCHART_DIRECTIONS, FLOWCHART_SHAPE_NAMES } from '../catalog/defaultCatalog.js'

export const AI_MIND_NODE_SHAPES = ['default', 'circleRect', 'ellipse', 'ellipticRect', 'rect', 'diamond', 'underline', 'circle'] as const

const FLOWCHART_PORTS = ['top', 'right', 'bottom', 'left'] as const
const LAYER_ACTIONS = ['top', 'bottom', 'up', 'down'] as const
const HEX_COLOR_RE = /^#([a-fA-F0-9]{6}|[a-fA-F0-9]{8})$/
const hexColor = z.string().regex(HEX_COLOR_RE, '颜色须为 6 位或 8 位十六进制，如 #3366ff 或 #3366ff80')
const nonEmptyShort = z.string().regex(/\S/).min(1).max(128)
const coordSchema = z.number().finite().min(-50000).max(50000)
const posSchema = z.strictObject({ x: coordSchema, y: coordSchema })
const controllerSchema = z.strictObject({
	x: z.number().finite().min(-5000).max(5000),
	y: z.number().finite().min(-5000).max(5000)
})
const boundsSchema = z.strictObject({
	x: coordSchema,
	y: coordSchema,
	width: z.number().finite().min(8).max(10000),
	height: z.number().finite().min(8).max(10000)
})
const flowchartPortEnum = z.enum(FLOWCHART_PORTS)
const layerActionEnum = z.enum(LAYER_ACTIONS)

const mindNodeStyleSchema = z.strictObject({
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	fontWeight: z.enum(['normal', 'bold']).nullable().optional(),
	fontStyle: z.enum(['normal', 'italic']).nullable().optional(),
	fontFamily: nonEmptyShort.nullable().optional(),
	textDecoration: z.enum(['none', 'line-through', 'underline']).nullable().optional(),
	textDirection: z.enum(['hor', 'ver']).nullable().optional(),
	align: z.enum(['flex-start', 'center', 'flex-end']).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	backgroundColor: hexColor.nullable().optional(),
	fillPattern: nonEmptyShort.nullable().optional(),
	width: z.number().int().min(10).max(1200).nullable().optional(),
	strokeColor: hexColor.nullable().optional(),
	strokeStyle: z.enum(['solid', 'dashed']).nullable().optional(),
	strokeWidth: z.number().int().min(0).max(5).nullable().optional(),
	lineColor: hexColor.nullable().optional(),
	dot: z.enum(['solid', 'dashed']).nullable().optional(),
	lineWidth: z.union([z.number().int().min(1).max(8), z.string().regex(/^a-(5|10|15|20|25)$/)]).nullable().optional(),
	branch: nonEmptyShort.nullable().optional(),
	lineEndJoin: nonEmptyShort.nullable().optional(),
	horizontalOutter: z.number().int().min(15).max(300).nullable().optional(),
	shape: nonEmptyShort.nullable().optional()
})

const globalNodeStyleSchema = z.strictObject({
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	fontWeight: z.enum(['normal', 'bold']).nullable().optional(),
	fontStyle: z.enum(['normal', 'italic']).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	backgroundColor: hexColor.nullable().optional()
})

const gloabConfigSchema = z.strictObject({
	backgroundColor: hexColor.nullable().optional(),
	backgroundTexture: nonEmptyShort.optional(),
	compact: z.boolean().optional(),
	aligning: z.boolean().optional(),
	alignGuide: z.boolean().optional(),
	showComments: z.boolean().optional(),
	centerTopicHidden: z.boolean().optional(),
	watermark: z.strictObject({
		show: z.boolean().optional(),
		text: z.string().max(20).optional()
	}).optional(),
	lengendShow: z.boolean().optional()
})

const status = z.enum(['pending', 'active', 'blocked', 'review', 'completed', 'cancelled'])
const priority = z.number().int().min(1).max(9)
const timestamp = z.number().int().positive().max(8640000000000000).nullable().optional()
const taskFields = {
	taskStatus: status.optional(), taskPriority: priority.optional(), taskProgress: z.number().int().min(0).max(100).optional(),
	taskStartAt: timestamp, taskDueAt: timestamp
}
const markerRefSchema = z.strictObject({ type: nonEmptyShort, icon: nonEmptyShort })
const marksPatchSchema = z.strictObject({
	add: z.array(markerRefSchema).max(4).optional(),
	removeTypes: z.array(nonEmptyShort).max(7).optional(),
	removeIcons: z.array(nonEmptyShort).max(16).optional()
})

const c1NodeFields = {
	marksPatch: marksPatchSchema.optional(),
	childSerial: nonEmptyShort.nullable().optional(),
	childSerialLevel: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullable().optional(),
	childrenLayout: z.strictObject({ skeleton: nonEmptyShort }).nullable().optional(),
	latex: z.string().regex(/\S/).min(1).max(1000).nullable().optional(),
	tagLayout: z.enum(['horizontal', 'vertical']).nullable().optional(),
	showTaskDetails: z.boolean().nullable().optional(),
	taskNote: z.string().regex(/\S/).min(1).max(1000).optional()
}

const textRunStyleSchema = z.strictObject({
	fontWeight: z.enum(['bold', 'normal']).optional(),
	fontStyle: z.enum(['italic', 'normal']).optional(),
	underline: z.boolean().optional(),
	strikethrough: z.boolean().optional(),
	color: hexColor.optional(),
	textBackgroundColor: hexColor.optional(),
	fontSize: z.number().int().min(8).max(64).optional(),
	fontFamily: nonEmptyShort.optional()
})

const textRunSchema = z.strictObject({
	text: z.string().min(1).max(200),
	style: textRunStyleSchema.optional()
})

const imagePositionEnum = z.enum(['top', 'right', 'bottom', 'left'])
const nodeImageSchema = z.discriminatedUnion('source', [
	z.strictObject({
		source: z.literal('sticker'),
		assetKey: nonEmptyShort,
		position: imagePositionEnum.optional(),
		width: z.number().int().min(16).max(1600).optional(),
		height: z.number().int().min(16).max(1600).optional()
	}),
	z.strictObject({
		source: z.literal('illustration'),
		assetKey: nonEmptyShort,
		position: imagePositionEnum.optional(),
		width: z.number().int().min(16).max(1600).optional(),
		height: z.number().int().min(16).max(1600).optional()
	}),
	z.strictObject({
		source: z.literal('upload'),
		assetId: nonEmptyShort,
		position: imagePositionEnum.optional(),
		width: z.number().int().min(16).max(1600).optional(),
		height: z.number().int().min(16).max(1600).optional()
	})
])

const c2NodeFields = {
	textRuns: z.array(textRunSchema).min(1).max(64).nullable().optional(),
	commentMarkdown: z.string().regex(/\S/).min(1).max(4000).nullable().optional(),
	image: nodeImageSchema.nullable().optional()
}

const annotationStyleSchema = z.strictObject({
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	backgroundColor: hexColor.nullable().optional()
})

const summaryStyleSchema = z.strictObject({
	lineShape: nonEmptyShort.nullable().optional(),
	lineColor: hexColor.nullable().optional(),
	topicShape: nonEmptyShort.nullable().optional(),
	width: z.number().int().min(10).max(1200).nullable().optional(),
	topicFill: hexColor.nullable().optional(),
	topicStrokeColor: hexColor.nullable().optional(),
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	textDecoration: nonEmptyShort.nullable().optional(),
	fontWeight: z.enum(['normal', 'bold']).nullable().optional(),
	fontStyle: z.enum(['normal', 'italic']).nullable().optional(),
	align: z.enum(['flex-start', 'center', 'flex-end']).nullable().optional(),
	isRough: z.boolean().nullable().optional()
})

const outBorderStyleSchema = z.strictObject({
	backgroundColor: hexColor.nullable().optional(),
	lineStyle: nonEmptyShort.nullable().optional(),
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	isRough: z.boolean().nullable().optional()
})

const relationStyleSchema = z.strictObject({
	lineShape: nonEmptyShort.nullable().optional(),
	lineWidth: z.number().int().min(1).max(8).nullable().optional(),
	startPointShape: nonEmptyShort.nullable().optional(),
	endPointShape: nonEmptyShort.nullable().optional(),
	lineColor: hexColor.nullable().optional(),
	lineStyle: nonEmptyShort.nullable().optional(),
	isRough: z.boolean().nullable().optional(),
	isAnimated: z.boolean().nullable().optional(),
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	textColor: hexColor.nullable().optional()
})

const canvasAreaStyleSchema = z.strictObject({
	stroke: hexColor.nullable().optional(),
	strokeWidth: z.number().int().min(1).max(8).nullable().optional(),
	strokeStyle: nonEmptyShort.nullable().optional(),
	fill: hexColor.nullable().optional(),
	radius: z.number().int().min(0).max(32).nullable().optional(),
	isAnimated: z.boolean().nullable().optional()
})

const flowchartNodeStyleSchema = z.strictObject({
	backgroundColor: hexColor.nullable().optional(),
	fillPattern: nonEmptyShort.nullable().optional(),
	shape: nonEmptyShort.nullable().optional(),
	width: z.number().finite().min(1).max(4000).nullable().optional(),
	flowchartHeight: z.number().finite().min(1).max(4000).nullable().optional(),
	flowchartRotation: z.number().finite().min(-360).max(360).nullable().optional(),
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	fontWeight: z.enum(['normal', 'bold']).nullable().optional(),
	fontStyle: z.enum(['normal', 'italic']).nullable().optional(),
	textDecoration: z.enum(['none', 'line-through', 'underline']).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	textDirection: z.enum(['hor', 'ver']).nullable().optional(),
	align: z.enum(['flex-start', 'center', 'flex-end']).nullable().optional(),
	strokeColor: hexColor.nullable().optional(),
	strokeStyle: z.enum(['solid', 'dashed']).nullable().optional(),
	strokeWidth: z.number().int().min(0).max(5).nullable().optional()
})

const compartmentRowStyleSchema = z.strictObject({
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	fontWeight: z.enum(['normal', 'bold']).nullable().optional(),
	fontStyle: z.enum(['normal', 'italic']).nullable().optional(),
	textDecoration: z.enum(['none', 'line-through', 'underline']).nullable().optional(),
	textDirection: z.enum(['hor', 'ver']).nullable().optional(),
	align: z.enum(['flex-start', 'center', 'flex-end']).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	backgroundColor: hexColor.nullable().optional(),
	fillPattern: nonEmptyShort.nullable().optional(),
	strokeColor: hexColor.nullable().optional(),
	strokeStyle: z.enum(['solid', 'dashed']).nullable().optional(),
	strokeWidth: z.number().int().min(0).max(5).nullable().optional()
})

const compartmentSectionInputSchema = z.strictObject({
	id: nonEmptyShort.optional(),
	type: z.enum(['group', 'row']),
	text: z.string().max(200),
	title: z.string().max(200).optional(),
	textRuns: z.array(textRunSchema).min(1).max(64).optional(),
	height: z.number().finite().min(16).max(1000).optional(),
	customStyle: compartmentRowStyleSchema.optional()
})

const compartmentSectionOpSchema = z.discriminatedUnion('op', [
	z.strictObject({
		op: z.literal('addSection'),
		id: nonEmptyShort.optional(),
		type: z.enum(['group', 'row']),
		text: z.string().max(200),
		title: z.string().max(200).optional(),
		textRuns: z.array(textRunSchema).min(1).max(64).optional(),
		height: z.number().finite().min(16).max(1000).optional(),
		customStyle: compartmentRowStyleSchema.optional(),
		index: z.number().int().min(0).optional()
	}),
	z.strictObject({
		op: z.literal('updateSection'),
		sectionId: nonEmptyShort,
		text: z.string().max(200).optional(),
		title: z.string().max(200).nullable().optional(),
		textRuns: z.array(textRunSchema).min(1).max(64).nullable().optional(),
		height: z.number().finite().min(16).max(1000).nullable().optional(),
		customStyle: compartmentRowStyleSchema.nullable().optional(),
		resetStyle: z.boolean().optional()
	}),
	z.strictObject({
		op: z.literal('moveSection'),
		sectionId: nonEmptyShort,
		index: z.number().int().min(0)
	}),
	z.strictObject({
		op: z.literal('deleteSection'),
		sectionId: nonEmptyShort
	})
])

const poolStyleSchema = z.strictObject({
	headerFill: hexColor.nullable().optional(),
	fill: hexColor.nullable().optional(),
	striped: z.boolean().nullable().optional(),
	stroke: hexColor.nullable().optional(),
	strokeWidth: z.number().int().min(0).max(8).nullable().optional(),
	lineStyle: nonEmptyShort.nullable().optional(),
	radius: z.number().int().min(0).max(32).nullable().optional(),
	divider: hexColor.nullable().optional(),
	dividerWidth: z.number().int().min(0).max(8).nullable().optional(),
	dividerStyle: nonEmptyShort.nullable().optional(),
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	text: hexColor.nullable().optional(),
	bold: z.boolean().nullable().optional(),
	italic: z.boolean().nullable().optional(),
	strikethrough: z.boolean().nullable().optional(),
	align: z.enum(['flex-start', 'center', 'flex-end']).nullable().optional(),
	textDirection: z.enum(['hor', 'ver']).nullable().optional()
})

const laneStyleSchema = z.strictObject({
	fontFamily: nonEmptyShort.nullable().optional(),
	fontSize: z.number().int().min(8).max(64).nullable().optional(),
	textColor: hexColor.nullable().optional(),
	fill: hexColor.nullable().optional(),
	headerFill: hexColor.nullable().optional(),
	bold: z.boolean().nullable().optional(),
	italic: z.boolean().nullable().optional(),
	strikethrough: z.boolean().nullable().optional(),
	align: z.enum(['flex-start', 'center', 'flex-end']).nullable().optional(),
	textDirection: z.enum(['hor', 'ver']).nullable().optional()
})

const addCanvasAreaOpSchema = z.strictObject({
	type: z.literal('addCanvasArea'),
	id: nonEmptyShort.optional(),
	title: z.string().max(100).optional(),
	bounds: boundsSchema.optional(),
	nodeIds: z.array(nonEmptyShort).min(1).max(200).optional(),
	style: canvasAreaStyleSchema.optional(),
	zIndex: z.number().int().min(-1000).max(1000).optional()
})

const updateCanvasAreaOpSchema = z.strictObject({
	type: z.literal('updateCanvasArea'),
	id: nonEmptyShort,
	title: z.string().max(100).nullable().optional(),
	bounds: boundsSchema.optional(),
	nodeIds: z.array(nonEmptyShort).min(1).max(200).nullable().optional(),
	style: canvasAreaStyleSchema.optional(),
	resetStyle: z.boolean().optional(),
	layerAction: layerActionEnum.optional()
})

const deleteCanvasAreaOpSchema = z.strictObject({
	type: z.literal('deleteCanvasArea'),
	id: nonEmptyShort
})

const flowchartNodeAnnotationSchema = z.strictObject({
	text: z.string().regex(/\S/).min(1).max(200),
	customStyle: annotationStyleSchema.optional()
})

const flowchartNodeTopicLinkSchema = z.strictObject({
	mapId: z.string().regex(/\S/).min(1),
	topicId: z.string().regex(/\S/).min(1)
})

const flowchartNodeRichFields = {
	pos: posSchema.optional(),
	width: z.number().finite().min(1).max(4000).optional(),
	height: z.number().finite().min(1).max(4000).nullable().optional(),
	rotation: z.number().finite().min(-360).max(360).nullable().optional(),
	zIndex: z.number().int().min(-10000).max(10000).optional(),
	layerAction: layerActionEnum.optional(),
	customStyle: flowchartNodeStyleSchema.nullable().optional(),
	resetStyle: z.boolean().optional(),
	annotation: flowchartNodeAnnotationSchema.nullable().optional(),
	comment: z.string().regex(/\S/).min(1).max(2000).nullable().optional(),
	tag: z.string().regex(/\S/).min(1).max(104).nullable().optional(),
	link: z.string().url().nullable().optional(),
	marks: z.array(markerRefSchema).max(4).nullable().optional(),
	marksPatch: marksPatchSchema.optional(),
	isTask: z.boolean().optional(),
	taskValue: z.boolean().nullable().optional(),
	...taskFields,
	tagLayout: z.enum(['horizontal', 'vertical']).nullable().optional(),
	showTaskDetails: z.boolean().nullable().optional(),
	taskNote: z.string().regex(/\S/).min(1).max(1000).optional(),
	latex: z.string().regex(/\S/).min(1).max(1000).nullable().optional(),
	...c2NodeFields,
	topiclink: flowchartNodeTopicLinkSchema.nullable().optional()
}

const mindNodePropertiesSchema = z.strictObject({
	expand: z.boolean().optional(),
	annotation: z.strictObject({ text: z.string().regex(/\S/).min(1).max(200) }).nullable().optional(),
	comment: z.string().regex(/\S/).min(1).max(2000).nullable().optional(),
	tag: z.string().regex(/\S/).min(1).max(104).nullable().optional().describe('多个标签使用英文分号 `;` 分隔，最多 5 个'),
	link: z.string().url().nullable().optional().describe('仅支持 http/https 链接'),
	marks: z.array(markerRefSchema).max(4).nullable().optional(),
	customStyle: mindNodeStyleSchema.nullable().optional(),
	isTask: z.boolean().optional(),
	taskValue: z.boolean().nullable().optional(),
	...taskFields,
	...c1NodeFields,
	...c2NodeFields,
	topiclink: z.strictObject({ mapId: z.string().regex(/\S/).min(1), topicId: z.string().regex(/\S/).min(1) }).nullable().optional()
})

export interface MindMapTreeNodeInput {
	text: string
	children?: MindMapTreeNodeInput[]
	isTask?: boolean
	taskValue?: boolean
	taskProgress?: number
	taskStatus?: z.infer<typeof status>
	taskPriority?: number
	taskStartAt?: number | null
	taskDueAt?: number | null
	tag?: string
	tagLayout?: 'horizontal' | 'vertical' | null
	comment?: string
	annotation?: { text: string }
	link?: string
	marks?: Array<{ type: string; icon: string }> | null
	marksPatch?: z.infer<typeof marksPatchSchema>
	customStyle?: z.infer<typeof mindNodeStyleSchema>
	childSerial?: string | null
	childSerialLevel?: 1 | 2 | 3 | null
	childrenLayout?: { skeleton: string } | null
	latex?: string | null
	showTaskDetails?: boolean | null
	taskNote?: string
	textRuns?: Array<z.infer<typeof textRunSchema>> | null
	commentMarkdown?: string | null
	image?: z.infer<typeof nodeImageSchema> | null
}

export const mindMapTreeNodeSchema: z.ZodType<MindMapTreeNodeInput> = z.lazy(() =>
	z.strictObject({
		text: z.string().regex(/\S/).min(1).max(200).describe('节点标题（1-200 字符，建议 4-16 字精炼短语）'),
		children: z.array(mindMapTreeNodeSchema).optional().describe('子节点列表'),
		...taskFields,
		isTask: z.boolean().optional().describe('是否作为待办任务节点'),
		taskValue: z.boolean().optional().describe('任务完成状态（true 表示已完成）'),
		tag: z.string().max(104).optional().describe('节点标签，多个用 `;` 分隔'),
		comment: z.string().max(2000).optional().describe('节点详细备注说明'),
		annotation: z.strictObject({ text: z.string().regex(/\S/).min(1).max(200) }).optional().describe('节点批注'),
		link: z.string().optional().describe('节点超链接，仅支持 http/https'),
		marks: z.array(markerRefSchema).max(4).nullable().optional(),
		customStyle: mindNodeStyleSchema.optional(),
		...c1NodeFields,
		...c2NodeFields
	}).strict()
)

export const createMindmapInputShape = {
	name: z.string().trim().min(1).max(64).optional().describe('导图名称，不传时默认取根节点标题'),
	folderId: z.string().regex(/\S/).min(1).optional().describe('目标文件夹 ID（可选）'),
	tree: mindMapTreeNodeSchema.optional().describe('结构化树形 JSON（与 markdown 二选一，不能同时传入）'),
	markdown: z.string().regex(/\S/).min(1).refine(value => Boolean(value.trim()), 'Markdown 不能为空').optional().describe('Markdown 标题/列表/任务文本（与 tree 二选一，不能同时传入）'),
	structure: z.string().regex(/\S/).min(1).optional().describe('画布结构，如 mindMap-defaultSkeleton、treeTable-top、matrix-row；全量枚举见 gimimind://catalog/structures'),
	theme: z.string().regex(/\S/).min(1).optional().describe('主题标识，如 forest-0、nordic-0；全量枚举见 gimimind://catalog/themes'),
	createPublicShare: z.boolean().optional().describe('是否在创建后立即生成公开分享链接与 Embed 嵌入代码（需要 share:write 权限）')
}

const flowchartShapeEnum = z.enum(FLOWCHART_SHAPE_NAMES as [string, ...string[]])
const flowchartNodeShapeEnum = z.enum(['text', 'title', ...FLOWCHART_SHAPE_NAMES] as [string, ...string[]])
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
	theme: z.string().regex(/\S/).min(1).optional().describe('主题标识，默认 code-0（代码的第一款配色）；未指定主题时可省略'),
	createPublicShare: z.boolean().optional().describe('是否在创建后立即生成公开分享链接与 Embed 嵌入代码（需要 share:write 权限）')
}

export const mindmapOperationSchema = z.discriminatedUnion('type', [
	z.strictObject({
		type: z.literal('add'),
		id: nonEmptyShort.describe('新增节点临时 ID（如 tmp_1），后续同批操作可引用'),
		parentId: nonEmptyShort.describe('父节点 ID（已有节点 ID 或同批前面 add 的临时 ID）'),
		text: z.string().regex(/\S/).min(1).max(200).describe('新节点标题'),
		index: z.number().int().min(0).describe('插入位置下标（从 0 开始）'),
		properties: mindNodePropertiesSchema.optional()
	}),
	z.strictObject({
		type: z.literal('rename'),
		id: nonEmptyShort,
		text: z.string().regex(/\S/).min(1).max(200)
	}),
	z.strictObject({
		type: z.literal('move'),
		id: nonEmptyShort,
		parentId: nonEmptyShort,
		index: z.number().int().min(0),
		rangePolicy: z.enum(['reject', 'adjust']).optional()
	}),
	z.strictObject({
		type: z.literal('delete'),
		id: nonEmptyShort,
		mode: z.enum(['subtree', 'onlySelf']).optional(),
		rangePolicy: z.enum(['reject', 'adjust']).optional()
	}),
	z.strictObject({
		type: z.literal('duplicate'),
		id: nonEmptyShort,
		targetParentId: nonEmptyShort.optional(),
		index: z.number().int().min(0).optional(),
		newRootId: nonEmptyShort,
		deep: z.boolean().optional()
	}),
	z.strictObject({
		type: z.literal('resetStyle'),
		id: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('copyStyle'),
		sourceId: nonEmptyShort,
		targetIds: z.array(nonEmptyShort).min(1).max(50)
	}),
	z.strictObject({
		type: z.literal('update'),
		id: nonEmptyShort,
		properties: mindNodePropertiesSchema
	}),
	z.strictObject({
		type: z.literal('theme'),
		id: nonEmptyShort.describe('操作标识（如 theme_1）'),
		theme: z.string().regex(/\S/).min(1)
	}),
	z.strictObject({
		type: z.literal('structure'),
		id: nonEmptyShort.describe('操作标识（如 structure_1）'),
		skeleton: z.string().regex(/\S/).min(1)
	}),
	z.strictObject({
		type: z.literal('canvasConfig'),
		id: nonEmptyShort,
		direction: z.string().regex(/\S/).min(1).max(32).optional(),
		gloabConfig: gloabConfigSchema.optional(),
		globalNodeStyle: globalNodeStyleSchema.optional()
	}),
	z.strictObject({
		type: z.literal('summary'),
		id: nonEmptyShort.describe('起始节点 ID'),
		endTopicId: nonEmptyShort.describe('结束节点 ID'),
		text: z.string().regex(/\S/).min(1).max(200).nullable().describe('概要文案，null 表示删除')
	}),
	z.strictObject({
		type: z.literal('outBorder'),
		id: nonEmptyShort.describe('起始节点 ID'),
		endTopicId: nonEmptyShort.describe('结束节点 ID'),
		text: z.string().regex(/\S/).min(1).max(200).nullable().describe('外框文案，null 表示删除')
	}),
	z.strictObject({
		type: z.literal('relate'),
		id: nonEmptyShort.describe('源节点 ID'),
		targetId: nonEmptyShort.describe('目标节点 ID'),
		text: z.string().regex(/\S/).min(1).max(200).nullable().describe('关联线文案，null 表示删除')
	}),
	z.strictObject({
		type: z.literal('updateAnnotation'),
		id: nonEmptyShort,
		text: z.string().regex(/\S/).min(1).max(200).nullable().optional(),
		style: annotationStyleSchema.optional(),
		resetStyle: z.boolean().optional()
	}),
	z.strictObject({
		type: z.literal('upsertSummary'),
		summaryId: nonEmptyShort.optional(),
		startTopicId: nonEmptyShort.optional(),
		endTopicId: nonEmptyShort.optional(),
		text: z.string().regex(/\S/).min(1).max(200).optional(),
		style: summaryStyleSchema.optional(),
		resetStyle: z.boolean().optional()
	}),
	z.strictObject({
		type: z.literal('deleteSummary'),
		summaryId: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('upsertOutBorder'),
		outBorderId: nonEmptyShort.optional(),
		startTopicId: nonEmptyShort.optional(),
		endTopicId: nonEmptyShort.optional(),
		text: z.string().max(200).nullable().optional(),
		style: outBorderStyleSchema.optional(),
		resetStyle: z.boolean().optional()
	}),
	z.strictObject({
		type: z.literal('deleteOutBorder'),
		outBorderId: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('upsertRelation'),
		relationId: nonEmptyShort.optional(),
		sourceId: nonEmptyShort.optional(),
		targetId: nonEmptyShort.optional(),
		text: z.string().max(200).nullable().optional(),
		style: relationStyleSchema.optional(),
		resetStyle: z.boolean().optional()
	}),
	z.strictObject({
		type: z.literal('reverseRelation'),
		relationId: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('deleteRelation'),
		relationId: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('addFreeTopic'),
		id: nonEmptyShort,
		text: z.string().regex(/\S/).min(1).max(200),
		pos: posSchema,
		skeleton: nonEmptyShort.optional(),
		direction: z.string().regex(/\S/).min(1).max(32).optional(),
		properties: mindNodePropertiesSchema.optional()
	}),
	z.strictObject({
		type: z.literal('updateFreeTopic'),
		id: nonEmptyShort,
		pos: posSchema.optional(),
		skeleton: nonEmptyShort.nullable().optional(),
		direction: z.string().regex(/\S/).min(1).max(32).nullable().optional()
	}),
	z.strictObject({
		type: z.literal('detachToFreeTopic'),
		id: nonEmptyShort,
		pos: posSchema,
		rangePolicy: z.enum(['reject', 'adjust']).optional()
	}),
	z.strictObject({
		type: z.literal('attachFreeTopic'),
		id: nonEmptyShort,
		parentId: nonEmptyShort,
		index: z.number().int().min(0)
	}),
	addCanvasAreaOpSchema,
	updateCanvasAreaOpSchema,
	deleteCanvasAreaOpSchema,
	z.strictObject({
		type: z.literal('matrixHeader'),
		id: nonEmptyShort,
		action: z.enum(['insertBefore', 'insertAfter', 'rename', 'movePrev', 'moveNext', 'delete']),
		headerIndex: z.number().int().min(0).optional(),
		headerId: nonEmptyShort.optional(),
		title: z.string().max(100).optional()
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
		id: nonEmptyShort,
		text: z.string().regex(/\S/).min(1).max(200),
		shape: flowchartNodeShapeEnum.optional(),
		laneId: z.string().regex(/\S/).min(1).optional(),
		...flowchartNodeRichFields
	}),
	z.strictObject({
		type: z.literal('updateNode'),
		id: nonEmptyShort,
		text: z.string().regex(/\S/).min(1).max(200).optional(),
		shape: flowchartNodeShapeEnum.optional(),
		laneId: z.string().regex(/\S/).min(1).nullable().optional(),
		...flowchartNodeRichFields
	}),
	z.strictObject({
		type: z.literal('deleteNode'),
		id: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('duplicateNode'),
		id: nonEmptyShort.optional(),
		newId: nonEmptyShort.optional(),
		ids: z.array(nonEmptyShort).min(1).max(50).optional(),
		newIds: z.array(nonEmptyShort).min(1).max(50).optional(),
		pos: posSchema.optional(),
		offset: posSchema.optional(),
		laneId: z.string().regex(/\S/).min(1).nullable().optional()
	}),
	z.strictObject({
		type: z.literal('copyNodeStyle'),
		sourceId: nonEmptyShort,
		targetIds: z.array(nonEmptyShort).min(1).max(50)
	}),
	z.strictObject({
		type: z.literal('addEdge'),
		id: nonEmptyShort.optional(),
		from: nonEmptyShort,
		to: nonEmptyShort,
		label: z.string().max(120).optional(),
		lineStyle: nonEmptyShort.optional(),
		style: relationStyleSchema.optional(),
		sourcePort: flowchartPortEnum.optional(),
		targetPort: flowchartPortEnum.optional(),
		sourceController: controllerSchema.optional(),
		targetController: controllerSchema.optional()
	}),
	z.strictObject({
		type: z.literal('updateEdge'),
		edgeId: nonEmptyShort,
		from: nonEmptyShort,
		to: nonEmptyShort.optional(),
		label: z.string().max(120).optional(),
		lineStyle: nonEmptyShort.optional(),
		style: relationStyleSchema.optional(),
		resetStyle: z.boolean().optional(),
		sourcePort: flowchartPortEnum.optional(),
		targetPort: flowchartPortEnum.optional(),
		sourceController: controllerSchema.optional(),
		targetController: controllerSchema.optional()
	}),
	z.strictObject({
		type: z.literal('deleteEdge'),
		edgeId: nonEmptyShort,
		from: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('reverseEdge'),
		edgeId: nonEmptyShort,
		from: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('resetEdgeRoute'),
		edgeId: nonEmptyShort,
		from: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('deleteStepAndReconnect'),
		id: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('addCompartmentNode'),
		id: nonEmptyShort,
		text: z.string().regex(/\S/).min(1).max(200),
		preset: z.enum(['default', 'sysmlBlock']).optional(),
		stereotype: z.string().max(200).optional(),
		pos: posSchema.optional(),
		laneId: z.string().regex(/\S/).min(1).optional(),
		width: z.number().finite().min(100).max(4000).optional(),
		sections: z.array(compartmentSectionInputSchema).max(100).optional()
	}),
	z.strictObject({
		type: z.literal('updateCompartment'),
		nodeId: nonEmptyShort,
		stereotype: z.string().max(200).nullable().optional(),
		sectionOps: z.array(compartmentSectionOpSchema).min(1).max(100).optional()
	}),
	z.strictObject({
		type: z.literal('addPool'),
		id: nonEmptyShort,
		title: z.string().regex(/\S/).min(1).max(100),
		orientation: z.enum(['vertical', 'horizontal']),
		kind: z.enum(['swimlane', 'compartmentPool']).optional(),
		pos: posSchema.optional(),
		length: z.number().finite().min(192).max(10000).optional(),
		header: z.number().finite().min(0).max(400).optional(),
		lanes: z.array(z.strictObject({
			id: nonEmptyShort,
			title: z.string().max(80),
			size: z.number().finite().min(26).max(1200).optional()
		})).min(1).max(10),
		style: poolStyleSchema.optional()
	}),
	z.strictObject({
		type: z.literal('updatePool'),
		poolId: nonEmptyShort,
		title: z.string().regex(/\S/).min(1).max(100).optional(),
		vertical: z.boolean().optional(),
		pos: posSchema.optional(),
		length: z.number().finite().min(192).max(10000).optional(),
		header: z.number().finite().min(0).max(400).optional(),
		style: poolStyleSchema.optional(),
		resetStyle: z.boolean().optional()
	}),
	z.strictObject({
		type: z.literal('deletePool'),
		poolId: nonEmptyShort
	}),
	z.strictObject({
		type: z.literal('addLane'),
		id: z.string().regex(/\S/).min(1).max(64),
		title: z.string().regex(/\S/).min(1).max(80),
		poolId: nonEmptyShort.optional(),
		index: z.number().int().min(0).max(9).optional(),
		size: z.number().finite().min(80).max(1200).optional()
	}),
	z.strictObject({
		type: z.literal('renameLane'),
		id: z.string().regex(/\S/).min(1).max(64),
		title: z.string().regex(/\S/).min(1).max(80)
	}),
	z.strictObject({
		type: z.literal('updateLane'),
		laneId: nonEmptyShort,
		title: z.string().regex(/\S/).min(1).max(80).optional(),
		size: z.number().finite().min(80).max(1200).optional(),
		collapsed: z.boolean().optional(),
		style: laneStyleSchema.optional(),
		resetStyle: z.boolean().optional()
	}),
	z.strictObject({
		type: z.literal('deleteLane'),
		id: z.string().regex(/\S/).min(1).max(64)
	}),
	z.strictObject({
		type: z.literal('reorderLanes'),
		poolId: nonEmptyShort,
		laneIds: z.array(nonEmptyShort).min(1).max(10)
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
	addCanvasAreaOpSchema,
	updateCanvasAreaOpSchema,
	deleteCanvasAreaOpSchema,
	z.strictObject({
		type: z.literal('relayout'),
		direction: flowchartDirectionEnum.optional()
	}),
	z.strictObject({
		type: z.literal('canvasConfig'),
		id: nonEmptyShort,
		direction: z.string().regex(/\S/).min(1).max(32).optional(),
		gloabConfig: gloabConfigSchema.optional(),
		globalNodeStyle: globalNodeStyleSchema.optional()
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
const timeZone = z.string().max(64).refine(zone => {
	try { new Intl.DateTimeFormat('en', { timeZone: zone }); return !/^[+-]/.test(zone) } catch { return false }
}).optional()
const date = z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(v => !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)).optional()
const page = { cursor: z.string().max(2048).optional(), limit: z.number().int().min(1).max(100).optional() }
const search = {
	...page, timeZone, q: z.string().trim().min(1).max(160).optional(),
	fields: z.array(z.enum(['text', 'tag', 'comment'])).min(1).max(3).optional(),
	scope: z.enum(['owned', 'shared', 'all']).optional(), folderId: id.optional(),
	mindIds: z.array(id).min(1).max(100).optional(), mapIds: z.array(id).min(1).max(100).optional(),
	kind: z.enum(['flowchart', 'mindmap']).optional(), tags: z.array(z.string().trim().min(1).max(128)).min(1).max(10).optional(),
	live: z.boolean().optional(), task: z.strictObject({
		statuses: z.array(status).min(1).max(6).optional(), priorities: z.array(priority).min(1).max(9).optional(),
		dueFrom: date, dueBefore: date, startFrom: date, startBefore: date, overdue: z.boolean().optional()
	}).optional()
}
const history = { mindId: id, snapshotId: id.optional(), changeId: id.optional(), mapId: id.optional() }
const plan = { ...write, dryRun: z.boolean(), planId: id.optional() }
const format = z.enum(['pdf', 'xmind'])
const prepareFormat = z.enum(['pdf', 'xmind', 'png', 'jpeg', 'webp', 'gif'])
export const toolInputs = {
	create_mindmap: z.strictObject({ ...createMindmapInputShape, ...write, timeZone }),
	create_flowchart: z.strictObject({ ...createFlowchartInputShape, ...write }),
	edit_mindmap: z.strictObject({ ...editMindmapInputShape, ...edit, timeZone }),
	edit_flowchart: z.strictObject({ ...editFlowchartInputShape, ...edit, timeZone }),
	get_diagram: z.strictObject({
		...getDiagramInputShape, includeTasks: z.boolean().optional(), includeRelations: z.boolean().optional(),
		include: z.array(z.enum(['base', 'style', 'canvasConfig', 'richText', 'media', 'overlays', 'geometry', 'containers'])).min(1).max(8).optional(),
		historyOffset: z.number().int().nonnegative().optional(), rootId: id.optional(), cursor: z.string().max(2048).optional(),
		fields: z.array(z.enum(['text', 'comment', 'annotation', 'tag', 'isTask', 'taskValue', 'taskProgress', 'taskStatus', 'taskPriority', 'taskStartAt', 'taskDueAt', 'link', 'shape', 'laneId', 'customStyle'])).min(1).optional(),
		limit: z.number().int().min(1).max(200).optional(), nodeIds: z.array(id).min(1).max(200).optional(),
		hops: z.number().int().min(0).max(3).optional(), direction: z.enum(['in', 'out', 'both']).optional()
	}),
	list_diagrams: z.strictObject({ ...listDiagramsInputShape, scope: z.enum(['owned', 'shared', 'all']).optional(), matchAnyMap: z.boolean().optional() }),
	share_diagram: z.strictObject({ ...shareDiagramInputShape, ...write, action: z.enum(['ensure', 'update', 'rotate', 'revoke']).optional(), expectedShareRevision: id.optional() }),
	export_diagram: z.strictObject({ ...exportDiagramInputShape, format: z.enum(['markdown', 'mermaid', 'json', 'png', 'pdf', 'xmind']), revision: id.optional(), ...write }),
	get_capabilities: z.strictObject({}),
	get_request_result: z.strictObject({ requestId }),
	list_maps: z.strictObject({ mindId: id }),
	list_folders: z.strictObject({ parentId: id.optional(), cursor: z.string().max(2048).optional(), limit: z.number().int().min(1).max(100).optional() }),
	manage_folder: z.strictObject({ ...manage, name: manage.name.unwrap().max(24).optional(), action: z.enum(['create', 'rename', 'move']), folderId: id.optional() }),
	manage_diagram: z.strictObject({ ...manage, action: z.enum(['rename', 'move', 'copy']), mindId: id }),
	manage_sheet: z.strictObject({
		...write,
		mindId: id,
		action: z.enum(['create', 'rename', 'copy', 'reorder', 'delete']),
		kind: z.enum(['mindmap', 'flowchart']).optional(),
		name: z.string().trim().min(1).max(64).optional(),
		structure: nonEmptyShort.optional(),
		theme: nonEmptyShort.optional(),
		direction: z.string().regex(/\S/).min(1).max(32).optional(),
		index: z.number().int().min(0).max(4).optional(),
		mapId: id.optional(),
		sourceMapId: id.optional(),
		mapIds: z.array(id).min(1).max(5).optional(),
		expectedMetadataRevision: id.optional(),
		dryRun: z.boolean().optional(),
		planId: id.optional()
	}),
	get_share: z.strictObject({ mindId: id, includeUrl: z.boolean().optional() }),
	search_nodes: z.strictObject(search),
	query_tasks: z.strictObject({ ...search, mode: z.enum(['list', 'stats']).optional(), groupBy: z.enum(['status', 'priority', 'mindId']).optional() }),
	list_history: z.strictObject({ mindId: id, source: z.enum(['snapshot', 'change']), ...page }),
	compare_history: z.strictObject({ ...history, ...page, revision: id }),
	restore_history: z.strictObject({ ...history, ...plan, mode: z.enum(['undoChange', 'copySnapshot']), expectedRevision: id.optional(), folderId: id.optional(), name: manage.name, timeZone }),
	compose_mindmaps: z.strictObject({ ...plan, mode: z.enum(['merge', 'split']), sources: z.array(z.strictObject({
		mindId: id, mapId: id, rootIds: z.array(id).min(1).max(300), revision: id
	})).min(1).max(10), targetFolderId: id.optional(), name: manage.name.unwrap(), externalRefsPolicy: z.enum(['reject', 'omit']).optional(), timeZone }),
	prepare_file: z.strictObject({ ...write, format: prepareFormat, purpose: z.enum(['import', 'image']), size: z.number().int().positive().max(16777216), digest: z.string().regex(/^[a-f0-9]{64}$/).optional() }),
	import_diagram: z.strictObject({ ...plan, fileId: id, format, sheetIds: z.array(id).min(1).max(20).optional(), folderId: id.optional(), name: manage.name }),
	get_job: z.strictObject({ jobId: id }),
	cancel_job: z.strictObject({ ...write, jobId: id })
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
	if (tool === 'create_mindmap' && input.tree) {
		const checkTreeNode = (node: any, path: string) => {
			if (!node || typeof node !== 'object') return
			if (node.comment !== undefined && node.commentMarkdown !== undefined) fail(`${path}.commentMarkdown`, 'comment 与 commentMarkdown 互斥')
			if (Array.isArray(node.children)) node.children.forEach((child: any, idx: number) => checkTreeNode(child, `${path}.children.${idx}`))
		}
		checkTreeNode(input.tree, 'tree')
	}
	if (tool === 'prepare_file') {
		if (input.purpose === 'import' && !['pdf', 'xmind'].includes(input.format)) fail('format', '导入仅支持 pdf 或 xmind 格式')
		if (input.purpose === 'image' && !['png', 'jpeg', 'webp', 'gif'].includes(input.format)) fail('format', '图片上传仅支持 png、jpeg、webp 或 gif 格式')
	}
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
		const updateNodeFields = ['text', 'shape', 'laneId', 'pos', 'width', 'height', 'rotation', 'zIndex', 'layerAction', 'customStyle', 'resetStyle',
			'textRuns', 'comment', 'commentMarkdown', 'annotation', 'tag', 'tagLayout', 'link', 'marks', 'marksPatch',
			'isTask', 'taskValue', 'taskStatus', 'taskPriority', 'taskProgress', 'taskStartAt', 'taskDueAt', 'showTaskDetails', 'taskNote', 'latex', 'image', 'topiclink']
		const updateEdgeFields = ['to', 'label', 'lineStyle', 'style', 'resetStyle', 'sourcePort', 'targetPort', 'sourceController', 'targetController']
		const fields: Record<string, string[]> = {
			updateNode: updateNodeFields,
			updateEdge: updateEdgeFields,
			updateGroup: ['title', 'nodeIds'],
			updateFreeTopic: ['pos', 'skeleton', 'direction'],
			updateCanvasArea: ['title', 'bounds', 'nodeIds', 'style', 'resetStyle', 'layerAction'],
			updatePool: ['title', 'vertical', 'pos', 'length', 'header', 'style', 'resetStyle'],
			updateLane: ['title', 'size', 'collapsed', 'style', 'resetStyle']
		}
		if (fields[op.type]?.every(key => op[key] === undefined) ||
			(op.properties && !Object.keys(op.properties).length) ||
			(op.properties?.customStyle && !Object.keys(op.properties.customStyle).length) ||
			((op.type === 'addNode' || op.type === 'updateNode') && op.customStyle && !Object.keys(op.customStyle).length)) fail('operations.' + i, '更新内容不能为空')
		if ((op.type === 'addNode' || op.type === 'updateNode')) {
			if (op.marks !== undefined && op.marksPatch !== undefined) fail(`operations.${i}.marksPatch`, 'marks 与 marksPatch 互斥')
			if (op.comment !== undefined && op.commentMarkdown !== undefined) fail(`operations.${i}.commentMarkdown`, 'comment 与 commentMarkdown 互斥')
			if (op.zIndex !== undefined && op.layerAction !== undefined) fail(`operations.${i}.layerAction`, 'zIndex 与 layerAction 不能同时指定')
		}
		if ((op.type === 'addEdge' || op.type === 'updateEdge') && op.style && !Object.keys(op.style).length) {
			fail(`operations.${i}.style`, 'style 不能为空')
		}
		if (op.type === 'addCanvasArea') {
			if (!op.bounds && !op.nodeIds?.length) fail(`operations.${i}`, 'addCanvasArea 须提供 bounds 或 nodeIds')
			if (op.style && !Object.keys(op.style).length) fail(`operations.${i}.style`, 'style 不能为空')
		}
		if (op.type === 'updateCanvasArea' && op.style && !Object.keys(op.style).length) {
			fail(`operations.${i}.style`, 'style 不能为空')
		}
		if (op.type === 'matrixHeader') {
			if (op.headerIndex === undefined && !op.headerId) fail(`operations.${i}.headerIndex`, 'matrixHeader 须提供 headerIndex 或 headerId')
			if (op.action === 'rename' && (!op.title || !op.title.trim())) fail(`operations.${i}.title`, '重命名矩阵表头须提供非空 title')
		}
		if (op.type === 'duplicateNode') {
			const single = op.id !== undefined || op.newId !== undefined
			const multi = op.ids !== undefined || op.newIds !== undefined
			if (single === multi) fail(`operations.${i}`, 'duplicateNode 须二选一提供 (id + newId) 或 (ids + newIds)')
			if (single && (!op.id || !op.newId)) fail(`operations.${i}`, '单节点复制须同时提供 id 与 newId')
			if (multi && (!op.ids?.length || !op.newIds?.length || op.ids.length !== op.newIds.length)) fail(`operations.${i}`, '多节点复制须提供等长的 ids 与 newIds')
		}
		if (op.type === 'updateCompartment') {
			if (op.stereotype === undefined && !op.sectionOps?.length) fail(`operations.${i}`, 'updateCompartment 须提供 stereotype 或 sectionOps')
			op.sectionOps?.forEach((secOp: any, sIdx: number) => {
				if (secOp.op === 'updateSection') {
					const hasAny = ['text', 'title', 'textRuns', 'height', 'customStyle', 'resetStyle'].some(k => secOp[k] !== undefined)
					if (!hasAny) fail(`operations.${i}.sectionOps.${sIdx}`, 'updateSection 更新内容不能为空')
					if (secOp.customStyle && !Object.keys(secOp.customStyle).length) fail(`operations.${i}.sectionOps.${sIdx}.customStyle`, 'customStyle 不能为空')
				}
			})
		}
		if ((op.type === 'addPool' || op.type === 'updatePool') && op.style && !Object.keys(op.style).length) {
			fail(`operations.${i}.style`, 'style 不能为空')
		}
		if (op.type === 'updateLane' && op.style && !Object.keys(op.style).length) {
			fail(`operations.${i}.style`, 'style 不能为空')
		}
		if (op.type === 'reorderLanes' && new Set(op.laneIds).size !== op.laneIds.length) {
			fail(`operations.${i}.laneIds`, 'laneIds 不能包含重复项')
		}
		if (op.type === 'canvasConfig') {
			const hasDirection = op.direction !== undefined
			const hasGloab = op.gloabConfig && Object.keys(op.gloabConfig).length > 0
			const hasGlobalStyle = op.globalNodeStyle && Object.keys(op.globalNodeStyle).length > 0
			if (!hasDirection && !hasGloab && !hasGlobalStyle) fail('operations.' + i, 'canvasConfig 更新内容不能为空')
		}
		if (op.properties?.marks !== undefined && op.properties?.marksPatch !== undefined) {
			fail(`operations.${i}.properties.marksPatch`, 'marks 与 marksPatch 互斥')
		}
		if (op.properties?.comment !== undefined && op.properties?.commentMarkdown !== undefined) {
			fail(`operations.${i}.properties.commentMarkdown`, 'comment 与 commentMarkdown 互斥')
		}
		if (op.type === 'updateAnnotation') {
			const hasStyle = op.style && Object.keys(op.style).length > 0
			if (op.style && !Object.keys(op.style).length) fail(`operations.${i}.style`, 'style 不能为空')
			if (op.text === undefined && !hasStyle && op.resetStyle !== true) fail(`operations.${i}`, 'updateAnnotation 更新内容不能为空')
		}
		if (op.type === 'upsertSummary') {
			if (op.style && !Object.keys(op.style).length) fail(`operations.${i}.style`, 'style 不能为空')
			if (!op.summaryId && (!op.startTopicId || !op.endTopicId)) fail(`operations.${i}`, '新建概要须同时提供 startTopicId 与 endTopicId')
			if ((op.startTopicId !== undefined) !== (op.endTopicId !== undefined)) fail(`operations.${i}`, 'startTopicId 与 endTopicId 须成对提供')
		}
		if (op.type === 'upsertOutBorder') {
			if (op.style && !Object.keys(op.style).length) fail(`operations.${i}.style`, 'style 不能为空')
			if (!op.outBorderId && (!op.startTopicId || !op.endTopicId)) fail(`operations.${i}`, '新建外框须同时提供 startTopicId 与 endTopicId')
			if ((op.startTopicId !== undefined) !== (op.endTopicId !== undefined)) fail(`operations.${i}`, 'startTopicId 与 endTopicId 须成对提供')
		}
		if (op.type === 'upsertRelation') {
			if (op.style && !Object.keys(op.style).length) fail(`operations.${i}.style`, 'style 不能为空')
			if (!op.relationId && (!op.sourceId || !op.targetId)) fail(`operations.${i}`, '新建关联线须同时提供 sourceId 与 targetId')
			if ((op.sourceId !== undefined) !== (op.targetId !== undefined)) fail(`operations.${i}`, 'sourceId 与 targetId 须成对提供')
		}
	})
	if (tool === 'search_nodes' && !['q', 'mindIds', 'mapIds', 'tags', 'folderId', 'kind', 'task'].some(k => input[k])) fail('q', '请指定检索条件')
	if (input.live && (input.mindIds?.length !== 1 || input.mapIds?.length !== 1)) fail('live', '实时检索须指定单一画布')
	if (input.historyOffset !== undefined && !input.includeTasks) fail('historyOffset', '任务历史分页需要 includeTasks')
	if (input.mode === 'stats' && (input.cursor || input.limit)) fail('mode', '统计不接受分页参数')
	if (input.task) for (const key of ['due', 'start']) {
		if (input.task[key + 'From'] >= input.task[key + 'Before']) fail('task.' + key + 'Before', '日期上限必须晚于下限')
	}
	if (input.groupBy && input.mode !== 'stats') fail('groupBy', '仅统计支持分组')
	if (input.task && Object.keys(input.task).some(k => /From|Before|overdue/.test(k)) && !input.timeZone) fail('timeZone', '日期筛选须提供时区')
	if (tool === 'compare_history' || tool === 'restore_history') {
		if (!!input.snapshotId === !!input.changeId || (input.mode && (input.mode === 'undoChange') !== !!input.changeId)) fail('source', '请指定对应的历史来源')
		if (tool === 'compare_history' && input.snapshotId && !input.mapId) fail('mapId', '比较快照请指定画布')
		if (input.mode === 'copySnapshot' && (input.mapId || input.expectedRevision)) fail('snapshotId', '副本包含整个文档快照')
		if (input.changeId && (input.folderId || input.name)) fail('folderId', '撤销不创建文档')
	}
	if (tool === 'export_diagram') {
		if (['pdf', 'xmind'].includes(input.format) ? !input.mapId || !input.revision : !!input.revision || !!input.requestId) fail('revision', '异步格式须指定画布及版本，旧格式不接受提交参数')
	}
	if (tool === 'import_diagram' && input.format === 'pdf' && input.sheetIds) fail('sheetIds', 'PDF 不支持工作表选择')
	if (input.sheetIds && new Set(input.sheetIds).size !== input.sheetIds.length) fail('sheetIds', '工作表 ID 重复')
	if (['compose_mindmaps', 'restore_history', 'import_diagram'].includes(tool) && !!input.planId === input.dryRun) fail('planId', '须先预演，提交携带计划')
	if (tool.startsWith('edit_') && input.planId && (input.dryRun || !input.expectedRevision)) fail('planId', '提交计划须携带基准版本')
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
	if (tool === 'manage_sheet') {
		const { action } = input
		if (action === 'create') {
			only('mindId', 'kind', 'name', 'structure', 'theme', 'direction', 'index')
			if (!input.kind) fail('kind', '创建画布须指定 kind')
			if (!input.name) fail('name', '创建画布须指定名称')
			if (input.kind === 'flowchart' && input.structure !== undefined) fail('structure', '流程图画布不支持设置 structure')
		} else if (action === 'rename') {
			only('mindId', 'mapId', 'name', 'expectedMetadataRevision')
			if (!input.mapId) fail('mapId', '重命名画布须指定 mapId')
			if (!input.name) fail('name', '重命名画布须指定名称')
			if (!input.expectedMetadataRevision) fail('expectedMetadataRevision', '需要元数据版本')
		} else if (action === 'copy') {
			only('mindId', 'sourceMapId', 'name', 'index')
			if (!input.sourceMapId) fail('sourceMapId', '复制画布须指定 sourceMapId')
		} else if (action === 'reorder') {
			only('mindId', 'mapIds', 'expectedMetadataRevision')
			if (!input.mapIds?.length) fail('mapIds', '排序画布须指定 mapIds')
			if (new Set(input.mapIds).size !== input.mapIds.length) fail('mapIds', 'mapIds 包含重复项')
			if (!input.expectedMetadataRevision) fail('expectedMetadataRevision', '需要元数据版本')
		} else if (action === 'delete') {
			only('mindId', 'mapId', 'expectedMetadataRevision', 'dryRun', 'planId')
			if (!input.mapId) fail('mapId', '删除画布须指定 mapId')
			if (!input.expectedMetadataRevision) fail('expectedMetadataRevision', '需要元数据版本')
			if (typeof input.dryRun !== 'boolean') fail('dryRun', '删除画布须显式指定 dryRun')
			if (!!input.planId === input.dryRun) fail('planId', '删除画布须先预演，提交携带 planId')
		}
	}
}
