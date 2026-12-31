# GimiMind MCP V0.3 独立复验

2026-12-31 · 本机隔离环境 · [验收条款](mcpV03.md) · [公共约定](mcpContracts.md) · [路线关口](mcpRoadmap.md)

**G3 在本地隔离范围内满足。** 03-01 至 03-06 复验通过，未发现仍会阻断该场景的失败。完整主线以 releaseCheck.log 为准。参见[脱敏摘录与日志校验值](evidence/v03Review.json)。本结论仅针对本地版本和样本。

## 审查范围

M、S、F 分别指 gmind-map-mcp、gmind-map-server、gmind-map-front。核对了三仓 HEAD、既有实现、未提交及未跟踪文件。M 基线为 fdeab60，S 为 7205f56，F 为 164200b。另核对 S 的 0d6aa90、F 的 41df883 所在 V0.2 路径和本机旧版归档。未将原实施记录的通过结论当作本次证据。路径中 S 的 open 目录指 `src/module/open/`，F 的编辑器目录指 `src/pages/mind-map/`。

## 已修复的问题

按影响排序。以下日志位于 M 的 `node_modules/v03Independent/`。复现步骤在修复前版本上执行，当前测试均保留原断言。

| 严重度 | 位置 | 复现与影响 | 修改和复测 |
|---|---|---|---|
| 高 · 授权 | S `open-request.service.ts` 的 lookup，`open-files.service.ts` 的 cancel | 编辑者申请并取消共享图导出，撤掉共享，再查询取消键。作业和导出键均 404，取消键仍 200，泄露作业编号与状态。未见文件正文泄露。见 receiptRed.log | 查询及同键重放从原作业核对用户、令牌、scope、画布权限、文件夹和输出文档。receiptGreen.log 验证撤权前可查，撤权后查询和重放均拒绝。 |
| 高 · 静默丢失 | F `export/parseXmind.js` 的 gmindJsonToXmindJson | 同一任务附中文批注、备注和标签，往返后批注为 undefined。导入能识别 callout，导出没有生成。见 fred.log | 导出原生 callout，保留文字并映射样式。F `tests/subtreeLayout.test.mjs` 和真实浏览器转换后用 get_diagram 同时核对批注、备注、标签、任务。 |
| 高 · 画布元数据 | S `open-files.service.ts` 的 execute，F `export/xmindWorkbook.js` | acceptance.log 中源画布“第一画布”回读为默认“思维导图”。Yjs 刻意不包含 name，转换只拿到了内容。 | 导出 XMind 时经权限检查按 mapId 补读名称，保持 revision 计算不变。releaseCheck.log 使用与根标题不同的“财务审核表”，原图 list_maps、转换预览及导入副本三方一致。 |
| 高 · 引用 | S `compose.ts` 的 range 和 xmindSummary | 有独立概要主题时只映射范围终点，topicId 仍为源 ID。缺少概要主题时预演可错误放行。重排后选择 omit 还会留下反向范围，后续导出可能跳过该主题。见 sred.log、rangeRed.log | 映射概要主题及两端，缺失时阻止默认提交。省略不完整范围时清理反向标记，保留普通主题和文字并告警。S `test/open/v03.spec.ts` 覆盖完整、缺项和重排。 |
| 高 · 可用性 | S `open-index.service.ts` 的 consume，`20261231_open_v03.sql` 的 open_v03_update | 双 worker 清理回收画布时立即恢复。integration.log 中 UPDATE mind 因 MySQL 1213 回滚。recycleRed.log 记录触发器先锁 sheet 再等 PRIMARY，队列删除反向等待。 | 写回前按唯一 sheet 键锁定，继续核对租约和脏计数。recycleGreen.log 实跑 400 轮回收恢复，检查 InnoDB 无死锁并读回 1 个任务。 |
| 中 · 撤销 | S `open-patch.ts` 的 reversePatch | 进度改为 71 后他人只改优先级，原先整段 taskHistory 比较导致误冲突。见 sred.log | 仅对持续存在的任务允许原历史完整前缀后的追加。保留后续记录，再追加撤销说明。修改同字段仍拒绝。Jest 和双实例核对优先级及历史。 |
| 中 · Yjs | S `open-patch.ts` 的 flatten，`collaboration/yjs-collaboration.service.ts` 的 attachAuxiliaryCollections | 删除最后一条关联，操作引擎写空数组，Yjs 读回省略该字段，撤销误报冲突。见 sred.log | 补丁按 Yjs 的表示归一空关联、概要和外框。Jest 删除后读回缺省属性，再逆向还原关联。 |
| 中 · 工具参数 | M `src/tools/schemas.ts`、S `dto/tool-inputs.ts` 的 search 和 validateIntent | 合法标签“退款 API”误用 ID 校验，查询被拒。另有重复 sheetIds 到后台才失败。见 mred.log 和原 schema | 标签校验改为有界非空文本，保留精确匹配。两端提前拒绝重复工作表。M `tests/v03.test.ts`、联调中文双标签与部分词反例。 |

## 需求、实现及证据对应表

M 共同入口为 `src/tools/{registerTools,schemas,contracts,results}.ts` 和 `src/client/apiClient.ts`，S 为 `open-contract.ts`、`open-v2.controller.ts`、`open-api-auth.guard.ts`、`open.module.ts`。读取用 /open，业务写入用 /open/v2 并核对 contractVersion=2。二进制分块由独立路由按文件会话识别。权限由服务端复核。

| 需求 | 主要实现 | 本次验收 |
|---|---|---|
| 03A 检索 | S `open-index.service.ts`、`open-search.service.ts`、`open-workspace.service.ts`、`open-content.ts`、`migrations/20261231_open_v03*.sql`，F `index.vue` | 03-01。正文、仅备注、仅标签、全半角英文、9 个同名 ID 跨实例翻页，无权用户空集，撤权前后任务列表和按文档统计从 1 变 0，空分母为 null。停读时单画布实时查询。容量见下。 |
| 03B 任务 | S `task.ts`、`task-state.ts`、`engines/server-mind-op.engine.ts`、`ai/ai-editor-contract.ts`，F `utils/nodeTask.js`、`utils/ai/`、`plugins/taskControl.js`、两个任务对话框 | 03-02。六状态、九档优先级。9 条中取消 1，完成率 1/8。上海周区间与 UTC 同条件分别只命中优先级 3 和 9。纽约夏令时日的午夜边界、隔普通节点的祖先限制、单改父级失败而同批改父子通过。 |
| 03C 历史 | S `open-history.service.ts`、`open-edit.service.ts`、`open-patch.ts`、`private-store.ts`，F `components/HistoryVersionModal.vue` | 03-03。撤销重命名保留他人备注，同字段冲突后版本未变，重复撤销拒绝。11 份快照保留 10 份，补丁可用，复制含三画布。patch.log 记录 3,000 条历史分页、1,283,400 字节外置补丁、删除后跨实例恢复原 revision 及到期拒绝。 |
| 03D 组合 | S `compose.ts`、`open-history.service.ts`、`open-request.service.ts` | 03-04。只读协作者拒绝，任务根拆分包普通根，重放同一结果，源变化拒绝，注入回执插入失败后目标为零，同键重试成功且原图不变。同 ID 跨图链接、缺失及重排范围另有 Jest 反例。 |
| 03E 文件 | S `open-files.controller.ts`、`open-files.service.ts`、`file-conversion.ts`、`src/main.ts`、`src/utils/puppeteer.util.ts`，F `export/{xmindWorkbook,parseXmind,xmindTask}.js`、`preview-mind-map/conversion.js`、`mcp/FileTransfer.vue` | 03-05。账号页上传、JWT Range 前 128 字节一致、跨令牌拒绝。中文 PDF 文本草稿、扫描件 OCR_REQUIRED、损坏 XMind UNSUPPORTED_CONTENT、取消作业。双工作表第二页图片备注可读，非可信工作簿移除历史且有告警。 |
| 03F 恢复及兼容 | M `tests/{isolatedV02,v03Lab,v03Capacity}.mjs`、`deploy/v03.md`、CI、版本及双语说明，S 迁移和 worker，F MCP 能力页 | 03-06。撤权后拒绝下载，文件到期不可读。验证回填断点、新进程接管、功能开关和旧客户端，详见下文。 |

## 性能

million.log 中以 1,000 份合成导图各 1,000 节点建索引，38,767 ms 后核实 1,000,000 行。两实例交替处理带鉴权的回环 Open API，热身后每页 20 条、并发 10。80 次“退款”首屏 p95 为 245.08 ms，响应 p95 为 7,973 字符。30 次“项目”p95 为 59.56 ms。20 次普通编辑从发起到索引 revision 一致的 p95 为 323 ms，最大 324 ms，轮询精度 25 ms。分别低于 1,000 和 10,000 ms 目标。数据为短标题，编辑在混合文档上进行。本机还有其他隔离测试进程，不据此推断线上、冷缓存或长备注负载。

## 三仓回归与恢复

环境为 Windows、Node 22.12.0、npm 10.9.0、MySQL 8.0.41、utf8mb4_0900_ai_ci、Redis 3.0.504、Chrome 159.0.8154.113、PDF.js 5.6.205。所有业务数据为合成数据。使用独立数据库目录、回环服务、两个 Nest 进程、Stdio 和 Streamable HTTP、JWT 账号页、无头 Chrome。角色包括所有者、编辑者、只读协作者、无权用户和已撤销令牌。

| 仓库 | 实际执行 | 结果与日志 |
|---|---|---|
| M | `npm run check`、`npm pack --dry-run` | 7 文件 80/80，ESM 与类型声明成功，0.3.0 打包预演 12 文件。mcheck.log、mpack.log |
| S | `node node_modules/typescript/bin/tsc --noEmit --incremental false`、`node node_modules/jest/bin/jest.js --runInBand` | 类型检查退出 0，11 套 112/112。stscReady.log、sjestReady.log |
| F | `node .\node_modules\eslint\bin\eslint.js src --ext .vue`、`node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName`、`npm run build:ssr` | ESLint 退出 0，176/176，客户端和 SSR 均成功。flint3.log、ftests3.log、fssr3.log。已还原构建自动生成的三处无关差异。 |

三份 v03 JSON 夹具 SHA-256 均为 `28941295EC0C8978E31E55B2FDB5DDD4F44DE7BEFEAE16A3B782DB1B574F8F4B`。检查 CI 夹具归档、版本、说明及功能开关。未运行远程流水线。

复验使用[隔离复跑](../../deploy/v03.md#隔离复跑)的本机路径和已安装的 PDF.js。每次运行使用全新目录。以下命令在 M 执行，专项变量每次仅启用一项，运行后清除。

- `node tests/isolatedV02.mjs --v03 "$lab/新目录" @paths` 跑主线。先后执行 V0.2 两份迁移和 V0.3 建表、触发器。清空三张派生表，按 50 份回填并从检查点续跑。停两实例 worker，模拟 running 租约过期，启动新 Nest 接管，第 2 次领取仅新增一份文档，同键返回同一 jobId。重建单画布，回退到 HISTORY_READ 时保留查询、拒绝恢复，关闭 03A–03E 后旧图可读写。
- 同命令分别设置 `LAB_MILLION=1`、`LAB_RECEIPTS=1`、`LAB_RECYCLE=1`、`LAB_PATCH=1`、`LAB_COMPOSE=1`。对应 million、receiptGreen、recycleGreen、patch、compose 日志，均退出 0。compose.log 通过 MCP 发起组合并导出 JSON，核对同名节点、双向概要、链接 ID、缺项提交 422、显式 omit 保留备注、源版本不变。
- `node tests/isolatedV02.mjs "$lab/旧版新目录" @paths "D:/projects/gmind-map-server/node_modules/v02ReviewLegacy"` 的 legacy.log 退出 0。旧 S 两次能力 GET、零写。旧 M 0.1.0 八工具实际调用，新旧客户端三资源、三提示词，浏览器协作竞争、预演零写、同键竞争、断线查回、广播失败后重连、PNG 和回滚均通过。

### 故障与复验过程

- 沙箱 realpath 权限错误导致首轮 Vite、Vitest、Jest 无法执行，改为经许可的本机离线执行。保留首次日志，未豁免断言。
- integration.log 的死锁及其他功能反例见上表。joint.log 中，在另一实例刚提交后直接从落后副本预演返回 REVISION_CONFLICT，符合公共约定。按正常流程从两实例重读，校验两端 revision 和期望值再预演。新增关联、删除最后一条、撤销删除、撤销新增各步精确核对版本。
- finalJoint.log 等待 PDF 预演时过密轮询触发 429。测试改为 400 ms 起逐步退避至 3 s，保留 60 s 等待预算、真实限流和 61 s 跨窗口等待。未改业务配额，未跳过失败作业。此轮 PDF 预演耗时异常的具体原因未定位，后续完整复跑通过。

## G3 与剩余边界

**已通过。** releaseCheck.log 退出 0。按 Asia/Shanghai 的 [2027-03-15, 2027-03-22) 检索“退款”阻塞任务。Stdio 将进度 70% 改至 81%、优先级 2 改至 9，经 HTTP 读回，预演撤销后恢复 70% 和优先级 2，并核对追加历史。另测撤销进度保留他人的优先级 8，撤销重命名保留他人备注，同字段冲突整批拒绝。撤权后无列表或统计命中，文件、作业、请求回执均被拒绝。

导出 XMind 2,375 字节、PDF 98,271 字节，下载后重新分块上传，先读取工作表、内容预览和损失清单，再提交新文档。XMind 核对工作表名、根标题、阻塞状态、进度、优先级、截止时间、历史、批注、标签与备注。告警包括专用扩展兼容性、外部历史不可验证和 PDF 仅保留可见画布。PDF 导入能读回页号和中文正文，明确舍弃版式与图形。

两份前置迁移 31、46 ms，V0.3 增量 63 ms，含首项校验共 141 ms。恢复与续填 4,282 ms，69 张画布，缺失、陈旧、脏队列、重试与重复撤销均为 0。核实本轮 13 个 MySQL 停机记录后已清理对应临时数据库，保留本机日志、样本及浏览器截图。复跑必须使用新的隔离目录。

**已修复。** 上表列出授权、两个 XMind 往返问题、概要引用、队列死锁、两类撤销误冲突和工具入参问题。中途的 409、429 及恢复步骤保留在过程记录中。

**仍失败。** 最终执行的检查没有遗留失败。未观察到 G3 一票阻断项。一次 PDF 预演耗时异常仍需在持续负载下观察。

**缺失能力与影响。** 未发现上述验收链路缺少必需入口。账户目前无持久时区偏好，旧请求省略时区只能回退 UTC，跨日结果可能与当地时间不同。新日期筛选须显式传 IANA 时区。扫描件 OCR、PDF 还原图形以及跨输出文档自动维持引用均超出本版设计，分别返回错误、生成文本草稿或要求解决引用。

**未验证。** 仅验证同机独立进程和私有测试目录。租约过期、24 小时文件及 30 天补丁到期通过修改隔离数据时刻模拟，未做宿主断电、真实长周期清理或多机共享盘故障。普通封面进程在测试宿主中关闭，disabled-in-test 日志不代表文件转换失败。没有验证第三方桌面软件、远程 CI、生产规模迁移锁、线上灰度或真实宿主网络延迟。没有连接生产或第三方服务，没有发布、提交、推送或开始下一版。
