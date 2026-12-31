# 第三期（C3）详细设计：自由几何、高级容器与流程图完整化

[总计划](plan.md) · [跨仓契约](contracts.md) · [上一期 C2](phase2Design.md) · [测试用例](testCases.md)

**直接复制**　[开发提示词](#开发提示词) · [独立审查提示词](#独立审查提示词) · [并行开发附加指令](plan.md#并行开发提示词) · [续做提示词](plan.md#续做提示词)

**交付场景**　AI 可在思维导图中创建并编排独立自由主题、画布区域与矩阵表头行列；在流程图中像人工编辑器一样完整控制节点的样式、坐标、宽高、旋转、层级 `zIndex`、富内容、区块行（Compartment）、多泳池/泳道样式与折叠，并可在超大画布下安全做局部编辑。

**功能开关（`mcp.features`，默认全 `false`）**：`canvasC3FreeTopic`、`canvasC3Container`、`canvasC3FlowchartFull`。

---

## C3A　思维导图自由 / 独立主题

前端自由主题作为带 `pos: { x, y }` 的子节点挂在 `rootTopic.children` 下，拥有独立子树、独立 `skeleton` 与 `direction`。

### 操作设计（`edit_mindmap`，开关 `canvasC3FreeTopic`）

| 操作类型 | 参数设计 | 行为与约束 |
|---|---|---|
| `addFreeTopic` | `{ type: 'addFreeTopic', id, text, pos: { x, y }, skeleton?, direction?, properties? }` | 在 `rootTopic.children` 末尾挂载独立主题节点，校验有限数值坐标（`-50000..50000`）；`skeleton` 与 `direction` 查 Canvas Spec，缺省沿用前端自由主题默认规则；`id` 写入 `idMapping` |
| `updateFreeTopic` | `{ type: 'updateFreeTopic', id, pos?: { x, y }, skeleton?: string \| null, direction?: string \| null }` | 仅允许作用于已有自由主题（含 `pos` 的根直接子节点）；更新坐标、独立结构或方向 |
| `detachToFreeTopic` | `{ type: 'detachToFreeTopic', id, pos: { x, y } }` | 将普通非根节点（含子树）脱离原父节点转为自由主题，若原节点有 `childrenLayout` 按前端 `convertChildrenLayoutToFreeSkeleton` 规则转换；原分支有范围覆盖物按 `rangePolicy` 处理 |
| `attachFreeTopic` | `{ type: 'attachFreeTopic', id, parentId, index }` | 将自由主题（含子树）挂回指定父节点成为普通主题，删除 `pos` 并按前端 `convertFreeSkeletonToChildrenLayout` 规则转换 `skeleton` |

- 读接口 `get_diagram(include: ['geometry'])` 标注 `isFreeTopic: true` 并返回 `pos`、`skeleton`、`direction`。

---

## C3B　导图画布区域与矩阵图行列编辑

开关：`canvasC3Container`。

### 1. 画布区域（CanvasArea，导图与流程图统一契约）

对齐前端 [CanvasAreaStyle.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/CanvasAreaStyle.vue) 与 `canvasArea.js`：

| 操作类型 | 参数设计 | 行为与约束 |
|---|---|---|
| `addCanvasArea` | `{ type: 'addCanvasArea', id?, title?, bounds?: { x, y, width, height }, nodeIds?: string[], style?, zIndex? }` | 导图支持显式 `bounds` 或按 `nodeIds`（自由主题/流程图节点）自动外扩计算；流程图兼容既有 `addGroup` |
| `updateCanvasArea` | `{ type: 'updateCanvasArea', id, title?, bounds?, nodeIds?, style?, resetStyle?, layerAction?: 'top'\|'bottom'\|'up'\|'down' }` | `style` 支持：`stroke`（6/8 位 Hex）、`strokeWidth`（`1\|2\|3\|5\|8`）、`strokeStyle`（7 种 `strokePatterns`）、`fill`（6/8 位 Hex）、`radius`（`0\|4\|8\|12\|16\|24`）、`isAnimated`（boolean）；`layerAction` 调整相对 `zIndex`（保持在普通节点之下或按前端层级规则） |
| `deleteCanvasArea` | `{ type: 'deleteCanvasArea', id }` | 删除画布区域，强制预演确认，不影响内部节点 |

### 2. 矩阵图行列编辑（`matrixHeader`）

对齐前端 [element.js](file:///d:/projects/gmind-map-front/src/pages/mind-map/config/context-menu/element.js) 与 `utils/matrix.js`（仅当画布 `skeleton` 属于 `matrix-*` 时放行，否则返回 `400 INVALID_MATRIX_OPERATION`）：

```json
{
  "type": "matrixHeader",
  "id": "mh_1",
  "action": "insertBefore | insertAfter | rename | movePrev | moveNext | delete",
  "headerIndex": 1,
  "title": "第二阶段"
}
```

- 严格遵循 `matrix.js` 的行列数据结构与 `row / column` 方向语义（`row` 矩阵表头为列、`column` 矩阵表头为行）。
- `delete` 当表头总数 `<= 1` 时拒绝返回 `400 INVALID_MATRIX_OPERATION`；删除表头会联动处理对应维度单元格，强制 `dryRun + planId` 预演并在 `open-patch` 保存完整快照支持撤销。

---

## C3C　流程图单节点与连线完整能力

开关：`canvasC3FlowchartFull`（扩展 `edit_flowchart`，既有 `addNode / updateNode / deleteNode / addEdge / updateEdge / deleteEdge / relayout` 100% 向后兼容）。

### 1. 流程图单节点全能力扩展（`addNode` / `updateNode`）

| 能力域 | 新增可选字段 | 校验与行为 |
|---|---|---|
| **几何与层级** | `pos?: { x, y }`<br>`width?: number`<br>`height?: number`（写入 `customStyle.flowchartHeight`，`null` 恢复自适应）<br>`rotation?: number`（角度 `-360..360`，规范化为 `[0, 360)`）<br>`layerAction?: 'top'\|'bottom'\|'up'\|'down'` 或 `zIndex?: number` | 坐标/尺寸须为有限正数，宽/高上限 `4000px`；带显式 `pos` 且 `autoRelayout=false` 时精确落点不重排 |
| **节点样式** | `customStyle?: FlowchartNodeStyle \| null`<br>`resetStyle?: boolean` | 补齐前端 `NodeStyleSet.vue` 流程图模式全字段：`backgroundColor`、`fillPattern`、`shape`（100+ 白名单 + `text` / `title` 预设）、`width`、`flowchartHeight`、`fontFamily`、`fontSize`、`fontWeight`、`fontStyle`、`textDecoration`、`textColor`、`textDirection`、`align`、`strokeColor`、`strokeStyle`、`strokeWidth` |
| **节点内容** | `textRuns`、`comment` / `commentMarkdown`、`annotation`、`tag`、`tagLayout`、`link`、`marks` / `marksPatch`、`isTask` 及完整任务字段、`latex`、`image` | 直接复用 C1/C2 同一套校验与写入引擎（不重复造轮子），让流程图图形与导图节点具备同等富内容能力 |
| **批量与复制** | `duplicateNode`、`copyNodeStyle` | 克隆单个或多个流程图图形（自动偏移坐标防完全重叠）或复用节点样式 |

### 2. 流程图连线全能力扩展（`addEdge` / `updateEdge` / `reverseEdge` / `resetEdgeRoute`）

- `addEdge` / `updateEdge` 新增可选字段：
  - `style`：对齐 [RelationLineStyle.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/RelationLineStyle.vue)（`lineShape`、`lineWidth`、`startPointShape`、`endPointShape`、`lineColor`、`lineStyle` 7 种虚实线、`isRough`、`isAnimated`、`fontFamily`、`fontSize`、`textColor`），及 `resetStyle: true`。
  - `sourcePort` / `targetPort`：`'top' | 'right' | 'bottom' | 'left'`，显式锁定连线接入端口（不传则继续由引擎自动选朝向端口）。
  - `sourceController` / `targetController`：`{ x, y }`（可选手工折点控制偏移）。
- 新增 `reverseEdge`：`{ type: 'reverseEdge', edgeId, from }`（反转方向并迁移所属源节点）。
- 新增 `resetEdgeRoute`：`{ type: 'resetEdgeRoute', edgeId, from }`（清除手工控制点恢复自动正交走线）。
- 支持 `deleteStepAndReconnect`：`{ type: 'deleteStepAndReconnect', id }`（对齐前端「删除此步骤并接回」，单入边单出边节点删除后自动直连前驱与后继，强制预演）。

---

## C3D　流程图区块节点（Compartment Block）

对齐前端 [compartmentBlock.js](file:///d:/projects/gmind-map-front/src/pages/mind-map/utils/compartmentBlock.js) 与 `compartmentPresets.js`（如 UML 类图、SysML Block、表格分区块）：

| 操作类型 | 参数设计 | 行为与约束 |
|---|---|---|
| `addCompartmentNode` | `{ type: 'addCompartmentNode', id, text, preset?: 'default'\|'sysmlBlock', stereotype?, pos?, laneId?, sections?: CompartmentSectionInput[] }` | 创建 `shape: 'compartmentBlock'` 节点，初始化 `compartmentBlock: { stereotype, sections }`，每行分配稳定 `id` |
| `updateCompartment` | `{ type: 'updateCompartment', nodeId, stereotype?, sectionOps: SectionOp[] }` | `sectionOps` 支持：`addSection`（`type: 'group'\|'row'`、`text`、`textRuns?`、`height?`、`customStyle?`、`index?`）、`updateSection`（改文案/高度/13 项 `compartmentRowStyleFields` 样式）、`moveSection`、`deleteSection`。仅允许作用于 `compartmentBlock` 节点，否则报 `400 INVALID_COMPARTMENT_OPERATION` |

---

## C3E　多泳池与泳道完整能力

解除当前 `ServerFlowchartEngine`“仅支持单泳池、只能增改删泳道标题”的限制，对齐 [SwimlaneStyle.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/SwimlaneStyle.vue)：

| 操作类型 | 参数设计 | 行为与约束 |
|---|---|---|
| `addPool` | `{ type: 'addPool', id, title, orientation: 'vertical'\|'horizontal', kind?: 'swimlane'\|'compartmentPool', pos?: { x, y }, lanes: [{ id, title, size? }], style? }` | 支持在同一流程图创建多个泳池或区块池（单画布上限 6 个泳池，每池 1–10 条泳道），自动避免与现有泳池初始重叠 |
| `updatePool` | `{ type: 'updatePool', poolId, title?, vertical?, pos?, length?, header?, style?, resetStyle? }` | `style` 完整覆盖：`headerFill`、`fill`、`stroke`、`strokeWidth`（`0\|1\|2\|3\|5\|8`）、`lineStyle`（7 种）、`radius`、`divider`、`dividerWidth`、`dividerStyle`、`fontFamily`、`fontSize`、`text`、`bold`、`italic`、`strikethrough`、`align`、`textDirection` |
| `deletePool` | `{ type: 'deletePool', poolId }` | 删除整个泳池并解除内部节点 `swimlaneId` 绑定（不删节点），强制预演确认 |
| `addLane`（扩展） | 兼容原入参，新增可选 `poolId`、`index`、`size` | 多泳池时必须显式传 `poolId`，单泳池缺省默认指向唯一泳池（保持完全向后兼容） |
| `updateLane`（新增） | `{ type: 'updateLane', laneId, title?, size?, collapsed?: boolean, style?, resetStyle? }` | 支持修改泳道标题、宽度/高度（`80..1200`）、折叠/展开状态、泳道级样式（`fontFamily`、`fontSize`、`textColor`、`fill`、`headerFill`、`bold`、`italic`、`strikethrough`、`align`、`textDirection`） |
| `reorderLanes` | `{ type: 'reorderLanes', poolId, laneIds: string[] }` | 调整泳池内泳道顺序并同步更新成员节点横向/纵向偏移 |

---

## C3F　布局衔接、超限画布分级放开与 G-C3 验收

1. **读接口扩展**：`get_diagram` 新增 `include: ['geometry', 'containers']`，返回自由主题位置、流程图节点几何/旋转/层级、连线端口与控制点、完整 `canvasAreas`、`swimlanes`（含多泳池及样式）、`compartmentBlock`、矩阵表头元数据。
2. **与 V0.4 局部布局/视觉预览无缝衔接**：
   - C3 的显式几何编辑与 V0.4 `relayout(scope, lockedNodeIds)` 共用同一套坐标与泳池数据结构；当 V0.4 启用时，AI 可先用 C3 做精细内容/样式/容器编辑，再调 V0.4 局部布局和 `preview_diagram` 视觉核验；V0.4 未启用时，C3 所有显式坐标与旧 `relayout` 独立可用。
3. **超限画布（`largeEdit`）分级策略**：
   - 在 `mcp.features.largeEdit=true` 且 `canvasC3FlowchartFull / canvasC1Node` 开启时，放宽超限画布（导图 >300 节点或 >12 层、流程图 >120 节点或 >240 边，整图 ≤5 MiB）只读/仅改名限制：允许单批 ≤50 操作、净增节点 ≤20 的样式修改、属性更新、覆盖物样式与小批量增补，仍禁止 `autoRelayout=true` 全图重排。
4. **关口 G-C3 验收项**：详见 [testCases.md](testCases.md) 中 `TC-C3-01` 至 `TC-C3-12` 及 `TC-REG-09` 至 `TC-REG-10`。

---

## 开发提示词

复制下方整段到开发会话。需要多 Agent 并行时，在末尾追加 [并行开发附加指令](plan.md#并行开发提示词)。

```text
请直接实施 GimiMind MCP 画布全能力覆盖「第三期（C3）」，完成 C3A 至 C3F 的开发、测试与三仓隔离联调。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
先阅读各仓库适用的 AGENTS.md、plan.md、contracts.md、phase3Design.md、testCases.md 及 progress.md。确认第一期（G-C1）与第二期（G-C2）已满足后再推进本期。文档里的其他提示词仅供复制，不自动执行。

核心红线：
1. 所有本期新增能力受 mcp.features 开关（canvasC3FreeTopic、canvasC3Container、canvasC3FlowchartFull，默认全 false）隔离；开关关闭时既有 V0.1/V0.2/V0.3、C1、C2 行为必须零变化。
2. 既有流程图操作（addNode/updateNode/deleteNode/addEdge/updateEdge/deleteEdge/addLane/renameLane/deleteLane/addGroup/updateGroup/deleteGroup/relayout）必须保持 100% 向后兼容。
3. 所有几何数值必须做有限数与合理范围校验，禁止 NaN/Infinity 或异常超大尺寸破坏前端 SVG 渲染。

实施范围：
- C3A：在 edit_mindmap 实现 addFreeTopic、updateFreeTopic、detachToFreeTopic、attachFreeTopic，严格对齐前端 childrenLayout 与自由主题 skeleton 互转规则。
- C3B：实现导图/流程图统一的 addCanvasArea/updateCanvasArea/deleteCanvasArea（含完整样式与层级）及矩阵图 matrixHeader（insertBefore/insertAfter/rename/movePrev/moveNext/delete，禁止删最后一行/列）。
- C3C：扩展 edit_flowchart 单节点支持 pos/width/height/rotation/zIndex/layerAction、全量流程图节点样式、复用 C1/C2 富内容（textRuns/备注/标注/标签/任务/公式/图片）、duplicateNode/copyNodeStyle；扩展连线支持完整样式、显式端口与控制点、reverseEdge、resetEdgeRoute、deleteStepAndReconnect。
- C3D：实现流程图区块节点 addCompartmentNode 与 updateCompartment（分组/行增删改排、行高与 13 项行样式），严格对齐前端 compartmentBlock.js。
- C3E：实现多泳池与泳道完整编辑（addPool/updatePool/deletePool/updateLane/reorderLanes，兼容旧 addLane 扩展 poolId/index/size），对齐前端 SwimlaneStyle.vue 全部样式与折叠状态。
- C3F：扩展 get_diagram(include=['geometry','containers'])、完善 compareMaps 与 open-patch 对容器/几何/多泳池的精确撤销，落地 largeEdit 分级放开策略。

每完成一个模块即补齐单测并维护三仓一致的 tests/fixtures/c3.json。完成后执行 contracts.md 第 7 节三仓回归命令，在隔离环境验收 TC-C3-01 至 TC-C3-12 及 TC-REG-09 至 TC-REG-10，更新 progress.md。不要操作生产环境、不发布、不提交或推送 Git。完成后停在第三期。
```

## 独立审查提示词

建议在新会话中复制下方整段，对第三期实现进行独立审查与修复。

```text
请独立审查并修复 GimiMind MCP 画布全能力覆盖「第三期（C3）」的实现。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
阅读各仓库适用的 AGENTS.md、plan.md、contracts.md、phase3Design.md、testCases.md 和 progress.md。独立核对三仓源码、Yjs 序列化夹具与隔离环境实测证据。

重点审查与反例核验：
1. 几何与渲染安全（一票阻断）：输入 NaN/Infinity/超界坐标、负宽高、非法旋转角、非矩阵画布调用 matrixHeader、非区块节点调用 updateCompartment、删除矩阵唯一表头，必须全部精准拦截并零副作用。
2. 自由主题互转一致性：验证普通分支 detachToFreeTopic 后再 attachFreeTopic，子节点、childrenLayout/skeleton 与样式不丢失，浏览器打开无错位或报错。
3. 流程图全能力与多泳池：在真实浏览器打开包含 2 个泳池（含折叠泳道与自定义样式）、区块节点（多分组多行样式）、带旋转角与图片/任务的流程图节点、带自定义箭头/虚线/动画的连线的画布，核对前端渲染、拖拽与协同编辑完全正常；验证 deleteStepAndReconnect 和 reverseEdge 可预演且可无损撤销。
4. 兼容与回退：单泳池下不传 poolId 调用旧 addLane 仍正常；关闭 C3 开关后新操作全部返回 FEATURE_UNAVAILABLE，既有 V0.1/V0.2/V0.3/C1/C2 回归零失败。
5. 大画布分级策略：在 350 节点导图开启 largeEdit 后，验证允许局部改样式和小批量新增（≤20），但超 50 操作、净增 >20 节点或触发全图重排仍被拒绝。

对确认的问题保留复现证据，最小修复并补回归测试，重跑三仓回归命令。将报告写入 docs/mcp-canvas-full-capability/phase3Review.md 并更新 progress.md 给出 G-C3 结论。只在隔离环境测试，不操作生产、不发布、不提交或推送 Git。
```
