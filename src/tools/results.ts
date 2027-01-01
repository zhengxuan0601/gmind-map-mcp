import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { ZodError } from 'zod'
import { GimiMindApiError, formatApiErrorForUser } from '../client/errors.js'
import type { Tool } from './schemas.js'
import { descriptions } from './contracts.js'

export function errorResult(
	error: unknown,
	requestId?: string,
	context?: { tool?: Tool; raw?: Record<string, any> }
): CallToolResult {
	let info: Record<string, unknown>
	if (error instanceof ZodError) {
		const issue = error.issues[0]
		const unknown = issue.code === 'unrecognized_keys'
		const fieldPath = [...issue.path, ...(unknown ? [issue.keys[0]] : [])].join('.')
		const index = /^operations\.(\d+)/.exec(fieldPath)
		const isUnsafeImage = /(?:^|\.)image(?:\.|$)/.test(fieldPath) && (
			issue.code === 'invalid_union_discriminator' ||
			(/(?:^|\.)image$/.test(fieldPath) && issue.code === 'invalid_type') ||
			(unknown && issue.keys.includes('url'))
		)
		const isInvalidImageUpload = context?.tool === 'prepare_file' &&
			context.raw?.purpose === 'image' &&
			(fieldPath === 'size' || fieldPath === 'format')
		info = {
			operationIndex: index ? Number(index[1]) : undefined,
			errorCode: (isUnsafeImage || isInvalidImageUpload) ? 'INVALID_ASSET' : unknown ? 'UNSUPPORTED_FIELD' : 'INVALID_ARGUMENT',
			fieldPath,
			message: isUnsafeImage
				? '禁止传入外部图片 URL，请使用贴纸/插画 assetKey 或经 prepare_file 上传后的 assetId'
				: isInvalidImageUpload
					? (fieldPath === 'size' ? '图片大小不能超过 5 MiB' : '图片上传仅支持 png、jpeg、webp 或 gif 格式')
					: issue.message
		}
	} else {
		const api = error instanceof GimiMindApiError ? error : undefined
		info = { errorCode: api?.errorCode ?? 'REQUEST_FAILED', message: formatApiErrorForUser(error), retryAfter: api?.retryAfter, ...api?.details }
	}
	return { isError: true, content: [{ type: 'text', text: JSON.stringify({ ...info, requestId }) }] }
}

export function success(tool: Tool, args: Record<string, any>, data: Record<string, any>): CallToolResult {
	let summary = descriptions[tool]
	if (tool.startsWith('create_')) summary = `已创建${tool === 'create_mindmap' ? '思维导图' : '流程图'}（mindId: ${data.mindId}，节点数: ${data.nodeCount}）。\n在线编辑链接：${data.editUrl}` + (data.shareUrl ? '\n公开分享链接：' + data.shareUrl : '')
	if (tool.startsWith('edit_')) summary = data.dryRun ? '预校验通过（dryRun=true，未落库），请确认差异。' : `已成功应用 ${data.appliedCount} 条编辑操作，当前节点总数：${data.nodeCount}。`
	if (tool === 'share_diagram') summary = data.shareUrl ? `已生成分享与嵌入链接：\n- 分享链接：${data.shareUrl}\n- 嵌入地址：${data.embedUrl}` : '分享状态：' + data.status
	if (tool === 'get_diagram') summary = `已读取${data.kind === 'flowchart' ? '流程图' : '思维导图'}大纲（mindId: ${args.mindId}）：`
	if (tool === 'list_diagrams') summary = `共找到 ${data.total} 个图表（当前第 ${data.page} 页，返回 ${data.list.length} 条）：`
	if (tool === 'manage_sheet') summary = data.dryRun ? '画布删除预演通过（dryRun=true，未落库），请确认后提交。' : `画布操作（${args.action}）已完成（mindId: ${data.mindId}）。`
	if (tool === 'export_diagram') {
		if (args.format === 'png') {
			const mimeType = 'image/png'
			return {
				structuredContent: { mimeType, mindId: args.mindId, mapId: data.mapId ?? args.mapId, width: data.width, height: data.height },
				content: [{ type: 'image', mimeType, data: data.data }, { type: 'text', text: `已成功导出高清 PNG 图片（mindId: ${args.mindId}，mimeType: ${mimeType}，base64 长度: ${data.data.length}）。` }]
			}
		}
		summary = data.jobId ? '已受理导出，请用 get_job 查询。' : `已导出 ${args.format} 格式（mindId: ${args.mindId}）：`
	}
	const text = summary + '\n\n' + (tool === 'export_diagram' && typeof data.content === 'string' ? data.content : JSON.stringify(data, null, 2))
	return { structuredContent: data, content: [{ type: 'text', text }] }
}
