# GimiMind MCP 画布全能力覆盖 — 实施进展与验收报告（第一期 C1 / 第二期 C2）

- **最新更新日期**：2027-01-01
- **当前实施范围**：第一期（C1，已完成） + **第二期（C2，涵盖 C2A ～ C2F 跨 `gmind-map-front` / `gmind-map-server` / `gmind-map-mcp` 三仓开发、单测与隔离联调）**
- **当前状态**：**Phase 1（C1）与 Phase 2（C2）全部完成，G-C1 / G-C2 门禁全部通过（已停止于第二期，未启动第三期 C3）**
- **生产 / 发布 / Git 状态**：未操作生产环境、未发布包、未提交或推送 Git

---

# 第一期（C1）实施进展与验收报告（2026-12-31 · G-C1 PASS）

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
- **G-C1 结论**：**通过（PASS）**。第一期（C1A ～ C1F）通过独立审查与关口验收，作为第二期（C2）前置基准。

---

# 第二期（C2）实施进展与验收报告（2027-01-01 · G-C2 PASS）

- **实施日期**：2027-01-01
- **前置门禁核验**：已核对 G-C1 为 **PASS** 后再启动第二期（C2A ～ C2F）。
- **范围与红线边界**：仅实施 C2A ～ C2F；完成后停在第二期，未启动第三期（C3）；未操作生产环境、未发布包、未提交或推送 Git。

---

## 一、核心红线核查结果（C2）

| 红线要求 | 验证结果 | 证据 |
| --- | --- | --- |
| 1. C2 独立开关（`canvasC2RichText`、`canvasC2Media`、`canvasC2Overlay`）默认全 `false`，开关关闭时 V0.1/V0.2/V0.3 与 C1 零变化 | **通过** | `S/src/environments/index.ts` 与 `open-contract.ts` 新增三组独立开关且默认全 `false`。开关全关时 `isolatedV02.mjs`（V0.1/V0.2 + 0.1.0 旧客户端，exit `0`）与 `isolatedCanvasLab.mjs`（C1 ON / C2 OFF，exit `0`）100% 通过；C2 全量新字段/操作/资源模板/图片上传入口在开关关闭时均显式返回 `400 FEATURE_UNAVAILABLE` 且零写入。 |
| 2. 严禁任意原始 HTML 与外部不可信图片 URL | **通过** | `S/src/module/open/spec/rich-comment.codec.ts` 仅接受受限 Markdown 并编译为零属性 WangEditor 白名单 HTML（`p/br/strong/em/u/ul/ol/li`），XSS/危险标签/`javascript:` 协议/原始 HTML 均返回 `400 UNSAFE_RICH_TEXT`；贴纸/插画仅接受 Canvas Spec `assetKey`，拒绝任意 `http(s)://`/`data:` URL（`400 INVALID_ASSET`）；本地图片经 `prepare_file(purpose='image')` 魔数校验（PNG/JPEG/WebP/GIF）、≤5 MiB、≤4096×4096、归属权隔离，并由 `/api/v1/open/assets/:assetId` 附 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: default-src 'none'; sandbox` 受控提供。 |
| 3. 既有 `comment`、`summary`、`outBorder`、`relate` 旧操作 100% 向后兼容；不污染网页端 AI 聊天契约 | **通过** | `TC-REG-06` / `TC-REG-07` 与 S/M 单测及隔离联调证实旧语法与 C2 一等覆盖物操作可混用，老文档无幽灵 diff 并正确投影 `legacy:` ID；`git diff` 核验 `S/src/module/ai/ai-editor-contract.ts` 与 `F/src/pages/mind-map/utils/ai/aiEditorContract.ts` 零改动。 |

---

## 二、模块实施状态（C2A ～ C2F）

| 模块 | 状态 | 核心实现摘要 |
| --- | --- | --- |
| **C2A** 节点局部富文本 `textRuns` 与 `reconcileTopicRuns` | **完成** | 在 `S/src/module/open/spec/canvas-c2-validator.ts` 实现 `validateAndNormalizeTextRuns`（相邻同样式自动合并、空段丢弃、白名单样式字段与 6/8 位 hex 校验、总长度 ≤200）及 100% 对齐前端 `F/src/pages/mind-map/utils/topicTextRuns.js` 的 `reconcileTopicRuns`（`rename` 时按首尾公共前后缀保留局部样式）；`server-mind-op.engine.ts` 支持 `properties.textRuns` 写入、`textRuns: null` 清空局部样式及与 `text` 同步；扩展 `get_diagram(include=['richText'])` 返回 `textRuns`、`commentMarkdown`、`commentHasUnsupportedHtml` 与 `latex`。 |
| **C2B** 受限 Markdown ↔ WangEditor 白名单 HTML 双向转换与安全拦截 | **完成** | 新增 `S/src/module/open/spec/rich-comment.codec.ts`，确定性实现受限 Markdown（段落、软换行、`**加粗**`、`*斜体*`、`__下划线__`、嵌套样式、无序/有序列表）与零属性 WangEditor 白名单 HTML 双向编译；拦截所有原始 HTML、脚本、内联事件、危险协议与链接注入（`400 UNSAFE_RICH_TEXT`）；禁止同条混用 `comment` 与 `commentMarkdown`；`open-index.service.ts` 接入 `extractRichCommentPlainText` 确保纯文本搜索命中语义正文而非 HTML 标签；历史含非白名单标签的旧备注保持无损读取并标记 `commentHasUnsupportedHtml: true`。 |
| **C2C** Canvas Spec 资产目录、分页 Resources 模板与本地图片上传 | **完成** | 更新 `F/scripts/exportCanvasSpec.mjs` 补齐全部贴纸分类英文映射（`emotion`/`daily`/`food`/`gesture`）、资产 `label` 及 `styles.relationPointShapes`（9 种关联线端点），三仓重新同步 `canvasSpec.json`；S 新增 `GET /open/catalog?section=assets` 与 `GET /open/catalog/assets/:kind/:category?page=&pageSize=`，M 注册 `gimimind://catalog/assets` 与模板 `gimimind://catalog/assets/{kind}/{category}`（均受 `canvasC2Media` 门控）；新增 `S/src/module/open/spec/image-inspector.ts`（纯 Buffer 魔数与像素尺寸解析）与 `open-image-assets.ts`，扩展 `prepare_file` 支持 `purpose='image'`（单张 ≤5 MiB、≤4096×4096、归属隔离、完成后临时分块清理）及 `OpenAssetsController` 受控输出；实现 `properties.image`（`sticker`/`illustration`/`upload`/`null`）读写、非空节点保护与 `get_diagram(include=['media'])`。 |
| **C2D** 含媒体节点移动/删除放开与 `rangePolicy` 预演撤销 | **完成** | `canvasC2Media=true` 下允许对含图片/公式分支执行 `move` 与 `delete`（删除含图片或公式分支强制走 `dryRun + planId` 预演，并在 `warnings` 明确统计受影响图片/公式数量）；支持 `rangePolicy: 'reject' | 'adjust'`（默认 `reject` 保持兼容，`adjust` 强制预演、自动收缩概要/外框起止边界并记录 `adjustedRanges`）；通过 `open-patch` 完整可逆恢复节点、媒体与原范围边界；`canvasC2Media` 切回 `false` 后立即恢复原有媒体移动/删除拦截。 |
| **C2E** 标注/概要/外框/关联线一等 ID 与完整样式操作 | **完成** | F 补齐 `summaryControl.js` 与 `outBorderControl.js` 对 `summaryId` / `outBorderId` 的保留；S/M 新增 `updateAnnotation`（写入 `annotation.customStyle`、支持 `resetStyle`、`text: null` 强制预演）、`upsertSummary` / `deleteSummary`、`upsertOutBorder` / `deleteOutBorder`、`upsertRelation` / `reverseRelation` / `deleteRelation`；校验 `lineShape`、`lineStyle`、`topicShape`、`startPointShape`、`endPointShape`、`isRough`、`isAnimated`、`width`、文字/填充/描边全样式；支持两点多条关联线按 `relationId` 精确操作（旧 `relate` 命中多条返回 `409 OVERLAY_AMBIGUOUS`）及 `reverseRelation` 跨节点迁移与起止点互换；`duplicate` 自动再生新 `summaryId`/`outBorderId`；扩展 `get_diagram(include=['overlays'])` 输出顶层 `overlays` 与 `legacy:` 兜底 ID。 |
| **C2F** Yjs 协同核对、撤销兼容、安全反例与 L3 浏览器验收 | **完成** | 核对前后端 `yjsSheet.js` / `yjs-collaboration.service.ts` 对 `textRuns`、`comment`、`imageInfo`、`annotation.customStyle`、`summaryId`/`outBorderId` 及反转 `relations` 的双向往返；扩展 `compareMaps` 覆盖 C2 节点字段及 `summaries`/`outBorders`/`relations` 样式差异；新增 S 安全/功能单测、M C2 单测与隔离双实例 + 真实 Chrome 验收脚本 `isolatedCanvasC2Lab.mjs`、F C2 渲染与 Yjs 单测，并三仓同步完全一致的 `c2.json` 基准夹具。 |

---

## 三、变更与新增文件清单（C2）

### 1. 前端仓 `D:\projects\gmind-map-front`（F）
- 新增：`tests/c2.json`
- 新增：`tests/canvasC2RichAndOverlay.test.mjs`
- 修改：`scripts/exportCanvasSpec.mjs`
- 修改：`src/pages/mind-map/config/canvasSpec.json`
- 修改：`src/pages/mind-map/plugins/outBorderControl.js`
- 修改：`src/pages/mind-map/plugins/summaryControl.js`
- 修改：`tests/c1.json`（同步更新 `specSha256`）
- 核对零改动：`src/pages/mind-map/utils/ai/aiEditorContract.ts`、`src/components.d.ts`

### 2. 服务端仓 `D:\projects\gmind-map-server`（S）
- 新增：`src/module/open/spec/canvas-c2-validator.ts`
- 新增：`src/module/open/spec/image-inspector.ts`
- 新增：`src/module/open/spec/open-image-assets.ts`
- 新增：`src/module/open/spec/rich-comment.codec.ts`
- 新增：`test/open/c2.json`
- 新增：`test/open/canvas-c2.spec.ts`
- 新增：`test/open/rich-comment-security.spec.ts`
- 修改：`src/environments/index.ts`
- 修改：`src/module/open/dto/tool-inputs.ts`
- 修改：`src/module/open/engines/server-mind-op.engine.ts`
- 修改：`src/module/open/open-content.ts`
- 修改：`src/module/open/open-contract.ts`
- 修改：`src/module/open/open-edit.service.ts`
- 修改：`src/module/open/open-files.controller.ts`
- 修改：`src/module/open/open-files.service.ts`
- 修改：`src/module/open/open-index.service.ts`
- 修改：`src/module/open/open-mind.controller.ts`
- 修改：`src/module/open/open-workspace.service.ts`
- 修改：`src/module/open/open.module.ts`
- 修改：`src/module/open/spec/canvas-spec.service.ts`
- 修改：`src/module/open/spec/canvasSpec.json`
- 修改：`test/open/c1.json`
- 修改：`test/open/v02Lab.ts`
- 核对零改动：`src/module/ai/ai-editor-contract.ts`

### 3. MCP 仓 `D:\projects\gmind-map-mcp`（M）
- 新增：`tests/fixtures/c2.json`
- 新增：`tests/canvasC2.test.ts`
- 新增：`tests/isolatedCanvasC2Lab.mjs`
- 新增：`docs/mcp-canvas-full-capability/phase2Review.md`
- 修改：`src/catalog/canvasSpec.json`
- 修改：`src/catalog/canvasSpec.ts`
- 修改：`src/client/apiClient.ts`
- 修改：`src/resources/registerResources.ts`
- 修改：`src/tools/contracts.ts`
- 修改：`src/tools/registerTools.ts`
- 修改：`src/tools/results.ts`
- 修改：`src/tools/schemas.ts`
- 修改：`tests/fixtures/c1.json`
- 修改：`docs/mcp-canvas-full-capability/progress.md`

---

## 四、三仓产物一致性哈希证据（C2）

| 产物 | SHA-256 校验值 | 涉及路径 |
| --- | --- | --- |
| `canvasSpec.json`（文件 SHA-256） | `9BDDBDBAD628D416FFE80CD9FB2A9743F7F966BA6C4ED3626526F66CEAD99521` | F `src/pages/mind-map/config/canvasSpec.json`、S `src/module/open/spec/canvasSpec.json`、M `src/catalog/canvasSpec.json`（三仓完全一致） |
| `canvasSpec.json`（内部载荷 `sha256`） | `12d78351fba659480c88a4c1ae8855d5d21f10ff9cf961db3a6e4d6c4baa2e21` | 含全量贴纸英文分类映射、资产 `label` 与 9 种 `relationPointShapes` |
| `c1.json`（三仓测试夹具 SHA-256） | `AE681711B8A999B350A5EAB4FAEA5A7CF6557C3263A6CE49ADC22AB33FE7A387` | M `tests/fixtures/c1.json`、S `test/open/c1.json`、F `tests/c1.json`（三仓完全一致） |
| `c2.json`（三仓测试夹具 SHA-256） | `8C90770EF23359319A74D3F65431F7399A99F2C991A142745D6410BDA63CDDA7` | M `tests/fixtures/c2.json`、S `test/open/c2.json`、F `tests/c2.json`（三仓完全一致） |

---

## 五、执行命令与实测结果（C2）

### 1. 三仓回归与构建（`contracts.md` §7）

| 仓库 | 执行命令 | 退出码 | 实际结果 |
| --- | --- | --- | --- |
| **M** | `npm run check`（`tsc --noEmit` + `vitest run` + `tsup`） | `0` | 10 个测试文件、**92/92 用例通过**；`dist/index.js`（432.20 KB）、`dist/server/http.js`（371.80 KB）构建成功 |
| **M** | `npm pack --dry-run` | `0` | 打包校验通过（12 个文件，压缩包 148.5 kB） |
| **S** | `node node_modules/typescript/bin/tsc --noEmit --incremental false` | `0` | 零类型错误 |
| **S** | `node node_modules/jest/bin/jest.js --runInBand` | `0` | 15 个测试套件、**144/144 用例通过** |
| **F** | `node .\node_modules\eslint\bin\eslint.js src --ext .vue` | `0` | 零错误、零告警 |
| **F** | `node scripts/exportCanvasSpec.mjs --sync --check` | `0` | `canvasSpec.json verified (3 files, sha256=12d78351fba659480c88a4c1ae8855d5d21f10ff9cf961db3a6e4d6c4baa2e21)` |
| **F** | `node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName` | `0` | **186/186 用例通过**（0 fail，0 skipped） |
| **F** | `npm run build:ssr` | `0` | `dist/client` 与 `dist/server` 构建成功（已恢复 Vite 自动改动的 `src/components.d.ts` 至零 diff） |
| **三仓** | UTF-8 无 BOM / LF / `git diff --check` / `docs/` 根目录核查 | `0` | F（7 变更）、S（23 变更）、M（12 变更）均 `badEncoding: []`、`DOCS_ROOT_OK`、`git diff --check` 无输出 |

### 2. 三仓隔离环境 E2E 与 L3 浏览器实测

| 套件 | 执行命令 | 退出码 | 实际结果摘要 |
| --- | --- | --- | --- |
| **V0.1/V0.2 既有全量回归（C1/C2 开关全关）** | `node tests/isolatedV02.mjs <lab> D:\projects\gmind-map-server D:\projects\gmind-map-front\dist\client <mysqld> <redis> <chrome>` | `0` | 双 Nest 实例 + Stdio/HTTP MCP + 旧版 0.1.0 客户端 + Chrome 实时协作 + PNG 导出 + 回滚校验 **全部通过** |
| **C1 全能力隔离回归（C1 开 / C2 关）** | `node tests/isolatedCanvasLab.mjs <lab> D:\projects\gmind-map-server D:\projects\gmind-map-front\dist\client <mysqld> <redis> <chrome>` | `0` | `TC-REG-01` ～ `TC-REG-05`、`TC-REG-10`、`TC-C1-01` ～ `TC-C1-12` 及 L3 真实 Chrome 渲染（`pageErrors: 0, consoleErrors: 0`）**全部通过** |
| **C2 全能力隔离联调 + L3 真实 Chrome 渲染** | `node tests/isolatedCanvasC2Lab.mjs <lab> D:\projects\gmind-map-server D:\projects\gmind-map-front\dist\client <mysqld> <redis> <chrome>` | `0`（18s） | `TC-REG-01` ～ `TC-REG-03`、`TC-REG-05` ～ `TC-REG-08`、`TC-REG-10`、`TC-C2-01` ～ `TC-C2-12` 与 L3 浏览器渲染及双向实时协作 **全部通过** |

---

## 六、第二期验收用例追踪矩阵（`TC-C2-01` ～ `TC-C2-12` & `TC-REG`）

| 用例编号 | 覆盖层级 | 结果 | 实测证据 |
| --- | --- | --- | --- |
| `TC-REG-01` | L1 / L2 | **PASS** | `capabilities.features` 三个 C2 开关默认均为 `false`；`isolatedV02.mjs` 与 `isolatedCanvasLab.mjs` 全量零回归通过 |
| `TC-REG-02` | L1 / L2 | **PASS** | C2 开关关闭时 `catalog?section=assets`、`catalog/assets/sticker/business`、`include=['richText'|'media'|'overlays']`、`prepare_file(image)`、`textRuns`、`commentMarkdown`、`image`、`rangePolicy='adjust'`、`updateAnnotation`、`upsertRelation` 全部返回 `400 FEATURE_UNAVAILABLE` 且零写入 |
| `TC-REG-03` | L2 | **PASS** | 旧路径 `/api/v1/open/*` 保持既有契约并拦截 C2 字段（`FEATURE_UNAVAILABLE`） |
| `TC-REG-04` | L1 | **PASS** | `S/src/module/ai/ai-editor-contract.ts` 与 `F/src/pages/mind-map/utils/ai/aiEditorContract.ts` `git diff` 为空，既有 `TC-REG-04` 断言继续通过 |
| `TC-REG-05` | L1 / L2 | **PASS** | 实跑 `tools/list` JSON Schema 体积 **79,373 bytes（< 120 KiB）**，不含 478 贴纸/40 插画/72 标记/40+ 形状大枚举 |
| `TC-REG-06` | L1 / L2 | **PASS** | 无 `summaryId`/`outBorderId` 且含旧 WangEditor HTML 的老文档局部 `rename` 零幽灵 diff，`get_diagram(include=['overlays'])` 准确返回 `legacy:task:task` 与 `legacy:task` |
| `TC-REG-07` | L1 / L2 | **PASS** | V0.2 原生 `comment`、`summary`、`outBorder`、`relate` 语法 100% 兼容且可与 C2 一等操作混用；旧 `relate` 命中多条关联线时返回 `409 OVERLAY_AMBIGUOUS` |
| `TC-REG-08` | L2 | **PASS** | 运行时将 `canvasC2Media` 切回 `false` 后，对含媒体节点执行 `move` 与 `delete` 立即恢复原有 `400 INVALID_OPERATION` 保护拦截 |
| `TC-REG-10` | L2 | **PASS** | C2 写操作与 `prepare_file(image)` 权限矩阵实测：Outsider `404`、Viewer `404/403`、ShareOnly `403`、Revoked `401`、Editor 经 HTTP MCP（实例 B）`200` |
| `TC-C2-01` | L1 / L2 / L3 | **PASS** | 4 段 `textRuns` 相邻同样式自动合并、`node.text` 与拼接一致、`get_diagram(include=['richText'])` 完整读回、浏览器粗体样式精确渲染；传 `textRuns: null` 清空局部样式仅保留纯文本 |
| `TC-C2-02` | L1 / L2 | **PASS** | 对含 `textRuns` 节点执行纯文本 `rename` 后，`reconcileTopicRuns` 精确保留未改动首尾片段的原有样式（与前端 `topicTextRuns.js` 行为一致） |
| `TC-C2-03` | L1 / L2 / L3 | **PASS** | `commentMarkdown` 编译为零属性白名单 HTML；真实 Chrome 打开 WangEditor 正确渲染 `strong`/`em`/`u`/无序列表（`•`）/有序列表（`1.`）且支持浏览器内继续编辑后通过 Yjs 回写并由 MCP 读回等价 Markdown；搜索接口按纯文本命中正文关键字而非 HTML 标签 |
| `TC-C2-04` | L1 / L2 | **PASS** | `<script>`、`<img onerror>`、`<p style>`、`[x](javascript:...)` 等危险载荷与同条混用 `comment` + `commentMarkdown` 全部返回 `400 UNSAFE_RICH_TEXT` / `INVALID_ARGUMENT` 且零落库 |
| `TC-C2-05` | L1 / L2 / L3 | **PASS** | `gimimind://catalog/assets` 与 `gimimind://catalog/assets/sticker/business?page=1&pageSize=10` 分页读取正常；贴纸（`position: "left"`）与插画（`position: "bottom"`）写入并经 `include=['media']` 读回；外部 URL 与非法 `assetKey` 返回 `400 INVALID_ASSET` |
| `TC-C2-06` | L2 / L3 | **PASS** | `prepare_file(purpose='image', format='png')` → 分块 `PUT` → `finish` 返回 `assetId` 及解析尺寸 → 挂入节点并经 `/api/v1/open/assets/:assetId`（HTTP `200`、`nosniff` + `sandbox` CSP）由浏览器正常加载渲染；`image: null` 成功清除 |
| `TC-C2-07` | L2 | **PASS** | 伪造 PNG 魔数与 >5 MiB 上传返回 `400 INVALID_ASSET`；其他账号跨账号引用 `assetId` 返回 `404/403`；仅含图片无标题节点清空 `image: null` 拒绝形成空节点 |
| `TC-C2-08` | L2 / L3 | **PASS** | 含图片+公式分支 `move` 成功且媒体零丢失；直接 `delete` 返回 `409 PREVIEW_REQUIRED`；`dryRun + planId` 预演返回媒体删除 `warnings` 并提交删除；`restore_history(undoChange)` 100% 恢复节点、图片与公式并在浏览器正常渲染 |
| `TC-C2-09` | L1 / L2 | **PASS** | 概要范围内节点删除默认 `rangePolicy='reject'` 被拒；`rangePolicy='adjust'` 强制预演并返回 `adjustedRanges`，提交后概要起止边界自动收缩，撤销后节点与原概要边界完整恢复 |
| `TC-C2-10` | L1 / L2 / L3 | **PASS** | `updateAnnotation`、`upsertSummary`、`upsertOutBorder` 完整样式落盘、浏览器实时渲染（`.gimimind-node-annotation`、`#summary-path-*`、`#outborder-*`）、`resetStyle` 清空、按 ID 删除与单次撤销全部通过 |
| `TC-C2-11` | L1 / L2 / L3 | **PASS** | 同两点创建 2 条不同样式关联线；按 `relationId` 独立改色、`reverseRelation` 跨节点迁移并交换起止点、按 ID 删除第 1 条及撤销恢复全部通过，浏览器实时渲染 ≥2 条关联线 |
| `TC-C2-12` | L2 / L3 | **PASS** | 真实 Chrome 打开画布：浏览器双击修改节点 A 文本为 `NodeA-BrowserEdit` 经 Yjs 同步后，MCP 在最新 revision 下调用 `updateAnnotation` 改节点 A 气泡色 `#dbeafe` 并给节点 C 加贴纸，双方零覆盖、浏览器 **44ms（< 2s）** 内实时同步渲染，全程 **`pageErrors: 0, consoleErrors: 0`**（`svgCount: 103, hasStyledRuns: true, hasUploadedImageEl: true, hasAnnotationBubble: true, hasSummaryPath: true, hasOutBorder: true, hasRelations: true, hasLatex: true, assetImageResponses: 1`） |

---

## 七、独立审查与 G-C2 门禁最终结论

- **独立审查报告**：详见 [phase2Review.md](phase2Review.md)（2027-01-01 完成独立安全反例核验、最小修复与三仓复测）。
- **独立审查发现与闭环修复**：
  1. **备注 XSS 混淆协议与非法 `<u>` 加固（P0）**：修复 `S/src/module/open/spec/rich-comment.codec.ts` 对制表符/换行/无分号与双层实体混淆的 `javascript:`/`vbscript:`/`data:` 绕过及跨行/空 `<u>` 漏检，全部统一返回 `400 UNSAFE_RICH_TEXT` 且数据库零落库（覆盖 `edit_mindmap` 与 `create_mindmap`）。
  2. **图片安全错误码对齐、上传门控与头校验加固（P0）**：修复 M `src/tools/registerTools.ts` / `results.ts` 与 S `open-contract.ts` 对 `prepare_file(purpose='image')` 超限/非法格式及字符串外链 `image` 误报 `INVALID_ARGUMENT`（统一返回 `INVALID_ASSET`）；在 `S/src/module/open/open-files.service.ts` 的 `transfer()` 为 `purpose='image'` 补齐 `canvasC2Media` 开关门控；在 `image-inspector.ts` 补齐 PNG `IHDR` 块长度（`=== 13`）、WebP 25 字节 `VP8L` 与 JPEG `SOS` 边界校验。
  3. **`rangePolicy='adjust'` 同起始节点双概要碰撞防丢数与防 `UNDO_CONFLICT`（P0）**：修复 `S/src/module/open/engines/server-mind-op.engine.ts` 的 `adjustRangesForRemoval` 遗漏 `nextStart === owner` 分支重名概要碰撞检测，避免 Yjs 静默覆盖丢数据并确保 `restore_history(mode='undoChange')` 100% 可逆还原。
  4. **导入型 XMind 概要孤儿节点清理与覆盖物 404 对齐（P1）**：`deleteSummary` 与范围收缩移除概要时同步清理 `summary.topicId` 对应的 `xmindSummary` 主题节点（支持无损撤销）；`upsertSummary`/`upsertOutBorder`/`upsertRelation` 仅传不存在 ID 时显式返回 `404 RESOURCE_NOT_FOUND`。
  5. **隔离实测覆盖补强（P2）**：在 `S/test/open/v02Lab.ts` 与 `M/tests/isolatedCanvasC2Lab.mjs` 补齐 14 组 XSS 零落库、含本地上传 PNG + 公式分支删除撤销及 Chrome 渲染、真实入库历史 WangEditor/旧 `.id` 文档兼容、`ReadOnlyToken`（`403` 写 / `200` 读）及三组 C2 开关运行时全关（含进行中图片上传 `finish` 拦截）实测。
- **修复后复测结果**：
  - M：`npm run check`（10/10 文件，92/92 通过）+ `npm pack --dry-run`（12 文件，148.8 kB）均退出 `0`；
  - S：`tsc --noEmit --incremental false` + `jest --runInBand`（15/15 套件，144/144 通过）退出 `0`；
  - F：`eslint` + `exportCanvasSpec.mjs --sync --check` + `node --test`（186/186 通过）+ `npm run build:ssr`（已还原 `src/components.d.ts`）均退出 `0`；
  - 隔离双实例 + 真实 Chrome 实测：`isolatedV02.mjs`（C1/C2 全关，1m16s，exit `0`）、`isolatedCanvasLab.mjs`（C1 开 / C2 关，19s，exit `0`）与升级后 `isolatedCanvasC2Lab.mjs`（C1/C2 全开 + 运行时全关回退，19s，exit `0`，`syncElapsedMs: 42, assetImageResponses: 1, pageErrors: 0, consoleErrors: 0`）全部通过。
- **G-C2 结论**：**通过（PASS）**。
- **状态说明**：第二期（C2A ～ C2F）通过独立审查与关口验收，准予封板第二期，已停止于第二期，**未启动第三期（C3）**，未操作生产环境、未发布包、未提交或推送 Git。
