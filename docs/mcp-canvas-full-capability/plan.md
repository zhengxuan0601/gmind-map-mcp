# GimiMind MCP 画布全能力覆盖三期开发计划

设计文档 · 2026-12-31 · 面向 `gmind-map-mcp`（M）、`gmind-map-server`（S）、`gmind-map-front`（F）三仓协作研发与独立审查。本文档仅规划方案与交付标准，**不修改现有功能与既有路线文档**。

## 导航与直接复制入口

| 文档 | 内容说明 | 快捷提示词 |
|---|---|---|
| [跨仓契约与防回归红线](contracts.md) | 零影响兼容策略、Canvas Spec 单一数据源、开关隔离、读投影、Yjs 与 Undo 约束 | — |
| [第一期详细设计（C1）](phase1Design.md) | Canvas Spec、单节点纯数据与完整样式、画布全局设置 `gloabConfig`、多画布管理 | [C1 开发提示词](phase1Design.md#开发提示词) · [C1 审查提示词](phase1Design.md#独立审查提示词) |
| [第二期详细设计（C2）](phase2Design.md) | 局部富文本 `textRuns`、安全 Markdown 备注、贴纸/插画/本地图片、一等覆盖物及样式 | [C2 开发提示词](phase2Design.md#开发提示词) · [C2 审查提示词](phase2Design.md#独立审查提示词) |
| [第三期详细设计（C3）](phase3Design.md) | 自由主题、导图画布区域、矩阵行列、流程图完整节点/区块/多泳池、布局闭环对接 | [C3 开发提示词](phase3Design.md#开发提示词) · [C3 审查提示词](phase3Design.md#独立审查提示词) |
| [三期测试用例规格](testCases.md) | L1 单元、L2 集成、L3 浏览器协作与零影响兼容回归矩阵（`TC-C1` / `TC-C2` / `TC-C3` / `TC-REG`） | — |

通用协作模板：[并行开发附加指令](#并行开发提示词) · [跨会话续做提示词](#续做提示词) · [三期联合回归提示词](#三期联合回归提示词)

---

## 1. 背景与总体目标

当前 MCP（V0.2/V0.3）在可靠性、协作事务、检索、任务、历史撤销和文件导入导出方面已有完整底座，但画布编辑引擎（`ServerMindOpEngine`、`ServerFlowchartEngine`）受限于早期 AI 安全子集契约（`ai-editor-contract.ts`），导致大量前端画布能力无法通过 MCP 表达：

- **单节点能力缺口**：仅支持 8 个样式字段、8 种导图形状、15 个标记；不支持 `onlySelf` 删除、克隆分支、自动编号、子分支混合结构、局部富文本 `textRuns`、富文本备注、图片/贴纸/插画、LaTeX 公式、标签布局、任务明细开关与变更备注。
- **覆盖物与关系缺口**：标注、外框、概要、关联线仅能改文本，不能按稳定 ID 定位或修改样式、线型、箭头、手绘/动画及方向。
- **画布与容器缺口**：不支持树表格/矩阵图结构、30+ 主题全集、`gloabConfig` 画布全局设置、多画布（Sheet）增删改排、导图画布区域、矩阵表头行列编辑、流程图节点全样式/坐标/尺寸/旋转/层级/区块（Compartment）与多泳池精细样式。

### 核心设计原则（不破坏现有功能）

1. **只增不改、开关默认关闭**：所有新工具、新操作类型、新节点字段全部置于 `mcp.features.canvasC1 / canvasC2 / canvasC3` 独立子开关之下；开关全关时，V0.1/V0.2/V0.3 行为、接口路径、返回结构、错误码、Yjs 数据格式 **100% 保持原样**。
2. **严守文档态边界**：MCP 只支持持久化画布数据，不暴露视口缩放 `eventTransform`、聚焦分支 `focusNodeId`、框选状态、走查 HUD、系统剪贴板等临时交互态。
3. **少工具 + 分域 Op + 动态目录**：不按 UI 按钮堆砌几十个工具，大型枚举（图形、标记、贴纸、插画、字体、骨架、主题）全部外置到 MCP Resources，服务端按统一 `Canvas Spec` 校验。
4. **先读后改、预演可撤**：任何新增画布能力必须同步补齐 `get_diagram` 按需投影、`compareMaps` 差异摘要和 `open-patch` 字段级精确撤销。

---

## 2. 三期范围与里程碑门控

| 期次 | 代号 | 核心交付范围 | 用户可验收的结果 | 验收关口 | 建议周期 |
|---|---|---|---|---|---|
| **第一期** | C1（纯数据全覆盖） | C1A 共享 Canvas Spec 与动态目录<br>C1B 单节点完整样式、标记单删、编号、局部结构、`onlySelf` 删除、克隆、LaTeX<br>C1C 任务备注与明细开关、`tagLayout`<br>C1D 画布 `gloabConfig` 与树表格/矩阵结构支持<br>C1E 多画布（Sheet）管理 `manage_sheet`<br>C1F 读接口分组投影、Patch 撤销与回归 | AI 可在多画布文档中新建/切换画布，完整配置节点样式、公式、编号、子分支布局、画布背景/纹理/水印，并可安全预览与单次撤销 | **G-C1** | 4 周 |
| **第二期** | C2（富内容与一等覆盖物） | C2A 局部富文本 `textRuns` 与改名保留样式<br>C2B 安全 Markdown ↔ HTML 富文本备注<br>C2C 贴纸/插画 `assetKey` 与本地图片上传链路<br>C2D 解除含媒体/范围分支移动删除硬拦截（改预演保护 + 无损撤销）<br>C2E 标注/外框/概要/关联线升级一等 ID 对象与完整样式、反转方向<br>C2F 安全反例（XSS/SSRF/坏图）、协作同步与回归 | AI 可给节点部分文字加粗高亮、写带列表的备注、配贴纸或上传图片，并精细调整外框/概要/标注/关联线样式，浏览器实时无损同步且可撤回 | **G-C2** | 4 周 |
| **第三期** | C3（自由几何、高级容器与流程图完整化） | C3A 导图自由/独立主题（坐标、独立结构/方向、转普通节点）<br>C3B 导图画布区域（CanvasArea）与矩阵图行列编辑<br>C3C 流程图单节点完整能力（全样式、坐标、宽高、旋转、层级 `zIndex`、备注/标签/任务/公式/图片）<br>C3D 流程图区块节点（Compartment）分组/行编辑与样式<br>C3E 多泳池与泳道完整编辑（折叠、尺寸、方向、泳池/泳道样式）<br>C3F 与 V0.4 局部布局/视觉预览对接、超限画布分级放开与联合回归 | AI 可编辑导图自由主题与矩阵行列，像人工一样完整控制流程图图形样式/尺寸/旋转/区块行/多泳池，并在大画布下安全做局部编辑 | **G-C3** | 5 周 |

### 依赖关系

```mermaid
flowchart LR
  V03["既有底座（V0.2/V0.3 Yjs/Patch/Files）"] --> C1A["C1A Canvas Spec 与目录"]
  C1A --> C1B["C1B 单节点纯数据与完整样式"]
  C1A --> C1D["C1D 画布配置与新结构"]
  V03 --> C1E["C1E 多画布 manage_sheet"]
  C1B --> C1F["C1F 投影读模型与 G-C1"]
  C1D --> C1F
  C1E --> C1F

  C1F --> C2A["C2A 局部富文本 textRuns"]
  C1F --> C2B["C2B 安全 Markdown 备注"]
  V03 --> C2C["C2C 媒体资产与图片上传"]
  C1F --> C2C
  C2C --> C2D["C2D 解除媒体/范围硬拦截"]
  C1F --> C2E["C2E 一等覆盖物与样式"]
  C2A --> C2F["C2F 安全/协作与 G-C2"]
  C2B --> C2F
  C2D --> C2F
  C2E --> C2F

  C2F --> C3A["C3A 自由主题"]
  C2F --> C3B["C3B 导图分区与矩阵行列"]
  C2F --> C3C["C3C 流程图完整节点能力"]
  C3C --> C3D["C3D 区块节点 Compartment"]
  C3C --> C3E["C3E 多泳池与泳道完整样式"]
  C3A --> C3F["C3F 布局衔接、容量分级与 G-C3"]
  C3B --> C3F
  C3D --> C3F
  C3E --> C3F
```

### 与既有 `docs/mcp-roadmap/`（V0.2–V0.5）的关系

- **强依赖 V0.2 & V0.3**：直接复用 `/api/v1/open/v2`、`contractVersion: 2`、`expectedRevision`、`planId`、`requestId`、`open_change_patch`、`open_file` 分块上传会话和 Yjs 协作提交队列。
- **与 V0.4 正交互补**：C1–C3 负责**画布对象数据模型的全覆盖**；V0.4 负责**流程图分析诊断、无头前端局部布局引擎与代码仓库同步**。C3 预留几何字段与布局计划契约，无论 V0.4 是否先于 C3 落地，C3 的纯几何编辑均可独立验收；V0.4 就绪后自动复用其 `preview_diagram` 做视觉核验。
- **与 V0.5 兼容**：所有新接口严格遵循 `OpenApiAuthGuard` + `R / W / RW / O` 权限位检查，未来叠加 V0.5 令牌目录范围与审计事件无需重构。

---

## 3. 工作量估算与排期建议

按 1 名后端（S）、1 名 MCP 工程师（M）、1 名前端（F）、半职测试（Q），每人每周 4 有效人日估算（单位：人日）：

| 期次 | S（服务端/Yjs/引擎） | M（Schema/Catalog/Client） | F（Spec 导出/渲染兼容/同步） | Q（夹具/隔离联调/回归） | 合计 |
|---|---:|---:|---:|---:|---:|
| 第一期（C1） | 14 | 10 | 8 | 6 | 38 |
| 第二期（C2） | 16 | 10 | 10 | 8 | 44 |
| 第三期（C3） | 18 | 12 | 12 | 8 | 50 |
| **总计** | **48** | **32** | **30** | **22** | **132** |

---

## 4. 风险与缓解清单

| 风险 | 影响 | 缓解策略 |
|---|---|---|
| 大枚举塞入 Tool Input Schema 导致模型工具调用退化 | 工具描述超长、调用错误率上升 | 大枚举全部外置到 `gimimind://catalog/*` Resources，Tool Schema 仅保留轻量类型/正则约束 |
| 扩展 `ai-editor-contract.ts` 误伤现有前端内置 AI 聊天 | 网页端 AI 助手输出不兼容字段或报错 | `ai-editor-contract.ts` 保留 `extended` / `profile: 'chat' \| 'openV2'` 隔离，网页端 AI 助手默认保持原白名单 |
| 扩展 Yjs 辅助集合破坏前端老快照或协同撤回 | 浏览器打开旧文档丢样式、协作者冲突 | Yjs 保持向后兼容读（缺新字段按默认处理），写路径只触碰本次修改叶子，所有新集合同步补双向单测 |
| 解除含图片/公式节点删除限制导致误删不可恢复 | 资产丢失 | 含媒体节点删除强制 `risky`（必须 `dryRun + planId`），且 `open_change_patch` 保存完整节点快照，撤销可无损恢复 |
| 富文本备注引入 XSS 或破坏 WangEditor Slate 结构 | 安全漏洞、前端打开备注面板白屏 | 禁止 MCP 传入任意原始 HTML；仅接受受限 Markdown，服务端用白名单 AST 编译，前端补渲染回归用例 |
| 本地图片外链或超大文件冲击存储 | SSRF、带宽与内存风险 | 贴纸/插画仅接受 Spec 内 `assetKey`；本地图片强制走 `prepare_file` 受控上传会话，限制 MIME 与大小 |

---

## 5. 通用协作提示词

### 并行开发提示词

需要多 Agent 并行推进某一期时，将下方内容追加到对应分期开发提示词末尾。

```text
本次任务允许使用多个子 Agent 并行开发。请先由主 Agent 确认本期范围、Canvas Spec 规格、接口契约、错误码、Yjs 字段映射与验收夹具，再分配可独立推进的工作。

主 Agent 负责跨仓设计决策、共享 Canvas Spec 定义、进度文档和最终三仓联调集成。子 Agent 可分别负责：
1. M（gmind-map-mcp）：工具 Schema、Resources 目录、API Client、错误提取与 Vitest 测试。
2. S（gmind-map-server）：引擎扩展、校验器、Yjs 序列化、Compare/Patch、Open API 控制器与 Jest 测试。
3. F（gmind-map-front）：Spec 导出校验、Yjs/渲染兼容核对、前端 Node 单测与 ESLint/SSR 校验。

每个文件指定唯一编辑者，共享契约与公共配置由主 Agent 统筹，禁止互相覆盖改动。合并前必须复核“开关全关时现有功能零变化”与三仓回归命令。
```

### 续做提示词

新会话接手某一期未完成工作时使用（可在首行注明“本次只继续 C1 / C2 / C3”）。

```text
请接续 GimiMind MCP 画布全能力覆盖的上一轮开发或审查工作。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
先阅读各仓库适用的 AGENTS.md、plan.md、contracts.md、当前分期设计文档（phase1Design.md / phase2Design.md / phase3Design.md）、testCases.md 以及同目录 progress.md（若存在）。

核对三仓 Git 状态与已有改动，定位第一个尚未通过的模块编号或验收项并继续完成。严禁破坏现有 V0.1/V0.2/V0.3 功能、旧工具契约和前端内置 AI 助手行为；所有新增能力必须受功能开关保护。

按 contracts.md 执行三仓回归与对应测试用例，更新 progress.md 记录状态、变更文件、命令、实际结果、证据与剩余阻塞项。只在隔离环境测试，不操作生产环境、不发布、不提交或推送 Git。完成后汇报并停在当前期次。
```

### 三期联合回归提示词

C1、C2、C3 全部开发并独立审查通过后，用于发版前全量联调验收。

```text
请执行 GimiMind MCP 画布全能力覆盖（C1–C3）全量联合回归与发版前检查。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。以下文档路径均相对 MCP 仓库的 docs/mcp-canvas-full-capability/。
先阅读各仓库 AGENTS.md、plan.md、contracts.md、phase1Design.md、phase2Design.md、phase3Design.md、testCases.md 与各期审查报告。

在隔离环境（独立 MySQL、Redis、双实例 S、HTTP + Stdio MCP、真实浏览器编辑器）执行：
1. 三仓标准回归命令与全量夹具 SHA-256 一致性核验。
2. 零影响回归矩阵 TC-REG-01 至 TC-REG-10：分别验证 C1/C2/C3 开关全关、逐期独立开关、老客户端（V0.1/V0.2/V0.3）读写、网页端 AI 聊天不受新字段污染。
3. 端到端贯通场景：
   - 新建多画布文档（导图 + 矩阵 + 流程图）；
   - 在导图画布执行单节点全样式、局部富文本 textRuns、Markdown 备注、LaTeX 公式、贴纸与本地图片上传、编号、子分支结构、自由主题、画布区域、一等外框/概要/标注/关联线样式与反转、onlySelf 删除、整画布 gloabConfig 更新；
   - 在矩阵画布执行行列插入/移动/删除；
   - 在流程图画布执行图形全样式/坐标/尺寸/旋转/层级、区块节点行编辑、多泳池样式与折叠；
   - 浏览器实时协作同步验证、字段级精确撤销（含含媒体节点删除撤销）以及撤销冲突拦截。
4. 汇总性能与响应体积（Tools Schema 大小、Catalog 拉取体积、get_diagram 默认与全量投影体积、大画布局部编辑耗时）。

将最终报告写入 docs/mcp-canvas-full-capability/releaseReview.md 并更新 progress.md。不操作生产环境、不发布、不提交或推送 Git。
```
