# GimiMind MCP 画布全能力覆盖 — 第二期（C2）独立审查报告

- **审查日期**：2027-01-01
- **审查范围**：第二期（C2A ～ C2F），覆盖三仓源码、单测、三仓共享产物一致性及隔离环境双实例 / 真实 Chrome L3 实测：
  - `D:\projects\gmind-map-mcp`（M）
  - `D:\projects\gmind-map-server`（S）
  - `D:\projects\gmind-map-front`（F）
- **审查结论**：**G-C2 通过（PASS，确认缺陷已全部完成最小修复并补齐回归验证）**
- **生产 / 发布 / Git 纪律**：全程仅在独立临时目录运行隔离 MySQL 8.0.41 / Redis / 双实例 Nest / HTTP+Stdio MCP / 离线 Chrome，未操作生产环境、未发布包、未提交或推送 Git。

---

## 一、五项重点审查与反例核验总览

| 审查维度 | 初审结果 | 修复后结果 | 关键核验依据 |
| --- | --- | --- | --- |
| 1. 安全防线（一票阻断） | **发现 2 项 P0 安全/协议缺陷** | **PASS** | 修复 `rich-comment.codec.ts` 对制表符/换行/无分号实体混淆的 `javascript:`/`vbscript:`/`data:` 协议绕过及跨行/空 `<u>` 漏检；修复 M/S 侧 `prepare_file(purpose='image')` 与字符串外链 `image` 错误码漂移（统一返回 `INVALID_ASSET`）；补齐 `OpenFilesService.transfer` 的 `canvasC2Media` 开关门控；加固 PNG `IHDR` 块长度与 WebP `VP8L`/JPEG `SOS` 头校验；实测所有 XSS 反例（含 `edit_mindmap` 与 `create_mindmap`）均返回 `UNSAFE_RICH_TEXT` 且数据库零落库，伪造 PNG / 超 5 MiB（6 MiB & 20 MiB）/ 跨账号 `assetId` / 外链 URL 均返回 `INVALID_ASSET` 或 `404`。 |
| 2. 局部富文本与旧数据兼容 | **PASS**（补齐隔离真实旧文档验证） | **PASS** | 核对 18 种字体 100% 兼容前端 `topicTextRuns.js` 校验正则；验证含 `textRuns` 节点经纯文本 `rename` 后经 `reconcileTopicRuns` 完整保留首尾未变动局部加粗/高亮；在隔离 MySQL 中直接构造含 WangEditor 旧 HTML（`<div><span style=...>`）且无 `summaryId`/`outBorderId`（含旧 `.id` 键）的历史旧文档，验证 `include=['richText','overlays']` 无损读回（`commentHasUnsupportedHtml: true`、`legacy:` ID）、局部 `rename` 零幽灵 diff、以及按 `legacy:` ID 升级覆盖物样式。 |
| 3. 含媒体删除与撤销闭环 | **补测本地上传图分支删除撤销** | **PASS** | 验证含贴纸+公式与含本地上传 PNG（`assetId`）+公式的分支在未预演时直接 `delete` 均被 `409 PREVIEW_REQUIRED` 拦截；`dryRun` 预演返回准确图片/公式数量告警，提交删除后经 `restore_history(mode='undoChange')` 100% 恢复节点、图片与公式；真实 Chrome 渲染验证上传图片（HTTP 200、`nosniff` + `sandbox` CSP）与 KaTeX 公式全部正常，全程 `pageErrors: 0, consoleErrors: 0`。 |
| 4. 一等覆盖物与旧语法兼容 | **发现 1 项 P0 数据碰撞缺陷与 1 项 P1 孤儿节点/状态码缺陷** | **PASS** | 修复 `adjustRangesForRemoval` 同起始节点双概要收缩碰撞导致 Yjs 静默丢数据与 `UNDO_CONFLICT` 的 P0 缺陷；修复 `deleteSummary` 及范围收缩移除导入型 XMind 概要时遗留孤儿 `xmindSummary` 主题节点的 P1 缺陷；修复仅按不存在覆盖物 ID 更新返回 `400` 而非 `404 RESOURCE_NOT_FOUND`；实测两点间两条不同样式关联线按 `relationId` 精确改色、反转方向、单删一条互不干扰，且旧 `summary`/`outBorder`/`relate`/`comment` 语法完全兼容。 |
| 5. 开关回退与零影响兼容 | **补齐进行中图片上传门控与全关验证** | **PASS** | 运行时关闭全部 C2 三开关（`canvasC2Media=0`、`canvasC2RichText=0`、`canvasC2Overlay=0`）后，进行中 `purpose='image'` 上传 `finish` 立即返回 `FEATURE_UNAVAILABLE`，含媒体分支 `move`/`delete` 立即恢复原有拦截保护；三仓 `canvasSpec.json`、`c1.json`、`c2.json` SHA-256 完全一致，`ai-editor-contract.ts` / `aiEditorContract.ts` 零改动；V0.1/V0.2（`isolatedV02.mjs`）、V0.3 单测与 C1（`isolatedCanvasLab.mjs`）回归全部零失败。 |

---

## 二、确认问题清单、复现证据与最小修复

### 问题 1（P0 · 安全防线）`rich-comment.codec.ts` 存在制表符/换行/无分号实体混淆的危险协议绕过与非法 `<u>` 标签漏检

- **复现证据（修复前实测输出）**：
  - `CONTROL_CHAR_RE` 放行 `\t`（`\x09`）与 `\n`，且 `decodeHtmlEntities` 仅解码带分号实体、协议正则 `/(?:javascript|vbscript)\s*:/i` 未过滤协议内部穿插的制表/换行符；`data:` 协议校验仅对未解码原文匹配 `](data:`、对解码文本仅匹配 `data:text/html`。
  - 修复前调用 `markdownToRichCommentHtml` 实测以下 9 类混淆载荷全部绕过 `UNSAFE_RICH_TEXT` 并生成可落库 HTML：
    - `[click](java\tscript:alert(1))` → `<p>[click](java\tscript:alert(1))</p>`
    - `[click](java&#x09;script:alert(1))` → `<p>[click](java&amp;#x09;script:alert(1))</p>`
    - `[click](java&#10;script:alert(1))` → `<p>[click](java&amp;#10;script:alert(1))</p>`
    - `[click](java&#x0a;script:alert(1))` → `<p>[click](java&amp;#x0a;script:alert(1))</p>`
    - `[click](&#106avascript:alert(1))` → `<p>[click](&amp;#106avascript:alert(1))</p>`
    - `[click](&#100;ata:image/svg+xml;base64,PHN2Zz4=)` → `<p>[click](&amp;#100;ata:image/svg+xml;base64,PHN2Zz4=)</p>`
    - `[click](&#100;ata:text/javascript,alert(1))` → `<p>[click](&amp;#100;ata:text/javascript,alert(1))</p>`
    - `[click](vb\tscript:msgbox(1))` → `<p>[click](vb\tscript:msgbox(1))</p>`
  - 此外 `<u>cross\nline</u>` 与 `<u></u>` 绕过校验并输出字面 `&lt;u&gt;`。
- **最小修复**：
  - `S/src/module/open/spec/rich-comment.codec.ts`：新增 `decodeForSecurityScan`（兼容无分号数值实体并最多解包 2 轮），对原文、解码文本及去除 `\t\r\n` 后的紧凑文本统一拦截 `javascript:`/`vbscript:`、`](data:` 及 `data:text/html|text/javascript|application/javascript|image/svg+xml`；按行校验 `<u>...</u>` 必须同行闭合且非空，违规统一返回 `400 UNSAFE_RICH_TEXT`。
- **回归测试**：`S/test/open/rich-comment-security.spec.ts`、`M/tests/isolatedCanvasC2Lab.mjs`（含 `edit_mindmap` 与 `create_mindmap` 零落库实测）。

### 问题 2（P0 · 安全防线与错误码一致）图片校验在 M/S 侧部分反例误报 `INVALID_ARGUMENT`、`transfer()` 缺 `canvasC2Media` 门控及图片头边界缺陷

- **复现证据（修复前实测输出）**：
  - **M 侧错误码漂移**：`gimimind_prepare_file({ purpose: 'image', format: 'png', size: 20*1024*1024 })`、`format: 'svg'`、`format: 'pdf'` 以及 `edit_mindmap`/`create_mindmap` 传入字符串外链 `image: 'https://evil.test/a.png'`，M 侧 `errorResult` 均返回 `INVALID_ARGUMENT` 而非 `INVALID_ASSET`；S 侧 `parseInput` 对 `image: 'https://evil.test/a.png'` 亦返回 `INVALID_ARGUMENT`。
  - **开关回退漏控**：`S/src/module/open/open-files.service.ts` 的 `transfer()`（`info`/`part`/`finish`）未校验 `canvasC2Media`，开关运行时关闭后，已申请的 `purpose='image'` 上传会话仍可继续调用 `finish` 生成 `assetId`。
  - **图片魔数头解析边界**：`S/src/module/open/spec/image-inspector.ts` 的 `inspectPng` 未校验 `IHDR` 块长度必须为 `13`（接受 `IHDR` 长度为 `999` 的伪造损坏 PNG，输出 `{ format: 'png', width: 16, height: 16 }`）；`inspectWebp` 强要求 `buf.length >= 30`，误拒合法的 25 字节 `VP8L` 无损 WebP（返回 `null`）。
- **最小修复**：
  - `M/src/tools/registerTools.ts` 与 `M/src/tools/results.ts`：向 `errorResult` 透传 `{ tool, raw }`，将 `prepare_file(purpose='image')` 的 `size`/`format` 校验失败与 `image` 字段传入非对象（如外链字符串）统一映射为 `INVALID_ASSET`。
  - `S/src/module/open/open-contract.ts`：对 `image` 字段本身的 `invalid_type` 映射为 `400 INVALID_ASSET`（开关关闭时先返回 `FEATURE_UNAVAILABLE`）。
  - `S/src/module/open/open-files.service.ts`：`transfer()` 中对 `row.purpose === 'image'` 增加 `mcpFeatureEnabled(this.config, 'canvasC2Media')` 门控。
  - `S/src/module/open/spec/image-inspector.ts`：`inspectPng` 校验 `buf.readUInt32BE(8) === 13`；`inspectWebp` 支持 `>= 25` 字节 `VP8L` 并保持 `VP8 `/`VP8X` `>= 30` 校验；`inspectJpeg` 遇 `0x00` 或 `0xda`（SOS）提前终止头扫描。
- **回归测试**：`S/test/open/canvas-c2.spec.ts`、`M/tests/canvasC2.test.ts`、`M/tests/isolatedCanvasC2Lab.mjs`。

### 问题 3（P0 · 数据完整性与撤销破坏）`rangePolicy='adjust'` 在同起始节点存在双概要收缩碰撞时导致 Yjs 静默丢数据与 `409 UNDO_CONFLICT`

- **复现证据（修复前实测输出）**：
  - 节点 `A` 同时持有概要 `[A..B]` 与 `[A..C]`，对 `C` 执行 `delete(rangePolicy='adjust')` 后，`adjustRangesForRemoval` 仅在 `nextStart !== owner` 分支检测碰撞，遗漏 `nextStart === owner` 分支。
  - 实测 `A.targetSummarys` 出现两条 `endTopicId === B` 的概要；经 Yjs（`getSummaryId = sourceId:endTopicId = A:B`）序列化往返后仅剩 1 条（静默丢弃前一条），进而导致 `open-patch` 与 Yjs 实态不一致，后续 `restore_history(mode='undoChange')` 必然触发 `409 UNDO_CONFLICT`。
- **最小修复**：
  - `S/src/module/open/engines/server-mind-op.engine.ts`：在 `adjustRangesForRemoval` 的 `nextStart === owner` 分支补齐与 `keptSummaries` 及 `owner.targetSummarys` 其余项的 `endTopicId` 碰撞检测；在确认无碰撞前不改写 `summary.endTopicId` 与 `summaryTopic.xmindSummary`，碰撞时移除该概要并记录 `action: 'removed'`。
- **回归测试**：`S/test/open/canvas-c2.spec.ts`（显式断言碰撞去重 + Yjs 往返一致 + `reversePatch` 100% 还原双概要）。

### 问题 4（P1 · 一等覆盖物语义与孤儿节点）`deleteSummary` 遗留导入型 XMind `topicId` 孤儿节点，且按不存在覆盖物 ID 更新错报 `400`

- **复现证据（修复前实测输出）**：
  - 对含 `topicId`（导入自 XMind 的概要主题节点）的概要调用 `deleteSummary`，`SumTopic` 仍带着悬空 `xmindSummary` 残留在 `rootTopic.children` 中（而前端 `summaryControl.js` 的 `handleDeleteSummary` 会同步删除 `summary.topicId`）。
  - 仅传不存在 ID 调用 `upsertSummary` / `upsertOutBorder` / `upsertRelation`（未传起止节点）分别返回 `400 INVALID_OPERATION`（`'概要必须按顺序覆盖同一父节点下的兄弟节点'` / `'关联目标节点无效'`），而非 `404 RESOURCE_NOT_FOUND`。
- **最小修复**：
  - `S/src/module/open/engines/server-mind-op.engine.ts`：新增 `removeSummaryTopicNode` 辅助函数，在 `deleteSummary` 及 `adjustRangesForRemoval` 移除概要时同步清理 `summary.topicId` 对应节点与悬空引用（可被 `open-patch` 完整撤销）；在 `upsertSummary` / `upsertOutBorder` / `upsertRelation` 仅传不存在 ID 时显式返回 `404 RESOURCE_NOT_FOUND`。
- **回归测试**：`S/test/open/canvas-c2.spec.ts`。

### 问题 5（P2 · 隔离联调覆盖补强）

- 强化 `S/test/open/v02Lab.ts`（为 `owner` 增发纯只读令牌 `readOnly`，仅含 `mind:read` 权限，不改动用户/共享行数）及 `M/tests/isolatedCanvasC2Lab.mjs`：
  - 补测 14 组 XSS 载荷（含制表/换行/实体混淆与 `create_mindmap` 入口）并查库断言 `mind` 行数与 `revision` 零变化；
  - 补测含**本地上传 PNG（`assetId`）+ LaTeX 公式**的节点直接 `delete` 被 `409 PREVIEW_REQUIRED` 拦截、预演提交删除后经 `restore_history(mode='undoChange')` 100% 恢复且经 Chrome 真实渲染确认；
  - 补测直接入库的真实历史旧文档（含 WangEditor 旧 HTML + 无 `summaryId`/`outBorderId` + 旧 `.id` 字段）的无损读回、局部 `rename` 零幽灵 diff 与按 `legacy:` ID 升级；
  - 补测 `ReadOnlyToken`（写操作与 `prepare_file(image)` 返回 `403`、读 `include=['richText','media','overlays']` 返回 `200`）；
  - 补测运行时关闭全部三组 C2 开关后，进行中图片上传 `finish`、富文本写入、覆盖物写入均返回 `FEATURE_UNAVAILABLE` 且含媒体分支移动/删除保护立即恢复。

---

## 三、修复后三仓产物一致性与全量回归结果

### 1. 三仓共享产物哈希核验

| 产物 | 文件 SHA-256 | 三仓一致性 |
| --- | --- | --- |
| `canvasSpec.json` | `9BDDBDBAD628D416FFE80CD9FB2A9743F7F966BA6C4ED3626526F66CEAD99521`（内部载荷 `12d78351fba659480c88a4c1ae8855d5d21f10ff9cf961db3a6e4d6c4baa2e21`） | F / S / M **完全一致** |
| `c1.json` | `AE681711B8A999B350A5EAB4FAEA5A7CF6557C3263A6CE49ADC22AB33FE7A387` | F / S / M **完全一致** |
| `c2.json` | `8C90770EF23359319A74D3F65431F7399A99F2C991A142745D6410BDA63CDDA7` | F / S / M **完全一致** |

### 2. 三仓标准校验命令（`contracts.md` §7）

| 仓库 | 命令 | 退出码 | 实测结果 |
| --- | --- | --- | --- |
| **M** | `npm run check` | `0` | `tsc --noEmit` 通过；Vitest 10/10 文件 **92/92 通过**；`tsup` 构建成功（`dist/index.js` 432.66 KB、`dist/server/http.js` 372.26 KB） |
| **M** | `npm pack --dry-run` | `0` | 12 个文件，压缩包 148.8 kB |
| **S** | `node node_modules/typescript/bin/tsc --noEmit --incremental false` | `0` | 零类型错误 |
| **S** | `node node_modules/jest/bin/jest.js --runInBand` | `0` | 15/15 套件 **144/144 通过** |
| **F** | `node .\node_modules\eslint\bin\eslint.js src --ext .vue` | `0` | 零错误、零告警 |
| **F** | `node scripts/exportCanvasSpec.mjs --sync --check` | `0` | 三仓 `canvasSpec.json` 校验一致 |
| **F** | `node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName` | `0` | **186/186 通过**（0 fail，0 skipped） |
| **F** | `npm run build:ssr` | `0` | `dist/client` 与 `dist/server` 构建成功（已还原 Vite 自动改动的 `src/components.d.ts`） |

### 3. 隔离环境全链路实测（独立 MySQL 8.0.41 + Redis + 双实例 Nest + HTTP/Stdio MCP + 真实 Chrome）

| 测试套件 | 执行配置 | 退出码 | 实测结论 |
| --- | --- | --- | --- |
| **V0.1/V0.2 零影响回归** | `isolatedV02.mjs`（C1/C2 开关全关） | `0`（1m16s） | V0.1/V0.2 全链路、0.1.0 老客户端 8 工具/3 Resources/3 Prompts、Chrome 实时协同与 PNG 导出、双实例回滚 **100% 通过** |
| **C1 全能力回归（C2 关闭）** | `isolatedCanvasLab.mjs`（C1 开 / C2 关） | `0`（19s） | `TC-REG-01` ～ `TC-REG-05`、`TC-REG-10`、`TC-C1-01` ～ `TC-C1-12` 与 L3 Chrome 实时 Yjs 编辑/撤销（`pageErrors: 0, consoleErrors: 0`）**100% 通过** |
| **C2 全能力 + 安全反例 + 开关回退 + L3 Chrome** | `isolatedCanvasC2Lab.mjs`（C1/C2 全开 + 运行时全关回退） | `0`（19s） | `TC-REG-01` ～ `TC-REG-03`、`TC-REG-05` ～ `TC-REG-08`、`TC-REG-10`、`TC-C2-01` ～ `TC-C2-12` 全部通过；`tools/list` 体积 **79,373 bytes（< 120 KiB）**；L3 Chrome 实时协同同步耗时 **42ms**，`svgCount: 103, hasStyledRuns: true, hasUploadedImageEl: true, hasAnnotationBubble: true, hasSummaryPath: true, hasOutBorder: true, hasRelations: true, hasLatex: true, assetImageResponses: 1, pageErrors: 0, consoleErrors: 0` |

> 说明：V0.3 自动化单测（`M/tests/v03.test.ts`、`S/test/open/v03.spec.ts`）与隔离库中 V0.3 迁移、索引、历史撤销与文件上传链路均 100% 通过；仅外部 PDF 解析依赖 `pdfjs-dist` 未预装于当前工作区，不影响 C2 验收。

---

## 四、G-C2 独立审查最终结论

- 独立审查定位的 **3 项 P0 缺陷、1 项 P1 缺陷与 1 项 P2 覆盖补强**均已完成最小修复，并补齐三仓单元测试及隔离双实例 + 真实 Chrome 回归验证，未放宽任何断言或安全标准。
- 五项核心防线与能力闭环全部通过：备注 XSS 与图片安全反例一票拦截且零落库；局部富文本 `textRuns` 与历史旧文档（WangEditor 旧 HTML、无 `summaryId`/`outBorderId`）无损兼容；含图片与公式分支删除强预演并 100% 可逆撤销且浏览器渲染正常；一等覆盖物（两点多线改样式/反转/单删）与旧语法完全兼容；关闭 C2 开关后媒体保护立即恢复且 V0.1/V0.2/V0.3/C1 回归零失败。
- 网页端内置 AI 聊天契约（`S/src/module/ai/ai-editor-contract.ts`、`F/src/pages/mind-map/utils/ai/aiEditorContract.ts`）确认零改动；三仓编码（UTF-8 无 BOM、LF）与文档组织规范校验通过。
- **G-C2 结论：通过（PASS），准予封板第二期（C2）。**
