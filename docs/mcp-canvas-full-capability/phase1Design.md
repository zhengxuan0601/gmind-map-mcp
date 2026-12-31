# 第一期（C1）详细设计：Canvas Spec、单节点纯数据全覆盖、画布配置与多画布管理

[总计划](plan.md) · [跨仓契约](contracts.md) · [下一期 C2](phase2Design.md) · [测试用例](testCases.md)

**直接复制**　[开发提示词](#开发提示词) · [独立审查提示词](#独立审查提示词) · [并行开发附加指令](plan.md#并行开发提示词) · [续做提示词](plan.md#续做提示词)

**交付场景**　AI 在多画布文档中新建第二张树表格或矩阵画布，为单节点配置完整样式、LaTeX 公式、72 类标记（含单删）、自动编号、子分支混合结构、任务变更说明与明细展示，统一调整画布背景纹理/紧凑布局/水印，并可安全预演与单次撤销；关闭 C1 开关时现有能力零变化。

**功能开关（`mcp.features`，默认全 `false`）**：`canvasSpec`、`canvasC1Node`、`canvasC1Canvas`、`canvasC1Sheet`。

---

## C1A　共享 Canvas Spec 与动态目录体系

### 1. 生成与同步机制
- **F** 新增脚本 `scripts/exportCanvasSpec.mjs`，从以下现有配置文件确定性提取并输出标准化 `canvasSpec.json`（按 key 字典序排序，确保跨机器哈希一致）：
  - 结构：`src/pages/mind-map/config/layout/skeleton.js`、`structureOptions.js`、`utils/structure.js`、`utils/treeTable.js`、`utils/matrix.js`
  - 主题：`src/pages/mind-map/config/theme/theme.js`（全量 30+ 组，兼容旧键）
  - 图形：`src/pages/mind-map/config/node/shape.js`（区分 `mindMapShapes`、`flowchartShapes`、`summaryTopicShapes`）
  - 标记：`src/pages/mind-map/config/marker/markIcons.js`、`weekMarkers.js`（7 大类共 72 项）
  - 样式：`src/pages/mind-map/config/index.js`、`canvas/backgroundTexture.js`、`utils/strokePatterns.js`、`node/serialNumber.js`
  - 贴纸与插画目录骨架（为 C2 预留 `assets.stickers` / `assets.illustrations` 键值索引）
- **三仓落盘路径**：
  - F：`src/pages/mind-map/config/canvasSpec.json`
  - S：`src/module/open/spec/canvasSpec.json`（配 `canvas-spec.service.ts` 加载与查表）
  - M：`src/catalog/canvasSpec.json`（供离线 Resources 与测试使用）
- **CI 校验**：三仓测试分别校验本地 `canvasSpec.json` 结构完整且与内置元数据一致；发布清单核对三份文件 SHA-256 相同。

### 2. Catalog 接口与 MCP Resources
- **S** 扩展 `GET /api/v1/open/catalog`（向后保留既有 `structures`、`themes`、`flowchartShapes` 字段，新增 `specVersion` 及可选分段参数 `?section=structures|themes|mindmapShapes|flowchartShapes|markers|styles`）。
- **M** `src/resources/registerResources.ts` 保留既有 3 个资源不变，新增 3 个只读资源：
  - `gimimind://catalog/mindmap-shapes`
  - `gimimind://catalog/markers`
  - `gimimind://catalog/styles`
- **契约隔离**：`ai-editor-contract.ts` 保留原有 `aiChat` 校验档位不变；新增 `openV2` 校验器基于 `CanvasSpecService` 执行校验，网页端 AI 聊天零影响。

---

## C1B　单节点纯数据操作与完整样式

在 `edit_mindmap`（`/api/v1/open/v2/minds/:mindId/operations`）与 `create_mindmap.tree` 中增量扩展（仅在 `canvasC1Node=true` 时放行，否则新字段/新操作报 `FEATURE_UNAVAILABLE`）：

### 1. 节点结构操作扩展

| 操作类型 | 参数设计 | 行为与约束 |
|---|---|---|
| `delete`（扩展可选字段） | `{ type: 'delete', id, mode?: 'subtree' \| 'onlySelf' }` | 默认 `subtree`（保持兼容）。`mode: 'onlySelf'` 仅删除当前非根节点，将其 `children` 原序提升插入到原父节点当前下标位置；若节点关联概要/外框或子节点含受保护范围，按父子新关系校验，无法安全保留时拒绝并提示先处理概要/外框。仍强制 `risky` 预演 |
| `duplicate`（新增） | `{ type: 'duplicate', id, targetParentId?, index?, newRootId, deep?: boolean }` | 默认 `deep: true` 深拷贝整棵子树（排除根节点作为源）；`deep: false` 仅复制单节点（不含子节点）。自动重生成所有节点 `_id` 并记录 `newRootId → realId` 于 `idMapping`；内部 `topiclink` 和 `relations` 自动重映射到副本新 ID，指向外部的 `topiclink` 保留原值。复制后校验总节点数与深度上限 |
| `resetStyle`（新增） | `{ type: 'resetStyle', id }` | 清除该节点 `customStyle` 下可重置样式（对齐前端 `COULDRESETFILEDS` + `fillPattern` + `shape` + `branch` + `lineEndJoin` + `dot` + `align` + `width`），对树表格/矩阵自动跳过受限字段 |
| `copyStyle`（新增） | `{ type: 'copyStyle', sourceId, targetIds: string[] }` | 将 `sourceId` 的 `customStyle` 过滤结构允许项后复制到 `targetIds`（最多 50 个目标节点），避免 AI 重复拼写大段样式 JSON |

### 2. 单节点完整样式（`properties.customStyle`）

兼容既有 8 字段，完整补齐前端 [NodeStyleSet.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/NodeStyleSet.vue) 全部样式字段（所有字段均允许传 `null` 清除以回退主题默认）：

| 分组 | 字段名 | 类型与校验 | 结构互斥规则 |
|---|---|---|---|
| **外观** | `backgroundColor` | 6/8 位 Hex（`#RRGGBB` / `#RRGGBBAA`） | 通用 |
| | `fillPattern` | `solid` / `solid-hand-drawn` / `hachure` / `hachure-thin` / `crossing-thin` | 树表格/矩阵禁用（报 `STYLE_FIELD_FORBIDDEN`） |
| | `shape` | `canvasSpec.shapes.mindmap` 全量（30+ 形状） | 树表格/矩阵禁用 |
| | `width` | 整数 `10..1200`（px） | 通用 |
| **文字** | `fontFamily` | `canvasSpec.styles.fontFamilies` 白名单值 | 通用 |
| | `fontSize` | 整数 `8..64` | 通用 |
| | `fontWeight` | `'normal' \| 'bold'` | 通用 |
| | `fontStyle` | `'normal' \| 'italic'` | 通用 |
| | `textDecoration` | `'none' \| 'line-through' \| 'underline'` | 通用 |
| | `textColor` | 6/8 位 Hex | 通用 |
| | `textDirection` | `'hor' \| 'ver'` | 通用 |
| | `align` | `'flex-start' \| 'center' \| 'flex-end'` | 通用 |
| **边框** | `strokeColor` | 6/8 位 Hex | 通用 |
| | `strokeStyle` | `'solid' \| 'dashed'` | 通用 |
| | `strokeWidth` | 整数 `0..5` | 通用 |
| **分支线** | `lineColor` | 6/8 位 Hex | 树表格/矩阵禁用 |
| | `dot` | `'solid' \| 'dashed'` | 树表格/矩阵禁用 |
| | `lineWidth` | 整数 `1..8` 或渐细枚举 `'a-5' \| 'a-10' \| 'a-15' \| 'a-20' \| 'a-25'`（渐细仅根节点有效） | 树表格/矩阵禁用 |
| | `branch` | `lineCurve` / `lineRoundedElbow` / `lineElbow` / `lineBight` / `lineStraight` / `lineRoundedFold` | 树表格/矩阵、括号图、鱼骨图 depth<2 禁用 |
| | `lineEndJoin` | 10 种箭头枚举（`arrow-none` 等，查 Spec） | 树表格/矩阵禁用 |
| **布局** | `horizontalOutter` | 整数 `15..300` | 树表格/矩阵禁用 |

### 3. 单节点纯数据属性扩展（`properties`）

- **标记精细编辑（兼容既有 `marks`）**：
  - 既有 `marks: [{ type, icon }] | null` 扩展至支持 Canvas Spec 全部 **72 个标记**（7 大类，仍最多 4 个且按 `type` 互斥）。
  - 新增可选 `marksPatch: { add?: Marker[], removeTypes?: string[], removeIcons?: string[] }`（与 `marks` 互斥），支持只删除单个标记而不必重传整组。
- **自动编号**：
  - `childSerial`: `canvasSpec.styles.serialTypes` 枚举或 `null`（传 `null` 同时清除 `child-serial-level`）。
  - `childSerialLevel`: `1 | 2 | 3`（须当前或同条已设置 `childSerial`，映射到节点存储键 `child-serial` / `child-serial-level`）。
- **子分支混合布局（局部结构）**：
  - `childrenLayout`: `{ skeleton: string } | null`（`skeleton` 须在 `canvasSpec.structures.childrenLayoutValues` 内，排除 `mindMap-*`；树表格/矩阵下按前端规则校验）。
- **LaTeX 方程式**：
  - `latex`: `string | null`（最长 1000 字符，去除非法控制字符；S 使用与前端同版本 `katex` 执行 `katex.renderToString(expr, { throwOnError: true })` 预校验，失败返回 `400 INVALID_LATEX`）。
  - 注意：C1 阶段暂保留现有含图片/公式分支禁止 `move`/`delete` 的保护（C2D 统一解除），但允许对已含 `latex` 的节点修改或清空 `latex`（清空前须保证节点仍有非空 `text` 或 `imageInfo`）。

---

## C1C　标签布局与任务细节补齐

- **标签排列方向**：`properties.tagLayout`: `'horizontal' | 'vertical' | null`（映射到节点 `tagLayout`）。
- **任务明细开关**：`properties.showTaskDetails`: `boolean`（仅 `isTask === true` 的节点允许设为 `true`，取消任务时同步清空）。
- **任务变更说明**：`properties.taskNote`: `string`（1–1000 字符，可选；仅在同条发生任务属性变化时写入本次追加的 `taskHistory[].note`，与前端 [NodeTaskDialog.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/NodeTaskDialog.vue) 行为完全一致；无任务变化时传入 `taskNote` 返回 `400 INVALID_ARGUMENT`）。
- **跨画布主题锚点（保留校验升级）**：`topiclink` 继续支持同画布校验，新增允许指向**同一文档内另一张画布**的已有节点（S 校验目标 `mapId` 存在且节点存在；同文档跨画布链接写入 `{ mapId, topicId }`，仍拒绝指向自身或跨文档）。

---

## C1D　画布级全局设置与树表格/矩阵图结构

在 `canvasC1Canvas=true` 时启用：

### 1. 全量结构与主题放开
- `create_mindmap` 与 `edit_mindmap` 的 `structure` / `theme` 切换为查 `CanvasSpecService`：
  - 支持全部 **9 大结构家族**（新增 `treeTable` 4 变体、`matrix` 4 变体，及 `mindMap/logicChart/orgChart/fishBone/timeLineMap/braceMap/treeMap` 的 `cuboid` / `stackedBranches` / `fillPlain` / `twoSidedStackedBranches` 等全部变体）。
  - 切换到 `matrix-*` 时，若画布缺少矩阵默认维度结构，复用前端 `matrix.js` 规则初始化最小合法行列元数据；从矩阵切回普通结构时保留节点树不丢数据。
  - 支持前端全部 **30+ 主题家族**（每个家族 0–5 变体）。

### 2. 新增 `canvasConfig` 操作（`edit_mindmap` & `edit_flowchart` 均支持对应子集）

```json
{
  "type": "canvasConfig",
  "id": "cfg_1",
  "direction": "right",
  "gloabConfig": {
    "backgroundColor": "#f7f9fc",
    "backgroundTexture": "dots",
    "compact": true,
    "aligning": true,
    "showComments": true,
    "centerTopicHidden": false,
    "watermark": { "show": true, "text": "内部评审" },
    "lengendShow": true
  },
  "globalNodeStyle": {
    "fontFamily": "微软雅黑, 'Microsoft YaHei'",
    "fontSize": 14,
    "fontWeight": "normal",
    "fontStyle": "normal",
    "textColor": "#1f2329",
    "backgroundColor": null
  }
}
```

- `direction`：按当前 `skeleton` 的合法方向枚举查 `CanvasSpec`（如 `logicChart` 支持 `right/left`，`orgChart` 支持 `bottom/top`，`fishBone` 支持 `left/right` 等）。
- `gloabConfig`：合并更新叶子字段，不覆盖未传字段；`backgroundTexture` 按导图/流程图各自白名单校验；`watermark.text` 上限 20 字符；`flowchartMode` 严禁通过此操作篡改。
- `globalNodeStyle`：等价于前端 [CanvasSettings.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/CanvasSettings.vue) 的全局样式写入，批量写入根节点全局主题覆写或按前端既有 `update-subject-style(gloab=true)` 语义同步（必须与前端一致，写入前先核对前端 `handleStyleUpdate(..., gloab=true)` 实现）。

---

## C1E　多画布（Sheet）管理

在 `canvasC1Sheet=true` 时启用：

| 工具 | API | 权限 | 动作与参数 |
|---|---|---|---|
| `manage_sheet` | `POST /api/v1/open/v2/minds/:mindId/sheets` | `RW`（删除/清空需 `dryRun + planId`） | `action: 'create' \| 'rename' \| 'copy' \| 'reorder' \| 'delete'` |

- **`create`**：`kind: 'mindmap' | 'flowchart'`、`name`（1–64 字符）、可选 `structure` / `theme` / `direction` / `index`。初始化合规空画布，写入新 `mapId` 与独立 Yjs 世代，返回 `{ mindId, mapId, name, kind, index, revision, requestId }`。
- **`rename`**：`mapId`、`name`、`expectedMetadataRevision`。仅更新画布名，不破坏 Yjs 内容世代。
- **`copy`**：`sourceMapId`、`name?`、`index?`。克隆源画布当前最新 Yjs 物化状态为新 `mapId`（新画布内所有节点 ID 可保留或按前端规则生成独立 `mapId`，清理指向旧 `mapId` 的内部 `topiclink` 指向新 `mapId`）。
- **`reorder`**：`mapIds: string[]`（须为当前文档全量画布 ID 的精确排列）、`expectedMetadataRevision`。
- **`delete`**：`mapId`、`expectedMetadataRevision`、`dryRun`、`planId`。禁止删除文档最后一张画布（报 `409 LAST_SHEET_FORBIDDEN`）；强制预演确认；删除时同步清理对应 Yjs 快照/日志、世代、搜索索引条目（与 03A 联动）并广播画布变更。

---

## C1F　读接口分组投影、Patch 撤销与验收

1. **`get_diagram` 分组投影**：新增 `include?: ('base' | 'style' | 'canvasConfig')[]`，缺省行为与 V0.2/V0.3 保持 100% 一致；传入 `style` 返回节点完整 `customStyle`、`tagLayout`、`childSerial`、`childSerialLevel`、`childrenLayout`、`latex`、`showTaskDetails`；传入 `canvasConfig` 返回画布 `structure`、`direction`、`theme`、`gloabConfig`。
2. **`compareMaps` & `open-patch`**：
   - `inspectMap` 纳入 `gloabConfig`、`direction`、节点新字段（`latex`、`tagLayout`、`child-serial`、`child-serial-level`、`childrenLayout`、`showTaskDetails`、扩展 `customStyle`、`marks`）。
   - 验证 `onlySelf` 删除、`duplicate`、`resetStyle`、`copyStyle`、`canvasConfig` 变更均可生成精确逆补丁并通过 `restore_history(mode: 'undoChange')` 无损撤回。
3. **关口 G-C1 验收项**：详见 [testCases.md](testCases.md) 中 `TC-C1-01` 至 `TC-C1-12` 及 `TC-REG-01` 至 `TC-REG-05`。

---

## 开发提示词

复制下方整段到开发会话。需要多 Agent 并行时，在末尾追加 [并行开发附加指令](plan.md#并行开发提示词)。

```text
请直接实施 GimiMind MCP 画布全能力覆盖「第一期（C1）」，完成 C1A 至 C1F 的开发、测试与三仓隔离联调。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
先阅读各仓库适用的 AGENTS.md、plan.md、contracts.md、phase1Design.md、testCases.md 以及现有 docs/mcp-roadmap/mcpContracts.md。文档里的其他提示词仅供复制，不自动执行。

核心红线（必须严格遵守）：
1. 绝不影响现有功能：所有新增工具、操作类型、节点字段与目录能力必须置于 mcp.features 独立开关（canvasSpec、canvasC1Node、canvasC1Canvas、canvasC1Sheet，默认全 false）之下。开关关闭时，既有 V0.1/V0.2/V0.3 全套接口、测试与错误码行为必须零变化。
2. 不污染网页端 AI 聊天助手：ai-editor-contract.ts 与前端 aiEditorContract.ts 保持原有 aiChat 档位隔离。
3. 大枚举不塞进 Tool Input Schema，全部通过 Canvas Spec 驱动并由 MCP Resources（gimimind://catalog/*）按需提供。

实施顺序与范围：
- C1A：在 F 编写 scripts/exportCanvasSpec.mjs 生成确定性 canvasSpec.json 并同步至 S 与 M；S 实现 CanvasSpecService 与扩展 /catalog；M 注册 mindmap-shapes、markers、styles 新 Resources。
- C1B：S/M 扩展 edit_mindmap 支持 delete(mode='onlySelf')、duplicate、resetStyle、copyStyle、NodeStyleSet 全部 20+ 样式字段（含 8 位 hex、结构互斥校验）、全量 72 标记与 marksPatch 单删、自动编号、childrenLayout 与 KaTeX 校验的 latex。
- C1C：补齐 tagLayout、showTaskDetails、taskNote（写入 taskHistory[].note）及同文档跨画布 topiclink。
- C1D：放开 9 大结构家族（含 treeTable/matrix）与 30+ 主题全集；实现 canvasConfig 操作（direction、gloabConfig、globalNodeStyle，先核对前端 gloab=true 真实实现保持 100% 一致）。
- C1E：实现 manage_sheet 工具与 /open/v2/minds/:mindId/sheets（create/rename/copy/reorder/delete），含最后画布保护、元数据版本并发校验与删除联动清理。
- C1F：扩展 get_diagram 的 include=['base','style','canvasConfig'] 分组投影、compareMaps 差异摘要与 open-patch 字段级精确撤销。

每完成一个模块即补齐单测（M Vitest、S Jest、F Node test）并维护三仓一致的 tests/fixtures/c1.json。完成后执行 contracts.md 第 7 节三仓回归命令，在隔离环境验收 TC-C1-01 至 TC-C1-12 及 TC-REG-01 至 TC-REG-05，并在 docs/mcp-canvas-full-capability/progress.md 记录状态、变更文件、命令、实际结果与证据。不要操作生产环境、不发布、不提交或推送 Git。完成后停在第一期，不启动第二期。
```

## 独立审查提示词

建议在新会话中复制下方整段，对第一期实现进行独立反例审查与修复。

```text
请独立审查并修复 GimiMind MCP 画布全能力覆盖「第一期（C1）」的实现。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
阅读各仓库适用的 AGENTS.md、plan.md、contracts.md、phase1Design.md、testCases.md 和 progress.md（如有）。不要仅凭进度记录做结论，必须逐文件核对三仓源码、测试与隔离环境实测结果。

重点审查与反例核验：
1. 零影响回归（一票阻断）：将 C1 全部开关置为 false，验证既有 V0.1/V0.2/V0.3 全套测试通过；验证老路径 /open 与网页端 AI 聊天契约未放宽；验证开关关闭时调用 C1 新操作/新字段返回 FEATURE_UNAVAILABLE 而非静默丢字段。
2. Canvas Spec 一致性：核对三仓 canvasSpec.json 哈希一致，检查 tools/list JSON Schema 未膨胀塞入大枚举。
3. 样式与结构边界反例：在 treeTable/matrix 画布修改禁用样式字段应返回 STYLE_FIELD_FORBIDDEN；非法 LaTeX 返回 INVALID_LATEX；无任务变更传 taskNote 拒绝；非法颜色/渐细线宽用于非根节点拒绝；onlySelf 删除关联概要/外框节点时不得破坏范围完整性。
4. 多画布并发与安全：验证 delete 最后一张画布返回 LAST_SHEET_FORBIDDEN；验证 rename/reorder 旧 metadataRevision 返回 409；验证跨画布删除同步清理索引与 Yjs 数据，且无权限用户操作一律 404/403。
5. Yjs 协作与精确撤销：在真实浏览器编辑器中打开画布，验证 C1 所有节点样式、公式、编号、gloabConfig 与新画布实时渲染正确无报错；验证 onlySelf 删除、duplicate、canvasConfig 可通过 restore_history 无损撤销，且同字段冲突正确拒绝。

对确认的问题保留复现证据，做最小修复并补回归测试，重跑三仓校验命令。不要放宽断言或降低标准。将审查报告写入 docs/mcp-canvas-full-capability/phase1Review.md，并同步更新 progress.md 给出 G-C1 结论。只在隔离环境测试，不操作生产、不发布、不提交或推送 Git。
```
