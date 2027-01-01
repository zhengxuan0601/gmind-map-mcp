import canvasSpecJson from './canvasSpec.json' with { type: 'json' }

export interface CanvasSpecStructureFamily {
	family: string
	label: string
	variants: string[]
	roughVariants: string[]
	directions: string[]
	allowedDirections: string[]
	disabledNodeStyleFields: string[]
}

export interface CanvasSpecThemeFamily {
	family: string
	label: string
	legacy: boolean
	flowchartOnly: boolean
	variants: string[]
}

export interface CanvasSpecShapeItem {
	key: string
	label: string
}

export interface CanvasSpecMarkerCategory {
	type: string
	label: string
	count: number
}

export interface CanvasSpecMarkerItem {
	type: string
	icon: string
	name: string
}

export interface CanvasSpecAssetCategory {
	category: string
	label: string
	count: number
}

export interface CanvasSpecAssetItem {
	assetKey: string
	category: string
	categoryLabel: string
	label: string
	url: string
	width: number
	height: number
}

export interface CanvasSpec {
	specVersion: string
	sha256: string
	structures: {
		families: CanvasSpecStructureFamily[]
		all: string[]
		childrenLayoutValues: string[]
	}
	themes: {
		families: CanvasSpecThemeFamily[]
		all: string[]
	}
	shapes: {
		mindmap: CanvasSpecShapeItem[]
		flowchart: CanvasSpecShapeItem[]
		summaryTopic: string[]
	}
	markers: {
		categories: CanvasSpecMarkerCategory[]
		items: CanvasSpecMarkerItem[]
	}
	assets: {
		stickers: { categories: CanvasSpecAssetCategory[]; items: CanvasSpecAssetItem[] }
		illustrations: { categories: CanvasSpecAssetCategory[]; items: CanvasSpecAssetItem[] }
	}
	styles: {
		fontFamilies: Array<{ label: string; value: string }>
		fontSizes: number[]
		fillPatterns: string[]
		strokeStyles: string[]
		strokeWidths: number[]
		strokePatterns: string[]
		textDecorations: string[]
		textDirections: string[]
		aligns: string[]
		branchShapes: string[]
		edgeLineWidths: number[]
		taperedLineWidths: string[]
		lineEndJoins: string[]
		relationLineShapes: string[]
		relationPointShapes: string[]
		summaryLineShapes: string[]
		canvasAreaRadii: number[]
		backgroundTextures: {
			mindmap: Array<{ label: string; value: string }>
			flowchart: Array<{ label: string; value: string }>
		}
		serialTypes: string[]
		serialLevels: number[]
		resettableNodeStyleFields: string[]
	}
}

export const CANVAS_SPEC = canvasSpecJson as CanvasSpec
