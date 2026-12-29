import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
	ALL_THEMES,
	FLOWCHART_DIRECTIONS,
	FLOWCHART_SHAPES,
	STRUCTURE_FAMILIES,
	THEME_FAMILIES
} from '../catalog/defaultCatalog.js'
import type { GimiMindApiClient, OpenCatalogResponse } from '../client/apiClient.js'
import { logger } from '../utils/logger.js'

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

export function registerResources(server: McpServer, deps: ResourceRegistryDependencies): void {
	server.registerResource(
		'gimimind-catalog-structures',
		'gimimind://catalog/structures',
		{
			title: 'GimiMind 思维导图结构族目录',
			description: '返回 GimiMind 支持的 7 大思维导图结构族、合法 skeleton 枚举及适用场景建议。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalog(deps, signal)
			const remoteFamilies = remote?.structures ?? STRUCTURE_FAMILIES.map(item => item.family)
			const familyByKey = new Map(STRUCTURE_FAMILIES.map(item => [item.family, item]))

			const families = remoteFamilies.map(family => {
				const known = familyByKey.get(family)
				if (known) {
					return known
				}
				return {
					family,
					label: family,
					description: '服务端新增结构族',
					recommendedFor: '通用场景',
					variants: ['defaultSkeleton'],
					exampleStructures: [`${family}-defaultSkeleton`]
				}
			})

			const payload = {
				source: remote ? 'server' : 'fallback',
				structureFamilies: remoteFamilies,
				families,
				allowedStructures: families.flatMap(item => item.variants.map(variant => `${item.family}-${variant}`))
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

	server.registerResource(
		'gimimind-catalog-themes',
		'gimimind://catalog/themes',
		{
			title: 'GimiMind 主题目录',
			description: '返回 GimiMind 支持的 24 套主题家族及全部合法主题变体标识（如 forest-0、aurora-0）。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalog(deps, signal)
			const themes = remote?.themes ?? ALL_THEMES
			const grouped = new Map<string, string[]>()
			for (const theme of themes) {
				const [family] = theme.split('-')
				const list = grouped.get(family) ?? []
				list.push(theme)
				grouped.set(family, list)
			}

			const familyMetaByKey = new Map(THEME_FAMILIES.map(item => [item.family, item]))
			const families = Array.from(grouped.entries()).map(([family, variants]) => {
				const known = familyMetaByKey.get(family)
				return {
					family,
					label: known?.label ?? family,
					tone: known?.tone ?? '自定义主题',
					recommendedFor: known?.recommendedFor ?? '通用场景',
					variants
				}
			})

			const payload = {
				source: remote ? 'server' : 'fallback',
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

	server.registerResource(
		'gimimind-catalog-flowchart-shapes',
		'gimimind://catalog/flowchart-shapes',
		{
			title: 'GimiMind 流程图形状与方向目录',
			description: '返回 GimiMind 流程图支持的全部形状白名单、分类说明及排版方向枚举（TB/LR/BT/RL）。',
			mimeType: 'application/json'
		},
		async (uri, { signal }) => {
			const remote = await fetchRemoteCatalog(deps, signal)
			const shapeNames = remote?.flowchartShapes ?? FLOWCHART_SHAPES.map(item => item.shape)
			const directions = remote?.directions ?? [...FLOWCHART_DIRECTIONS]
			const metaByShape = new Map(FLOWCHART_SHAPES.map(item => [item.shape, item]))

			const shapes = shapeNames.map(shape => {
				const known = metaByShape.get(shape)
				return known ?? {
					shape,
					category: 'basic' as const,
					label: shape,
					usage: '流程图节点'
				}
			})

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
}
