# GimiMind MCP 画布全能力覆盖 — 第一期（C1）实施进展与验收报告

- **实施日期**：2026-12-31
- **实施范围**：第一期（C1），涵盖 **C1A ～ C1F**（跨 `gmind-map-front` / `gmind-map-server` / `gmind-map-mcp` 三仓开发、单测与隔离联调）
- **当前状态**：**Phase 1（C1）全部完成，G-C1 门禁全部通过（已停止于第一期，未启动第二期）**
- **生产 / 发布 / Git 状态**：未操作生产环境、未发布包、未提交或推送 Git

---

## 一、核心红线核查结果

| 红线要求 | 验证结果 | 证据 |
| --- | --- | --- |
| 1. 独立开关默认全 `false`，开关关闭时 V0.1/V0.2/V0.3 零变化 | **通过** | `S/src/environments/index.ts` 与 `open-contract.ts` 新增 `canvasSpec`、`canvasC1Node`、`canvasC1Canvas`、`canvasC1Sheet`，默认全为 `false`。开关关闭时 `isolatedV02.mjs`（含 0.1.0 旧客户端 8 工具、3 Resources、3 Prompts、浏览器协作、PNG 导出、双实例回滚）全部通过（exit 0），且所有 C1 新接口/操作/字段返回 `FEATURE_UNAVAILABLE`。 |
| 2. 不污染网页端 AI 聊天助手 | **通过** | `git diff` 确认 `S/src/module/ai/ai-editor-contract.ts` 与 `F/src/pages/mind-map/utils/ai/aiEditorContract.ts` 均零改动；`S/test/open/canvas-c1.spec.ts` 与 `F/tests/canvasC1Render.test.mjs` 均执行了 `TC-REG-04` 断言。 |
| 3. 大枚举不塞进 Tool Input Schema | **通过** | `M/tests/canvasC1.test.ts` 与实跑 `isolatedCanvasLab.mjs` 验证 `tools/list` 序列化体积为 **66,115 bytes（< 120 KiB）**，不含 30+ 主题、40+ 形状或 72 标记大枚举；全量枚举通过 `canvasSpec.json` 与 `gimimind://catalog/*` MCP Resources 按需暴露。 |

---

## 二、模块实施状态（C1A ～ C1F）

| 模块 | 状态 | 核心实现摘要 |
| --- | --- | --- |
| **C1A** Canvas Spec 与动态目录 | **完成** | 在 F 编写确定性导出脚本 `scripts/exportCanvasSpec.mjs`（读取 F 真实配置：9 大结构族/55 skeleton/8 `childrenLayoutValues`、34 主题族/204 主题、40 导图形状、107 流程图形状、7 组 72 标记、478 贴纸、40 插画），三仓同步并保持字节级一致；S 实现 `CanvasSpecService` 与 `/open/catalog`、`?section=`、`/open/catalog/:section`（受 `canvasSpec` 开关保护）；M 注册 `mindmap-shapes`、`markers`、`styles` 三个新 MCP Resources，并根据服务端 `capabilities.features.canvasSpec` 在 `listResources` 中精确门控。 |
| **C1B** 节点操作、21 项全量样式、72 标记、编号、局部布局与 LaTeX | **完成** | S/M 扩展 `edit_mindmap` 支持 `delete(mode='onlySelf')`、`duplicate(deep/newRootId)`、`resetStyle`、`copyStyle`；支持全部 21 项 `customStyle` 字段（含 8 位 hex `#RRGGBBAA`、`lineWidth` `a-N` 仅允许根节点、`treeTable`/`matrix` 结构互斥拦截 `STYLE_FIELD_FORBIDDEN`）；支持 72 标记全集与 `marksPatch` 按类/精确单删；支持 `childSerial`/`childSerialLevel`（7 种编号）与 `childrenLayout`（8 种布局）；S 安装与 F 一致的 `katex@0.16.27` 严格校验 `latex` 并返回 `INVALID_LATEX`。 |
| **C1C** 标签排版、任务展示/历史备注与跨画布节点链接 | **完成** | 补齐 `tagLayout`（`horizontal`/`vertical`）、`showTaskDetails`、`taskNote`（写入 `taskHistory[].note`，无任务变化时返回 `INVALID_ARGUMENT`）及同文档跨画布 `topiclink`（校验同 `mindId` 下的 `mapId` + `topicId` 存在性，跨文档返回 `INVALID_ARGUMENT`）。 |
| **C1D** 全量结构（含 treeTable/matrix）、全量主题与 `canvasConfig` | **完成** | 放开 9 大结构家族（含 `treeTable` 与 `matrix` 初始结构构造）与 34 主题族（204 主题）；实现 `canvasConfig` 操作支持 `direction`（存储于 `rootTopic.direction`）、`gloabConfig`（含 `backgroundTexture`、`watermark`、`compact`、`lengendShow` 并联动同步 `map.lengend` 结构）与 `globalNodeStyle`（100% 对齐 F `treeData.js` `gloabUpdateNodeCustomStyle` 语义，递归更新根节点及所有后代 `customStyle` 并支持 `null` 清除）。 |
| **C1E** 多画布管理 `manage_sheet` | **完成** | 实现 `gimimind_manage_sheet` 与 `POST /open/v2/minds/:mindId/sheets`，支持 `create`、`rename`、`copy`、`reorder`、`delete`（强 `dryRun + planId` 确认）；包含最后一张画布删除保护 `LAST_SHEET_FORBIDDEN`、元数据版本并发冲突 `REVISION_CONFLICT`（含 `mindJson` 画布元数据摘要规避 MySQL 1 秒精度碰撞）、删除联动清理 `mind_yjs_snapshot` / `open_map_generation` / `open_node_index` 并驱逐内存 Yjs 文档、权限矩阵隔离（Outsider 404 / Viewer 403 / ShareOnly 403 / Revoked 401 / Editor 200）。 |
| **C1F** `get_diagram` 分组投影、差异摘要、字段级撤销与三仓基准夹具 | **完成** | 扩展 `get_diagram` 支持 `include: ['base', 'style', 'canvasConfig']`（不传 `include` 时与 V0.2 输出 100% 一致）；扩展 `compareMaps` 覆盖 C1 字段及画布级配置差异摘要；修复 `open-patch` 对 `onlySelf` 删除、`duplicate` 与 `canvasConfig` 的精确字段级撤销及冲突检测 `UNDO_CONFLICT`；三仓同步完全一致的 `c1.json` 测试夹具。 |

---

## 三、变更与新增文件清单

### 1. 前端仓 `D:\projects\gmind-map-front`（F）
- 新增：`scripts/exportCanvasSpec.mjs`
- 新增：`src/pages/mind-map/config/canvasSpec.json`
- 新增：`tests/c1.json`
- 新增：`tests/canvasSpecSync.test.mjs`
- 新增：`tests/canvasC1Render.test.mjs`
- 核对零改动：`src/pages/mind-map/utils/ai/aiEditorContract.ts`、`src/components.d.ts`

### 2. 服务端仓 `D:\projects\gmind-map-server`（S）
- 新增：`src/module/open/spec/canvasSpec.json`
- 新增：`src/module/open/spec/canvas-spec.service.ts`
- 新增：`src/module/open/spec/canvas-c1-validator.ts`
- 新增：`test/open/c1.json`
- 新增：`test/open/canvas-spec.spec.ts`
- 新增：`test/open/canvas-c1.spec.ts`
- 修改：`package.json`、`package-lock.json`（安装 `katex@0.16.27`）
- 修改：`nest-cli.json`（打包 `module/open/spec/*.json`）
- 修改：`src/environments/index.ts`
- 修改：`src/core/filter/http-exception/openApiError.ts`
- 修改：`src/module/collaboration/yjs-collaboration.service.ts`
- 修改：`src/module/open/dto/tool-inputs.ts`
- 修改：`src/module/open/engines/server-mind-op.engine.ts`
- 修改：`src/module/open/engines/server-flowchart.engine.ts`
- 修改：`src/module/open/open-content.ts`
- 修改：`src/module/open/open-contract.ts`
- 修改：`src/module/open/open-edit.service.ts`
- 修改：`src/module/open/open-mind.controller.ts`
- 修改：`src/module/open/open-patch.ts`
- 修改：`src/module/open/open-request.service.ts`
- 修改：`src/module/open/open-v2.controller.ts`
- 修改：`src/module/open/open-workspace.service.ts`
- 修改：`src/module/open/open.module.ts`
- 修改：`src/module/open/task.ts`
- 修改：`test/open/v02Lab.ts`
- 核对零改动：`src/module/ai/ai-editor-contract.ts`

### 3. MCP 仓 `D:\projects\gmind-map-mcp`（M）
- 新增：`src/catalog/canvasSpec.json`
- 新增：`src/catalog/canvasSpec.ts`
- 新增：`tests/fixtures/c1.json`
- 新增：`tests/canvasSpec.test.ts`
- 新增：`tests/canvasC1.test.ts`
- 新增：`tests/isolatedCanvasLab.mjs`
- 新增：`docs/mcp-canvas-full-capability/progress.md`
- 修改：`src/client/apiClient.ts`
- 修改：`src/client/errors.ts`
- 修改：`src/resources/registerResources.ts`
- 修改：`src/tools/contracts.ts`
- 修改：`src/tools/results.ts`
- 修改：`src/tools/schemas.ts`
- 修改：`tests/editSchemas.test.ts`
- 修改：`tests/mcpServer.test.ts`

---

## 四、三仓产物一致性哈希证据

| 产物 | SHA-256 校验值 | 涉及路径 |
| --- | --- | --- |
| `canvasSpec.json`（文件 SHA-256） | `42631FA77122288D9F1D21787A28820D6421EC15EC164F8E61F87BCEE25430DA` | F `src/pages/mind-map/config/canvasSpec.json`、S `src/module/open/spec/canvasSpec.json`、M `src/catalog/canvasSpec.json`（三仓完全一致） |
| `canvasSpec.json`（内部载荷 `sha256`） | `7e96a8130bba6d8af89f34b2dfc0edbddfb881d098faf634b54fc2818ae18873` | `specVersion: "1.0.0"`，9 结构族 / 55 skeleton / 34 主题族 / 204 主题 / 40 导图形状 / 107 流程图形状 / 7 组 72 标记 / 478 贴纸 / 40 插画 |
| `c1.json`（三仓测试夹具 SHA-256） | `2BB351A7DE71BDC34D7A14E164FD3DACB82AA1D3010DCB18DCC913D0A5252C27` | M `tests/fixtures/c1.json`、S `test/open/c1.json`、F `tests/c1.json`（三仓完全一致） |

---

## 五、执行命令与实测结果

### 1. 三仓回归与构建（`contracts.md` §7）

| 仓库 | 执行命令 | 退出码 | 实际结果 |
| --- | --- | --- | --- |
| **M** | `npm run check`（`tsc --noEmit` + `vitest run` + `tsup`） | `0` | 9 个测试文件、**88/88 用例通过**；`dist/index.js`（383.06 KB）、`dist/server/http.js`（325.97 KB）构建成功 |
| **M** | `npm pack --dry-run` | `0` | 打包校验通过（12 个文件，压缩包 134.5 kB） |
| **S** | `npx tsc --noEmit --incremental false` | `0` | 零类型错误 |
| **S** | `npx jest --runInBand` | `0` | 13 个测试套件、**133/133 用例通过** |
| **F** | `node .\node_modules\eslint\bin\eslint.js src --ext .vue` | `0` | 零错误、零告警 |
| **F** | `node scripts/exportCanvasSpec.mjs --sync --check` | `0` | `canvasSpec.json verified (3 files, sha256=7e96a8130bba6d8af89f34b2dfc0edbddfb881d098faf634b54fc2818ae18873)` |
| **F** | `node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName` | `0` | **183/183 用例通过**（0 fail） |
| **F** | `npm run build:ssr` | `0` | `dist/client` 与 `dist/server` 构建成功 |
| **F** | UTF-8 无 BOM & LF 换行检查 | `0` | 新增 5 个文件均 `bom: false, cr: false`，命名符合 `AGENTS.md` |

### 2. 三仓隔离环境 E2E 与 L3 浏览器实测

| 套件 | 执行命令 | 退出码 | 实际结果摘要 |
| --- | --- | --- | --- |
| **V0.1/V0.2 既有全量回归（C1 开关全关）** | `node tests/isolatedV02.mjs <lab> D:\projects\gmind-map-server D:\projects\gmind-map-front\dist\client <mysqld> <redis> <chrome>` | `0`（1m16s） | 双 Nest 实例 + Stdio/HTTP MCP + 旧版 0.1.0 客户端（8 工具、3 Resources、3 Prompts）+ Chrome 实时协同编辑 + PNG 导出 + 断链重连 + 回滚校验 **全部通过** |
| **C1 全能力隔离联调 + L3 Chrome 渲染** | `node tests/isolatedCanvasLab.mjs <lab> D:\projects\gmind-map-server D:\projects\gmind-map-front\dist\client <mysqld> <redis> <chrome>` | `0`（18s） | `TC-REG-01` ～ `TC-REG-05`、`TC-REG-10`、`TC-C1-01` ～ `TC-C1-12` 及 L3 真实 Chrome 渲染 **全部通过** |

> 说明：执行 `isolatedV02.mjs --v03` 时因工作区未安装外部 `pdfjs-dist`（`LAB_PDFJS` 未提供），V0.3 PDF 导出用例在环境前置处返回 `FEATURE_UNAVAILABLE`；V0.3 全套无外部 PDF 依赖的单测（`M/tests/v03.test.ts` 与 `S/test/open/v03.spec.ts`）均 100% 通过。

---

## 六、验收用例追踪矩阵

| 用例编号 | 覆盖层级 | 结果 | 实测证据 |
| --- | --- | --- | --- |
| `TC-REG-01` | L1 / L2 | **PASS** | `capabilities.features` 四个 C1 开关默认均为 `false`；`isolatedV02.mjs` 全量通过（exit 0），M/S/F 既有单测零回归 |
| `TC-REG-02` | L1 / L2 | **PASS** | 开关关闭时 `/catalog?section=markers`、`include=['style']`、`v2/minds/:id/sheets`、`canvasConfig`、`latex`、`delete(onlySelf)` 全部返回 `400 FEATURE_UNAVAILABLE`；`/catalog` 保持原 7 结构 |
| `TC-REG-03` | L2 | **PASS** | 旧路径 `/api/v1/open/minds` 创建、大纲读取、基础编辑零变化，C1 操作在旧路径被拦截 |
| `TC-REG-04` | L1 | **PASS** | `S/src/module/ai/ai-editor-contract.ts` 与 `F/src/pages/mind-map/utils/ai/aiEditorContract.ts` `git diff` 为空，S/F 单测显式校验 `aiChat` 白名单未污染 |
| `TC-REG-05` | L1 / L2 | **PASS** | 实跑 `tools/list` JSON Schema 体积 **66,115 bytes（< 120 KiB）**，不含 30+ 主题/40+ 形状/72 标记大枚举 |
| `TC-REG-10` | L2 | **PASS** | `manage_sheet` 权限矩阵验证：Outsider `404`、Viewer `403`、ShareOnly `403`、Revoked `401`、Editor 经 HTTP MCP（实例 B）`200` |
| `TC-C1-01` | L1 / L2 | **PASS** | 三仓 `canvasSpec.json` SHA-256 一致；6 个 MCP Resources（含 `mindmap-shapes`、`markers`、`styles`）与 `/catalog?section=markers`（7 组 72 项）均从服务端正常加载 |
| `TC-C1-02` | L1 / L2 | **PASS** | 非法 `shape: 'cloudx'`、非法 `theme: 'nordic-9'`、非法 `backgroundTexture: 'unknown'` 均返回 `INVALID_ENUM` + 精确 `fieldPath` + 候选 `suggestions`（含 `cloud`、`nordic-0`） |
| `TC-C1-03` | L1 / L2 / L3 | **PASS** | 21 项 `customStyle`（含 8 位 hex `#FF6B00CC`）、`copyStyle` 复制全量样式、`resetStyle` 彻底清空并通过 `get_diagram(include=['style'])` 验证 |
| `TC-C1-04` | L1 / L2 | **PASS** | `treeTable`/`matrix` 禁止 5 项互斥样式字段，非根节点禁止渐变 `lineWidth: 'a-10'`，全部返回 `STYLE_FIELD_FORBIDDEN` |
| `TC-C1-05` | L1 / L2 | **PASS** | 72 标记全集可写，`marksPatch` 精确单删后保留剩余 2 组标记 |
| `TC-C1-06` | L1 / L2 | **PASS** | `childSerial: 'ChineseNumber'` + `childSerialLevel: 2` 与 `childrenLayout` 写入可读，非法 `childrenLayout.skeleton` 返回 `INVALID_ENUM` |
| `TC-C1-07` | L1 / L2 | **PASS** | `duplicate(deep=true)` 深克隆并重映射内部 `topiclink`；`delete(mode='onlySelf')` 经 `dryRun + planId` 提升子节点至原父节点 |
| `TC-C1-08` | L1 / L2 / L3 | **PASS** | 合法公式写入并通过 KaTeX 渲染；非法公式 `\\frac{1}{` 返回 `INVALID_LATEX` |
| `TC-C1-09` | L1 / L2 | **PASS** | `tagLayout: 'vertical'`、`showTaskDetails: true`、`taskNote` 写入 `taskHistory[].note`（无变更拒绝）、同文档跨画布 `topiclink` 成功（跨文档拒绝） |
| `TC-C1-10` | L1 / L2 / L3 | **PASS** | `treeTable-top`、`matrix-row`、`obsidian-0` 创建成功；`canvasConfig` 写入 `direction`、`gloabConfig`（纹理/水印/紧凑/图例）与 `globalNodeStyle` 均持久化 |
| `TC-C1-11` | L1 / L2 | **PASS** | `manage_sheet` 完成 `create`（导图+流程图）/ `rename` / `copy` / `reorder` / `delete`（`dryRun + planId`）；旧 `metadataRevision` 返回 `409 REVISION_CONFLICT`；删最后画布返回 `409 LAST_SHEET_FORBIDDEN`；删除后 `mind_yjs_snapshot`、`open_map_generation`、`open_node_index` 清理为 0 行 |
| `TC-C1-12` | L1 / L2 | **PASS** | `get_diagram` 分组投影与默认精简结构并存；`restore_history(undoChange)` 精确撤销 `onlySelf` 删除与 `duplicate`；二次修改同字段后撤销返回 `409 UNDO_CONFLICT` |
| **L3 浏览器渲染** | L3 | **PASS** | 真实 Chrome 加载构建版前端 `dist/client`，依次打开主画布（21 样式/标记/编号/LaTeX/canvasConfig，`svgCount: 92, hasMathOrLatex: true, hasMarkers: true`）、`matrix` 画布与 `treeTable` 文档，全程 **`pageErrors: 0`** |

---

## 七、独立审查与 G-C1 门禁最终结论

- **独立审查报告**：详见 [phase1Review.md](phase1Review.md)（2026-12-31 完成独立反例核验、最小修复与复测）。
- **审查发现与闭环修复**：
  1. **零影响隔离与老路径防放宽（P0）**：修复 `delete.mode='subtree'` 放宽老 `/api/v1/open/*` 路径、`create_mindmap.tree.marks` 绕过 `detectC1Usage`、M `apiClient` 开关关闭时漏检多项 C1 字段、M `registerResources` 吞掉服务端 `FEATURE_UNAVAILABLE`，以及开关关闭时取消任务附加 `showTaskDetails` 字段的问题。
  2. **多画布协作者复制权限（P0）**：修复 `S/src/module/open/open-request.service.ts` 误将 `manage_sheet(action='copy')` 视作 `manage_diagram(action='copy')` 导致共享协作者 Editor 复制画布报 404 的缺陷。
  3. **多画布创建校验与删除并发安全（P1）**：禁止 `manage_sheet(create, kind='flowchart')` 静默忽略 `structure`，补齐 `canvasC1Canvas=false` 时的 `theme`/`direction` 校验；将 `manage_sheet(delete)` 的 `yjs.evictDocument` 移至数据库事务提交之后，防止冲突回滚误毁活跃 Yjs 文档。
  4. **范围完整性与 L3 实时协作补强（P1）**：`onlySelf` 删除与 `protectRanges` 纳入 `xmindSummary` 及 `range.topicId` 保护；补齐真实 Chrome 编辑器已打开状态下的实时 Yjs C1 写入与 `restore_history` 撤销、`consoleErrors: 0`、`matrix-row` 禁用样式、`reorder` 409 与纯净 `canvasConfig` 撤销实测。
- **修复后复测结果**：
  - M：`npm run check`（88/88 通过）+ `npm pack --dry-run`（12 文件，137.1 kB）均退出 `0`；
  - S：`tsc --noEmit` + `jest --runInBand`（13/13 套件，133/133 通过）退出 `0`；
  - F：`eslint` + `exportCanvasSpec.mjs --sync --check` + `node --test`（183/183 通过）+ `npm run build:ssr` 均退出 `0`；
  - 隔离双实例 + Chrome 实测：`isolatedV02.mjs`（C1 开关全关，1m16s，exit `0`）与升级后 `isolatedCanvasLab.mjs`（含实时 Yjs 编辑/撤销与 `pageErrors: 0, consoleErrors: 0`，21s，exit `0`）全部通过。
- **G-C1 结论**：**通过（PASS）**。第一期（C1A ～ C1F）达到准出标准，停留在第一期，未启动第二期（C2），未操作生产环境、未发布、未提交或推送 Git。
