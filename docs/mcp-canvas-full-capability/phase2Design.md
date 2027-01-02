# 第二期（C2）详细设计：富文本、媒体资产与一等覆盖物样式

[总计划](plan.md) · [跨仓契约](contracts.md) · [上一期 C1](phase1Design.md) · [下一期 C3](phase3Design.md) · [测试用例](testCases.md)

**直接复制**　[开发提示词](#开发提示词) · [独立审查提示词](#独立审查提示词) · [并行开发附加指令](plan.md#并行开发提示词) · [续做提示词](plan.md#续做提示词)

**交付场景**　AI 对节点标题内关键字做局部加粗与高亮，写入带无序/有序列表的富文本备注，为节点配上内置贴纸或用户上传的本地图片，精细修改外框、概要、标注气泡和关联线的颜色/线型/箭头/动画并反转连线方向；同时可安全移动或经预演确认后删除含图片的分支并完整撤销。

**功能开关（`mcp.features`，默认全 `false`）**：`canvasC2RichText`、`canvasC2Media`、`canvasC2Overlay`。

---

## C2A　标题局部富文本（`textRuns`）

对齐前端 [topicTextRuns.js](file:///d:/projects/gmind-map-front/src/pages/mind-map/utils/topicTextRuns.js) 的存储结构和归一化规则：

### 1. 数据契约（`update.properties.textRuns` / `add.properties.textRuns`）

```json
{
  "textRuns": [
    { "text": "核心指标：" },
    {
      "text": "转化率 +18%",
      "style": {
        "fontWeight": "bold",
        "color": "#e53935",
        "textBackgroundColor": "#fff3cd",
        "underline": true
      }
    }
  ]
}
```

- **合法 `style` 字段（与前端 100% 一致）**：`fontWeight`（`bold|normal`）、`fontStyle`（`italic|normal`）、`underline`（boolean）、`strikethrough`（boolean）、`color`（6/8 位 Hex）、`textBackgroundColor`（6/8 位 Hex，全透明 `#xxxxxx00` 自动剔除）、`fontSize`（整数 `8..64`）、`fontFamily`（Canvas Spec 字体白名单）。
- **一致性与归一化**：
  - 拼接所有 `run.text` 得到的总长度须在 `1..200` 字符内且含非空白字符，自动同步更新 `node.text`；最多 64 个片段，相邻相同 `style` 自动合并。
  - 若所有片段均无 `style`（或传 `textRuns: null`），删除 `node.textRuns` 仅保留纯文本 `node.text`。
- **与 `rename` 的无损协同**：
  - 当 AI 对已有 `textRuns` 的节点仅调用 `rename`（纯文本改名）时，服务端复用前端 `reconcileTopicRuns` 算法，保留首尾未变动文字的原有局部样式，避免 AI 改一个错别字就把用户辛苦标的高亮全部抹除。
  - 若同条 `add` 同时传 `text` 与 `textRuns`，要求拼接文本完全一致，否则报 `400 INVALID_ARGUMENT`。

---

## C2B　安全富文本备注（Markdown ↔ HTML 双向管线）

前端备注编辑器（[TiptapEditor.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/TiptapEditor.vue)，底层 WangEditor）支持：`bold`、`italic`、`underline`、`bulletedList`、`numberedList`。

### 1. 写入协议（`properties.commentMarkdown`）
- 与原有 `properties.comment`（纯文本，保持完全兼容）同条互斥；`commentMarkdown: null` 清除备注。
- 长度上限 4000 字符；服务端使用独立纯函数模块 `rich-comment.codec.ts` 执行解析与白名单序列化：
  - 支持语法：段落、行内换行、`**加粗**`、`*斜体*`、`__下划线__`（或受控 `<u>...</u>` 仅限闭合无属性标签）、`- / * ` 无序列表、`1. ` 有序列表。
  - 输出 HTML 严格限定标签白名单：`p`、`br`、`strong`、`em`、`u`、`ul`、`ol`、`li`，**零属性**（禁止 `style`、`class`、`href`、`onclick` 等一切属性），文本内容全部实体转义。
  - 检测到原始 `<script>`、`<iframe>`、`<svg>`、`<img>`、`javascript:` 或带属性 HTML 标签时，直接拒绝返回 `400 UNSAFE_RICH_TEXT`，不做模糊清洗放行。

### 2. 读取与搜索协同
- `get_diagram(include: ['richText'])` 返回 `commentMarkdown`（从已有 `node.comment` HTML 无损逆转为受限 Markdown，无法表达的历史旧标签自动降级保留纯文本并在节点标记 `commentHasUnsupportedHtml: true`）。
- 搜索索引（03A）仍提取纯文本入库，不把 HTML 标签编入词项。

---

## C2C　媒体资产：贴纸、插画与本地图片上传

### 1. 内置贴纸与插画目录（Resources）
- Canvas Spec 收录前端 [imageMarkers.js](file:///d:/projects/gmind-map-front/src/pages/mind-map/config/marker/imageMarkers.js)（贴纸，默认 `50×50`）与 [inbetweeningPictures.js](file:///d:/projects/gmind-map-front/src/pages/mind-map/config/marker/inbetweeningPictures.js)（插画，默认 `100×100`），按稳定语义键编码：
  - `sticker:<categorySlug>/<fileStem>`（如 `sticker:business/target`）
  - `illustration:<categorySlug>/<fileStem>`（如 `illustration:productivity/computer`）
- M 注册 `gimimind://catalog/assets`（返回分类列表与数量）与资源模板 `gimimind://catalog/assets/{kind}/{category}`（按分类分页返回 `assetKey`、中文名、默认尺寸），避免单次加载几百项。

### 2. 本地图片上传链路（复用 V0.3 `open_file`）
- 扩展既有 `prepare_file`（仅当 `canvasC2Media=true` 允许新 `purpose`）：
  - `purpose: 'image'`、`format: 'png' | 'jpeg' | 'webp' | 'gif'`、`size`（1 字节 – 5 MiB）。
  - 沿用现有账号页上传与授权宿主分块 `PUT /files/:id/parts/:part` + `POST /files/:id/finish`。
  - `finish` 校验文件魔数（Magic Bytes）与声明 `format` 一致，使用无外部执行的轻量头解析读取真实像素 `naturalWidth / naturalHeight`（上限 `4096×4096`），转存至项目既有受控对象存储/图片服务并返回稳定 `assetId`（与上传用户绑定）。
- 权限隔离：引用 `assetId` 时校验该资产归属当前操作者（或已挂在当前画布中），防止跨账号枚举窃取他人图片。
- 2027-01-02 所有者确认：保持个人账号级预上传，目标导图的写权限在绑定图片时校验；非文档绑定的上传会话仍须有效令牌、mind:write 和资产归属。

### 3. 节点图片写入契约（`properties.image`）

```json
{
  "image": {
    "source": "sticker",
    "assetKey": "sticker:business/target",
    "position": "left",
    "width": 48,
    "height": 48
  }
}
```

或本地上传图：

```json
{
  "image": {
    "source": "upload",
    "assetId": "img_abc123",
    "position": "top",
    "width": 240,
    "height": 160
  }
}
```

- `position`：`top | right | bottom | left`（对齐前端 `IMAGE_POSITION`，默认 `top`）。
- `width` / `height`：可选正整数（`16..1600`），缺省使用贴纸/插画默认尺寸或上传图按最大宽 `320px` 等比缩放值。
- `image: null`：删除节点图片（若删除后节点无 `text` 且无 `latex`，拒绝返回 `400 INVALID_ARGUMENT`）。
- 写入落盘格式严格匹配前端 `node.imageInfo = { url, width, height, position, assetKey?, assetId? }`。

---

## C2D　解除含图片/公式/范围节点的移动与删除硬拦截

前提：`canvasC2Media=true` 且 V0.3 `open-patch` 已就绪。

1. **含图片/公式节点移动（`move`）**：
   - 允许移动包含 `imageInfo` 或 `latex` 的节点及其子树，完整保留所有字段；若仍开启 C2 开关为 `false`，维持原拦截行为。
2. **含图片/公式节点删除（`delete`）**：
   - 解除无条件 `422` 拒绝，改为强制 `risky`（必须先 `dryRun: true` 预演，响应 `warnings` 明确列出将被删除的图片与公式数量，用户确认后凭 `planId` 提交）。
   - `open_change_patch` 保存被删子树的完整字段快照（含 `imageInfo` 与 `latex`），执行 `restore_history(mode: 'undoChange')` 可 100% 恢复图片与公式；资产文件在 30 天补丁保留期内不提前物理回收。
3. **范围关联节点（概要/外框）移动与删除**：
   - 增加可选显式策略 `rangePolicy?: 'reject' | 'adjust'`（默认 `'reject'` 保持严格向后兼容）：
     - `'reject'`：维持既有报错。
     - `'adjust'`：当移动或删除的节点位于某概要/外框范围内时，自动收缩范围边界（若范围缩至空则删除该概要/外框），在 `dryRun` 差异摘要与 `warnings` 中明确列明受影响的概要/外框，并强制预演确认且完整记录进逆补丁。

---

## C2E　一等覆盖物（标注 / 外框 / 概要 / 关联线）与完整样式

解决当前三大痛点：① 只能改文案不能改样式；② 两点间多条关联线无法唯一定位；③ 关联线不能反转方向。

### 1. 稳定 ID 约定（向后兼容旧数据）
- **关联线（`relation`）**：已有 `relationId`，直接使用。
- **概要（`summary`）**：新增 `summaryId`；读取旧数据时若无 `summaryId`，按确定性复合键 `legacy:<sourceId>:<endTopicId>` 暴露，写入时补齐稳定 `summaryId` 并保持 Yjs `summaries` 映射向后兼容。
- **外框（`outBorder`）**：新增 `outBorderId`；旧数据缺省暴露 `legacy:<sourceId>`，写入时补齐。
- **标注（`annotation`）**：绑定节点 ID `nodeId`（每节点唯一标注）。

### 2. 新增覆盖物精细操作（既有 `summary` / `outBorder` / `relate` 旧操作 100% 保留兼容）

| 操作类型 | 参数 | 对应前端样式字段（全部支持 `null` 重置单项或 `resetStyle: true` 全重置） |
|---|---|---|
| `updateAnnotation` | `{ type: 'updateAnnotation', id: nodeId, text?, style?, resetStyle? }` | 对齐 [AnnotationStyle.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/AnnotationStyle.vue)：`fontFamily`、`fontSize`、`textColor`、`backgroundColor` |
| `upsertSummary` | `{ type: 'upsertSummary', summaryId?, startTopicId, endTopicId, text?, style?, resetStyle? }` | 对齐 [SummaryStyle.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/SummaryStyle.vue)：`lineShape`（`elbow\|square\|curve\|straight`）、`lineColor`、`topicShape`（9 种白名单）、`width`（`≥10`）、`topicFill`、`topicStrokeColor`、`fontFamily`、`fontSize`、`textColor`、`textDecoration`、`fontWeight`、`fontStyle`、`align`、`isRough` |
| `deleteSummary` | `{ type: 'deleteSummary', summaryId }` | 按稳定 ID 删除概要 |
| `upsertOutBorder` | `{ type: 'upsertOutBorder', outBorderId?, startTopicId, endTopicId, text?, style?, resetStyle? }` | 对齐 [OutBorderStyle.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/OutBorderStyle.vue)：`backgroundColor`、`lineStyle`（7 种 `strokePatterns`）、`fontFamily`、`fontSize`、`textColor`、`isRough` |
| `deleteOutBorder` | `{ type: 'deleteOutBorder', outBorderId }` | 按稳定 ID 删除外框 |
| `upsertRelation` | `{ type: 'upsertRelation', relationId?, sourceId, targetId, text?, style?, resetStyle? }` | 对齐 [RelationLineStyle.vue](file:///d:/projects/gmind-map-front/src/pages/mind-map/components/RelationLineStyle.vue)：`lineShape`（`curved\|angled\|straight\|zigzag\|rounded-zigzag`）、`lineWidth`（`1\|2\|3\|5\|8`）、`startPointShape`、`endPointShape`（9 种端点箭头）、`lineColor`、`lineStyle`（7 种 `strokePatterns`）、`isRough`、`isAnimated`、`fontFamily`、`fontSize`、`textColor` |
| `reverseRelation` | `{ type: 'reverseRelation', relationId }` | 互换 `sourceInfo` 与 `targetInfo`（并将关联线从原源节点迁移至新源节点 `relations` 数组，与前端 `reverse-relation` 一致） |
| `deleteRelation` | `{ type: 'deleteRelation', relationId }` | 按稳定 `relationId` 删除，彻底消除两点多线歧义 |

- 读接口 `get_diagram(include: ['overlays'])` 统一返回上述 4 类覆盖物的完整 ID、端点、文案和 `style`。

---

## C2F　安全、协作同步与 G-C2 验收

1. **Yjs 双端同步**：核对前后端 `yjsSheet` 对 `textRuns`、`imageInfo`、`annotation.style`、`summaries[].summaryId/style`、`outBorders.outBorderId/style`、`relations[].style` 与 `reverseRelation` 跨节点迁移的增量同步，确保浏览器协作者实时更新且本地撤销栈不异常。
2. **安全反例覆盖**：XSS 注入备注、任意 HTML 属性、伪造图片魔数、超大图片、跨用户 `assetId` 盗用、伪造外部 CDN 贴纸 URL 全部必须拦截。
3. **关口 G-C2 验收项**：详见 [testCases.md](testCases.md) 中 `TC-C2-01` 至 `TC-C2-12` 及 `TC-REG-06` 至 `TC-REG-08`。

---

## 开发提示词

复制下方整段到开发会话。需要多 Agent 并行时，在末尾追加 [并行开发附加指令](plan.md#并行开发提示词)。

```text
请直接实施 GimiMind MCP 画布全能力覆盖「第二期（C2）」，完成 C2A 至 C2F 的开发、测试与三仓隔离联调。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
先阅读各仓库适用的 AGENTS.md、plan.md、contracts.md、phase2Design.md、testCases.md 及 progress.md。确认第一期（G-C1）已满足后再推进本期。文档里的其他提示词仅供复制，不自动执行。

核心红线：
1. 所有本期新增能力受 mcp.features 开关（canvasC2RichText、canvasC2Media、canvasC2Overlay，默认全 false）隔离；开关关闭时既有 V0.1/V0.2/V0.3 与 C1 行为必须零变化。
2. 严禁接受任意原始 HTML 或外部不可信图片 URL；备注仅接受受限 Markdown，贴纸/插画仅接受 Canvas Spec assetKey，本地图片必须走 prepare_file(purpose='image') 魔数校验与归属隔离。
3. 既有 comment、summary、outBorder、relate 旧操作保持 100% 向后兼容。

实施范围：
- C2A：实现节点 textRuns 校验、归一化与 rename 时的 reconcileTopicRuns 局部样式保留；扩展 get_diagram(include=['richText'])。
- C2B：实现 rich-comment.codec.ts 受限 Markdown ↔ WangEditor 白名单 HTML 双向转换与安全拦截（UNSAFE_RICH_TEXT），并与搜索纯文本索引协同。
- C2C：补全 Canvas Spec 贴纸/插画 assetKey 与分页 Resources 模板；扩展 prepare_file 支持 purpose='image'（Magic Bytes、尺寸校验、权限绑定）；实现 properties.image 读写与 get_diagram(include=['media'])。
- C2D：在 C2 开关启用下放开含图片/公式分支 move，并将含媒体删除和 rangePolicy='adjust' 纳入强制 dryRun+planId 预演与 open-patch 无损撤销。
- C2E：实现标注/概要/外框/关联线一等 ID 与完整样式操作（updateAnnotation、upsertSummary/deleteSummary、upsertOutBorder/deleteOutBorder、upsertRelation/reverseRelation/deleteRelation）及 get_diagram(include=['overlays'])。
- C2F：同步核对前后端 Yjs 序列化、compareMaps/open-patch 撤销、浏览器实时渲染与安全反例回归。

每完成一个模块即补齐单测并维护三仓一致的 tests/fixtures/c2.json。完成后执行 contracts.md 第 7 节三仓回归命令，在隔离环境验收 TC-C2-01 至 TC-C2-12 及相关 TC-REG 用例，更新 progress.md。不要操作生产环境、不发布、不提交或推送 Git。完成后停在第二期，不启动第三期。
```

## 独立审查提示词

建议在新会话中复制下方整段，对第二期实现进行独立审查与修复。

```text
请独立审查并修复 GimiMind MCP 画布全能力覆盖「第二期（C2）」的实现。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
阅读各仓库适用的 AGENTS.md、plan.md、contracts.md、phase2Design.md、testCases.md 和 progress.md。独立核对三仓源码、夹具与隔离环境实测证据。

重点审查与反例核验：
1. 安全防线（一票阻断）：
   - 备注 XSS 反例：<script>、<img onerror=...>、javascript: 链接、带 style/onclick 属性标签均必须返回 UNSAFE_RICH_TEXT 且零落库。
   - 图片安全反例：伪造 PNG 扩展名的文本文件、超 5 MiB 文件、越权引用其他用户的 assetId、伪造外链 URL 作为贴纸均必须返回 INVALID_ASSET / 404。
2. 局部富文本与旧数据兼容：验证已有 textRuns 的节点经纯文本 rename 后局部加粗/高亮不丢失；验证历史旧文档（含 WangEditor 旧 HTML、无 summaryId/outBorderId）可无损读回与局部编辑。
3. 含媒体删除与撤销闭环：验证含图片与公式的分支在未预演时直接 delete 被 409 PREVIEW_REQUIRED 拦截；预演提交删除后，通过 restore_history(mode='undoChange') 100% 恢复节点、图片与公式，且浏览器渲染正常。
4. 一等覆盖物：验证两点之间存在两条不同样式关联线时，可按 relationId 精确改样式、反转方向、单删一条而不影响另一条；验证旧 summary/outBorder/relate 语法仍完全兼容。
5. 开关回退：将 C2 开关关闭后，确认恢复含媒体分支禁止移动/删除的原有保护，V0.1/V0.2/V0.3/C1 回归零失败。

对确认的问题保留复现证据，最小修复并补回归用例，重跑三仓回归命令。将报告写入 docs/mcp-canvas-full-capability/phase2Review.md 并更新 progress.md 给出 G-C2 结论。只在隔离环境测试，不操作生产、不发布、不提交或推送 Git。
```
