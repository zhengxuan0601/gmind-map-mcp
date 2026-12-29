import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { GimiMindApiClient } from '../client/apiClient.js'
import { buildLoginGuidanceText, formatApiErrorForUser } from '../client/errors.js'
import { logger } from '../utils/logger.js'
import {
	createFlowchartInputShape,
	createMindmapInputShape,
	editFlowchartInputShape,
	editMindmapInputShape,
	exportDiagramInputShape,
	getDiagramInputShape,
	listDiagramsInputShape,
	shareDiagramInputShape
} from './schemas.js'

export interface ToolRegistryDependencies {
	getClient: (signal?: AbortSignal) => Promise<GimiMindApiClient | null>
}

function textResult(text: string, isError = false): CallToolResult {
	return {
		...(isError ? { isError: true } : {}),
		content: [{ type: 'text', text }]
	}
}

function jsonTextResult(summary: string, data: unknown): CallToolResult {
	const text = `${summary}\n\n${JSON.stringify(data, null, 2)}`
	return textResult(text, false)
}

function errorResult(message: string): CallToolResult {
	return textResult(message, true)
}

async function withAuthenticatedClient(
	deps: ToolRegistryDependencies,
	signal: AbortSignal,
	toolName: string,
	action: (client: GimiMindApiClient) => Promise<CallToolResult>
): Promise<CallToolResult> {
	try {
		const client = await deps.getClient(signal)
		if (!client) {
			return errorResult(buildLoginGuidanceText(`调用工具 ${toolName} 需要先登录 GimiMind 账号。`))
		}
		return await action(client)
	} catch (error) {
		logger.error(`Tool ${toolName} failed`, error)
		return errorResult(formatApiErrorForUser(error))
	}
}

export function registerTools(server: McpServer, deps: ToolRegistryDependencies): void {
	server.registerTool(
		'gimimind_create_mindmap',
		{
			title: '创建 GimiMind 思维导图',
			description: '在用户 GimiMind 云端工作台创建思维导图（支持 7 大结构族与 24 套主题）。`tree` 与 `markdown` 必须且只能传入其中之一。',
			inputSchema: createMindmapInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_create_mindmap', async client => {
			const hasTree = args.tree !== undefined
			const hasMarkdown = typeof args.markdown === 'string' && args.markdown.trim().length > 0
			if (hasTree === hasMarkdown) {
				return errorResult(
					'参数校验失败：创建思维导图时必须且只能提供 `tree`（结构化树形 JSON）或 `markdown`（Markdown 文本）其中之一。\n' +
					'请补充其中一个参数后重试，例如：`{ "name": "系统架构", "tree": { "text": "系统架构", "children": [{ "text": "前端" }, { "text": "后端" }] }, "structure": "logicChart-defaultSkeleton", "theme": "forest-0" }`。'
				)
			}

			const created = await client.createMindmap({
				...(args.name ? { name: args.name } : {}),
				...(args.folderId ? { folderId: args.folderId } : {}),
				...(hasTree ? { tree: args.tree } : { markdown: args.markdown }),
				...(args.structure ? { structure: args.structure } : {}),
				...(args.theme ? { theme: args.theme } : {}),
				...(args.createPublicShare !== undefined ? { createPublicShare: args.createPublicShare } : {})
			})

			const shareLine = created.shareUrl ? `\n公开分享链接：${created.shareUrl}` : ''
			return jsonTextResult(
				`已创建思维导图（mindId: ${created.mindId}，节点数: ${created.nodeCount}）。\n在线编辑链接：${created.editUrl}${shareLine}`,
				created
			)
		})
	)

	server.registerTool(
		'gimimind_create_flowchart',
		{
			title: '创建 GimiMind 流程图与泳道图',
			description: '在用户 GimiMind 云端工作台创建自动排版流程图、跨职能泳道图（swimlane）或带分区框（groups）的架构流程图。支持声明式 `nodes`/`edges` 或 `mermaid` 文本（二选一）。',
			inputSchema: createFlowchartInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_create_flowchart', async client => {
			const hasNodes = Array.isArray(args.nodes) && args.nodes.length > 0
			const hasMermaid = typeof args.mermaid === 'string' && args.mermaid.trim().length > 0
			if (hasNodes === hasMermaid || (args.mermaid !== undefined && (hasNodes || args.edges !== undefined))) {
				return errorResult(
					'参数校验失败：创建流程图时必须且只能提供 `nodes`（声明式节点数组，可配 `edges`）或 `mermaid`（Mermaid flowchart 语法）其中之一。\n' +
					'请补充后重试，例如：`{ "name": "审批流程", "direction": "LR", "nodes": [{ "id": "n1", "text": "提交申请", "shape": "ellipticRect" }, { "id": "n2", "text": "主管审批", "shape": "diamond" }], "edges": [{ "from": "n1", "to": "n2" }] }`，或直接传入 `mermaid: "flowchart LR\\nA[开始] --> B[结束]"`。'
				)
			}

			if (hasNodes && args.edges) {
				const nodeIds = new Set(args.nodes!.map(node => node.id))
				const invalidEdge = args.edges.find(edge => !nodeIds.has(edge.from) || !nodeIds.has(edge.to))
				if (invalidEdge) {
					return errorResult(
						`参数校验失败：连线 (${invalidEdge.from} -> ${invalidEdge.to}) 引用了不存在的节点 ID。请确保所有 edges.from 与 edges.to 均存在于 nodes[].id 中。`
					)
				}
			}

			if (hasNodes && args.swimlane) {
				const laneIds = new Set(args.swimlane.lanes.map(lane => lane.id))
				const invalidLaneNode = args.nodes!.find(node => node.laneId && !laneIds.has(node.laneId))
				if (invalidLaneNode) {
					return errorResult(
						`参数校验失败：节点 ${invalidLaneNode.id} 的 laneId="${invalidLaneNode.laneId}" 未在 swimlane.lanes 中定义。合法泳道 ID：${[...laneIds].join(', ')}。`
					)
				}
			}

			const normalizedSwimlane = args.swimlane
				? {
					...(args.swimlane.title ? { title: args.swimlane.title } : {}),
					...(args.swimlane.orientation || args.swimlane.direction
						? { orientation: args.swimlane.orientation ?? args.swimlane.direction }
						: {}),
					lanes: args.swimlane.lanes
				}
				: undefined

			const created = await client.createFlowchart({
				...(args.name ? { name: args.name } : {}),
				...(args.folderId ? { folderId: args.folderId } : {}),
				...(hasNodes ? { nodes: args.nodes, edges: args.edges ?? [] } : { mermaid: args.mermaid }),
				...(normalizedSwimlane ? { swimlane: normalizedSwimlane } : {}),
				...(args.groups ? { groups: args.groups } : {}),
				...(args.direction ? { direction: args.direction } : {}),
				...(args.theme ? { theme: args.theme } : {}),
				...(args.createPublicShare !== undefined ? { createPublicShare: args.createPublicShare } : {})
			})

			const shareLine = created.shareUrl ? `\n公开分享链接：${created.shareUrl}` : ''
			return jsonTextResult(
				`已创建流程图（mindId: ${created.mindId}，节点数: ${created.nodeCount}）。\n在线编辑链接：${created.editUrl}${shareLine}`,
				created
			)
		})
	)

	server.registerTool(
		'gimimind_edit_mindmap',
		{
			title: '增量编辑思维导图',
			description: '对已有思维导图执行原子批量增量编辑（支持 add / rename / move / delete / update / theme / structure / summary / outBorder / relate），编辑前建议先调用 `gimimind_get_diagram` 获取准确节点 ID。',
			inputSchema: editMindmapInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_edit_mindmap', async client => {
			const result = await client.editMindmap(args.mindId, {
				...(args.mapId ? { mapId: args.mapId } : {}),
				operations: args.operations,
				...(args.dryRun !== undefined ? { dryRun: args.dryRun } : {})
			})

			const summary = result.dryRun
				? `预校验通过（dryRun=true，未落库），预计节点总数：${result.nodeCount}。`
				: `已成功应用 ${args.operations.length} 条思维导图编辑操作并实时同步，当前节点总数：${result.nodeCount}。`

			return jsonTextResult(summary, result)
		})
	)

	server.registerTool(
		'gimimind_edit_flowchart',
		{
			title: '增量编辑流程图',
			description: '对已有流程图执行原子批量增量编辑（支持 addNode / updateNode / deleteNode / addEdge / updateEdge / deleteEdge / addLane / renameLane / deleteLane / addGroup / updateGroup / deleteGroup / relayout），可选 `autoRelayout: true` 自动重排。',
			inputSchema: editFlowchartInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_edit_flowchart', async client => {
			const result = await client.editFlowchart(args.mindId, {
				...(args.mapId ? { mapId: args.mapId } : {}),
				operations: args.operations,
				...(args.autoRelayout !== undefined ? { autoRelayout: args.autoRelayout } : {})
			})

			return jsonTextResult(
				`已成功应用 ${args.operations.length} 条流程图编辑操作并实时同步，当前节点总数：${result.nodeCount}。`,
				result
			)
		})
	)

	server.registerTool(
		'gimimind_get_diagram',
		{
			title: '读取导图或流程图精简大纲',
			description: '读取指定导图或流程图的最新紧凑结构大纲（优先读取 Yjs 协作实时态），用于了解当前节点 ID、结构、泳道与连线后再进行增量编辑。',
			inputSchema: getDiagramInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_get_diagram', async client => {
			const outline = await client.getDiagramOutline(args.mindId, {
				mapId: args.mapId,
				maxDepth: args.maxDepth
			})

			const kind = outline.kind === 'flowchart' ? '流程图' : '思维导图'
			return jsonTextResult(`已读取${kind}大纲（mindId: ${args.mindId}）：`, outline)
		})
	)

	server.registerTool(
		'gimimind_list_diagrams',
		{
			title: '查询工作台导图列表',
			description: '分页查询当前账号工作台中的思维导图与流程图列表，支持关键词与类型筛选（自动排除回收站）。',
			inputSchema: listDiagramsInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_list_diagrams', async client => {
			const result = await client.listDiagrams({
				keyword: args.keyword,
				folderId: args.folderId,
				kind: args.kind,
				page: args.page,
				pageSize: args.pageSize
			})

			return jsonTextResult(
				`共找到 ${result.total} 个图表（当前第 ${result.page} 页，返回 ${result.list.length} 条）：`,
				result
			)
		})
	)

	server.registerTool(
		'gimimind_share_diagram',
		{
			title: '生成分享链接与 Embed 嵌入代码',
			description: '为指定导图或流程图生成公开分享链接（shareUrl）、纯净嵌入地址（embedUrl，带 ?embed=1）与 iframe 嵌入代码（embedHtml）。需要 `share:write` 权限。',
			inputSchema: shareDiagramInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_share_diagram', async client => {
			if (args.expiresAt !== undefined && args.expiresInDays !== undefined) {
				return errorResult('参数校验失败：expiresAt 和 expiresInDays 只能指定其一。')
			}
			if (args.expiresAt !== undefined && !(Date.parse(args.expiresAt) > Date.now())) {
				return errorResult('参数校验失败：expiresAt 必须为将来的日期时间。')
			}
			let expiresAt = args.expiresAt
			if (!expiresAt && typeof args.expiresInDays === 'number') {
				expiresAt = new Date(Date.now() + args.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
			}

			const result = await client.shareDiagram(args.mindId, {
				permission: args.permission ?? 1,
				...(expiresAt ? { expiresAt } : {}),
				...(args.password !== undefined ? { password: args.password } : {})
			})

			return jsonTextResult(
				`已生成分享与嵌入链接：\n- 分享链接：${result.shareUrl}\n- 嵌入地址：${result.embedUrl}`,
				result
			)
		})
	)

	server.registerTool(
		'gimimind_export_diagram',
		{
			title: '导出导图或流程图',
			description: '将指定导图或流程图导出为 `markdown`、`mermaid`、`json` 或高清 `png`。导出 `png` 时会同时返回图片内容块与文本说明。',
			inputSchema: exportDiagramInputShape
		},
		async (args, { signal }) => withAuthenticatedClient(deps, signal, 'gimimind_export_diagram', async client => {
			const result = await client.exportDiagram(args.mindId, {
				...(args.mapId ? { mapId: args.mapId } : {}),
				format: args.format
			})

			if (args.format === 'png' && typeof result.data === 'string' && result.data.trim()) {
				const mimeType = typeof result.mimeType === 'string' && result.mimeType.trim()
					? result.mimeType
					: 'image/png'
				const base64Data = result.data.trim()
				return {
					content: [
						{
							type: 'image',
							data: base64Data,
							mimeType
						},
						{
							type: 'text',
							text: `已成功导出高清 PNG 图片（mindId: ${args.mindId}，mimeType: ${mimeType}，base64 长度: ${base64Data.length}）。`
						}
					]
				}
			}

			if (typeof result.content === 'string') {
				return textResult(
					`已导出 ${args.format} 格式（mindId: ${args.mindId}）：\n\n${result.content}`
				)
			}

			return jsonTextResult(`已导出 ${args.format} 格式（mindId: ${args.mindId}）：`, result)
		})
	)
}
