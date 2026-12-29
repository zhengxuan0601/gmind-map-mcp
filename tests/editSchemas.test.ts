import { describe, expect, it } from 'vitest'
import { createFlowchartInputShape, createMindmapInputShape, flowchartOperationSchema, mindMapTreeNodeSchema } from '../src/tools/schemas.js'

describe('editor input contracts', () => {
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
