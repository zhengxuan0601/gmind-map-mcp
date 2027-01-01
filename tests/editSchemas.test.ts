import { FLOWCHART_SHAPES, FLOWCHART_SHAPE_NAMES } from '../src/catalog/defaultCatalog.js'
import { describe, expect, it } from 'vitest'
import { createFlowchartInputShape, createMindmapInputShape, flowchartOperationSchema, mindMapTreeNodeSchema } from '../src/tools/schemas.js'

describe('editor input contracts', () => {
	it('accepts every catalog shape for creation and both node operations', () => {
		expect(FLOWCHART_SHAPE_NAMES).toHaveLength(107)
		expect(new Set(FLOWCHART_SHAPE_NAMES).size).toBe(FLOWCHART_SHAPE_NAMES.length)
		expect(FLOWCHART_SHAPE_NAMES).toEqual(expect.arrayContaining([
			'trapezoid', 'horizontalCylinder', 'doubleCircle', 'timer', 'messageEnvelope', 'gear', 'flowchartTree',
			'standardDisplay', 'singleCutCard', 'collate', 'sequentialData', 'doubleRect', 'horizontalDivider', 'verticalDivider'
		]))
		const nodes = FLOWCHART_SHAPES.map(({ shape, usage, label }) => {
			expect(usage).not.toBe('流程图节点')
			expect(label).toMatch(/[一-龥]/)
			return { id: shape, text: label, shape }
		})
		expect(createFlowchartInputShape.nodes.parse(nodes)).toEqual(nodes)
		for (const node of nodes) {
			for (const type of ['addNode', 'updateNode']) {
				expect(flowchartOperationSchema.parse({ type, ...node })).toEqual({ type, ...node })
			}
		}
		for (const shape of ['simpleListBlock', 'simpleTableBlock', 'bad', 'Timer']) {
			const node = { id: 'a', text: 'X', shape }
			expect(createFlowchartInputShape.nodes.safeParse([node]).success).toBe(false)
			expect(flowchartOperationSchema.safeParse({ type: 'updateNode', ...node }).success).toBe(false)
		}
		for (const shape of [...FLOWCHART_SHAPE_NAMES, 'underline']) {
			expect(mindMapTreeNodeSchema.safeParse({ text: 'Root', customStyle: { shape } }).success).toBe(true)
		}
		expect(mindMapTreeNodeSchema.safeParse({ text: 'Root', customStyle: { shape: '   ' } }).success).toBe(false)
	})

	it('retains edge aliases and explicit lane removal', () => {
		for (const op of [{ type: 'addEdge', id: 'edge', from: 'a', to: 'b' }, { type: 'updateNode', id: 'a', laneId: null }]) {
			expect(flowchartOperationSchema.parse(op)).toEqual(op)
		}
	})

	it('matches name storage limits and rejects unexpected nested properties', () => {
		for (const shape of [createMindmapInputShape, createFlowchartInputShape]) {
			expect(shape.name.safeParse('x'.repeat(65)).success).toBe(false)
			expect(shape.name.safeParse('  ').success).toBe(false)
		}
		expect(mindMapTreeNodeSchema.safeParse({ text: 'Root', children: [{ text: 'A', _id: 'ignored' }] }).success).toBe(false)
	})
})
