# GimiMind MCP V0.2 实施记录

**最新状态见文末的容量复审和[容量与恢复报告](mcpV02CapacityReview.md)。** 已迁移的隔离环境满足 G2。前端五项基线失败和压测发现的跨文档死锁均已修复。下文各阶段结果按时间保留。

2026-12-30 初检三仓干净，M 5f27099，S 0d6aa90，F eca626d。仅隔离验证，不发布。

## 兼容基线

Node 24.24.0 / SDK 1.32.3，node --import tsx --input-type=module，InMemoryTransport + Client.listTools/listResources/listPrompts/callTool，fetch 拦截，未访问线上。工具前缀 gimimind_，create_mindmap、create_flowchart、edit_mindmap、edit_flowchart、get_diagram、list_diagrams、share_diagram、export_diagram。资源 gimimind://catalog/ 下 structures、themes、flowchart-shapes。提示词 codebase-to-architecture、doc-to-mindmap、process-to-swimlane。

两次输入都带 unexpected=true 和 dryRun=true，拦截到流程图 updateNode(id=a,x=1,y=2) 只发 {"operations":[{"type":"updateNode","id":"a"}]}，导图 update 的 properties 只剩 taskValue=false，taskProgress=70 消失，保留 dryRun。拦截响应不完整触发 502，风险发生在此之前。

## 模块记录

三仓路径和命令见下文。模块与验收记录共用同一轮最终报告，早期结果保留供追溯。

| 编号 | 实施状态和主要文件 | 校验与证据 | 风险和下一步 |
| --- | --- | --- | --- |
| 02A | 已实施。M src/tools/{schemas,registerTools,contracts,results}.ts、src/client/{apiClient,errors}.ts、src/resources、src/prompts。S src/module/open/{dto/tool-inputs,open-contract,open-mind.controller,open-api-auth.guard}.ts、engines/server-mind-op.engine.ts、src/core/filter、src/core/interceptor、src/utils/share-log.util.ts。F src/pages/mind-map/utils/{ai/aiNodeProperties.ts,nodeTask.js}、src/pages/mcp/index.vue、src/apis/open.api.ts | M check、S tsc/Jest、F Node、02-01、02-07。未知字段在发请求前报路径，阻塞任务保留 70% | 旧 M 已丢弃的字段 S 无从恢复。升级后重启宿主，继续核对两仓严格输入和固定夹具 |
| 02B | 已实施。S src/module/open/{open-v2.controller,open-edit.service,open-request.service,open-content,open-mind.service,open.module}.ts、engines/{operation-context,server-flowchart.engine,server-mind-op.engine}.ts、src/module/collaboration、src/module/map/{map-generation,map.service}.ts、src/entities/open_*.entity.ts、src/entities/index.ts、migrations/20261230_open_v02*.sql。M src/client 与 src/tools | M check、S tsc/Jest、双进程 02-02/03/04、G2。检查单次日志、版本、计划、同键与断线恢复 | 宿主负责人工确认。缓存丢失须重演。部署前验证真实数据规模和主库锁等待 |
| 02C | 已实施。S src/module/open/open-workspace.service.ts、open-content.ts、src/module/folder/folder.service.ts、src/module/mind/mind.service.ts。M 工具与契约。F src/pages/mind-map/index.vue | S Jest、M check、F ESLint/SSR、02-05/07、G2。副本新画布 ID、目录防环、边界边、过期游标、超限开关 | 本地读取采样不覆盖最坏形状与持续写压力。大图编辑默认关闭，容量评审后再放行 |
| 02D | 已实施。S src/entities/mind_public_share.entity.ts、src/dto/mind.dto.ts、src/module/mind/{mind.controller,mind.service}.ts、open-workspace.service.ts、collaboration.{publisher,gateway}.ts。M 分享参数、结果及调用。F src/apis/work.api.ts、src/pages/work/components/ShareMindModal.vue | S Jest、M check、F ESLint/SSR、02-06、G2。迁移旧链接和双实例 Socket 重连验证 | 回填需等旧写实例退出。真实分享持有者不参与本次演练，灰度首批需观察撤权及重连 |
| 02E | 隔离联调通过，F 全量仍有基线失败。M package*.json、server.json、src/config.ts、README 双语版、CHANGELOG.md、skill、.github/workflows/ci.yml、deploy/v02.md、tests/{mcpServer.test.ts,fixtures/v02.json,isolatedV02.mjs}。S package*.json、open-token.controller.ts、test/open/{openHttp.spec.ts,open-api.e2e-spec.ts,v02.spec.ts,v02Lab.ts,v02.json}。F tests/mcpV02.{test.mjs,json} | 以下三仓命令、02-01 至 02-07、G2、独立关停与全关回退 | 仅本机验证。实际灰度、稳定版对比和 CI 上传未执行。保留开关关闭，另行处理 F 基线失败 |

## 中间核对记录

- 02A SDK 1.12.0 独立安装复测，shape 的 tools/list 声明 additionalProperties=false，callTool 却把 {id,dryRun} 变成 {id}。strictObject 在 list 和 call 分别报 _def / keyValidator._parse 异常。已将下限改至实测 1.32.3，在 SDK 原始请求入口严格解析，避免回调前丢字段。Node 22.12.0 重新调用返回 UNSUPPORTED_FIELD 和 operations.0.x / operations.0.properties.taskProgress，业务请求为零。
- 02B / 02C 本地隔离双 Nest 进程、MySQL 8.0.41、Redis、HTTP 与 Stdio 已跑通相同混合文档，拒绝预演后核对库、广播与封面调用，恢复冲突、重读、同键并发、第二画布和 301 节点用例正常。首次无权 GET maps 返回 403，已修为 404 并复测。折叠节点 childCount 回归已修复。
- 02D 在 A 实例连接的旧 Socket 收到 B 实例轮换和撤销通知，旧凭据重新加入被拒绝。ensure 保留可编辑权限、过期、取消密码已验证。
- 02E 首轮 S 编译、Jest 80/80、M check、F ESLint 和 SSR 已完成。F 测试 153/158，另从 eca626d 用 git archive 提取 src、tests、scripts、package.json、tsconfig.json 在同一 Node 下复测 152/157，五个失败名称一致。隔离目录补入 scripts 后才是完整基线。

## 最终回归

2026-12-30 本机 Windows，Node 22.12.0，M 0.2.0，SDK 1.32.3，Zod 3.25.76。汇总截至 15:36（UTC+8）。对应 mcpContracts.md 第 5 节，路径相对各仓。原始日志在 M 的 node_modules/gmindV02Lab 中，仅本地保留。重建依赖会清除临时证据，以下为脱敏摘录。

| 仓库 | 实际命令 | 结果 | 日志 |
| --- | --- | --- | --- |
| M | `npm run check` | 退出 0，类型、Vitest 6 组 63/63、ESM 和 DTS 构建通过 | m.log |
| M | `npm pack --dry-run` | 退出 0，0.2.0 共 11 个文件，包含 deploy/v02.md，无发布 | mp.log |
| S | `node node_modules/typescript/bin/tsc --noEmit --incremental false` | 退出 0，无诊断 | st.log |
| S | `node node_modules/jest/bin/jest.js --runInBand` | 退出 0，9 组 84/84。中间日志改动让吊销令牌测试报 TypeError，调整为令牌有效后记录匿名主体，复测通过 | sj.log |
| F | `node .\node_modules\eslint\bin\eslint.js src --ext .vue` | 退出 0 | fl.log |
| F | `node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName` | **退出 1**，154/159。新增用例 65、66 通过。原始提交 152/157，同名 5 项失败 | ft.log、ftBase.log |
| F | `npm run build:ssr` | 退出 0，浏览器实测使用这份构建。撤回构建自动清除 vLoading 的无关改动 | fb.log |

三份 v02 JSON 的 Get-FileHash SHA256 都是 `772482312A0BE29B95C65FF19450034D8FC511C9ED9176B5AE1726BA4CA1C751`。三仓 git diff --check、改动文件 UTF-8 无 BOM / LF 和改动 Vue 的模板检查通过。用 @vue/compiler-sfc 解析三份 Vue，没有模板注释、超限单行属性和多属性同一行问题。无样式块调整。

### F 存量失败

同一台机器、同一套 Node 和依赖，使用 git archive eca626d 提取独立基线，在 node_modules/gmindBaseline 下执行相同 Node 命令。逐项按名称比较，以下在两轮均失败，本版未修改相关区块布局和外部图形导入逻辑。保留为未通过，需单独定位。

- 区块分类的预设生成可编辑的区间与文本
- 区块内多行文字撑开行和区间，删去换行后恢复原高度
- 区间按文本高度撑开并在删除或移出文本后收缩
- rounded group becomes an area without a duplicate topic and retains both connector endpoints
- solid unlabelled frames require two enclosed shapes; business nodes and images stay topics

## 隔离验收与证据

按 [部署与复测步骤](../../deploy/v02.md) 提取 M 5f27099 的 0.1.0 源码并启动真实 Stdio 旧客户端。新 M 使用 dist/index.js 和 dist/server/http.js。服务端使用两个独立 Nest 进程加载实际 OpenModule、JWT、Yjs、Socket 和领域服务。MySQL 8.0.41 使用专用 datadir 与随机空库，Redis 3.0.504 独立端口，Chrome 159.0.8154.113 只访问本地编辑器。所有者、可编辑协作者、只读协作者、无权限、吊销和仅分享令牌均单独签发。实验用 IPC 控制开关、计数及历史恢复，业务请求走真实接口。

```powershell
$lab = "D:/projects/gmind-map-mcp/node_modules/gmindV02Lab"
node tests/isolatedV02.mjs $lab D:/projects/gmind-map-server D:/projects/gmind-map-front/dist/client D:/development_tools/mysql/bin/mysqld.exe D:/development_tools/redis/redis-server.exe 'C:/Program Files/Google/Chrome/Application/chrome.exe'
```

| 用例 | 结果 | 实际断言 |
| --- | --- | --- |
| 02-01 | 隔离通过 | M 原始 SDK 调用未知字段、空更新、仅 x/y、任务进度、别名冲突，fetch 次数为 0。发现接口 404、401、429、503 只发一次 GET，未回退写。S 两路直接拒绝未知字段。只读、无权限、仅分享和吊销令牌分别被拒。 |
| 02-02 | 隔离通过 | 两类图放弃计划后比较 mind_json 摘要、历史行、更新日志、变更、请求回执、两端封面调用和广播，均未变化。新计划提交后两类 idMapping 与预演一致。核对新增边两端。无变化操作不增加更新日志。 |
| 02-03 | 隔离通过 | 通过 MindService 恢复历史并重置序列，旧 revision 冲突。另在浏览器双击节点输入“浏览器驳回”，旧计划提交报 REVISION_CONFLICT。重读、预演、确认后浏览器实时显示“复核驳回”。 |
| 02-04 | 隔离通过 | Stdio 与 HTTP 并发同键，同 changeId 且仅一条更新日志。改参数返回 REQUEST_ID_REUSED，改计划返回 PREVIEW_MISMATCH。取消真实已提交的成功响应，得到 OUTCOME_UNKNOWN，跨传输查询及同键重放后仅一个新增节点。降权后原回执和写入均为 404。 |
| 02-05 | 隔离通过 | 共享混合文档按任一画布检索返回第二张退款图和权限 3，不含所有者目录。查 8 层树、301 节点、分页 3 项、子树 7 项、邻域边界，改名后旧游标失效。关大图开关拒绝同类修改。 |
| 02-06 | 隔离通过 | 迁移前可编辑链接回填后仍为 3，ensure 不降权，旧接口显式降权被拒。默认查询无 URL，过期不发链接，清密码及有效期生效。跨实例轮换和撤销后旧 Socket 收到权限 0，旧凭据重连失败。重放不含旧链接。 |
| 02-07 | 隔离通过 | 阻塞任务重复写 false 后仍为 blocked/70，完成与重开分别为 completed/100 与 pending/0。移动到后代失败且根目录不变。新建两种图、带分享创建、复制与移动成功。全关后旧 M 八工具逐项调用成功，新旧客户端读取三个资源和三个提示词成功。 |
| G2 | 隔离通过 | 同一 mixed 文档第二张 refund 画布预演申诉分支、恢复与网页并发冲突、重读、重新确认、跨传输重放、查回执、分享后撤销。首画布未误改。editor.png 和 confirmed.png 为本地浏览器前后证据。 |

### 升级、停用与回退

- 预置一条旧分享，实跑增量 DDL 和首批回填共 43 ms，最终 missing、duplicated、invalid 均为 0。清理 SQL 对人为调至过期的请求和变更各删 1 条，再次执行各 0 条，未过期回执仍能读取。永久删除实验副本后，世代删除、请求结果清空、查询拒绝、去重键保留。
- 单独关闭 02B 时仍能定位，关闭 02C 时仍能查分享，关闭 02D 时编辑能力仍在。两端同时关停新增能力后，v2 写被拒、请求查询保持、原文档可用旧路由读写。删除实验 Redis 计划模拟过期，结果 PLAN_EXPIRED，未降级为直接写。
- Chrome 实际渲染导图和流程图 PNG，检查文件签名、单个 image 块、尺寸与 IHDR、目标引用。封面生成按调用次数观测，未验收后台封面成品。首次渲染脚本使用了当前 Nest 配置库无此支持的 set 方法，关闭异常测试进程后改用已有配置对象，并加 IPC 退出及超时检查。随后两轮完整验证通过。
- 301 节点，取前 50 项，两个进程并发 4，48 次局部读取全部成功，本轮 p95 为 13.7 ms。仅反映本机该样本，不推断生产容量。未进行生产灰度、两周观察、真实流量 p95 对比或线上回滚，未执行远程 CI、发布、Git 提交或推送。当前不作全量发布通过结论。

### lab.log 脱敏摘录

```text
Two isolated Nest processes. Migration ms 43
Transport contracts 2 2
02-01 input and authorization
02-02 mind preview and 02-07 no-op
02-02 flow preview, 02-03 reset, 02-04 race
02-05 mixed, BFS, depth and large edit
02-07 folder, copy, create
02-06 expiry, password, rotate, revoke, cross-instance session
G2 browser 02-03 conflict, reread, confirmed and live collaboration
PNG first 644 230
PNG refund 684 136
Independent switches and permanent removal of isolated copy
301 nodes 50 per page n=48 concurrency=4 p95(ms) 13.7
Original M 0.1.0 eight calls, resources and prompts via old and new clients
Retention batches and unexpired receipt
02-04 post-commit loss, access revoked, flags off, legacy mutation, migration checks
```

工作止于 V0.2。实现取舍见 [V0.2 实施说明](mcpV02.md#v02-实施说明)，后续仅待处理存量前端失败、容量评审和经授权的分阶段验证。

## 2026-12-30 独立审查续验

详见 [V0.2 独立审查报告](mcpV02Review.md)。前文为开发阶段记录，以下为补充反例后的结论。M 5f27099、S 0d6aa90、F eca626d 加现有工作树，保留历史记录及用户改动。

**G2 满足，限已完成两份前向迁移的隔离环境。** 02-01 至 02-07 均复验通过。此前未覆盖的 first/FIRST 混淆可导致跨图误改。缺少 S `migrations/20261230_open_v02_map_ids.sql` 的环境仍阻塞启用，需先核对旧数据，迁移后校验三列。此前只执行原建表脚本的步骤已更新，见 [部署说明](../../deploy/v02.md)。

| 编号 | 结果与证据 |
| --- | --- |
| 02A / 02-01、07 | 已修复并通过。M 严格检查目标、预演回执和分享字段。旧 S 真实请求仅 2 GET、0 业务写。旧 M 的 8 工具、新旧 3 资源与 3 提示词复测通过。blocked/70 保留。 |
| 02B / 02-02、03、04 | 已修复并通过。S 冷热预演无副作用，快照错图或缺序拒绝。混合文档退款画布通过浏览器冲突、重读、HTTP 与 Stdio 同键提交、断线查询、异步广播失败标记和写日志失败回滚。 |
| 02C / 02-05、07 | 已修复并通过。快照、增量和世代按精确 ID 隔离，两个大小写不同的画布与键独立。目录防环、301 节点改名和禁止增长通过。48 次并发 4 局部读取，最终 p95 12.4 ms，最大数据 10,772 字节。 |
| 02D / 02-06 | 已修复并通过。旧分享不降权，过期、清密、轮换、撤销和跨实例旧会话拒绝均已验证。网页 JWT 改权后旧分享版本提交 409。 |
| 02E / G2 | 两轮隔离联调退出 0，最终 DDL 与首批回填 78 ms。M check 72/72、pack 预演，S tsc、Jest 88/88，F ESLint 和 SSR 通过。F Node 154/159，归档基线 152/157，同名 5 项仍失败。 |

此阶段原始证据在 M `node_modules/reviewV02/final/`。当时的剩余问题为 F 存量失败、旧库迁移核验与负载评审。

## 2026-12-30 阻塞项续验

**G2 满足，限已执行两份前向迁移的隔离环境。** 最终 02-01 至 02-07、G2、三仓回归和容量演练均通过。证据目录为 M `node_modules/reviewV02/capacity/`。详见[审查报告](mcpV02Review.md)和[复跑命令](../../deploy/v02.md)。

| 范围 | 结果与证据 |
| --- | --- |
| F 基线 | before.log 原 37/42。恢复区块 14/26 默认字号与行高，保留显式样式，恢复 ProcessOn 分组区域、标题与端点。新增两例，target.log 44/44，ft.log 161/161，ESLint、SSR 均通过。 |
| 02B、02C 并发 | cap2.log、cap3.log 复现 4 用户分写不同文档时世代索引间隙锁死锁。S 对两条 Yjs 写路径使用 READ COMMITTED，保持父行串行和复核。新增锁顺序用例，cap7.log 零死锁，未重试。 |
| 02E 迁移 | 1,025 份快照、8,200 条增量及 1,025 行世代。故意锁住第二张表，1205 后按列定义续跑。三表摘要及索引一致，四种易混 ID 独立，分享回填与校验通过。 |
| 02C 容量 | cap7.log 的 581 次计时请求无非预期错误。并发 4，2,000 节点、32 层、5 MiB、100 改名组合，预演/提交 p95 为 136.4/512.9 ms。串行 101 次写后快照 100、日志 101，跨实例读回通过。 |
| 三仓回归 | M check 72/72，pack 预演 11 文件。S tsc、Jest 9 组 89/89。integration2.log 退出 0，真实旧 S 仅 2 GET、零写，混合文档第二画布网页抢先改、版本冲突、同键重放、断线查询及旧 M 八工具通过。 |

**启用限制**。未迁移的环境不得启用写入。合成本地库无法验证真实历史碰撞与同规模重建成本。极限组出现 MySQL redo 写等待，进程峰值 RSS 为 1,380/839 MiB。未完成目标机器长稳、容量评审或灰度，保留大图开关默认关闭。未操作生产、发布、提交或推送 Git。

## 2026-12-31 容量复审与发布前验收

**G2 仍满足，限已迁移隔离环境。** 02-01 至 02-07、前后端与 MCP 全量回归、打包预演通过。M 76/76，S 102/102，F 174/174。见[报告](mcpV02CapacityReview.md)、[分组实测数据](evidence/v02Capacity.json)及[复跑命令](../../deploy/v02.md)。日志在 M `node_modules/capacityAudit30/`。

| 范围 | 结果 |
| --- | --- |
| 02B / 02C | 修复跨压缩序列误判、二次压缩、跨实例待写副本空闲不释放。纯文本暂存从 3 份 Y.Doc 降为 1 份，复用同序列摘要，大图符合条件时只更新标题和版本。 |
| 02E | 新增历史碰撞预查、压缩事务屏障、持锁撤权、进程退出、Redis 重启和真实限流窗口。三仓联调验证广播失败后 Socket 重连、回执重放和事务回滚。 |
| 容量 | 同机最终矩阵各 2,384 次成功。5 MiB 百次改名并发 4，提交 P95 700.3→509.3 ms，redo 171.5→69.1 MiB。两轮各 36 分钟混合请求 7,776/7,776。最终第 35 分钟每实例缓存 29→16，停载 120 秒 RSS 494/385 MiB。 |

**下一步仍在 V0.2**。完成目标环境备份、碰撞对账、回退和负载验证后，可按普通功能内部灰度流程验证。高并发 redo、缓冲池等待、整图尾延迟和广播无自动补偿仍需跟踪。大图保持关闭。未操作生产、部署、发布、提交或推送。

## V0.3 实施与隔离验收

起始三仓工作树干净。V0.2 协作队列、世代与日志校验、请求表、权限复核可复用。摘要最多 50 项，03C 必须独立保存可逆数据。03A 使用 MySQL 事务触发器覆盖旧客户端与直接日志写入。

基线为 M `fdeab60`、S `7205f56`、F `164200b`。本节记录 2026-12-31 的本地隔离结果。M 统一改动在 `src/client/apiClient.ts`、`src/tools/{schemas,contracts,registerTools,results}.ts`，S 统一入口在 `src/module/open/{dto/tool-inputs,open-contract,open-v2.controller,open.module}.ts`。下表的命令代号见后文。

| 编号 | 状态与命令 | 主要变更文件 | 实际验收、风险与下一步 |
| --- | --- | --- | --- |
| 03A | 03-01 隔离通过，M/S/F、L、P | S `open-index.service.ts`、`open-search.service.ts`、`yjs-collaboration.service.ts`、`open-workspace.service.ts`、四份 `20261231_open_v03*.sql`，F `mind-map/index.vue` | 全半角英文、中文、仅备注、9 个同名节点跨实例翻页，通过共享权限查询从 1 条变 0 条、无权用户空列表、撤销令牌 401、回收与恢复。停用索引可按画布查实时态。百万节点和写入延时见 P。上线前须按实际词分布、长备注与存储预算复测。 |
| 03B | 03-02 隔离通过，M/S/F、L | S `task-state.ts`、`task.ts`、`ai-editor-contract.ts`、`server-mind-op.engine.ts`、`open-content.ts`，F `nodeTask.js`、`taskControl.js`、`aiEditorContract.ts`、`aiNodeProperties.ts`、`NodeTaskDialog.vue`、`TaskManagementDialog.vue` | 六状态、九档优先级、上海与 UTC 日历边界、父子约束、取消单列与空分母。九项样本非取消 8，完成率 1/8，左闭右开查询恰好一项，统计与明细一致。无账户时区偏好，缺省 UTC，新日期查询须传时区。 |
| 03C | 03-03 隔离通过，M/S/F、L | S `open-edit.service.ts`、`open-history.service.ts`、`open-patch.ts`、`private-store.ts`，F `mind.api.ts`、`HistoryVersionModal.vue` | 撤销重命名保留另一用户新备注，同字段冲突返回 UNDO_CONFLICT，任务撤销追加历史。11 次快照后仅保留 10 份，AI 补丁仍可用。比较快照并恢复三画布副本。真实 30 天清理和大于 1 MiB 的补丁跨机存储未验，需在目标私有存储复核。 |
| 03D | 03-04 隔离通过，M/S、L | S `compose.ts`、`open-history.service.ts`、`open-request.service.ts` | Jest 检查跨图同 ID 链接、范围缺失和重排。实测任务根拆分、重放、源版本过期、回执插入故障，目标不存在，同键重试成功，源版本未变。限本人导图，外部引用需补齐或明确 omit。 |
| 03E | 03-05 隔离通过，M/S/F、L | S `main.ts`、`open-files.controller.ts`、`open-files.service.ts`、`file-conversion.ts`、`puppeteer.util.ts`、`share-log.util.ts`，F `mcp/{index,FileTransfer}.vue`、`export/{index,xmindWorkbook}.js`、`preview-mind-map/{index.vue,conversion.js}` | 本机 Chrome 无头渲染和账号页上传，JWT 分段取前 128 字节一致，跨令牌下载 404。中文 PDF 可读回，图片型 PDF 返回 OCR_REQUIRED。双画布 XMind 读回图片与备注，损坏文件拒绝，取消成功。只测合成文件，未在第三方桌面应用核验。部署前检查本机 PDF.js、字体、浏览器和共享存储。 |
| 03F | 03-06 隔离通过，M/S/F、L、P、C | M `tests/{isolatedV02,v03Lab,v03Capacity}.mjs`、`v03.test.ts`、`mcpServer.test.ts`、`.github/workflows/ci.yml`、版本清单、双语 README、CHANGELOG、技能和部署说明，S `test/open/{v02Lab.ts,v03.spec.ts}`，F `tests/mcpV03.test.mjs` | 重领过期租约仅提交一次，清空派生索引后分批恢复，下载前撤权和文件过期均拒绝，关闭新功能后 V0.2 继续读写。新进程接管采用人为设置过期租约，未做宿主掉电测试。 |

### 首轮实施自查（阶段记录，以后文终验为准）

- 03A、03B。S `open-index.service.ts`、`open-search.service.ts`、`task.ts`、`open-contract.ts`、`server-mind-op.engine.ts`、`20261231_open_v03.sql`，M `schemas.ts`、`apiClient.ts`、`contracts.ts` 与工具注册，F 任务面板、编辑器定位。S tsc 与 Jest 102/102，M check 76/76。修正首批 UTC 领取和更新列歧义，双实例通过共享检索、无权过滤、统计及任务更新。百万样本、重建和日期矩阵待验。
- 03C、03D。S `open-history.service.ts`、`open-edit.service.ts`、`open-patch.ts`、`compose.ts` 与请求回执。M `node tests/isolatedV02.mjs --v03` 运行记录在 `node_modules/lab03/d.log`。已核实 Stdio 发起任务更新，HTTP 回读及撤销，追加历史，拆分任务根并重放。待补冲突及事务中途失败。
- 03E。S `open-files.*`、`private-store.ts`、`file-conversion.ts`，F `FileTransfer.vue`、`xmindWorkbook.js`、`conversion.js` 与预览页。相同命令的 e.log 实测导出 XMind 2218 字节、中文 PDF 62177 字节，授权分块上传并提交新图，读回阻塞任务及 PDF 中文。待补取消、扫描件和下载撤权。F SSR 通过，ESLint 发现 no-void，已修正待全量复跑。

### 三仓终验与复跑

按 [公共约定第 5 节](mcpContracts.md#5-每版完成条件) 在各自仓库执行。Node 22.12.0，npm 10.9.0，MySQL 8.0.41，utf8mb4_0900_ai_ci，Redis 3.0.504，Chrome 159.0.8154.113，PDF.js 5.6.205。全量回归无失败，无需豁免基线。旧 SDK 依赖保持原锁定版本。M `tests/fixtures/v03.json`、S `test/open/v03.json`、F `tests/mcpV03.json` 三份文件 SHA-256 一致，CI 上传夹具流程只做本地配置检查，未运行远端工作流。

- M 执行 `npm run check`，7 个文件 79/79 通过，构建成功。`npm pack --dry-run` 通过，0.3.0 共 12 个文件。日志在 M `node_modules/lab03/{mfinal,pack}.log`。
- S 执行 `node node_modules/typescript/bin/tsc --noEmit --incremental false` 和 `node node_modules/jest/bin/jest.js --runInBand`，类型检查通过，11 套 108/108 通过。日志在 S `node_modules/{v03ts,v03j}.log`。
- F 执行 `node .\node_modules\eslint\bin\eslint.js src --ext .vue`、`node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName`、`npm run build:ssr`。ESLint、175/175、客户端和 SSR 构建均通过。日志在 F `node_modules/{v03lint,v03tests,v03ssr}.log`。已去掉构建产生的无关自动导入差异。
- L 和 P 变量按[部署文档](../../deploy/v03.md#隔离复跑)设置。每次新建独立数据库目录，双 Nest 实例、回环 HTTP MCP 和 Stdio、账号 JWT、浏览器使用同一份混合文档。角色包括所有者、编辑者、只读、无权和被撤销令牌。测试遵守真实限流，跨窗口等待 61 秒。
- P 设 `LAB_MILLION=1` 执行 `node tests/isolatedV02.mjs --v03 "$lab/million3" @paths` 后清除该变量。合成 1000 份导图各 1000 节点，真实写入到双 worker 建完索引 37171 ms。10 并发经 S 鉴权 HTTP 首屏每次 20 条，“退款”80 次 p95 283.73 ms，响应长度 p95 7973 字符，“项目”30 次 p95 66.90 ms。20 次编辑从发起到队列 revision 一致，25 ms 轮询，p95 224 ms、最大 225 ms。均低于 1000 ms 和 10000 ms 目标。仅反映本机热索引、特定合成数据，未计外网或 MCP 宿主延时。原始记录 `million3.log`。
- L 执行 `node tests/isolatedV02.mjs --v03 "$lab/l" @paths`，退出 0。V0.2 两份迁移分别 27 和 44 ms，V0.3 增量 68 ms，含首项校验合计 141 ms。清空三张派生表，50 份一批，中断后从检查点续跑，新进程领取过期作业，第 2 次领取只创建 1 份文档。回填及恢复 3981 ms，共 69 张画布，缺失、陈旧、待处理、重试、重复撤销均为 0。单画布重建通过。关闭 03C 并启用 HISTORY_READ 时历史可查且不可撤销，随后关闭所有新版功能，V0.2 混合文档仍能读改回读。日志 `l.log` 和截图 `l/task.png`。
- C 执行 `node tests/isolatedV02.mjs "$lab/legacy2" @paths "D:/projects/gmind-map-server/node_modules/v02ReviewLegacy"`，旧 M 使用本机 `node_modules/v02Baseline`。退出 0。旧 S 仅收到两次能力 GET，零写入。旧 M 0.1.0 八工具实际调用，新旧客户端核对三资源三提示词。编辑器协作冲突、重新读取后提交、双实例中继故障、回执失败回滚、旧写路径与 PNG 通过。日志 `legacy2.log`。

### G3 结论与边界

**本地隔离通过。** Stdio 按上海时区 [2027-03-15, 2027-03-22) 搜索“退款”阻塞任务，从 70% 更新到 81%，优先级改为 9，HTTP 回读，预演后撤销回 70%，检查追加历史。导出 XMind 2242 字节、PDF 69074 字节，下载后重新上传，读取转换预览及损失再创建新文档。XMind 读回阻塞、70%、优先级 2、截止日和撤销记录。PDF 生成带页号的中文文本草稿。损失包括专用扩展、隐藏分支和 PDF 布局。完整运行的脱敏摘录和原日志摘要见[验收证据](evidence/v03Acceptance.json)。原始日志位于 M 的 `node_modules/lab03`，不随包分发。已核对 17 次隔离运行的 MySQL 停机记录并清理对应临时数据库，保留日志、样本和截图。复跑时使用新目录。

联调修正了 UTC 租约领取、更新列歧义、日期占位符、回填排序规则与回退期历史读取。日志中的 401、404、409、主动注入回执故障及测试环境关闭普通封面生成产生的 disabled-in-test 均为预期场景。文件转换使用独立真实 Chrome。文件过期通过推进测试数据过期时间验证，未连续等待 24 小时。未验证普通封面后台生成、生产规模迁移锁时长、多机共享存储、真实第三方客户端或外部服务。部署前按[升级与回退](../../deploy/v03.md)在目标环境复核。无本版隔离验收阻塞，未部署、发布、提交、推送或开始下一版。

## 2026-12-31 V0.3 独立审查与修复

**G3 在本机隔离范围内满足，当前无验收阻塞项。** 03A–03F 和 03-01–03-06 的独立核对、修复前反例与复测详见[审查记录](mcpV03Review.md)和[日志摘录](evidence/v03Review.json)。前文为首次实施时的阶段结论。

- 修复撤权后取消作业回执仍可读、回收恢复与索引清理死锁、任务历史追加及 Yjs 空集合导致的撤销误冲突、富概要引用残留、含空格标签误拒和重复工作表未前置校验。补齐 XMind 批注及画布名往返。未放宽权限、限流或验收断言。
- M 80/80、打包预演 12 文件，S 类型检查及 112/112，F ESLint、176/176、客户端和 SSR 构建通过。主线 releaseCheck、旧版 legacy、百万节点 million、撤权 receiptGreen、400 轮回收恢复 recycleGreen、大补丁 patch、概要 compose 均退出 0。日志在 M `node_modules/v03Independent/`。
- 10 并发热索引“退款”首屏 p95 245.08 ms，写入可见 p95 323 ms。过期租约由新进程领取，仅创建一份文档。恢复 69 张画布，检查项均为零。关闭新功能后 V0.2 仍可读写。
- 一次 PDF 预演等待触发 429，退避轮询后两次完整联调通过，偶发慢作业原因待观察。未实测多机存储、断电、长期到期清理、生产迁移或外部客户端。仅本地合成数据，无发布、提交、推送或后续版本工作。

## 2026-12-31 · V0.3 本地提交与 dev 合并复验

本次保留 [V0.3 独立审查](mcpV03Review.md)和[原始证据摘录](evidence/v03Review.json)。本地隔离 G3 复验通过，无新增验收阻塞项。此次仅准备本地提交，未推送或部署。

| 仓库 | 提交与整合 | 复验结果 |
| --- | --- | --- |
| M main | b68d0b7 保留 V0.3 代码与报告，后续同步隔离脚本和 [V0.2](../../deploy/v02.md)、[V0.3](../../deploy/v03.md) 配置说明 | npm run check 80/80，npm pack --dry-run 12 文件 |
| S dev | 58cb8a6 与 f816541 合并为 ae113f6。解决 open-contract.ts、open-v2.controller.ts、open-workspace.service.ts 冲突，统一使用 ConfigService | TypeScript 无错误，Jest 11 组 117/117。解析 example.yml 核对 17 个布尔开关全部为 false，4 个文件配置为空 |
| F dev | 286d784 与 19d04db 合并为 2e4f441。在 src/pages/mcp/index.vue 保留远端布局、复制组件和 V0.3 文件入口及能力说明，保留远端缩略图修改 | Vue ESLint、176/176、客户端及 SSR 构建通过，浏览器定位及登录上传通过 |

- S 仅接受 mcp.features 下的布尔值 true。largeEdit 仍需 02B 和读写权限。V0.3 的索引、任务、历史、作业、转换及 mcp.files 私有路径使用同一配置来源。隔离脚本按测试场景注入配置，未修改实际环境 YAML。
- 首轮 joint.log 在 tests/v03Lab.mjs 的任务更新处返回 FEATURE_UNAVAILABLE。OpenV2Controller.write 调用 parseInput 时漏传配置。修复后新增控制器开关正反例，保留原联调断言。jointFixed.log 退出 0，覆盖 stdio、HTTP、浏览器、03-01 至 03-06 及 G3。核验同字段冲突、Yjs 恢复、合并重试、损坏和扫描输入、多画布、下载前撤权、重启单次提交和关闭新功能后的旧文档写入。重建 69 张画布，dirty 和 retrying 均为 0。
- legacy.log 与 patchMerge.log 退出 0，分别覆盖旧客户端和旧服务兼容、1,283,400 字节补丁的精确撤销和到期。三仓日志保存在 M 的 node_modules/v03Merge/，本次临时数据库已清理。未重复百万节点压测，性能引用上次审查。未验证生产配置、多机存储、外部客户端及远端推送。
