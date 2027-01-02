# 跨仓契约、Canvas Spec 与零影响防回归红线

[总计划](plan.md) · [第一期 C1](phase1Design.md) · [第二期 C2](phase2Design.md) · [第三期 C3](phase3Design.md) · [测试用例](testCases.md)

本文档定义 C1–C3 三期共用架构规范，继承既有 [V0.2–V0.5 跨仓约定](../mcp-roadmap/mcpContracts.md) 的传输、鉴权、幂等、版本和事务规则，并补充画布全能力扩展所需的隔离与兼容约束。

---

## 1. 零影响防回归红线（Hard Invariants）

以下红线在 C1–C3 任意阶段均不可打破，违反任一条即一票阻断验收：

1. **既有工具与接口零破坏**
   - 现有 25 个 MCP 工具的名称、既有参数语义、既有返回顶层字段与 `structuredContent` 结构保持完全兼容。
   - `/api/v1/open/*` 老路径（V0.1 兼容路径）不改校验规则、不改默认行为；所有新增写能力均落在 `/api/v1/open/v2/*` 且校验 `contractVersion: 2`。
2. **功能开关严格隔离（默认全部 `false`）**
   - S 在 `mcp.features` 下新增独立布尔开关，缺省一律 `false`：
     - 第一期：`canvasSpec`、`canvasC1Node`、`canvasC1Canvas`、`canvasC1Sheet`
     - 第二期：`canvasC2RichText`、`canvasC2Media`、`canvasC2Overlay`
     - 第三期：`canvasC3FreeTopic`、`canvasC3Container`、`canvasC3FlowchartFull`
   - 开关为 `false` 时：
     - `GET /capabilities` 对应 `features.<key>` 为 `false`；
     - 客户端尝试调用对应新工具、新操作类型或新字段时，服务端返回 `403` / `400` `FEATURE_UNAVAILABLE`（不静默忽略、不降级丢失字段）；
     - 既有 V0.1/V0.2/V0.3 全套用例 100% 原样通过。
3. **不污染前端内置 AI 助手**
   - 现有 `gmind-map-server/src/module/ai/ai-editor-contract.ts` 与 `gmind-map-front/src/pages/mind-map/utils/ai/aiEditorContract.ts` 同时服务于网页端 AI 聊天与 MCP。
   - 必须通过显式契约档位（如 `profile: 'aiChat' | 'openV2'`）隔离：网页端 AI 聊天继续使用原有精简白名单，不因 MCP 扩展而改变 Prompt 约束或引入不兼容校验。
4. **旧文档向前兼容、双向无损**
   - 浏览器中已有历史文档（缺新字段、旧版 `comment` HTML、旧版无独立 ID 的 `summary` / `outBorder`）必须能被新版 MCP 无损读取与局部编辑，不得在未修改的字段上产生幽灵变更或破坏用户原有富内容。
5. **非目标交互态绝不持久化进文档**
   - 严禁通过 MCP 写入 `eventTransform`、选中状态、聚焦节点 `focusNodeId`、剪贴板或任何前端纯 UI 临时字段。

---

## 2. 单一数据源：Canvas Spec（消除三仓漂移）

### 2.1 现状问题

当前同一份画布枚举分散在三处手工维护：
- F：`src/pages/mind-map/config/`（`index.js`、`layout/skeleton.js`、`theme/theme.js`、`node/shape.js`、`node/serialNumber.js`、`marker/markIcons.js`、`marker/imageMarkers.js`、`marker/inbetweeningPictures.js`、`canvas/backgroundTexture.js`、`utils/strokePatterns.js`）
- S：`src/module/ai/ai-editor-contract.ts`、`src/module/ai/ai-structure-contract.ts`、`src/module/open/engines/flowchartShapes.constant.ts`
- M：`src/catalog/defaultCatalog.ts`、`src/tools/schemas.ts`

### 2.2 目标结构

建立版本化的静态规范清单 `canvasSpec.json`（含 `specVersion` 与 SHA-256 摘要），由前端脚本从 `src/pages/mind-map/config/` 确定性生成，同步分发到 S 与 M 的受控目录（不依赖运行时跨仓相对路径），并通过三仓 CI 校验三份文件哈希一致：

```json
{
  "specVersion": "1.0.0",
  "structures": {
    "families": [
      {
        "family": "treeTable",
        "label": "树表格",
        "variants": ["top", "left", "cuboidTop", "cuboidLeft"],
        "directions": [],
        "disabledNodeStyleFields": ["shape", "branch", "dot", "lineColor", "lineWidth", "lineEndJoin", "horizontalOutter"]
      }
    ],
    "childrenLayoutValues": ["logicChart-defaultSkeleton", "orgChart-defaultSkeleton", "..."]
  },
  "themes": { "families": [], "all": [] },
  "shapes": { "mindmap": [], "flowchart": [], "summaryTopic": [] },
  "markers": { "categories": [], "items": [] },
  "assets": { "stickers": [], "illustrations": [] },
  "styles": {
    "fontFamilies": [],
    "fontSizes": [8, 10, 12, "...", 64],
    "fillPatterns": ["solid", "solid-hand-drawn", "hachure", "hachure-thin", "crossing-thin"],
    "strokeStyles": ["solid", "dashed"],
    "strokeWidths": [0, 1, 2, 3, 4, 5],
    "strokePatterns": ["solid", "dashed", "dotted", "sparse-dashed", "long-dashed", "dashed-dot", "long-dashed-dot"],
    "textDecorations": ["none", "line-through", "underline"],
    "textDirections": ["hor", "ver"],
    "aligns": ["flex-start", "center", "flex-end"],
    "branchShapes": ["lineCurve", "lineRoundedElbow", "lineElbow", "lineBight", "lineStraight", "lineRoundedFold"],
    "edgeLineWidths": [1, 2, 3, 5, 8],
    "taperedLineWidths": ["a-5", "a-10", "a-15", "a-20", "a-25"],
    "lineEndJoins": ["arrow-none", "arrow-end-triangle", "..."],
    "relationLineShapes": ["curved", "angled", "straight", "zigzag", "rounded-zigzag"],
    "summaryLineShapes": ["elbow", "square", "curve", "straight"],
    "canvasAreaRadii": [0, 4, 8, 12, 16, 24],
    "backgroundTextures": { "mindmap": [], "flowchart": [] },
    "serialTypes": ["ArabiaNumber", "ArabiaParenthesisNumber", "AlphaNumber-low", "AlphaNumber", "RomanNumber-low", "RomanNumber", "ChineseNumber"]
  }
}
```

### 2.3 Schema 瘦身与动态目录协议

- **MCP Tool Input Schema 约束**：对于上述大型枚举字段，Zod Schema 仅做基础类型与格式约束（如 `z.string().trim().min(1).max(128)`、颜色支持 `#RRGGBB` 或 `#RRGGBBAA`），**禁止**将 72 个标记、400+ 贴纸、35+ 导图形状、40+ 骨架平铺进 `tools/list` 的 JSON Schema。
- **MCP Resources 按需暴露**：
  - 保留既有 3 个资源：`gimimind://catalog/structures`、`gimimind://catalog/themes`、`gimimind://catalog/flowchart-shapes`（升级为由 Canvas Spec 驱动，兼容原返回结构）。
  - 新增只读资源：
    - `gimimind://catalog/mindmap-shapes`
    - `gimimind://catalog/markers`
    - `gimimind://catalog/styles`
    - `gimimind://catalog/assets`（按分类摘要返回贴纸/插画，支持 `gimimind://catalog/assets/{kind}/{category}` 模板分页读取，避免单次拉取 400+ 项）
  - 服务端同步提供 `GET /api/v1/open/catalog`（扩展字段向后兼容）及 `GET /api/v1/open/catalog/:section`。
- **服务端强校验与纠错建议**：S 对所有枚举值查 Spec 强校验；不合法时返回 `400 INVALID_ARGUMENT`，在 `errorDetails`（经异常过滤器白名单透传）附带 `fieldPath` 和最多 8 个相近合法候选值。

---

## 3. 统一读模型投影策略（`get_diagram`）

为防止全能力字段把 LLM 上下文撑爆，`get_diagram` 维持默认轻量输出，新增可选 `include` 分组投影参数（与既有 `fields`、`includeTasks`、`includeRelations` 兼容共存）：

| `include` 分组 | 返回内容 | 引入期次 |
|---|---|---|
| `base`（默认） | `id`、`parentId`、`index`、`childCount`、`text`、`expand`、`hasImage`、`hasFormula`、`hasTextRuns`、`rangeProtected`、`editableActions` | C1 |
| `style` | 节点完整 `customStyle`、`tagLayout`、`child-serial`、`child-serial-level`、`childrenLayout`、`direction` | C1 |
| `canvasConfig` | 画布级 `structure`、`direction`、`theme`、`gloabConfig`（背景/纹理/紧凑/对齐/水印/显示备注/图例/全局样式） | C1 |
| `richText` | 节点 `textRuns`、`commentMarkdown`、`latex` | C2 |
| `media` | 节点 `imageInfo`（含 `assetKey` 或脱敏资源引用、宽高、`position`） | C2 |
| `overlays` | 一等覆盖物列表：`annotations[]`、`summaries[]`、`outBorders[]`、`relations[]`（含稳定 ID、起止端点、文案、完整 `style`） | C2 |
| `geometry` | 自由主题 `pos / skeleton / direction`、流程图节点 `pos / size / rotation / zIndex`、关联线端口与控制点 | C3 |
| `containers` | `canvasAreas[]`、`swimlanes[]`（多泳池与泳道样式/折叠/尺寸）、`compartmentBlock`、矩阵表头与维度元数据 | C3 |

- 默认响应字节上限仍保持 126 KiB 自适应分页截断（`hasMore` + `cursor`）。
- 未传 `include` 时，返回结构与 V0.2/V0.3 完全一致。

---

## 4. 颜色、富文本与资源安全规范

1. **颜色格式统一**：
   - 支持 6 位 `#RRGGBB` 与 8 位带透明度 `#RRGGBBAA`（大小写不敏感，服务端规范化为小写），兼容前端 `ColorControl` 的 `show-alpha` Hex 输出；传 `null` 表示清除覆盖、回退主题默认。
   - 保持对原有 6 位 hex 输入 100% 兼容。
2. **富文本备注安全管线（C2）**：
   - 禁止通过 MCP 直接写任意 HTML。
   - 写入字段 `commentMarkdown`（1–4000 字符）仅允许受限 Markdown 语法：段落、软换行、`**加粗**`、`*斜体*`、`<u>下划线</u>`（或受控标记）、`- 无序列表`、`1. 有序列表`。
   - 服务端使用确定性纯函数转换为 WangEditor 兼容的极简白名单 HTML（仅 `<p>`、`<br>`、`<strong>`、`<em>`、`<u>`、`<ul>`、`<ol>`、`<li>`），所有文本节点强制 HTML 实体转义；拒绝 `<script>`、`<iframe>`、`on*` 属性、`javascript:` 协议。
   - 原有 `comment` 纯文本字段继续保留且语义不变（两者同条互斥）。
3. **媒体资产边界（C2）**：
   - 内置贴纸/插画：只接受 `assetKey`（例如 `sticker:business/target`、`illustration:productivity/computer`），服务端查 Spec 映射白名单 URL 与默认宽高。
   - 本地上传图片：复用 V0.3 `open_file` + `prepare_file(purpose: 'image')`，支持 `png / jpeg / webp / gif`，单图上限 5 MiB；上传完成校验魔数（Magic Bytes）与真实像素宽高，返回 `assetId`，严禁接受外部任意 URL 或大段 base64。
   - 图片预上传是账号级操作（不接收 mindId/mapId），需要有效令牌及 mind:write；目标导图的 Viewer/Outsider 仍可为个人上传。绑定图片时必须校验目标导图写权限（Viewer 403、Outsider 404）、资产归属及令牌权限。跨账号完成或引用拒绝，ReadOnlyToken 403、Revoked 401。

---

## 5. Yjs 协作、差异比对与可撤销性（Patch）约定

1. **Yjs 结构演进（[yjsSheet.js](file:///d:/projects/gmind-map-front/src/pages/mind-map/utils/yjsSheet.js) & `yjs-collaboration.service.ts`）**：
   - 保持现有 `sheet` → `{ meta, rootTopicId, topics, relations, summaries, outBorders }` 顶层结构不变。
   - 新增字段均写入对应已有位置：
     - 画布级 `gloabConfig` / `canvasAreas` / `swimlanes` / `matrix` 归属 `meta` 下的结构化 `Y.Map`（仅写本次变更叶子，不整块覆盖）。
     - `summaries` 与 `outBorders` 在保留既有 key 兼容读取的同时，支持稳定 `summaryId` / `outBorderId` 属性及完整 `style` 子 Map。
     - 单节点新增字段（`textRuns`、`latex`、`tagLayout`、`child-serial`、`child-serial-level`、`childrenLayout`、`showTaskDetails`、`imageInfo`、`compartmentBlock`、`rotation`、`zIndex` 等）走现有 `setStructuredMapValue` 叶子级更新。
   - 前后端双端同步更新并共享同一份 Yjs 序列化测试夹具。
2. **差异摘要与 Undo（`open-content.ts` & `open-patch.ts`）**：
   - `inspectMap` 扩展跟踪：`canvasConfig`、`overlays`（`annotations / summaries / outBorders / relations`）、`containers`（`canvasAreas / swimlanes / matrix / compartments`）。
   - `compareMaps` 扩展计数和脱敏摘要，保持 `items` 上限 50 与 `truncated` 语义不变。
   - `patchBetween` / `reversePatch` 必须覆盖所有新增字段和对象集合；涉及删除含媒体子树、删除画布区域/泳池、清空覆盖物或矩阵整行整列时，强制要求 `dryRun + planId` 预演，且 `open_change_patch` 保存完整可逆快照（超过 1 MiB 自动落入既有 `private-store`）。
3. **超限画布编辑策略演进（C3F）**：
   - 维持默认容量限制（导图 300 节点 / 12 层，流程图 120 节点 / 240 边，整图 5 MiB）。
   - 开启 `largeEdit` 开关后，除既有改名、改任务、删除外，在单批 ≤ 50 操作且总字节不超限的前提下，允许修改节点样式/属性/备注/标记/覆盖物样式和小批量新增（≤ 20 节点），依然禁止自动全图重排。

---

## 6. 新增错误码（统一经 Open API 异常过滤器透传）

| HTTP | `errorCode` | 触发场景 |
|---|---|---|
| 400 | `INVALID_ENUM` | 枚举值不在 Canvas Spec 白名单内（附 `fieldPath` 与 `suggestions`） |
| 400 | `STYLE_FIELD_FORBIDDEN` | 在当前结构（如树表格/矩阵/Text 节点）下修改了禁用样式字段 |
| 400 | `INVALID_LATEX` | LaTeX 语法无法通过 KaTeX 解析校验 |
| 400 | `UNSAFE_RICH_TEXT` | 备注包含被禁止的 HTML/脚本或不支持的标记 |
| 400 | `INVALID_ASSET` | 无效的 `assetKey`、未完成的 `assetId`、图片魔数不匹配或超尺寸 |
| 400 | `INVALID_MATRIX_OPERATION` | 矩阵图只剩最后一行/列时尝试删除，或非矩阵画布调用矩阵操作 |
| 400 | `INVALID_COMPARTMENT_OPERATION` | 非区块节点调用区块行操作，或分组/行 ID 冲突 |
| 403 | `FEATURE_UNAVAILABLE` | 对应期次或子模块功能开关未开启 |
| 409 | `LAST_SHEET_FORBIDDEN` | 尝试删除文档中唯一剩余的画布 |
| 409 | `OVERLAY_AMBIGUOUS` | 未传 `overlayId` 且节点间存在多条同类覆盖物/关联线无法唯一定位 |

---

## 7. 每期统一校验命令与完成门槛

沿用既有三仓命令，各在对应仓库执行且全部退出 0：

```powershell
# M (d:\projects\gmind-map-mcp)
npm run check
npm pack --dry-run

# S (d:\projects\gmind-map-server)
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/jest/bin/jest.js --runInBand

# F (d:\projects\gmind-map-front)
node .\node_modules\eslint\bin\eslint.js src --ext .vue
node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName
npm run build:ssr
```

每期完成必须同时满足：
1. 三仓 `canvasSpec.json` 与对应期次夹具 JSON 的 SHA-256 一致。
2. 对应期次开关全关时，既有 V0.1/V0.2/V0.3 全量测试零失败、无行为变化。
3. 隔离环境（MySQL + Redis + 双实例 S + HTTP/Stdio MCP + 真实 Chrome 编辑器）跑通本期全部验收用例及 `TC-REG` 兼容矩阵。
4. F 所有 Vue/SCSS 修改严格符合根目录 `AGENTS.md`（UTF-8 无 BOM、LF、无模板注释、单行 ≤3 属性、样式单行单声明与 SCSS 嵌套）。
