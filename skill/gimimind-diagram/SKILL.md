---
name: gimimind-diagram
description: 使用 GimiMind MCP 工具高质量创建、增量编辑、分享与导出思维导图（7 大结构族）和自动排版流程图（含跨职能泳道 Swimlane 与分区框 Groups）。当用户需要把代码库、文档、会议纪要、产品方案或跨部门业务流程转化为可协作编辑的 GimiMind 云端图表时使用。
---

# GimiMind 图表设计与 MCP 操作指南

本技能用于指导 AI Agent 调用 `@gimimind/mcp-server` 提供的 Tools 与 3 个 Catalog Resources，稳定产出结构清晰、美观易读、可直接进入 GimiMind 工作台协作与演说的思维导图和流程图。

## 1. 图表类型与 7 大结构选择决策树

在创建图表前，先根据信息关系判断应选择**思维导图**还是**流程图/泳道图**：

```mermaid
flowchart TD
    Q1{"核心表达的是先后步骤、条件分支、或系统调用链路？"}
    Q1 -- "是" --> Q2{"是否涉及多个角色/部门/系统的职责分工？"}
    Q2 -- "是" --> F1["gimimind_create_flowchart + swimlane（跨职能泳道图）"]
    Q2 -- "否" --> Q3{"用户是否已提供 Mermaid flowchart 文本？"}
    Q3 -- "是" --> F2["gimimind_create_flowchart (mermaid=...)"]
    Q3 -- "否" --> F3["gimimind_create_flowchart (nodes + edges + 可选 groups)"]

    Q1 -- "否（层级、归类、组成、归因或时间线）" --> M1{"判断内容结构特征"}
    M1 -- "知识全景 / 头脑风暴 / 读书笔记" --> S1["mindMap（思维导图）"]
    M1 -- "技术方案 / 代码架构 / PRD 拆解" --> S2["logicChart（逻辑结构图）"]
    M1 -- "组织层级 / 系统分层 / WBS" --> S3["orgChart（组织架构图）"]
    M1 -- "故障复盘 / 根因分析（人机料法环）" --> S4["fishBone（鱼骨图）"]
    M1 -- "产品路线图 / 排期里程碑 / 演进史" --> S5["timeLineMap（时间轴）"]
    M1 -- "整体与局部构成 / 指标拆解" --> S6["braceMap（括号图）"]
    M1 -- "目录树 / API 清单 / 测试用例大纲" --> S7["treeMap（树形图）"]
```

### 7 大思维导图结构族速查

需要完整合法枚举时，请先读取资源 `gimimind://catalog/structures`：

| 结构族 | 推荐默认枚举 | 适用场景 |
| :--- | :--- | :--- |
| `mindMap` | `mindMap-defaultSkeleton` / `mindMap-circleRect` | 发散式脑图、读书总结、知识图谱 |
| `logicChart` | `logicChart-defaultSkeleton` / `logicChart-fillText` | 研发方案、代码模块拆解、PRD 需求树 |
| `orgChart` | `orgChart-defaultSkeleton` | 组织架构、系统分层、WBS 分解 |
| `fishBone` | `fishBone-defaultSkeleton` / `fishBone-fishFill` | 线上事故 Postmortem、质量归因 |
| `timeLineMap` | `timeLineMap-defaultSkeleton` / `timeLineMap-lineCircle` | Roadmap、版本里程碑、项目进度 |
| `braceMap` | `braceMap-defaultSkeleton` | 整体-局部构成、预算/指标拆分 |
| `treeMap` | `treeMap-defaultSkeleton` | 紧凑目录结构、接口清单、检查表 |

## 2. 主题选择建议

GimiMind 提供 24 套主题家族（每套含 `0`~`5` 六个配色变体，完整清单可读取 `gimimind://catalog/themes`）。优先按场景选择默认主色（`-0`）：

- **代码库 / 架构设计 / 研发方案**：`aurora-0`（极光）、`forest-0`（森屿）、`code-0`（深色代码）、`terminal-0`（终端）
- **正式汇报 / 组织架构 / 审计文档**：`graphite-0`（石墨）、`classicsPrimary-0`（经典商务蓝）、`ocean-0`（海盐）
- **产品规划 / 读书笔记 / 会议纪要**：`paper-0`（纸本）、`dawn-0`（晨曦）、`mint-0`（薄荷）、`vanilla-0`（香草）
- **头脑风暴 / 创意营销 / 演说展示**：`rainbow-0`（彩虹）、`energy-0`（活力）、`iris-0`（魅影）、`neon-0`（亮虹）
- **流程图**：未指定主题时省略 `theme`，默认使用 `code-0`（代码的第一款配色，保留工程网格背景）。用户指定主题时按要求传入。

## 3. 节点信息密度与建图规范

### 思维导图规范
1. **规模上限**：总节点数 ≤ 300，最大嵌套深度 ≤ 12；常规高质量导图建议 **20~80 个节点、3~4 层深度**。
2. **分支均衡**：单父节点下子节点控制在 **3~7 个**，避免出现「一根长链」或「单层挂 20 个同级节点」。
3. **标题精炼**：节点 `text` 控制在 **4~18 字**（上限 200 字符），使用动宾短语或名词短语，禁止把整段长文塞进标题。
4. **善用富属性分层承载信息**：
   - 长解释、代码路径、背景说明 → 写入 `comment`（最多 2000 字）或 `annotation`（最多 200 字）
   - 分类标签 / 状态标记 → 写入 `tag`（最多 5 个，英文分号 `;` 分隔，如 `P0;后端`）
   - 行动项 / 待办清单 → 设置 `isTask: true` 与 `taskValue: false/true`（注意：根节点不可设为任务）
   - 外部文档链接 → 写入 `link`（仅允许 `http://` 或 `https://`）

### 流程图与泳道图规范
1. **规模上限**：节点 ≤ 120、连线 ≤ 240、泳道 ≤ 10。
2. **语义化形状选型**。先查阅 `gimimind://catalog/flowchart-shapes`，创建与更新节点都使用目录里的 `shape` 键。
	- 普通起止用 `ellipticRect`，状态机终止态用 `doubleCircle`。处理、判断、子流程、批处理分别用 `rect`、`diamond`、`subprocess`、`doubleRect`。判断出边标出「通过」「拒绝」等条件。
	- 数据库用 `database`，缓存用 `dataStorage`，MQ、Kafka 或直接存取用 `horizontalCylinder`，顺序数据用 `sequentialData`。标准屏幕输出用 `standardDisplay`，单切角卡片用 `singleCutCard`。
	- 区分发送异步消息（`messageEnvelope`）、队列（`horizontalCylinder`）、定时触发（`timer`）和等待（`delay`）。
	- 用户用 `user`，外部角色用 `flowchartTree`（Actor）。服务、客户端、移动端、云依赖分别用 `server`、`computer`、`mobilePhone`、`cloud`。权限校验用 `lock`，配置处理用 `gear`，软件包用 `packageBox`。
	- 循环入口用 `chamferedTopRect`，出口用 `loopStart`。沿用历史键名，正十字或连接点用 `summingJunction`，斜叉汇总连接点用 `orJunction`。
	- 说明用 `stickyNote`、`annotation` 或 `leaderAnnotation`。视觉分隔用 `horizontalDivider` 或 `verticalDivider`，业务连线用 `edges`，真实分组用 `groups`。文本、标题、列表与表格是画布插入预设。
3. **泳道与分区**：
   - 跨部门/多微服务协同用 `swimlane`（纵向 `vertical` 适合从上到下流程，横向 `horizontal` 适合从左到右流程）；每个节点的 `laneId` 必须与 `swimlane.lanes[].id` 严格一致。
   - 同层组件归组用 `groups`（如「接入层」「核心域」「基础设施」），无需手动算坐标，服务端会自动计算外包框。
4. **连线规范**：主流程用实线 `lineStyle: "solid"`，异步回调、异常通知、可选依赖用虚线 `lineStyle: "dashed"`。

## 4. 增量编辑黄金工作流（先读再改）

对已有导图或流程图进行修改时，**严禁盲猜节点 ID 或整图重建覆盖已有内容**，务必遵守以下四步：

先确认本地包已升级到 0.2.0 或更高版本，并用 gimimind_get_capabilities 验证令牌能力。旧服务只有导图支持预演，旧客户端可能丢弃流程图 dryRun。能力不足时停止写入。

1. **先查后读**：
   - 若不知道 `mindId`，先调用 `gimimind_list_diagrams(keyword=...)` 定位目标图表。
   - 调用 `gimimind_get_diagram(mindId=...)` 获取最新的精简大纲（服务端优先读取 Yjs 实时协作内存态，确保不会覆盖用户在浏览器刚做的编辑）。
   - 如果大纲中某节点出现 `truncatedChildrenCount`，说明受 `maxDepth` 截断，可调大 `maxDepth`或按 rootId 分页重读。共享文档用 scope=all，先通过 gimimind_list_maps 确认具体画布。
2. **批量原子编辑**：
   - 思维导图调用 `gimimind_edit_mindmap`：同批操作中 `add` 可定义临时 `id`（如 `tmp_1`），并在同批后续的 `add / relate / summary / outBorder` 中直接引用该临时 ID。整批具备原子性，任一操作失败全部回滚。
   - 两类图先用 mapId、expectedRevision 和 dryRun=true 预演。展示变更、风险和截断项，获得用户确认后，在十分钟内保持版本、操作和布局参数不变，带 planId、dryRun=false 和新 requestId 提交。冲突后重新读取和预演。断线先用 gimimind_get_request_result 查询，再以同键同参数重试。
   - 注意保护用户已有媒体内容：不要对包含图片或公式的分支执行 `delete` 或 `move`。
   - 流程图调用 `gimimind_edit_flowchart`：删除节点会自动级联清理关联连线；新增较多节点或调整分支结构时，务必传入 `autoRelayout: true` 防止节点重叠。
3. **交付可交互链接**：
   - 创建或编辑完成后，始终向用户展示 `editUrl`，提醒用户可在 GimiMind 中直接拖拽微调、多人协作或演说。
4. **按需分享与导出**：
   - 先用 gimimind_get_share 查询配置，ensure 不改变已有权限。更新、轮换和撤销必须确认整份文档和所有旧链接持有者的影响，提交 expectedShareRevision。需要嵌入飞书/Notion/博客/文档时，调用 `gimimind_share_diagram` 返回 `shareUrl`、`embedUrl` 与 `embedHtml`。
   - 需要聊天窗口直接看图或归档文本时，调用 `gimimind_export_diagram`（支持 `png` / `markdown` / `mermaid` / `json`）。

### V0.3

升级本地包到 0.3.0，按能力开关选择工具。用 gimimind_query_tasks 或 gimimind_search_nodes 定位，在指定画布用 gimimind_get_diagram 复核后再编辑。统计须说明条件、时区、分母和 complete 状态。单次误改先比较 changeId，预演 undoChange。恢复快照或拆分合并仅创建副本。用户确认影响与损失清单后再提交计划。文件只用 fileId，上传下载在账号页完成。用 gimimind_get_job 轮询，扫描件需要 OCR，禁止承诺恢复 PDF 原图。
