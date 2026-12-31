# V0.3　知识检索、任务、历史和文件

[排期 W09–16](mcpRoadmap.md) · [公共约定](mcpContracts.md) · [依赖 V0.2](mcpV02.md) · [下一版](mcpV04.md)

**直接复制**　[开发提示词](#开发提示词) · [独立审查提示词](#独立审查提示词) · [可选并行开发](mcpRoadmap.md#并行开发提示词) · [跨会话续做](mcpRoadmap.md#续做提示词)

**交付场景**　搜索“退款”相关导图中本周到期且处于阻塞状态的任务，读回真实进度并更新。误操作能单独撤销。将几个项目分支组合成新导图，交付 PDF 或 XMind 文件。

## 03A　节点全文搜索与跨文档检索

当前 `OpenMindService.list` 只查本人文档名，`getMapJson` 返回单画布协作状态。采用“索引找候选，协作态核实详情”的流程。禁止在一次工具调用中遍历用户全部 JSON 或开大量 Yjs 房间。

| 工具 | 只读 API | R 权限下的行为 |
|---|---|---|
| search_nodes | POST /search/nodes | q、fields、scope、folderId、mindIds、mapIds、kind、tags、task、cursor、limit。至少一个检索条件，limit 默认 20、最多 100 |
| query_tasks | POST /search/tasks | 同一查询服务，强制 isTask=true；mode=list/stats，按 status、priority、mindId 聚合。返回 asOf、indexLagMs 和 complete |
| get_diagram | GET /minds/:mindId/outline | 用命中 mapId、rootId 和 fields 定位。增加 includeRelations、includeTasks。流程图提供相邻边，导图提供同图引用 |

```json
{
  "q": "退款",
  "fields": ["text","comment","tag"],
  "scope": "all",
  "task": {"statuses":["blocked"],"dueFrom":"2027-03-15","dueBefore":"2027-03-22"},
  "timeZone": "Asia/Shanghai",
  "limit": 20
}
```

返回 `items[{mindId,mapId,nodeId,path,snippet,matchedFields,task,revision}]` 和 nextCursor。path 含祖先 id 和标题，最多 160 字符摘录，备注转纯文本。结果按标题精确、前缀、标题包含、标签、备注排序，同分按更新时间降序和三元 ID 排序。游标绑定用户、条件、末位排序键和索引水位。持续更新时允许刷新并按三元组去重，水位过期要求重查。

### 存储和一致性

| 新表 | 字段、键与更新策略 |
|---|---|
| open_node_index | mind_id、map_id、node_id、parent_id、kind、title、plain_comment、tags、is_task、task_status、priority、progress、start_at、due_at、generation、revision。唯一 (mind_id,map_id,node_id)，索引 (mind_id,is_task,task_status,due_at) |
| open_node_term | term、mind_id、map_id、node_id、field、frequency。主键按此顺序去掉 frequency，另建按画布清理索引。短词候选与原文二次匹配结合 |
| open_index_queue | 每画布一行，desired_seq、generation、dirty_counter、applied_counter、lease_until、attempts、next_run_at、last_error_code。唯一 (mind_id,map_id)，按 next_run_at 领取 |

1. W09 实测 MySQL 版本、字符集及 100 万节点样本。默认应用层归一化全半角、英文大小写，中文切连续双字，英文保留标识符并拆 camelCase，标签精确匹配。中文单字走受限文档扫描或要求收窄；常用词先按授权文档过滤再取候选。若已有合适全文索引能力，使用同一接口对照召回率、写放大、存储后再决定替换 term 表。
2. 回填按 mind 主键分页，每批 50 份，跳过回收站。复用快照与增量日志物化当前画布，控制同时加载数。浏览器 applyUpdate、HTTP patch、MCP 写、建图、替换、历史恢复、删除均在业务事务记脏。现有直接写 updateLog 的路径需改为和记脏同事务。无业务事务的迁移入口另加扫描对账。
3. S 的后台 worker 合并同画布连续更新，读取 generation 和 dirty_counter，生成候选后事务比对；若已被新更新覆盖，保留待处理标记。V0.3 先整画布重建，后续按影响节点优化。删除、移入回收站立即在查询时排除，异步清索引，恢复重建。每天抽样比对 revision，提供按画布重建和失败队列重放。
4. 权限从 mind、share_mind 和实时授权查询，索引不存授权副本。聚合统计必须先过滤权限。文档内搜索支持 live=true 绕开旧索引，跨图返回索引水位，前十条命中核对当前画布，详情和写入必重读。检索不完整显式返回 complete=false。索引停用时退回指定画布查询，禁止假报全局无结果。

## 03B　完整任务模型

M 扩展 create_mindmap.tree、edit_mindmap 的 add/update.properties 和 get_diagram。S 更新 `src/module/ai/ai-editor-contract.ts` 与 `server-mind-op.engine.ts`，把任务归一化和层级验证拆为纯函数。共享 AI 契约的新增字段须按入口版本选择，不能让旧前端在不理解时静默接受。F 对齐 `src/pages/mind-map/utils/nodeTask.js`、`utils/ai/aiEditorContract.ts`、`plugins/taskControl.js`、`NodeTaskDialog.vue` 和 `TaskManagementDialog.vue` 的规则。

| 输入或变化 | 写入语义 |
|---|---|
| isTask=true | 非根节点，新建默认 pending、0%、优先级 2；已有任务只更新提交字段 |
| taskStatus | pending / active / blocked / review / completed / cancelled。completed 派生 true 和 100，其余派生 false；移出已完成且未给进度默认 0 |
| taskProgress、taskPriority | 进度整数 0–100，100 同步已完成，优先级整数 1–9。进度增加时 pending 可转 active，阻塞与待验收状态保持。显式状态冲突返回 TASK_STATE_CONFLICT |
| taskValue | 兼容旧布尔值，重复 false 保持已有未完成状态。若与显式状态或进度矛盾，整批拒绝 |
| taskStartAt、taskDueAt | UTC 毫秒，null 清除。查询用 IANA timeZone，日期区间左闭右开，含日期的请求明确时区；旧工具未传时按账户偏好再回退 UTC，响应回显 |
| isTask=false | 预演列明清除的任务字段，保留普通正文；禁止同一条同时写进度等任务字段 |

复用 validateTaskHierarchy 的日历日规则，开始不晚于截止，子任务日期不能突破任一祖先任务边界。移动、批改和拆分后以最终树校验，允许同一批先调父再调子。用户不能伪造 taskHistory，服务端按 F 的 `{at,summary,note,before,after}` 追加，仅记录变化。历史过长时读接口分页，不能在无迁移说明时静默裁掉原记录。统计默认仅任务节点，已取消单列，完成率为已完成数除以非取消总数，分母零返回 null，逾期按当地日历日排除已完成和取消。返回分母及筛选条件，避免口径歧义。

## 03C　历史、对比与单次撤销

现有 `MindHistoryService` 最多保留 10 个可见文档快照，查询和详情要求 EDIT。S 的 OpenModule 引入 MindHistoryModule。文档快照与 open_change 分开显示，不能把每次预演或每一条 MCP 操作计入 10 个历史名额。

| 工具 | API | 约束 |
|---|---|---|
| list_history | GET /minds/:mindId/history | RW。source=snapshot/change，返回时间、摘要、操作者、canUndo 和保留期限 |
| compare_history | POST /minds/:mindId/history/compare，仅读 | RW。指定 snapshotId 或 changeId 和目标版本，按画布 ID、节点 ID 比对，差异分页 |
| restore_history | POST /minds/:mindId/history/restore | RW。mode=undoChange 或 copySnapshot，均先预演；copy 只建副本 |

新增 open_change_patch，change_id 唯一，base_rev、result_rev、field_changes、subtree_ref、preconditions、expires_at。保留 30 天，删除文档联动清除。V0.2 旧记录缺补丁则 canUndo=false。变更事务内保存最小前后值，删除包含子树、父位置、关联线和范围引用；超过 1 MiB 的可逆数据转受控文件，先暂存再事务引用，无法持久化则阻止承诺可撤销的写入。限制同文档同操作者原变更只成功撤销一次。

撤销时读取最新快照，逐项验证当前字段仍等于操作后值、父节点存在、ID 未复用且新增子树未被其他人修改。无冲突则按依赖逆序应用内部补丁，通过 V0.2 协作提交生成新 changeId 和 undoOf；发现冲突整批不写，列出字段与建议。只允许所有者或原操作者且仍有 RW。撤销更新任务时追加历史说明。前端 HistoryVersionModal.vue 显示来源和可用动作。文档快照恢复到副本，不直接调用覆盖原文档的 historyRecover。

## 03D　多图合并与拆分

`compose_mindmaps` → POST /minds/compose。入参 `{mode:merge|split,sources:[{mindId,mapId,rootIds,revision}],targetFolderId,name,externalRefsPolicy,dryRun}`，提交按 02B 增加 planId 和 requestId。逐个源 R 和目标 W，首期仅支持允许复制的本人导图；流程图类型明确拒绝。

- merge 将所选分支按输入顺序挂到新根。split 将每个选中子树产生一份新文档。父子重复选择只保留祖先并报告。首期最多 10 个源画布、20 个结果，按输出逐张校验上限。原文档不修改。
- 先建 `(mindId,mapId,nodeId) → (newMindId,newMapId,newNodeId)` 映射，再复制节点、概要、关联、任务、样式。跨输出目标默认报未解析引用，允许用户明确选择 omit 并列出清单。媒体不可复制、范围不完整、任务根约束均进入预演。任务分支拆分时新增非任务根。
- 固定源版本和目标名称，提交前重验权限、源版本和目标文件夹，按 mindId 排序锁定源并核对日志水位。结果记录、目标文档和映射在同一事务创建，封面与索引在提交后处理。并发更改返回 SOURCE_CHANGED。

## 03E　PDF、XMind 导入和导出

PDF 支持导出以及作为源材料生成导图。PDF 导入首期接受可提取文本的 PDF，按页和可识别标题生成草稿。扫描件返回 OCR_REQUIRED，不声称还原图形或支持 OCR。XMind 首期支持以 content.json 为入口的工作簿。格式损失必须在创建前展示。

| 工具 | API | 流程 |
|---|---|---|
| prepare_file | POST /files，W | 申请绑定主体、用途、类型、大小的短期上传会话。账号页上传或授权宿主分块 PUT /files/:id/parts/:part，完成时 POST /files/:id/finish 校验 |
| import_diagram | POST /imports，W | fileId、format、sheetIds、folderId、dryRun，先返回转换作业，读预览和损失，再用计划提交新文档 |
| export_diagram | POST /minds/:mindId/export | 保留四个原格式。PDF 沿用普通 MapService.exportMapPDF 的 EDIT 要求并检查 R；XMind 需 R。输入 mapId、revision，返回 jobId |
| get_job / cancel_job | GET /jobs/:jobId、POST /jobs/:jobId/cancel | 原主体与资源权限。返回阶段、错误、计划或 fileId。账号页鉴权下载，受信宿主可 GET /files/:id/content 分块取二进制 |

M 不读取任意本地路径，不抓取任意 URL。纯聊天客户端给出当前账号的上传/下载页面链接，页面用 JWT 校验同一用户及原令牌仍有权限，展示文件摘要，返回可粘贴 fileId。不得在对话中返回 PAT 或大段 base64。单块建议 512 KiB，文件 16 MiB，压缩包展开上限 64 MiB、最多 2,000 项，拒绝路径穿越、嵌套压缩和远程资源。S 在普通 JSON parser 前注册专用二进制路由和流式限额。文件用私有共享存储，数据库只存引用；单实例开发可用隔离临时目录。未配置存储时禁用能力。

新增 open_file（owner_id、token_id、purpose、storage_ref、size、digest、state、expires_at）及 open_job（owner_id、token_id、kind、target_ref、base_rev、state、attempt、lease_until、result_ref、expires_at）。提交键唯一，索引 (state,lease_until)。参考 `ai-task.service.ts` 的租约与取消思路，单独建执行池。queued → running → succeeded/failed/cancelled → expired，租约超时最多重领两次，完成前检查取消和权限，提交成功后取消返回 ALREADY_COMMITTED。文件 24 小时清理，上传会话 15 分钟。只读转换失败可重试，提交按 requestId 查回。

S 的 `src/utils/puppeteer.util.ts` 已有 exportMindMapPDF，传入本次锁定的 Yjs 快照。F 在 `src/pages/preview-mind-map` 增加版本化转换入口，拆出 `export/index.js` 中与下载、全局 zip、UI 无关的构造函数，逐作业创建 JSZip。使用 `parseXmind.js` 的 gmindJsonToXmindJson、xmindJsonToGmindJson 和 getXmindImportWarnings；依赖 document、字体、Image 和场景对象的代码只在隔离浏览器执行，S 校验转换后字段。PDF 文本提取采用评审后的本地解析库，保留页号和层级，宿主可进一步摘要。转换页禁止第三方网络、无登录态，渲染超时 120 秒。

## 03F　发布和验收

先部署空表、记脏、回填和只读搜索，再启用任务写与变更补丁，最后启用文件存储、F 渲染器和 M 工具。搜索、撤销、组合、格式分别可关。回退时停止接收作业并排空，保留结果查询和旧补丁到期读取。

| ID | 测试与目标 |
|---|---|
| 03-01 | 混合中文英文、相同标题、仅备注命中、共享撤销和回收站。无未授权命中，100 万节点样本、10 并发、热索引首屏 p95 目标 1 秒内，正常写入索引延迟 p95 目标 10 秒内 |
| 03-02 | 六种状态、9 档优先级、跨时区和父子日期、撤销后历史。S/F 共用夹具，汇总与明细一致 |
| 03-03 | 撤销 AI 重命名，同时保留他人对备注的修改；同字段冲突拒绝。第 11 个快照不会删除独立 AI 补丁 |
| 03-04 | 合并重名节点、跨图引用、拆分任务根、重放、源版本过期和中途失败。零半成品，原图不变 |
| 03-05 | PDF 中文字体与扫描件、多画布 XMind、图片与备注、损坏文件和任务取消。支持字段往返一致，其他字段逐项告警 |
| 03-06 | 中断回填、重启 worker、清空索引后重建，下载前撤权。作业不重复提交，文件到期不可读 |

## 实施说明与复验入口

- 写请求按公共约定使用 `/open/v2` 与 contractVersion=2。读取和二进制传输路径、迁移、清理、回退及隔离复跑见[部署说明](../../deploy/v03.md)。[实施记录](mcpProgress.md#v03-实施与隔离验收)中分列三仓测试和 G3 证据。
- 现有库启用了 Sequelize 自动同步。新增六表的生成列、组合索引和触发器由增量 SQL 管理，服务通过 Sequelize 参数绑定参与原事务。用数据库触发器覆盖旧客户端和直接写日志路径，避免写成功却未排队。每天按轮转样本重新物化，同时修复漏记。数据校验与重建脚本可独立运行。
- 日期入参使用 IANA 时区，现有账户没有持久时区设置，旧请求缺省 UTC。快照复制仅新建，原编辑器的人工覆盖入口保留且标明“覆盖恢复”。回退时可单独开启 historyRead，禁止新撤销并保留旧补丁查询。
- PDF 导入只用本机内存和执行时间受限的 PDF.js 工作线程抽取文本，不执行 OCR。XMind 中无法证明来自该令牌有效导出的任务历史会在预演中告警并移除，避免把外部文件内容当作可信操作记录。跨输出引用、不完整或被重排的范围默认阻止组合提交，仅显式 omit 允许按预演清单省略。

## 开发提示词

复制下方整段到开发会话。需要多 Agent 时，在同一条消息末尾追加[并行开发提示词](mcpRoadmap.md#并行开发提示词)。

```text
请直接实施 GimiMind MCP V0.3，完成本版 03A 至 03F 的开发、测试与联调。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
先阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV03.md 的设计及验收正文。文档里的其他提示词仅供复制，不自动执行。

检查三仓工作区、已有改动和 mcpProgress.md。若进度文件不存在，在上述目录创建并按模块编号登记。先核对 V0.2 的画布版本、幂等提交、权限检查和变更摘要能否支撑本版。先解决阻塞本版的必要依赖，其他可独立工作继续推进。

03A 实现跨文档全文搜索、权限过滤、索引回填、增量刷新及重建。
03B 对齐前后端任务状态、进度、优先级、日期和父子约束，补齐查询与统计。
03C 区分文档快照与单次 AI 变更，实现差异查询、安全撤销和恢复副本。
03D 实现多图合并、拆分与引用重映射，保护源文档。
03E 打通 PDF 和 XMind 导入导出、文件权限、异步作业和转换损失提示。
03F 完成搜索性能、文件往返、故障恢复及版本回归。

逐项核对实际代码，优先复用已有服务、组件和工具。涉及接口时同步完成 S、M、F 所需改动，涉及数据库时提供增量迁移、数据校验和回退步骤。保留旧客户端兼容性。若实现与设计冲突，说明取舍并同步文档，不能自行降低验收标准。不要用占位代码、TODO 或模拟业务实现替代正式功能。

每完成一项就自查、补测试、运行相关校验，修复本次变更引入的问题。按 mcpContracts.md 第 5 节执行三仓回归，并在隔离环境验证 03-01 至 03-06 和 G3。逐项在 mcpProgress.md 记录状态、变更文件、测试命令、实际结果、证据、遗留风险和下一步。无法验证的项目标明原因，不能记为通过。

保护用户已有改动，避免无关修改。不要操作生产环境、发布、提交或推送 Git。持续完成所有可执行工作，最后汇报本版交付范围、验收结果和阻塞项。完成后停在本版，不自动启动下一版。
```

## 独立审查提示词

建议在新会话中复制下方整段，审查范围包括已经提交的相关实现。

```text
请独立审查并修复 GimiMind MCP V0.3 的实现。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV03.md 的设计及验收正文。参考 mcpProgress.md（如有）定位实现，独立核对三仓代码和变更记录，不以已有进度、测试结论或当前未提交的 diff 作为唯一依据。

建立 03A 至 03F 的需求、实现文件和验证证据对应表。重点核对工具参数、Open API、存储迁移、授权、Yjs 一致性、异常恢复、性能和旧版兼容。逐条复验 03-01 至 03-06 和 G3，增加能发现现有测试盲点的反例。

用中文正文、备注、标签和同名节点核验召回与撤权后的列表及统计。覆盖六种任务状态、跨时区和父子日期。验证撤销只影响本次修改，同字段冲突不覆盖他人编辑。检查合并拆分时的引用、损坏文件、扫描 PDF、多画布 XMind、作业重启和下载前撤权。

对确认的问题先保留可复现证据，再做最小修复并增加回归用例，按公共约定重跑受影响的测试和三仓联调。不要放宽断言或更改验收标准来消除失败。对缺失功能和无法验证项单独列出影响与原因。

将报告写入 MCP 仓库 docs/mcp-roadmap/mcpV03Review.md，按严重程度列出发现、文件位置、复现步骤、修复和复测证据，区分已通过、已修复、仍失败和未验证。更新同目录 mcpProgress.md，给出 G3 是否满足及阻塞项。只在隔离环境测试，保留用户改动，不操作生产、不发布、不提交或推送 Git。
```
