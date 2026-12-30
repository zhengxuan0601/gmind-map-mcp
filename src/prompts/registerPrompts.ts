import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

const flowchartShapeGuide = '按业务含义选形状。用户用 `user`，外部角色用 `flowchartTree`，MQ 或 Kafka 队列用 `horizontalCylinder`，异步事件用 `messageEnvelope`，定时触发用 `timer`，权限校验用 `lock`，配置用 `gear`，终止态用 `doubleCircle`。'

export function registerPrompts(server: McpServer): void {
	server.registerPrompt(
		'codebase-to-architecture',
		{
			title: '代码库转系统架构图',
			description: '将代码库目录、模块职责与依赖链路整理为 GimiMind 逻辑结构图或架构流程图。',
			argsSchema: {
				projectName: z.string().min(1).describe('项目或系统名称'),
				summary: z.string().min(1).describe('代码库目录结构、核心模块与调用链路摘要'),
				diagramType: z.enum(['mindmap', 'flowchart']).optional().describe('期望输出类型：mindmap（默认逻辑图）或 flowchart（架构流程图）')
			}
		},
		({ projectName, summary, diagramType }) => {
			const targetType = diagramType ?? 'mindmap'
			const instruction = targetType === 'flowchart'
				? [
					`请根据以下项目信息，为「${projectName}」创建一张清晰的 GimiMind 系统架构流程图：`,
					'1. 先读取资源 `gimimind://catalog/flowchart-shapes` 确认合法形状（如 `computer`/`mobilePhone` 表示端、`server` 表示服务、`database` 表示数据库、`cloud` 表示外部依赖）。',
					flowchartShapeGuide,
					'2. 使用 `gimimind_create_flowchart` 创建图表，合理划分 `groups`（如接入层、业务层、数据层），方向推荐 `LR` 或 `TB`，节点标题控制在 4-14 字。',
					'3. 完成后返回 `editUrl`，并简述各分层与关键调用链路。',
					'',
					'项目摘要：',
					summary
				].join('\n')
				: [
					`请根据以下项目信息，为「${projectName}」创建一张 GimiMind 逻辑架构图：`,
					'1. 先读取资源 `gimimind://catalog/structures` 和 `gimimind://catalog/themes`，推荐使用 `logicChart-defaultSkeleton`（或 `orgChart-defaultSkeleton`）与 `aurora-0` / `forest-0` / `code-0` 主题。',
					'2. 使用 `gimimind_create_mindmap` 以结构化 `tree` 创建：1 级分支按架构分层/子系统划分，2 级为模块职责，3 级为关键文件或接口；每个节点标题保持精炼（4-16 字），详细说明放入 `comment`。',
					'3. 创建成功后返回 `editUrl`，并询问用户是否需要补充任务节点或生成嵌入链接。',
					'',
					'项目摘要：',
					summary
				].join('\n')

			return {
				messages: [
					{
						role: 'user',
						content: {
							type: 'text',
							text: instruction
						}
					}
				]
			}
		}
	)

	server.registerPrompt(
		'doc-to-mindmap',
		{
			title: '长文档/会议纪要转思维导图',
			description: '将 PRD、技术方案、读书笔记或会议纪要提炼为结构清晰、信息密度均衡的思维导图。',
			argsSchema: {
				title: z.string().min(1).describe('导图主题标题'),
				content: z.string().min(1).describe('待提炼的文档或会议纪要正文'),
				structure: z.string().optional().describe('可选结构，如 mindMap-defaultSkeleton、logicChart-defaultSkeleton、timeLineMap-defaultSkeleton')
			}
		},
		({ title, content, structure }) => {
			const structureHint = structure
				? `指定使用结构 \`${structure}\`。`
				: '请先根据内容特征选择最合适的结构族：知识总结用 `mindMap-defaultSkeleton`，需求/方案拆解用 `logicChart-defaultSkeleton`，里程碑排期用 `timeLineMap-defaultSkeleton`，问题复盘用 `fishBone-defaultSkeleton`。'

			const instruction = [
				`请将以下文档内容提炼为标题为「${title}」的 GimiMind 思维导图：`,
				`1. ${structureHint}`,
				'2. 控制信息密度：树深建议 3-4 层（不超过 5 层），单个父节点下子节点控制在 3-7 个，节点标题简洁扼要，长解释写入 `comment`，行动项标记 `isTask: true`。',
				'3. 调用 `gimimind_create_mindmap` 生成导图并返回 `editUrl`。',
				'',
				'原始文档内容：',
				content
			].join('\n')

			return {
				messages: [
					{
						role: 'user',
						content: {
							type: 'text',
							text: instruction
						}
					}
				]
			}
		}
	)

	server.registerPrompt(
		'process-to-swimlane',
		{
			title: '跨部门业务流程转泳道流程图',
			description: '将多角色协同流程转换为带泳道（swimlane）、条件判断分支与异常回退边的 GimiMind 流程图。',
			argsSchema: {
				processName: z.string().min(1).describe('业务流程名称，如 电商下单支付与退款流程'),
				actors: z.string().min(1).describe('参与角色或系统列表（逗号分隔），如 用户端, 订单服务, 支付网关'),
				steps: z.string().min(1).describe('流程步骤、条件分支与异常处理描述'),
				swimlaneDirection: z.enum(['vertical', 'horizontal']).optional().describe('泳道方向：vertical（默认）或 horizontal')
			}
		},
		({ processName, actors, steps, swimlaneDirection }) => {
			const dir = swimlaneDirection ?? 'vertical'
			const instruction = [
				`请为业务流程「${processName}」创建一张 GimiMind 跨职能泳道流程图：`,
				`1. 角色/系统泳道：${actors}（swimlane.orientation="${dir}"，总泳道数控制在 2-6 条）。`,
				'2. 先查阅 `gimimind://catalog/flowchart-shapes`。起止节点用 `ellipticRect`，处理步骤用 `rect`/`circleRect`，条件判断用 `diamond`，数据落库用 `database`，外部依赖用 `cloud`。',
				flowchartShapeGuide,
				'3. 条件分支连线务必标注清晰 `label`（如「通过」「拒绝」「超时重试」），异常/异步通知边可使用 `lineStyle: "dashed"`。',
				'4. 调用 `gimimind_create_flowchart` 生成流程图并返回 `editUrl`；若后续修改，先调 `gimimind_get_diagram` 再增量调 `gimimind_edit_flowchart(..., autoRelayout: true)`。',
				'',
				'流程说明：',
				steps
			].join('\n')

			return {
				messages: [
					{
						role: 'user',
						content: {
							type: 'text',
							text: instruction
						}
					}
				]
			}
		}
	)
}
