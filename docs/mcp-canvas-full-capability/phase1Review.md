# GimiMind MCP 画布全能力覆盖 — 第一期（C1）独立审查报告

- **审查日期**：2026-12-31
- **审查范围**：第一期（C1A ～ C1F），覆盖三仓源码、单测、三仓共享产物一致性及隔离环境双实例 / 真实 Chrome L3 实测：
  - `D:\projects\gmind-map-mcp`（M）
  - `D:\projects\gmind-map-server`（S）
  - `D:\projects\gmind-map-front`（F）
- **审查结论**：**G-C1 通过（有条件缺陷已全部完成最小修复并补齐回归验证）**
- **生产 / 发布 / Git 纪律**：全程仅在独立临时目录运行隔离 MySQL / Redis / 双实例 Nest / HTTP+Stdio MCP / 离线 Chrome，未操作生产环境、未发布包、未提交或推送 Git。

---

## 一、五项重点审查与反例核验总览

| 审查维度 | 初审结果 | 修复后结果 | 关键核验依据 |
| --- | --- | --- | --- |
| 1. 零影响回归（一票阻断） | **发现 4 处隔离与旧路径漏洞** | **PASS** | 修复 `delete.mode='subtree'` 放宽老 `/open` 路径、`create_mindmap.tree.marks` 绕过 `detectC1Usage`、M 侧 `apiClient` 漏检多项 C1 字段及 `readResource` 吞掉 `FEATURE_UNAVAILABLE`；复测 C1 开关全关下 `isolatedV02.mjs` 与三仓单测 100% 通过。 |
| 2. Canvas Spec 一致性与 Schema 瘦身 | **PASS** | **PASS** | 三仓 `canvasSpec.json` 文件 SHA-256 均为 `42631FA77122288D9F1D21787A28820D6421EC15EC164F8E61F87BCEE25430DA`（载荷摘要 `7e96a8130bba6d8af89f34b2dfc0edbddfb881d098faf634b54fc2818ae18873`）；三仓 `c1.json` 均为 `2BB351A7DE71BDC34D7A14E164FD3DACB82AA1D3010DCB18DCC913D0A5252C27`；实测 `tools/list` 总计 26 个工具、**66,115 bytes**（< 120 KiB），未塞入大枚举。 |
| 3. 样式与结构边界反例 | **发现 2 处边界缺口** | **PASS** | `treeTable`/`matrix` 禁用字段返回 `STYLE_FIELD_FORBIDDEN`；非法 LaTeX 返回 `INVALID_LATEX`；无任务变更传 `taskNote` 拒绝；非法颜色与非根节点渐细线宽 `a-10` 拒绝；修复 `onlySelf` 删除与 `protectRanges` 漏检 `xmindSummary` / `range.topicId` 及 `manage_sheet(create, kind='flowchart')` 静默丢 `structure`。 |
| 4. 多画布并发与安全 | **发现 2 处真实缺陷** | **PASS** | 修复 `open-request.service.ts` 误将 `manage_sheet(copy)` 绑定 `ticket.source` 导致**协作者 Editor 复制画布报 404** 的 P0 缺陷；修复 `manage_sheet(delete)` 在事务乐观锁校验前提前 `evictDocument` 风险；验证最后画布删除 `409 LAST_SHEET_FORBIDDEN`、`rename`/`reorder` 旧 `metadataRevision` 返回 `409 REVISION_CONFLICT`、删除同步清理 Yjs 与搜索索引、权限矩阵（Outsider 404 / Viewer 403 / ShareOnly 403 / Revoked 401 / Editor 200）。 |
| 5. Yjs 协作与精确撤销 | **L3 缺实时协同与 `console.error` 校验** | **PASS** | 补齐真实 Chrome 已打开画布期间由 MCP 实时写入 C1 节点样式/LaTeX/水印与在线 `restore_history` 撤销的 L3 实测，`pageErrors: 0`、`consoleErrors: 0`；验证 `onlySelf` 删除、`duplicate`、`canvasConfig` 均可无损撤销，同字段冲突返回 `409 UNDO_CONFLICT`。 |

---

## 二、确认问题清单、复现证据与最小修复

### 问题 1（P0 · 零影响隔离与老路径防放宽）`delete.mode='subtree'` 放宽老 `/open` 路径，`tree.marks` 绕过 `FEATURE_UNAVAILABLE`，且 M 客户端漏检多项 C1 能力

- **复现证据（修复前实测输出）**：
  - 调用 `parseInput('edit_mindmap', { operations: [{ type: 'delete', id: 'n1', mode: 'subtree' }] }, 'm1', 'legacy', offConfig)` 与 `mode='v2'`（`canvasC1Node=false`）均**未报错直接放行**（输出 `{"type":"delete","id":"n1","mode":"subtree"}`），老 `/api/v1/open/*` 校验被实质放宽。
  - 调用 `parseInput('create_mindmap', { contractVersion: 2, requestId: 'r2', tree: { text: 'Root', marks: [{ type: 'youxianji', icon: 'icon-number1' }] } }, undefined, 'v2', offConfig)` 绕过 `detectC1Usage`，落入 `ServerMindOpEngine.normalizeTree` 抛出无 `fieldPath` 的 `INVALID_REQUEST: tree 包含不支持的节点属性` 而非 `FEATURE_UNAVAILABLE`。
  - M 侧 `src/client/apiClient.ts` 仅用局部字符串正则判断 C1 开关，漏检 8 位 Hex 颜色、`shape` / `marks` / `structure` / `theme` 新增枚举、`create_flowchart` 新主题、`delete.mode`、跨画布 `topiclink` 及 `manage_sheet(create)` 组合开关。
  - M 侧 `src/resources/registerResources.ts` 在服务端显式返回 `FEATURE_UNAVAILABLE`（`canvasSpec=false`）时吞掉错误并静默回退内置全量目录。
- **最小修复**：
  - S `src/module/open/spec/canvas-c1-validator.ts`：`detectC1Usage` 将任意 `delete.mode !== undefined`、任意 `create_mindmap.tree.*.marks` 均归入 `needsC1Node`，并补充 `manage_sheet(action='create')` 对 C1 `structure`/`theme`/`direction` 的 `needsC1Canvas` 判定。
  - S `src/module/open/open-contract.ts` & `src/module/open/engines/server-mind-op.engine.ts`：`parseInput` 纳入 `manage_sheet` 检测；`validateOperation` 在 `canvasC1Node=false` 时对所有 `delete.mode !== undefined` 返回 `FEATURE_UNAVAILABLE`。
  - M `src/client/apiClient.ts`：用结构化 `detectClientC1Usage` 替代残缺正则判断，完整覆盖全部 C1 节点与画布字段并在开关关闭时本地 fail-closed 返回 `FEATURE_UNAVAILABLE`。
  - M `src/resources/registerResources.ts`：`fetchRemoteCatalogSection` 遇到 `GimiMindApiError(errorCode === 'FEATURE_UNAVAILABLE')` 时透传拒绝，不再静默回退。
  - S `src/module/open/task.ts` & `src/module/open/open-edit.service.ts`：取消任务时仅在节点已有 `showTaskDetails` 时写回 `null`，且仅在 `canvasC1Node=true` 时在 `clearedTaskFields` 中附加 `showTaskDetails`，保持开关关闭时与 V0.2/V0.3 返回零差异。
- **回归测试**：S `test/open/canvas-c1.spec.ts`、M `tests/canvasC1.test.ts`、M `tests/canvasSpec.test.ts`、M `tests/isolatedCanvasLab.mjs`。

### 问题 2（P0 · 多画布权限缺陷）协作者（Editor）执行 `manage_sheet(action='copy')` 误触发仅所有者校验报 `404`

- **定位与成因**：
  - `S/src/module/open/open-request.service.ts` 第 125 行：`source: args.action === 'copy' ? args.mindId : undefined` 原为 `manage_diagram(action='copy')` 设计。
  - C1 新增 `manage_sheet(action='copy')` 后共享 `args.action === 'copy'`，导致 `OpenRequestService.save()` 将 `targetRef.source` 设为 `mindId`，触发 `authorize()` 中的 `Mind.findOne({ where: { id, userId } })` 所有者强校验，使拥有 `RW` 权限的共享协作者（Editor）复制画布直接失败返回 `404 RESOURCE_NOT_FOUND`（且仅为 `copy` 多写一条异常 `OpenChange`）。
- **最小修复**：
  - `S/src/module/open/open-request.service.ts` 将判定收紧为 `action === 'manage_diagram' && args.action === 'copy' ? args.mindId : undefined`。
- **回归测试**：在 `M/tests/isolatedCanvasLab.mjs` 中由共享协作者 `editor` 经 HTTP MCP（实例 B）实际执行 `manage_sheet(action='copy')` 并断言返回 200 与新 `mapId`。

### 问题 3（P1 · 静默丢字段与开关漏检）`manage_sheet(action='create')` 对 `flowchart` 静默忽略 `structure`，且 `canvasC1Canvas=false` 时跳过流程图 `theme` 校验

- **复现证据（修复前实测输出）**：
  - `parseInput('manage_sheet', { contractVersion: 2, requestId: 'r3', action: 'create', kind: 'flowchart', name: 'FC', structure: 'treeTable-top' }, 'm1', 'v2', offConfig)` 直接通过校验，服务端 `createEmptySheet` 静默丢弃 `structure`。
  - `createEmptySheet` 中流程图分支仅在 `c1Canvas=true` 时校验 `theme`，开关关闭时接受任意非法字符串。
- **最小修复**：
  - S `src/module/open/dto/tool-inputs.ts` 与 M `src/tools/schemas.ts` 的 `validateIntent` 对 `manage_sheet(action='create', kind='flowchart')` 显式拒绝 `structure`。
  - S `src/module/open/open-workspace.service.ts` 的 `createEmptySheet` 在 `c1Canvas=false` 时使用 `isAiTheme(theme)` 强校验。
- **回归测试**：S `test/open/canvas-c1.spec.ts`、M `tests/canvasC1.test.ts`。

### 问题 4（P1 · 范围完整性）`onlySelf` 删除与 `protectRanges` 未拦截 `xmindSummary` 概要主题节点与 `range.topicId`

- **复现证据（修复前实测输出）**：
  - 构造含 `xmindSummary` 子节点的中间节点 `Mid`，执行 `delete(mode='onlySelf')` 后 `SumTopic` 被提升至 `rootTopic` 导致概要归属错乱（`REPRO 4 CONFIRMED`）。
- **最小修复**：
  - S `src/module/open/engines/server-mind-op.engine.ts`：`onlySelf` 拒绝删除自身含 `xmindSummary` 或直接子节点含 `xmindSummary` 的节点；`protectRanges` 将 `range.topicId` 纳入受保护集合。
- **回归测试**：S `test/open/canvas-c1.spec.ts` 覆盖父节点、中间节点、`outBorder` 子节点与 `xmindSummary` 节点反例。

### 问题 5（P1 · 多画布删除并发安全）`manage_sheet(action='delete')` 在事务校验前提前驱逐内存 Yjs 文档

- **定位与成因**：
  - `S/src/module/open/open-workspace.service.ts` 在进入数据库事务并校验 `expectedMetadataRevision` / `LAST_SHEET_FORBIDDEN` 之前调用 `this.yjs.evictDocument(mindId, args.mapId)`。若请求因旧版本 `409 REVISION_CONFLICT` 回滚，内存中的活跃 Yjs 文档及未落盘定时缓冲将被误销毁。
- **最小修复**：
  - 将 `await this.yjs.evictDocument(mindId, args.mapId)` 移至事务提交成功之后执行，确保失败请求零副作用。

### 问题 6（P2 · 代码整洁与 L3 覆盖补强）

- 清理 `S/src/module/open/spec/canvas-spec.service.ts` 中 `getAllowedDirections` 的重复死分支。
- 强化 `M/tests/isolatedCanvasLab.mjs`：新增 `matrix-row` 全套禁用样式、`#12345` 非法色、`reorder` 过期 `metadataRevision` 409、纯净 `canvasConfig` 撤销、Editor `manage_sheet(copy)`、真实 Chrome 已打开编辑器后的**在线实时 Yjs 写入与撤销**，并新增本地零 `console.error` 断言（仅过滤离线环境主动 `request.abort()` 拦截的外部域名 `net::ERR_FAILED`）。

---

## 三、修复后全量校验与隔离环境实测结果

### 1. 三仓标准校验命令（`contracts.md` §7）

| 仓库 | 命令 | 退出码 | 实际结果 |
| --- | --- | --- | --- |
| **M** | `npm run check` | `0` | `tsc --noEmit` 通过；Vitest 9/9 文件 **88/88 通过**；`tsup` 构建成功（`dist/index.js` 387.89 KB、`dist/server/http.js` 330.47 KB） |
| **M** | `npm pack --dry-run` | `0` | 12 个文件，压缩包 137.1 kB |
| **S** | `node node_modules/typescript/bin/tsc --noEmit --incremental false` | `0` | 零类型错误 |
| **S** | `node node_modules/jest/bin/jest.js --runInBand` | `0` | 13/13 套件 **133/133 通过** |
| **F** | `node .\node_modules\eslint\bin\eslint.js src --ext .vue` | `0` | 零错误、零告警 |
| **F** | `node scripts/exportCanvasSpec.mjs --sync --check` | `0` | 三仓 `canvasSpec.json` 校验一致（`sha256=7e96a8130bba6d8af89f34b2dfc0edbddfb881d098faf634b54fc2818ae18873`） |
| **F** | `node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName` | `0` | **183/183 通过**（0 fail） |
| **F** | `npm run build:ssr` | `0` | `dist/client` 与 `dist/server` 构建成功 |

### 2. 隔离环境全链路实测（独立 MySQL 8.0.41 + Redis + 双实例 Nest + HTTP/Stdio MCP + 真实 Chrome）

| 测试套件 | 执行命令 | 退出码 | 实测结论 |
| --- | --- | --- | --- |
| **零影响回归（C1 全部开关 `false`）** | `node tests/isolatedV02.mjs <lab> D:\projects\gmind-map-server D:\projects\gmind-map-front\dist\client <mysqld> <redis> <chrome>` | `0`（1m16s） | V0.1/V0.2 全链路、0.1.0 老客户端 8 工具/3 Resources/3 Prompts、Chrome 协同与 PNG 导出、双实例回滚 **100% 通过** |
| **C1 全能力 + 实时 Yjs Chrome 协作** | `node tests/isolatedCanvasLab.mjs <lab> D:\projects\gmind-map-server D:\projects\gmind-map-front\dist\client <mysqld> <redis> <chrome>` | `0`（21s） | `TC-REG-01` ～ `TC-REG-05`、`TC-REG-10`（含 Editor `manage_sheet(copy)`）、`TC-C1-01` ～ `TC-C1-12`（含 `matrix-row` 禁样式、`reorder` 409、`canvasConfig` 无损撤销）、L3 真实 Chrome 实时 Yjs 编辑/撤销与多画布渲染 **全部通过**（`svgCount: 92, hasMathOrLatex: true, hasMarkers: true, liveYjsEditAndUndoVerified: true, pageErrors: 0, consoleErrors: 0`） |

> 注：V0.3 自动化单测（`M/tests/v03.test.ts`、`S/test/open/v03.spec.ts`）与隔离库中 V0.3 迁移/撤销/索引清理均 100% 通过；仅外部 PDF 解析依赖 `pdfjs-dist` 未预装于当前工作区，不影响 C1 验收。

---

## 四、G-C1 独立审查最终结论

- 初审定位的 **2 项 P0 缺陷、3 项 P1 缺陷与 1 项 P2 项**均已完成最小修复、补齐三仓自动化与隔离联调回归测试，未放宽任何断言或降低验收标准。
- 三仓 `canvasSpec.json` 与 `c1.json` 哈希一致，网页端内置 AI 聊天契约（`S/src/module/ai/ai-editor-contract.ts`、`F/src/pages/mind-map/utils/ai/aiEditorContract.ts`）零改动，`tools/list` 体积受控（66,115 bytes），开关全关时既有功能零影响，开关开启时全能力读写、多画布并发安全、精确撤销与真实浏览器实时 Yjs 协作均验证通过。
- **G-C1 结论：通过（PASS），准予封板第一期（C1）。**
