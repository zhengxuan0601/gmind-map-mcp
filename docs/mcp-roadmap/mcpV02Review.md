# GimiMind MCP V0.2 独立审查与复验

**2026-12-31 补充复审**　[容量、长稳与故障恢复](mcpV02CapacityReview.md)覆盖下文当时未测的压缩重叠、Redis 中断、进程退出和缓存回收。已迁移隔离库仍满足 G2，M 76/76、S 102/102、F 174/174。修复跨压缩读取旧序列、重复压缩及跨实例副本滞留，减少改名的临时文档构建与数据库写入。最终 36 分钟 7,776 次混合调用成功。大图高并发仍有数据库等待，生产开关继续关闭。以下保留 12 月 30 日各次结论。

2026-12-30 · Windows 本地隔离环境 · [实施记录](mcpProgress.md) · [复测与迁移](../../deploy/v02.md)

**G2 在完成两份前向迁移的隔离环境中满足，02-01 至 02-07 通过。** 续验修复了 F 五项基线失败和压测发现的跨文档首次写死锁。F 161/161、S 89/89、M 72/72，三仓联调通过。合成存量迁移、锁超时续跑、极限读写及 Yjs 压缩通过。当前隔离用例无仍失败项。缺少画布 ID 迁移的环境仍阻塞启用。真实数据核验、目标机器容量评审和灰度尚未完成，大图开关保持默认关闭。

## 范围与证据来源

- 依据 [路线与关口](mcpRoadmap.md)、[公共契约](mcpContracts.md) 和 [02A–02E 设计及验收](mcpV02.md)。三仓仅 F 有根 AGENTS.md。工作树均已有未提交实现，本轮保留原改动，未提交、推送、部署或发布。正文用 M、S、F 指 MCP、服务端、前端，代码路径相对各仓。
- 核对 HEAD、路径历史、现存源码和未跟踪文件。M HEAD `5f27099`，工具基线 `c963b17`、`96b92c7`。S HEAD `0d6aa90`，核对 `887cd53`、`91e352e` 的协作缓存、鉴权与 Open API。F HEAD `eca626d`，核对 `00d8a67`、`bd9ea60` 的 MCP 页面与授权及任务逻辑。以 git archive 提取 M 5f27099、S 0d6aa90 和 F eca626d，分别实跑旧客户端、旧服务端和前端基线。使用本机已有依赖，未复刻历史依赖安装环境。
- 接续前半程的原始日志在 M `node_modules/reviewV02/`，下称 R。本轮新证据在其 `final/` 下，下称 L。前半程的失败均为当时的工作树快照，不能据此断言 HEAD 也有同样行为。本轮独立跑最终断言。临时目录不随 Git 保存，重装依赖会清除。下文保留关键结果，完整回归脚本为 M `tests/isolatedV02.mjs`、S `test/open/v02Lab.ts`。不上传实验库、用户凭据或原始日志。

续验日志目录为 R 下的 `capacity/`，下称 C。新增 M `tests/v02Capacity.mjs`，通过 `tests/isolatedV02.mjs --capacity` 进入。普通联调和容量演练使用独立的临时库。原有断言与验收标准未放宽。

## 发现与修复，按严重性排序

| 严重性和状态 | 文件与复现 | 修复及复测 |
| --- | --- | --- |
| P0 已修复，本轮 | S `src/module/collaboration/yjs-collaboration.service.ts:718`、`src/module/map/map.service.ts:263,413`。在旧排序规则 `utf8mb4_0900_ai_ci` 下，建含 `first`、`FIRST` 的文档，分别读大纲，在另一进程只改第二张的 task。L/case2.log 显示两图读到同一标题与 revision，落库 ID 成为 `["first","first"]`，首图读到第二图修改。 | 增量 `migrations/20261230_open_v02_map_ids.sql` 让快照、日志与世代表的 map_id 使用 `utf8mb4_0900_bin`。校验 SQL 检查三列。加载拒绝异图快照，普通补丁和落库拒绝改写 ID。L/redS.log 中错图测试原先返回成功。修复后两进程互读两张图，分别用仅大小写不同的键提交，首图未漂移，三表各有两个独立 ID。L/lab2.log、lab3.log 均通过。 |
| P0 已修复，前半程留证 | S `src/module/open/open-api-auth.guard.ts:61`。把 dryRun=true 放在流程图 operations 的 URL 查询串，正文带有效写参数。R/pre.log 显示旧路径 changed=true，v2 路径 changed=true、dryRun=false，累计两条日志。 | 写控制参数只接受严格 JSON 正文。两路径均返回 400，fieldPath=dryRun。原有创建接口仅保留兼容的列表过滤参数。L/lab3.log 02-02 前后业务状态相同。 |
| P0 已修复，前半程留证 | S `yjs-collaboration.service.ts:452`。空快照库直接预演两类图。R/preLab.log 原为 []，预演后出现 first、refund 两行 sequence=0。仅数更新日志会漏检。 | 冷预演在 mind 锁下取基准、读取快照及日志，使用临时 Y.Doc 并销毁。热预演在已有队列内校验。冷、热预演的快照、向量、日志、内容和副作用断言通过。 |
| P1 已修复，容量续验 | S `src/module/map/map.service.ts` 的 `persistYjsMap`、`withLockedMap`，`map-generation.ts` 的 `generationOf`。4 个用户分写 4 张无世代记录的 2,000 节点图，每批改名 100 个节点。C/cap2.log 与 cap3.log 分别在 stream2、stream0 正式提交返回 409 IN_PROGRESS。后者的 InnoDB 死锁记录显示两个事务对 open_map_generation 的 sheet 索引持有 X 锁并同时等待插入意向锁。 | 仅将 HTTP 落库和 Socket 增量写事务设为 READ COMMITTED，避免首次查空行后跨文档间隙锁冲突。仍先锁 mind 父行，保留授权、世代、序列、版本和唯一键检查。S `test/open/open-api.e2e-spec.ts` 新增两路径锁顺序与隔离级别断言。C/cap4.log 首轮 64 组预演和提交无重试，后续增加 5 MiB 并发组。C/integration2.log 同图冲突、同键重放和回滚通过。 |
| P1 已修复，本轮 | S `yjs-collaboration.service.ts:718–746`。模拟读取序列 0 的快照后压缩移走日志前缀，只返回序列 2。L/redS.log 显示缺序测试原先仍执行预演。 | 加载按序检查每个增量，出现缺口抛 REVISION_CONFLICT 并销毁临时文档。S `test/open/open-api.e2e-spec.ts` 两个反例均要求引擎和写库未调用。真实多进程压缩竞态另见未验证项。 |
| P1 已修复，本轮 | M `src/client/apiClient.ts:579,619–630`。让上游成功包返回错误 mindId、默认查询附带分享 URL 或 token，或预演声称已应用 1 条、返回另一版本、有效期为 0。L/red.log 原有 6 个反例全部误报成功。 | 核对目标、状态、链接披露条件，拒绝明文凭据。校验预演执行数、基准版本、计划有效期和正式提交计数、变更 ID。M `tests/mcpServer.test.ts` 六例现均返回 INVALID_API_RESPONSE，无敏感值。此项是注入异常响应，未观察到正常 S 泄露。 |
| P1 已修复，前半程留证 | M `src/client/apiClient.ts:570,593,getDiagramOutline`。能力仅给 02B、未声明 edit 时仍发第二次请求，普通和局部大纲可把 first 当作 refund。R/redM.log 三例失败。 | 显式要求 edit=true，对两类读取复核目标。Vitest 三例通过，旧 S 实测两图共 2 GET、0 写。 |
| P1 已修复，前半程留证 | S `src/module/map/map.service.ts:58,141,160`、`src/module/open/open-edit.service.ts:61`。大小写别名 MIXED 在恢复前后版本不变。已有 topiclink 直接置 null 可跳过确认。R/pre.log 两项均为 true。 | 精确核对文档 ID，覆盖或清空既有链接要求预演。大纲及画布列表别名返回 404，直接清空返回 PREVIEW_REQUIRED，携原计划提交成功。 |
| P1 已修复，前半程留证 | S `src/module/collaboration/collaboration.publisher.ts`、`open-edit.service.ts:102`。本地广播成功后模拟异步 Redis publish 拒绝。R/redS.log 预期 false，实际 undefined。 | 传播投递结果，按 changeId 记录待重同步目标。L/lab3.log 将广播故障与提交响应丢失叠加，回执可查，重放无重复节点。 |
| P2 已修复，前端基线 | F `src/pages/mind-map/utils/compartmentBlock.js:6`、`compartmentPool.js:70`。变更 `31595be8` 把预设文字从 14/26 调为 12/22。构造区块，插入多行后撤销换行、移动或删除，原测试要求回到 26，实际为 22。 | 恢复预设字号 14 和行高 26，分区标题宽度使用同一字号常量。新增已保存 12/22 显式样式原样保留的反例。C/before.log 前三项失败转绿。 |
| P2 已修复，前端基线 | F `scripts/processon/processonToGmind.cjs:408`。对照 `7bf34a03^`，后续转换未再识别包围子图的普通矩形。导入圆角虚线组和含两个节点的无标题实线框，缺区域或丢失端点映射。 | 在显式容器之外恢复几何包围、层级和分组特征判断，实线无提示空框要求至少两个子元素。复用区域、标题及端点映射，排除图片和旋转框。补测底部多行标题、填色和旋转。C/before.log 后两项失败转绿。 |
| P2 已修复，验证流程 | R/lab2.log 在关停后查询回执遇到 429。L/lab.log 第一次从 node_modules 下的 F 副本加载浏览器空白，15 秒超时。 | 等待真实限流窗口到期，不清计数、不提高阈值。同源文件放到 F `dist/v02-review` 独立构建，入口与原构建一致。等待引导出现后实际点击跳过，避免截图遮挡。保留原超时与业务断言。 |

## 02A–02E 追踪

| 模块 | 需求与实现位置 | 验证证据及结论 |
| --- | --- | --- |
| 02A 已通过，含修复 | M `src/tools/{schemas,registerTools,contracts,results}.ts`、`src/client/{apiClient,errors}.ts`、`src/resources/registerResources.ts`。S `src/module/open/{dto/tool-inputs,open-contract,open-api-auth.guard,open-mind.controller}.ts`、`src/core/filter/http-exception`。F `src/pages/mind-map/utils/{ai/aiNodeProperties.ts,nodeTask.js}`、`src/pages/mcp/index.vue`。 | SDK 原始入口严格解析，目录取交集，错误与成功分流。M Vitest、S Jest、F Node 第 66、67 项、02-01/07。当前下限与安装 SDK 同为 1.32.3。 |
| 02B 已通过，含修复 | S `src/module/open/{open-v2.controller,open-request.service,open-edit.service,open-content}.ts`、`engines/{operation-context,server-mind-op.engine,server-flowchart.engine}.ts`，`src/module/{collaboration/yjs-collaboration.service,map/map-generation,map/map.service}.ts`、`src/entities/open_*.entity.ts`、`open.module.ts`。 | v2 + contractVersion=2，编辑 RW，预演不占提交键。Redis 计划 600 秒，摘要绑定主体、令牌、动作和目标。事务内复核令牌、文档授权、世代与序列，保存唯一回执和变更。02-02/03/04、日志写入故障、G2。 |
| 02C 已通过，含修复 | S `src/module/open/{open-workspace.service,open-content}.ts`、`src/module/folder/folder.service.ts`，F `src/pages/mind-map/index.vue`。 | 本人目录加锁、防环，共享列表权限与画布顺序、局部读取、过期游标、存量上限、指定画布入口。02-05/07、精确 ID 双实例回归、48 次并发读取。 |
| 02D 已通过，含修复 | S `src/module/mind/{mind.service,mind.controller}.ts`、`src/entities/mind_public_share.entity.ts`、`src/module/collaboration/collaboration.{publisher,gateway}.ts`。M 分享工具与客户端，F `src/apis/work.api.ts`、`src/pages/work/components/ShareMindModal.vue`。 | P 限所有者，确保、更新、轮换、撤销和网页版本共用锁。02-06、跨实例 Socket、JWT 网页接口与 Open API 交替更新。 |
| 02E 隔离通过 | M `package*.json`、`server.json`、`src/config.ts`、双语 README、CHANGELOG、skill、`.github/workflows/ci.yml`、`deploy/v02.md`、`tests/v02Capacity.mjs`。S `migrations/20261230_open_v02*.sql`、`test/open/v02Lab.ts`，F `src/apis/open.api.ts` 和 MCP 页。 | 双传输、新旧互通、开关、回退、存量迁移与清理通过。前端全量通过。未做线上操作。 |

## 逐条验收

以下均使用 L/lab3.log，除网页 JWT 交替写、撤销后原连接再次加入和引导截图改进外，L/lab2.log 另有一轮完整通过。表内“已修复”表示复测已通过。

| 编号 | 状态 | 操作、对照和结果 |
| --- | --- | --- |
| 02-01 | 已修复 | 新 M Stdio 向独立旧 S 0d6aa90 分别传两类 dryRun=true，均 FEATURE_UNAVAILABLE。旧进程记录仅两次 GET /api/v1/open/capabilities。未知嵌套、空 update、仅 x/y 的工具调用在 fetch 前拒绝。新 S 直接调两路拒绝未知坐标，v2 定位 operations.0.x 和序号 0。探测 401、429、503 不回退。 |
| 02-02 | 已修复 | mixed 初始无快照。分别放弃隐式与显式预演，比对所有文档 JSON 摘要、长度及更新时间、snapshot/state_vector 摘要和序列、每条增量摘要、世代、历史/变更/请求行数及两端广播和封面调用，全部相同。已有快照再预演亦相同。两类重新预演并提交后 idMapping 与计划一致，流程边指向实际申诉节点。无变化返回 changed=false，日志不增。 |
| 02-03 | 已修复 | 恢复历史并重置 Yjs 后原版本被拒。Chrome 打开 /mind-map/mixed?mapId=refund，预演后双击驳回并输入“浏览器驳回”。原计划 REVISION_CONFLICT，另一进程读取仍为浏览器版本。重读、重新预演和提交后网页显示“复核驳回”和“申诉复审”。首画布 revision 保持。另测 first/FIRST 两个不同画布。 |
| 02-04 | 已修复 | HTTP 与 Stdio 竞交相同键 retry，changeId 相同，仅 1 回执、1 变更、refund 序列 1。更改参数返回 REQUEST_ID_REUSED，改布局套用计划返回 PREVIEW_MISMATCH，删除缓存返回 PLAN_EXPIRED。成功响应在 POST 提交后被取消，M 返回 OUTCOME_UNKNOWN 和 lost，另一传输查询再重放只有一个新增节点。其他凭据读不到回执，editor 降权后查询与预演均 404。临时触发器让日志插入报错，无业务变化、无回执，移除后原键提交成功。 |
| 02-05 | 已修复 | 共享编辑者按任一画布匹配仅命中一份，权限 3，不含所有者目录，第二图退款。只读者编辑 404，无权限列表 404，仅分享令牌读正文 403，吊销令牌 401。8 层树共 301 节点，原大纲明示截断，取 3 项、d1 子树 7 项、流程邻域边界 1 条。开关启用可改名且拒绝增长，旧游标 CURSOR_STALE，关闭后 413。 |
| 02-06 | 已修复 | 迁移前已有 permission=3，回填后 ensure 仍为 3。新旧路径请求降权均拒绝。默认不发 URL，过期返回 expired 且无链接，旧路径 410。显式 null 清密码和期限。轮换、撤销后另一进程旧连接收到权限 0，原连接再次请求 Yjs 被拒，旧凭据重连失败。网页 JWT 改权限刷新版本，旧版本撤销 409，新版本成功。回执无分享 URL。 |
| 02-07 | 已通过 | blocked/70 重复写 false 保持，旧 M 编辑后再查 MySQL 仍为 false、blocked、70。S/F 单测完成和重开分别为 completed/100、pending/0。根目录移向子目录 INVALID_ARGUMENT，根位置未变。另验复制并重映射、移到根、两类创建、同时分享。关闭新功能后旧 M 0.1.0 实调原 8 工具，新旧客户端均读取 3 资源并调用 3 提示词。 |
| G2 | 满足，限已迁移隔离环境 | 同一 mixed 第二画布 refund 完成定位、预演、网页抢先修改、冲突重读、双实例同键提交、重放、分享与撤销、断线查回执。新增复审节点和指向它的边各 1 个，首画布未误改。C/local/editor.png、confirmed.png 为浏览器前后证据。 |

## 回归、迁移与容量

Windows，Node 22.12.0，M 0.2.0，SDK 1.32.3，Zod 3.25.76，MySQL 8.0.41，独立 Redis、两个新 Nest 进程加旧 S，Chrome 159.0.8154.113。所有业务请求只到本地回环。隔离主机忽略应用环境文件，创建随机库和测试凭据，校验 datadir 后执行 DDL。F 构建在独立源码副本进行，避免覆盖工作树自动生成文件。Windows 沙箱拦截 realpath 和回环的尝试未计作通过，以下为解除本机执行限制后重跑的结果。

| 仓库和命令 | 结果 | 本地证据 |
| --- | --- | --- |
| M `npm run check` | 退出 0，类型、Vitest 72/72、构建 | C/m2.log |
| M `npm pack --dry-run` | 退出 0，11 文件，含部署文档 | C/mp2.log |
| S `node node_modules/typescript/bin/tsc --noEmit --incremental false` | 退出 0 | C/st3.log |
| S `node node_modules/jest/bin/jest.js --runInBand` | 9 组 89/89 | C/sj3.log |
| F `node .\node_modules\eslint\bin\eslint.js src --ext .vue` | 退出 0 | C/lint.log |
| F `node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName` | 161/161，无跳过。初审 154/159，归档 152/157 | C/ft.log、L/ft2.log、L/fbase2.log |
| F `npm run build:ssr` | 退出 0，client 3012、SSR 1156 模块 | C/fb.log |
| 三仓联调 | 退出 0，Stdio/HTTP 契约均为 2，导图 PNG 644×230、流程图 PNG 1124×136，各 1 个 image 块，尺寸核对 IHDR | C/integration.log、integration2.log |

按 [隔离验证步骤](../../deploy/v02.md) 准备源码归档及构建。最终一轮在 M 目录执行，路径指向本轮副本。

```powershell
$l = 'D:/projects/gmind-map-mcp/node_modules/reviewV02/capacity'
$paths = @('D:/projects/gmind-map-server', 'D:/projects/gmind-map-front/dist/v02-capacity/dist/client', 'D:/development_tools/mysql/bin/mysqld.exe', 'D:/development_tools/redis/redis-server.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'D:/projects/gmind-map-server/node_modules/v02ReviewLegacy', "$l/oldM/src/index.ts")
node tests/isolatedV02.mjs "$l/local" @paths
node tests/isolatedV02.mjs --capacity "$l/load" @paths
```

- M `tests/fixtures/v02.json`、S `test/open/v02.json`、F `tests/mcpV02.json` 的 SHA256 均为 `772482312A0BE29B95C65FF19450034D8FC511C9ED9176B5AE1726BA4CA1C751`。检查 CI 夹具上传配置。三仓 git diff --check 和改动文件 UTF-8、无 BOM、LF 校验通过。
- 在一条旧分享的模拟旧表结构上，先执行 `20261230_open_v02.sql`，再执行 `20261230_open_v02_map_ids.sql`，最后 `20261230_open_v02_check.sql` 回填校验。初审两轮 DDL 加首批回填 84 / 78 ms，续验两轮均为 77 ms。missing、duplicated、invalid 均 0。清理脚本对人为过期的请求、变更各删 1 条，再执行均为 0，未过期回执可查。永久删除实验副本后世代清空、结果引用清空、去重键保留。
- 逐一关闭 02B、02C、02D，其他能力可用。全关时 v2 写拒绝，查询回执仍可用，原文档通过旧接口实际读写。回退保留权限检查、精确排序规则、世代、回执和分享保护。旧 M 在请求到达 S 前已丢的控制字段无法恢复，必须升级客户端。
- 同机两进程，共 48 次、并发 4，读取 301 节点图前 50 项。初审两轮及续验两轮均 48/48 成功，p95 依次为 12.7 / 12.4 / 12.3 / 11.7 ms，最大解包后 JSON 10,772 字节。此为局部读取样本，未拿旧版不支持的分页接口做性能比值。

## 已修复的前端基线

同一 Node 与依赖下，F 归档 eca626d 和初审工作树失败项逐名相同。续验先运行 `node --test --test-concurrency=1 tests/flowchartLayout.test.mjs tests/processonToGmind.test.mjs`，C/before.log 为 37/42。修复并增加两例后同命令 C/target.log 为 44/44，全量 161/161。以下五项均通过。

1. 区块分类的预设生成可编辑的区间与文本
2. 区块内多行文字撑开行和区间，删去换行后恢复原高度
3. 区间按文本高度撑开并在删除或移出文本后收缩
4. rounded group becomes an area without a duplicate topic and retains both connector endpoints
5. solid unlabelled frames require two enclosed shapes; business nodes and images stay topics

## 画布 ID 迁移演练

C/cap1.log 首次演练通过，以下为完整复测 C/cap7.log。M `tests/v02Capacity.mjs` 的 rehearse 调用 S 仓实际 SQL，MySQL 8.0.41。只使用合成数据。先通过 API 建立 301 节点图的基线和连续 8 次改名，再在旧排序规则下克隆到另 1,024 份文档。共 1,025 份快照、8,200 条增量、1,025 行世代，快照、向量与增量共 24,729,150 字节。原条件 BENCH 会命中 bench。

| 步骤 | 观测与断言 |
| --- | --- |
| 首次执行 `20261230_open_v02_map_ids.sql` | 快照 ALTER 125.9 ms。另一连接持有更新日志表的元数据锁，第二条在 1,082.7 ms 返回预期的 1205。查询列定义，三表依次为 utf8mb4_0900_bin、utf8mb4_0900_ai_ci、utf8mb4_bin。已完成的 DDL 未回滚。 |
| 续跑及完整性 | 释放锁，仅补日志表 74.7 ms 和世代表 23.1 ms，三列均为 utf8mb4_0900_bin。逐表核对行数、按 ID 排序的主键、文档和画布 ID、创建时间、各表序列及载荷摘要或世代、索引名及列顺序与唯一性，SHA256 前后一致。实例 B 回读原版本和第 8 次改名，抽查 3 份克隆。 |
| 回填及精确寻址 | `20261230_open_v02_check.sql` 对追加的分享分批处理 500、500、24、0 行，含初始行共 1,025 个不同分享版本，权限均为 3。missing、duplicated、invalid 均为 0。BENCH 不再命中 bench。同文档分别写入 bench、BENCH、bénch、末尾多一个空格的 bench，三表各 4 个不同 ID，另一实例读回各自标题。 |

## 隔离容量测量

最终 C/cap7.log 退出 0。每组读取先暖机，表中排除建图、暖机、边界反例及校验请求。共 581 次计时调用，非预期错误 0，未重试。旧 S 取 0d6aa90，整图同机单实例同一份文档，根树深比较相等。分页和并发写用双实例，4 个并发客户端。写入每路独立文档与令牌，预演和提交交替，保持实际限流。p50、p95 按样本升序取向上整位，单位 ms，大小为最大解包 JSON 字节数。

| 场景 | 并发 × 每路次数 | p50 | p95 | 最大 | 字节 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 旧 S 整图 301 | 4 × 12 | 8.7 | 16.5 | 18.7 | 8,336 |
| 新 S 整图 301 | 4 × 12 | 13.5 | 17.5 | 33.1 | 8,496 |
| 301 前 50 项 | 4 × 12 | 7.2 | 10.0 | 11.5 | 9,300 |
| 2,000 宽树前 50 项 | 4 × 12 | 12.1 | 12.9 | 13.8 | 9,301 |
| 2,000 节点 32 层前 50 项 | 4 × 12 | 11.6 | 12.6 | 12.8 | 9,292 |
| 同上，备注填至 5 MiB，前 50 项不含备注 | 4 × 12 | 30.2 | 31.5 | 32.6 | 9,292 |
| 2,000 节点 32 层，每批 100 改名，预演 | 4 × 16 | 52.6 | 57.8 | 74.6 | 9,541 |
| 同组确认提交 | 4 × 16 | 117.0 | 146.6 | 164.3 | 9,498 |
| 叠加恰好 5 MiB，每批 100 等长改名，预演 | 4 × 8 | 109.0 | 136.4 | 143.5 | 8,837 |
| 同组确认提交 | 4 × 8 | 426.4 | 512.9 | 513.4 | 8,794 |
| 2,000 节点 32 层，串行单次改名含压缩 | 1 × 101 | 64.5 | 73.8 | 78.1 | 771 |

- **正确性**。两组共 96 次预演、96 次提交。每批差异总数 100，返回 50 条且声明截断。对端逐一复核最后 100 个标题、版本和每份文档的增量及变更数。串行写在序列 99、100、101 后分别跨实例核对，最终快照 100 且只余增量 101。独立 MySQL 的 lock_deadlocks 计数启用且为 0。C/cap6.log 在业务断言通过后读取不存在的全局状态变量而退出 1，已改用 information_schema.innodb_metrics 并完整重跑。
- **边界**。5 MiB 等于 5,242,880 字节序列化单画布。带备注请求 200 项自动缩至 25 项、68,886 字节，跨实例续页首节点和版本正确。恰好上限可等长提交，再增加一字节拒绝。2,001 节点、33 层、5 MiB 加一字节、101 个操作或关闭大图开关均返回 413，仍可局部读，版本未变。添加节点和结构移动返回 422，被拒样本无增量。
- **容量风险**。新 S 的 301 整图 p95 比旧 S 高 1.0 ms，最大载荷多 160 字节。极限组提交 p95 在 C/cap5.log 为 579.0 ms，本轮 512.9 ms。两轮均见 MySQL redo 日志写入等待。最终两进程 RSS 从 265/260 MiB 开始，各自峰值 1,380/839 MiB，空闲 15 秒后为 402/350 MiB。峰值未必同时发生。短测不能判定长期内存趋势。保持大图开关默认关闭，在目标配置评估内存余量、redo 容量及实际并发。

## 仍失败

本轮最终回归、联调及容量脚本均无仍失败项。前置失败和测试脚本取数错误已分别留证。当前未覆盖的能力和场景如下。

## 缺失能力与影响

- 新迁移确保后续精确匹配，无法修复已经合并或覆盖的历史内容。旧库若存在碰撞，须先隔离受影响文档并用备份、历史、日志对账。禁止直接以新版本号覆盖或回退到旧排序规则。
- 广播失败可记录待重同步标记，未发现自动消费该标记的补偿流程。Redis 完全不可用时标记本身也可能写不进去，需依靠告警、重新读取或重连，不能用新请求键重做业务操作。
- 预演和提交保证拓扑和版本，未提供避障布线。浏览器样本中未启用全局重排，新增连线标签与已有节点文字发生重叠。应在宿主展示差异时提示检查布局。此项不改变 G2 数据断言。

## 未验证与发布前提

- 本地克隆样本无法代表真实历史异常、索引重建磁盘需求及业务占锁。启用前须确认支持 `utf8mb4_0900_bin`，在同规模副本核验并安排维护窗口。未做压缩瞬间两个进程的确定性抢占、整个 Redis 故障或进程硬崩溃。
- 短时压测未覆盖长稳、饱和并发、积压恢复及实际图片混合载荷。未验证后台封面成品，预演按封面调用次数核对。网页分享通过 JWT 接口和 Socket 验证，未逐项点击分享弹窗或用外部 AI 宿主确认。
- 未运行远程 CI、生产灰度、两周产品指标或线上回退。未发布、提交或推送。
