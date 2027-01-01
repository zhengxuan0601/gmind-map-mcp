import { ResourceTemplate, type McpServer, type ReadResourceCallback } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ListResourcesRequestSchema, ListResourceTemplatesRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import {
	ALL_THEMES,
	FLOWCHART_DIRECTIONS,
	FLOWCHART_SHAPES,
	FLOWCHART_SHAPE_NAMES,
	STRUCTURE_FAMILIES,
	THEME_FAMILIES
} from '../catalog/defaultCatalog.js'
import { CANVAS_SPEC } from '../catalog/canvasSpec.js'
import type { GimiMindApiClient, OpenCatalogResponse, OpenCatalogSectionResponse } from '../client/apiClient.js'
import { GimiMindApiError } from '../client/errors.js'
import { logger } from '../utils/logger.js'

const metaByShape = new Map(FLOWCHART_SHAPES.map(item => [item.shape, item]))
const defaultStructureMeta = new Map(STRUCTURE_FAMILIES.map(item => [item.family, item]))
const defaultThemeMeta = new Map(THEME_FAMILIES.map(item => [item.family, item]))
const specStructureMeta = new Map(CANVAS_SPEC.structures.families.map(item => [item.family, item]))
const specThemeMeta = new Map(CANVAS_SPEC.themes.families.map(item => [item.family, item]))

export interface ResourceRegistryDependencies {
	getClient: (signal?: AbortSignal) => Promise<GimiMindApiClient | null>
}

async function fetchRemoteCatalog(deps: ResourceRegistryDependencies, signal: AbortSignal): Promise<OpenCatalogResponse | null> {
	try {
		const client = await deps.getClient(signal)
		if (!client) {
			return null
		}
		return await client.getCatalog()
	} catch (error) {
		logger.warn('Failed to fetch remote catalog, falling back to built-in catalog', error)
		return null
	}
}

async function fetchRemoteCatalogSection(
	deps: ResourceRegistryDependencies,
	section: string,
	signal: AbortSignal
): Promise<OpenCatalogSectionResponse | null> {
	try {
		const client = await deps.getClient(signal)
		if (!client) {
			return null
		}
		return await client.getCatalogSection(section)
	} catch (error) {
		if (error instanceof GimiMindApiError && error.errorCode === 'FEATURE_UNAVAILABLE') {
			throw error
		}
		logger.warn(`Failed to fetch remote catalog section "${section}", falling back to built-in Canvas Spec`, error)
		return null
	}
}

function buildStructureFamilyEntries(remoteStructures?: string[]) {
	const familyOrder = remoteStructures
		? remoteStructures.filter(family => specStructureMeta.has(family) || defaultStructureMeta.has(family))
		: CANVAS_SPEC.structures.families.map(item => item.family)
	const useSpecVariants = !remoteStructures || remoteStructures.includes('treeTable') || remoteStructures.includes('matrix')
	return familyOrder.map(family => {
		const legacy = defaultStructureMeta.get(family)
		const spec = specStructureMeta.get(family)
		const variants = useSpecVariants && spec ? spec.variants : (legacy?.variants ?? spec?.variants ?? [])
		return {
			family,
			label: legacy?.label ?? spec?.label ?? family,
			description: legacy?.description ?? `${spec?.label ?? family}结构`,
			recommendedFor: legacy?.recommendedFor ?? '通用场景',
			variants,
			directions: spec?.directions ?? [],
			disabledNodeStyleFields: spec?.disabledNodeStyleFields ?? [],
			exampleStructures: legacy?.exampleStructures ?? variants.slice(0, 2).map(v => `${family}-${v}`)
		}
	})
}

async function fetchRemoteCatalogAssetsCategory(
	deps: ResourceRegistryDependencies,
	kind: string,
	category: string,
	page: number,
	pageSize: number,
	signal: AbortSignal
): Promise<OpenCatalogSectionResponse | null> {
	try {
		const client = await deps.getClient(signal)
		if (!client) {
			return null
		}
		return await client.getCatalogAssetsCategory(kind, category, page, pageSize)
	} catch (error) {
		if (error instanceof GimiMindApiError && (error.errorCode === 'FEATURE_UNAVAILABLE' || error.errorCode === 'INVALID_ENUM' || error.status === 400)) {
			throw error
		}
		logger.warn(`Failed to fetch remote catalog assets "${kind}/${category}", falling back to built-in Canvas Spec`, error)
		return null
	}
}

const C1_RESOURCE_URIS = new Set([
	'gimimind://catalog/mindmap-shapes',
	'gimimind://catalog/markers',
	'gimimind://catalog/styles'
])

const C2_MEDIA_RESOURCE_URIS = new Set([
	'gimimind://catalog/assets'
])

async function getCatalogFeatureFlags(
	deps: ResourceRegistryDependencies,
	signal?: AbortSignal
): Promise<{ canvasSpec: boolean; canvasC2Media: boolean }> {
	try {
		const client = await deps.getClient(signal)
		if (!client) {
			return { canvasSpec: true, canvasC2Media: true }
		}
		const caps = await client.getCapabilities()
		if (caps?.features && typeof caps.features === 'object') {
			return {
				canvasSpec: caps.features.canvasSpec === true,
				canvasC2Media: caps.features.canvasC2Media === true
			}
		}
		return { canvasSpec: false, canvasC2Media: false }
	} catch (error) {
		if (error instanceof GimiMindApiError && error.status === 404) {
			return { canvasSpec: false, canvasC2Media: false }
		}
		return { canvasSpec: true, canvasC2Media: true }
	}
}

export function registerResources(server: McpServer, deps: ResourceRegistryDependencies): void {
	const registeredList: Array<{ uri: string; name: string; title?: string; description?: string; mimeType?: string }> = []
	const addResource = (
		name: string,
		uri: string,
		metadata: { title: string; description: string; mimeType: string },
		callback: ReadResourceCallback
	) => {
		registeredList.push({ uri, name, ...metadata })
		server.registerResource(name, uri, metadata, callback)
	}

	addResource(
		'gimimind-catalog-structures',
		'gimimind://catalog/structures',
		{
			title: 'GimiMind 思维导图结构族目录',
			description: '返回 GimiMind 支持的思维导图结构族（含树表格与矩阵图）、合法 skeleton 枚举、方向与子分支局部布局。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalog(deps, signal)
			const families = buildStructureFamilyEntries(remote?.structures)
			const structureFamilies = families.map(item => item.family)

			const payload = {
				source: remote ? 'server' : 'fallback',
				specVersion: remote?.specVersion ?? CANVAS_SPEC.specVersion,
				structureFamilies,
				families,
				allowedStructures: families.flatMap(item => item.variants.map(variant => `${item.family}-${variant}`)),
				childrenLayoutValues: CANVAS_SPEC.structures.childrenLayoutValues
			}

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	addResource(
		'gimimind-catalog-themes',
		'gimimind://catalog/themes',
		{
			title: 'GimiMind 主题目录',
			description: '返回 GimiMind 支持的全部主题家族及合法主题变体标识（如 forest-0、aurora-0、nordic-0）。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalog(deps, signal)
			const knownThemes = new Set([...ALL_THEMES, ...CANVAS_SPEC.themes.all])
			const themes = remote
				? remote.themes.filter(theme => knownThemes.has(theme))
				: CANVAS_SPEC.themes.all
			const grouped = new Map<string, string[]>()
			for (const theme of themes) {
				const [family] = theme.split('-')
				const list = grouped.get(family) ?? []
				list.push(theme)
				grouped.set(family, list)
			}

			const families = Array.from(grouped.entries()).map(([family, variants]) => {
				const known = defaultThemeMeta.get(family)
				const spec = specThemeMeta.get(family)
				return {
					family,
					label: known?.label ?? spec?.label ?? family,
					tone: known?.tone ?? '自定义主题',
					recommendedFor: known?.recommendedFor ?? '通用场景',
					legacy: spec?.legacy ?? false,
					flowchartOnly: spec?.flowchartOnly ?? false,
					variants
				}
			})

			const payload = {
				source: remote ? 'server' : 'fallback',
				specVersion: remote?.specVersion ?? CANVAS_SPEC.specVersion,
				totalFamilies: families.length,
				totalThemes: themes.length,
				themes,
				families
			}

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	addResource(
		'gimimind-catalog-flowchart-shapes',
		'gimimind://catalog/flowchart-shapes',
		{
			title: 'GimiMind 流程图形状与方向目录',
			description: '返回 GimiMind 流程图支持的全部形状白名单、分类说明及排版方向枚举（TB/LR/BT/RL）。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalog(deps, signal)
			const shapeNames = remote
				? [...new Set(remote.flowchartShapes)].filter(shape => metaByShape.has(shape))
				: FLOWCHART_SHAPE_NAMES
			const shapes = shapeNames.map(shape => metaByShape.get(shape)!)
			const directions = FLOWCHART_DIRECTIONS.filter(item => !remote || remote.directions.includes(item))

			const payload = {
				source: remote ? 'server' : 'fallback',
				flowchartShapes: shapeNames,
				directions,
				shapes
			}

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	addResource(
		'gimimind-catalog-mindmap-shapes',
		'gimimind://catalog/mindmap-shapes',
		{
			title: 'GimiMind 导图节点形状目录',
			description: '返回思维导图支持的全部节点形状枚举及概要主题形状列表（Canvas Spec 驱动）。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalogSection(deps, 'mindmapShapes', signal)
			const shapes = Array.isArray(remote?.shapes) ? remote.shapes : CANVAS_SPEC.shapes.mindmap
			const summaryTopicShapes = Array.isArray(remote?.summaryTopicShapes)
				? remote.summaryTopicShapes
				: CANVAS_SPEC.shapes.summaryTopic

			const payload = {
				source: remote ? 'server' : 'fallback',
				specVersion: remote?.specVersion ?? CANVAS_SPEC.specVersion,
				sha256: remote?.sha256 ?? CANVAS_SPEC.sha256,
				totalShapes: shapes.length,
				shapes,
				summaryTopicShapes
			}

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	addResource(
		'gimimind-catalog-markers',
		'gimimind://catalog/markers',
		{
			title: 'GimiMind 标记图标目录',
			description: '返回 7 大类共 72 个节点标记（星期、优先级、任务、旗帜、星星、人像、符号），每类互斥且单节点最多 4 个。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalogSection(deps, 'markers', signal)
			const categories = Array.isArray(remote?.categories) ? remote.categories : CANVAS_SPEC.markers.categories
			const items = Array.isArray(remote?.items) ? remote.items : CANVAS_SPEC.markers.items

			const payload = {
				source: remote ? 'server' : 'fallback',
				specVersion: remote?.specVersion ?? CANVAS_SPEC.specVersion,
				sha256: remote?.sha256 ?? CANVAS_SPEC.sha256,
				totalCategories: categories.length,
				totalItems: items.length,
				categories,
				items
			}

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	addResource(
		'gimimind-catalog-styles',
		'gimimind://catalog/styles',
		{
			title: 'GimiMind 节点与画布样式枚举目录',
			description: '返回字体、字号、填充纹理、边框样式与宽度、分支线型与箭头、编号类型及画布背景纹理等全量样式白名单。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalogSection(deps, 'styles', signal)
			const styles = remote?.styles && typeof remote.styles === 'object' ? remote.styles : CANVAS_SPEC.styles

			const payload = {
				source: remote ? 'server' : 'fallback',
				specVersion: remote?.specVersion ?? CANVAS_SPEC.specVersion,
				sha256: remote?.sha256 ?? CANVAS_SPEC.sha256,
				styles
			}

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	addResource(
		'gimimind-catalog-assets',
		'gimimind://catalog/assets',
		{
			title: 'GimiMind 贴纸与插画资产分类摘要',
			description: '返回内置贴纸与插画的分类列表与数量，具体分页条目请按模板 gimimind://catalog/assets/{kind}/{category} 读取。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalogSection(deps, 'assets', signal)
			const payload = remote
				? { source: 'server', ...remote }
				: {
					source: 'fallback',
					specVersion: CANVAS_SPEC.specVersion,
					sha256: CANVAS_SPEC.sha256,
					section: 'assets',
					uriTemplate: 'gimimind://catalog/assets/{kind}/{category}',
					stickers: {
						total: CANVAS_SPEC.assets.stickers.items.length,
						categories: CANVAS_SPEC.assets.stickers.categories
					},
					illustrations: {
						total: CANVAS_SPEC.assets.illustrations.items.length,
						categories: CANVAS_SPEC.assets.illustrations.categories
					}
				}
			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	const assetsTemplateMeta = {
		uriTemplate: 'gimimind://catalog/assets/{kind}/{category}',
		name: 'gimimind-catalog-assets-category',
		title: 'GimiMind 贴纸与插画分类分页目录',
		description: '按 kind（sticker | illustration）和 category 分页返回合法 assetKey、中文标签与默认尺寸，支持 ?page=&pageSize= 分页参数。',
		mimeType: 'application/json'
	}

	server.registerResource(
		assetsTemplateMeta.name,
		new ResourceTemplate(assetsTemplateMeta.uriTemplate, { list: undefined }),
		{
			title: assetsTemplateMeta.title,
			description: assetsTemplateMeta.description,
			mimeType: assetsTemplateMeta.mimeType
		},
		async (uri, variables, { signal }) => {
			const kind = String(variables.kind ?? '').trim()
			const rawCategory = String(variables.category ?? '').trim()
			const category = rawCategory.split('?')[0]
			const pageParam = uri.searchParams.get('page')
			const pageSizeParam = uri.searchParams.get('pageSize')
			const page = pageParam && /^\d+$/.test(pageParam) ? Math.max(1, Number(pageParam)) : 1
			const pageSize = pageSizeParam && /^\d+$/.test(pageSizeParam) ? Math.min(100, Math.max(1, Number(pageSizeParam))) : 50
			const remote = await fetchRemoteCatalogAssetsCategory(deps, kind, category, page, pageSize, signal)
			let payload: Record<string, unknown>
			if (remote) {
				payload = { source: 'server', ...remote }
			} else {
				if (kind !== 'sticker' && kind !== 'illustration') {
					throw new GimiMindApiError({ status: 400, errorCode: 'INVALID_ENUM', message: `不支持的资产类别：${kind}` })
				}
				const group = kind === 'sticker' ? CANVAS_SPEC.assets.stickers : CANVAS_SPEC.assets.illustrations
				const catMeta = group.categories.find(item => item.category === category)
				if (!catMeta) {
					throw new GimiMindApiError({ status: 400, errorCode: 'INVALID_ENUM', message: `不支持的资产分类：${category}` })
				}
				const filtered = group.items.filter(item => item.category === category)
				const start = (page - 1) * pageSize
				const slice = filtered.slice(start, start + pageSize)
				payload = {
					source: 'fallback',
					specVersion: CANVAS_SPEC.specVersion,
					sha256: CANVAS_SPEC.sha256,
					kind,
					category,
					label: catMeta.label,
					total: filtered.length,
					page,
					pageSize,
					hasMore: start + slice.length < filtered.length,
					items: slice.map(item => ({
						assetKey: item.assetKey,
						label: item.label,
						categoryLabel: item.categoryLabel,
						width: item.width,
						height: item.height
					}))
				}
			}
			return {
				contents: [
					{
						uri: uri.href,
						mimeType: 'application/json',
						text: JSON.stringify(payload, null, 2)
					}
				]
			}
		}
	)

	server.server.setRequestHandler(ListResourcesRequestSchema, async (_request, extra) => {
		const flags = await getCatalogFeatureFlags(deps, extra?.signal)
		return {
			resources: registeredList.filter(item => {
				if (C1_RESOURCE_URIS.has(item.uri)) return flags.canvasSpec
				if (C2_MEDIA_RESOURCE_URIS.has(item.uri)) return flags.canvasC2Media
				return true
			})
		}
	})

	server.server.setRequestHandler(ListResourceTemplatesRequestSchema, async (_request, extra) => {
		const flags = await getCatalogFeatureFlags(deps, extra?.signal)
		return {
			resourceTemplates: flags.canvasC2Media ? [assetsTemplateMeta] : []
		}
	})
}
