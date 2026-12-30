# V0.4　流程检查、局部布局与架构图增量同步

[排期 W17–24](mcpRoadmap.md) · [接口约定](mcpContracts.md) · [依赖 V0.3](mcpV03.md) · [下一版](mcpV05.md)

**直接复制**　[开发提示词](#开发提示词) · [独立审查提示词](#独立审查提示词) · [可选并行开发](mcpRoadmap.md#并行开发提示词) · [跨会话续做](mcpRoadmap.md#续做提示词)

**交付场景**　AI 读取退款流程，指出无法到达的节点与缺少标签的判断分支。用户要求只调整售后泳道连线，保留手工排版。研发团队可以把新提交对应的架构变化同步到同一画布。

## 04A　可解释的流程检查

现有 `ServerFlowchartEngine.outline` 提供 nodes、edges、swimlanes 和 groups，但未提供完整几何与泳池关系。S 在 `src/module/open/engines` 增加只读图分析器，内部直接使用 Yjs 快照。M 新增 `analyze_flowchart` → POST /flowcharts/:mindId/analyze（只读 R）。输入 mapId、可选 revision、entryIds、exitIds、allowedCycles、rules、scope、includeGeometry。输出基准版本、summary、findings、metrics 和完整性标记。逻辑分析不消耗 PNG 配额。

```json
{
  "revision":"r42",
  "findings":[
    {
      "code":"UNLABELED_BRANCH",
      "severity":"warning",
      "nodeIds":["approve"],
      "edgeIds":["e2"],
      "evidence":{"outDegree":2,"missingLabels":1},
      "suggestion":"确认审核未通过时的去向"
    }
  ],
  "metrics":{"nodes":18,"edges":21,"isolated":0},
  "complete":true
}
```

| 规则 | 实现与误判保护 |
|---|---|
| DANGLING_EDGE / ISOLATED | 用节点集合与入出度检查，先报告无效端点，再排除无效边。注释、便签和纯容器默认不参与流程 |
| UNREACHABLE / DEAD_END | 优先使用显式入口，未提供则从零入度节点多源遍历。无入口返回 ENTRY_REQUIRED，避免将全图误报。未声明终点时仅提示候选终点 |
| CLOSED_CYCLE | 强连通分量压缩后检查可达出口。含自环单独识别，显式允许的等待环降为 info，不自动断开 |
| UNLABELED_BRANCH / SINGLE_BRANCH | 检查 diamond 的有效出边和标签，合流用途可忽略；标签不强制“是/否” |
| DUPLICATE_EDGE / MISSING_LANE | 同起终点、方向、标签、样式才算疑似重复；仅启用泳池时提示游离节点 |
| OVERLAP / EDGE_CROSSING / TEXT_OVERFLOW | 使用 04C 测量的边界、折点和文本实际尺寸。过滤共同端点、容器包含和被遮挡的折叠节点，缺乏几何时返回未评估 |

结构分析使用邻接表，遍历成本 O(V+E)。局部分析先建立全图并保留边界，再按选区过滤结果；不会因为选区外有一条边就报断点。几何检查先用包围盒剔除无关对象，再做线段与矩形相交。限制最多 100 项，提供续页。业务遗漏只由宿主结合业务规则解释。修复建议必须转成现有编辑操作并走预演。

## 04B　Mermaid 兼容与往返测试

S 当前 `mermaid-flowchart.parser.ts` 用逐行正则识别一条边，`open-mind.service.ts` 输出节点统一用方括号。改为词法扫描 → 中间图 → 语义校验 → 现有 createMapWithMapping。导出共用中间图及标签编码器，不能把用户脚本传给渲染器执行。

1. 扫描器识别引号、转义、括号、标签、换行、分号、注释和箭头，记录起止行列。引号里的箭头、竖线与分号不参与分割。保留现有 flowchart TB/TD/LR/BT/RL、实虚线、subgraph，增加 graph 别名及连续边。TD 归一为 TB。
2. `A --> B --> C` 展开两条边，节点按外部 ID 去重，裸引用允许后续补充定义；同 ID 的冲突声明显式报错。支持矩形、判断、数据库、圆角、圆和子流程的双向映射。粗线不能表达时记录降级。嵌套分区保存成员关系，无法表达的交叠分组单独报告。
3. M 在 create_flowchart 增加 `validateOnly` 和 `strictImport`。S 新增只读 POST /flowcharts/parse（R），返回 normalized、warnings、sourceLocation、unsupportedFeatures 和 counts。禁止 click、脚本、外部加载。未知样式可在宽松模式警告，未知拓扑语法不能悄悄忽略。先限制 50,000 字符，再校验展开后的节点和边总数。
4. export_diagram 的 mermaid 在保持文本块的同时返回 losses。优先复用合法来源 ID，其余分配稳定别名，导出节点形状、方向、标签、虚线、分区成员。泳道无法精确保真时可选转为 subgraph 并提示。思维导图请求 Mermaid 返回 FORMAT_KIND_MISMATCH，给出可用格式。

金样测试对比规范化节点、拓扑、形状、标签、方向、成员集合；不比较随机内部 ID 与绝对坐标。既有 Mermaid 解析夹具必须继续通过。

## 04C　局部布局、正交布线和图表预览

F 的 `src/pages/mind-map/utils/flowchartLayout.js` 已有 createFlowchartLayoutSource、planFlowchartLayout 和 applyFlowchartLayout。`flowchartLayoutOptions.js`、`flowchartLayoutRoutes.js`、`flowchartTrees.js` 提供布局种类、布线和树形计算。S 现有 relayoutMap 会重算整图且拒绝多泳池。优先复用 F 渲染场景测量，避免用 S 的固定宽高替代真实边界。

```json
{
  "type":"relayout",
  "layout":"orthogonal",
  "scope":{"laneIds":["support"]},
  "lockedNodeIds":["gateway"],
  "options":{"gap":60,"levelGap":80,"avoid":true,"reduceCrossings":true}
}
```

- 扩展 `edit_flowchart.operations`。scope 为 all、nodeIds、groupIds 或 laneIds 四选一，混用拒绝。旧 direction 仍由原算法处理。新版布局与 autoRelayout=true 或第二个 relayout 互斥，且必须放批次最后。第一批交付 horizontal、vertical、rightToLeft、bottomToTop、orthogonal、parallel。树形、环形、网格、有机布局按同一接口逐个通过基准后再开放，不在 G4 强制范围。
- 实际移动集合为选中业务节点减去显式锁、locked/isLocked 和不可移动节点。未选区域是固定障碍物。跨界边可更新选区内折点，固定端口和关联不变。仅布线时所有节点坐标不变。间距取 8–240，规则冲突返回 LAYOUT_UNSATISFIABLE 及阻塞对象，不扩大选区重试。
- 多泳池先支持单池内部仅布线；跨池重新排版返回 UNSUPPORTED_POOL_LAYOUT。整池可移动时才允许改泳池边界。重算分区只限参与本次布局且允许调整的容器。新增节点优先锚定邻居空位，无解进入预览警告。

### 规划和渲染链路

1. S 在队列内取得 revision 及副本，离开队列后应用前序操作；交给 03E 的作业系统。禁止在等待 Chromium 时持有数据库锁或 Yjs 队列。F 在 preview-mind-map 增加内部 layout 模式，字体和场景 ready 后调用现有算法。显式传设置，不读个人 localStorage；锁定排序、字体集、随机种子和 rendererVersion。
2. F 将 Map/Set 转有序数组，返回 `{positions,poolChanges,routes,bounds,metrics,rendererVersion}`，不返回任意整图覆盖指令。S 检查对象归属、数值有限、范围、锁、端点、容器边界和重叠，拒绝计划中的无关字段。预演缓存冻结实际坐标和折点。提交只应用已核验增量，持久化后由 Yjs 广播。
3. `preview_diagram` → POST /minds/:mindId/preview（只读 R，读取预演计划需同主体 RW）。传 mapId、revision、可选 planId、scope、maxWidth、includeMetrics。支持思维导图和流程图。返回之前/之后缩略图、移动对象数、重叠数、交叉数和 bounds。耗时任务返回 jobId，M 通过 get_job 取结果；宿主不支持图片时返回文本和编辑器入口。
4. S 复用 `PuppeteerService.withPreviewPage` 的隔离和超时控制，新增低分辨率输出，默认 960、上限 1600 像素宽，单图上限 1 MiB。超过时降低分辨率。缓存键包含用户、画布版本、计划摘要、渲染版本和尺寸，有效期不超过计划。独立预览配额建议每用户每分钟 6 次，渲染进程共用并发上限，不能借预览获取原始高清导出。缓存命中前复核权限。
5. 已有 `tests/flowchartLayout.test.mjs` 补序列化与范围夹具，增加 Chromium 真实字体和截图对照。S 和 F 对同一计划分别应用后比较几何数据。服务端失去 F 渲染器时仍可使用旧方向布局，但禁止新请求静默全图重排。

## 04D　代码仓库与图表同步

宿主在授权工作空间读取 Git 变化，提交模块、符号、调用边和来源版本。M 提供 `codebase-sync` 提示词和工具，S 不接收仓库凭据或执行任意 Git 命令。首次绑定、后续同步和解除绑定都以单画布为单位，兼容逻辑导图与架构流程图。

| 工具 | API | 行为 |
|---|---|---|
| get_source_binding | GET /minds/:mindId/sources，R | 返回可见绑定、基线、可同步字段，路径按授权投影 |
| manage_source | POST /minds/:mindId/sources，RW+O | bind、remap、unbind。绑定 provider、repositoryKey、ref、pathPrefix、mapId。解绑保留图上节点 |
| sync_source | POST /minds/:mindId/sync，RW+O | 先 dryRun，后 planId、expectedRevision 和 requestId 提交。输入 baseSourceRevision、sourceRevision、mode、items、edges、removedKeys |

```json
{
  "bindingId":"b1",
  "baseSourceRevision":"commitA",
  "sourceRevision":"commitB",
  "mode":"delta",
  "items":[{"sourceKey":"module:open","label":"Open API","path":"src/module/open"}],
  "edges":[{"sourceKey":"dep:open-map","from":"module:open","to":"module:map"}],
  "removedKeys":[],
  "dryRun":true
}
```

open_source_binding 保存 owner_id、mind_id、map_id、provider、source_ref、last_source_rev、last_map_rev、status。open_source_item 唯一 (binding_id,source_key)，保存 kind、object_id、base_values、last_seen_rev、state。按 (mind_id,map_id,object_id) 建反查索引。只持久化受管字段基线与必要路径，不保存源代码。sourceKey 由宿主提供稳定标识，路径改动用显式 remap；没有证据时提出匹配候选，禁止按同名自动合并。

### 按字段三方合并

| 当前图相对上次基线 | 新来源相对基线 | 处理 |
|---|---|---|
| 未改 | 已改 | 产生 rename、add、move 或边更新 |
| 已改 | 未改 | 保留人工修改，不把人工值误写成来源基线 |
| 双方同值 | 已改 | 推进基线，无图内容变化，不广播 |
| 双方不同 | 已改 | 返回 conflictId、字段、三份值。用户选 keepLocal / useSource / detach，再预演 |
| 节点消失、来源删除或重命名不明 | 任意 | 标记 missing/orphan，默认保留。显式删除需核实人工子节点和跨边界关系 |

只管理显式声明的标题、归属和依赖边，默认保留备注、任务、样式和手工位置。delta 中未出现不表示删除；full 也只提出删除候选。新节点先于边创建，删边先于节点，复用临时 ID。超过单批上限时返回可拆分模块，不静默分批写。提交在画布事务内比较并更新 last_source_rev、映射、变更补丁和请求结果。无内容变化时仅更新来源基线。重复同一来源版本与内容返回零新增，同版本不同载荷报 SOURCE_REVISION_MISMATCH。撤销同步时同步恢复映射基线或暂停绑定待重新核对。

## 04E　交付与回归

顺序为分析和解析 → F 布局桥与 S 作业 → 受限应用增量 → 来源三方合并 → M 提示词和 F 冲突页面。分开控制诊断、预览、布局提交和来源写入；回退时停止新计划，保留旧来源基线，拒绝未知 rendererVersion 计划。

| ID | 验收 |
|---|---|
| 04-01 | 合法等待循环、有出口回退、无入口、平行边与局部图。诊断可定位，未检查项不报通过 |
| 04-02 | 含引号、中文、链式边、嵌套 subgraph、非法语法。行列准确，支持子集往返一致 |
| 04-03 | 选中泳道、锁定节点、仅布线、多泳池和布局无解。锁定坐标变化 0，未授权对象变化 0 |
| 04-04 | 渲染中用户修改、计划过期、依赖下线、任务取消。原图保持不变，缓存不能跨用户复用 |
| 04-05 | 一个仓库两次相同提交、人工重命名、移动目录、删除依赖。零重复，冲突可选，失败不推进基线 |
| 04-06 | 120 节点 240 边样图，记录结构分析、预览排队和实际渲染分段 p95。热态结构检查目标 300 ms 内，预览目标 5 秒内，超时转异步 |

## 开发提示词

复制下方整段到开发会话。需要多 Agent 时，在同一条消息末尾追加[并行开发提示词](mcpRoadmap.md#并行开发提示词)。

```text
请直接实施 GimiMind MCP V0.4，完成本版 04A 至 04E 的开发、测试与联调。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
先阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV04.md 的设计及验收正文。文档里的其他提示词仅供复制，不自动执行。

检查三仓工作区、已有改动和 mcpProgress.md。若进度文件不存在，在上述目录创建并按模块编号登记。先核对 V0.2 的预演与版本保护、V0.3 的异步作业、可逆补丁和前端渲染依赖。先解决阻塞本版的必要依赖，其他可独立工作继续推进。

04A 实现只读流程分析，给出节点、边及路径证据，区分业务推断和结构问题。
04B 补齐 Mermaid 解析、导出、往返测试及格式损失提示。
04C 复用前端布局和布线算法，实现选区重排、锁定保护、正交布线和预览。
04D 实现仓库来源绑定、稳定 ID 映射、按字段三方合并和增量同步。保留手工布局、备注和任务，双方改同一字段时先报告冲突。
04E 用真实渲染环境做图像、几何、同步及性能回归。

逐项核对实际代码，优先复用已有服务、组件和工具。涉及接口时同步完成 S、M、F 所需改动，涉及数据库时提供增量迁移、数据校验和回退步骤。保留旧客户端兼容性。若实现与设计冲突，说明取舍并同步文档，不能自行降低验收标准。不要用占位代码、TODO 或模拟业务实现替代正式功能。

每完成一项就自查、补测试、运行相关校验，修复本次变更引入的问题。按 mcpContracts.md 第 5 节执行三仓回归，并在隔离环境验证 04-01 至 04-06 和 G4。逐项在 mcpProgress.md 记录状态、变更文件、测试命令、实际结果、证据、遗留风险和下一步。无法验证的项目标明原因，不能记为通过。

保护用户已有改动，避免无关修改。不要操作生产环境、发布、提交或推送 Git。持续完成所有可执行工作，最后汇报本版交付范围、验收结果和阻塞项。完成后停在本版，不自动启动下一版。
```

## 独立审查提示词

建议在新会话中复制下方整段，审查范围包括已经提交的相关实现。

```text
请独立审查并修复 GimiMind MCP V0.4 的实现。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV04.md 的设计及验收正文。参考 mcpProgress.md（如有）定位实现，独立核对三仓代码和变更记录，不以已有进度、测试结论或当前未提交的 diff 作为唯一依据。

建立 04A 至 04E 的需求、实现文件和验证证据对应表。重点核对工具参数、Open API、存储迁移、授权、Yjs 一致性、异常恢复、性能和旧版兼容。逐条复验 04-01 至 04-06 和 G4，增加能发现现有测试盲点的反例。

用合法循环、无入口、局部图和跨泳道边验证误报。检查 Mermaid 链式边与形状往返，比较局部布局前后锁定节点坐标和端口。模拟渲染时并发修改、同一提交重复同步、人工改名、路径移动及来源缺失，确认不重复、不误删、失败不推进基线。

对确认的问题先保留可复现证据，再做最小修复并增加回归用例，按公共约定重跑受影响的测试和三仓联调。不要放宽断言或更改验收标准来消除失败。对缺失功能和无法验证项单独列出影响与原因。

将报告写入 MCP 仓库 docs/mcp-roadmap/mcpV04Review.md，按严重程度列出发现、文件位置、复现步骤、修复和复测证据，区分已通过、已修复、仍失败和未验证。更新同目录 mcpProgress.md，给出 G4 是否满足及阻塞项。只在隔离环境测试，保留用户改动，不操作生产、不发布、不提交或推送 Git。
```
