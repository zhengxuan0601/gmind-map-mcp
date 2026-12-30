# V0.2–V0.5 跨仓接口与数据一致性约定

[路线与排期](mcpRoadmap.md) · [V0.2](mcpV02.md) · [V0.3](mcpV03.md) · [V0.4](mcpV04.md) · [V0.5](mcpV05.md)

分册省略工具前缀 `gimimind_` 和 API 前缀 `/api/v1/open`。S 为服务端，M 为 MCP，F 为前端。文档叫 mind，画布叫 map，节点使用 node。表定义用数据库列名，接口统一 lowerCamelCase。标有“新增”的路径均待实现。

## 1. 兼容和能力探测

- 保持 8 个现有工具名、原参数及返回文本可用。已知错误行为如静默丢字段、错误预演和无意改分享权限改为显式拒绝并写入升级说明。M 升级时同步 `src/config.ts` 的版本来源、package、锁文件、server.json、中文及英文 README、CHANGELOG、skill/gimimind-diagram/SKILL.md、部署说明和 F 的 MCP 页。不要把新工具数量写死在多处。
- 新增 `GET /capabilities`，经 OpenApiAuthGuard 鉴权，返回 `{contractVersion,features,limits,scopes,formatsByKind,defaultTimeZone?}`。features 采用分册 ID 对应的布尔值。按部署开关、渲染器版本和实际 scope 求交。目录仍走 `/catalog`。M 增加只读 `get_capabilities`，支持只调用工具的客户端。远程 HTTP 每个请求创建一个实例，持久状态统一由 S 管理。
- 能力探测按 API 地址和凭据隔离，最多缓存 30 秒，仅用于提示。调用时 S 必须复核权限和开关。旧 S 对探测返回 404 时，M 仅允许原接口的安全子集。新参数、流程图预演、写入带版本或新分享语义一律报 `FEATURE_UNAVAILABLE`。禁止删掉参数后回退。401、429、5xx 不推断为旧版本。老 M 可能在到达 S 前丢失字段，升级远程实例并显著提示本地用户升级，S 无法还原已丢字段。
- S 先发兼容读取和内部开关，再启用 F，最后发布 M。新增写功能同时采用独立路径和显式 `contractVersion:2`。新版 M 写业务请求必须加该字段，M 的工具参数不要求用户填此字段。旧路径无此字段继续执行原有授权及校验，记录占比，不宣称具备新版保证。旧 S 可能忽略字段，需额外防护，见下一节。

## 2. 传输、鉴权和结果

**版本隔离**　下文沿用老路径描述资源。凡 V0.2 起的新版业务写请求（含预演）实际路径都在 /open 后加 `/v2`，如 `POST /api/v1/open/v2/flowcharts/:mindId/operations`。新控制器复用领域服务，拒绝版本不符。无新版控制器即 404。只读 GET 或分册明确标为只读的 POST 直接用所列路径，已有读取的新增语义通过 capabilities 和响应字段双检。账号中心 JWT 接口不加 v2。原 /open 的创建和编辑接口继续可用，升级期不得向它们发送新版写请求。分块 PUT 与二进制下载不使用 JSON 包装，上传以 /v2 路径及上传会话识别版本，按 fileId 和分块序号幂等。

| 标记 | 令牌范围和业务条件 |
|---|---|
| R | mind:read + 当前文档 READ。查询集合先按当前可见范围筛选 |
| W | mind:write + 目标 EDIT。新建校验目标文件夹属本人、有效且祖先可用 |
| RW | 同时满足读和写，适用于含现有内容的预演、撤销和来源同步 |
| O | 本人所有。和 R 或 W 组合使用。文件夹、分享管理等不能把协作编辑等同于所有权 |
| P | share:write + O。创建同时分享须 W+P，写入前先验范围 |
| JWT | 账号中心登录用户，仅用于授权管理、订阅配置、审批等；不能把登录凭据交给 MCP |

V0.5 在上述检查上叠加令牌资源范围。MindSharePermission.READ 与 EDIT 是位，使用已有权限函数。多对象操作逐个检查，使用 `MapService.ensureMindAccess/accessibleMapIds`，不能仅凭 mapId 或索引记录访问。不可见对象统一 404，缺 scope 403。M 只透传用户当前凭据，禁止 HTTP 退回本机凭据。

**响应**　复用现有成功包装和 Client 解包路径。M 在 `src/client/apiClient.ts` 校验成功负载后再构造工具结果。对既有工具保留原字段和文本，在 `structuredContent` 增加同一数据对象。输出 schema 的顶层使用对象，成功返回必须满足 schema，报错带 isError 与可解析的文本错误，不能被成功 schema 再次拒绝。图片只放一个 image 块，结构化字段仅含尺寸、mimeType 和引用。只读工具声明 readOnlyHint，混合写工具按最强副作用标注，annotation 不参与授权。只有所有执行分支都可重复才标注幂等。

```json
{
  "ok": true,
  "mindId": "mind01",
  "mapId": "map02",
  "revision": "rev_after",
  "changeId": "chg_001",
  "requestId": "req_001",
  "changed": true,
  "warnings": []
}
```

S 异常经过 `src/core/filter/http-exception/http-exception.filter.ts` 的 Open API 分支。同步扩充允许返回字段、M 的 extractErrorFields 与 `src/client/errors.ts`，保留 operationIndex、fieldPath、currentRevision、retryAfter 和 requestId，禁止直接透出业务对象。

| 状态与错误 | M / 宿主动作 |
|---|---|
| 400 INVALID_ARGUMENT / UNSUPPORTED_FIELD | 标注字段路径；数组下标从 0 开始。修正意图后使用新 requestId |
| 401 INVALID_TOKEN / 403 INSUFFICIENT_SCOPE | 远程触发重新授权，本地提示 login，禁止自动扩大范围 |
| 404 RESOURCE_NOT_FOUND / 410 PLAN_EXPIRED | 重新定位或预演，不替换为第一画布 |
| 409 REVISION_CONFLICT / PREVIEW_MISMATCH | 读最新版本，再规划并确认。不得只替换版本号重试 |
| 409 REQUEST_ID_REUSED / 409 IN_PROGRESS | 前者停止，后者按 retryAfter 查结果 |
| 413 RESULT_TOO_LARGE / 422 UNSUPPORTED_CONTENT | 缩小读取范围、拆分或查看转换损失 |
| 429 RATE_LIMITED / 503 WORKER_BUSY | 尊重 retryAfter，限制重试总次数。业务配额与作业并发分开 |
| 断线、超时、未知 5xx | 写入返回 OUTCOME_UNKNOWN 和原 requestId，先查结果，再用相同请求重放。无请求键的旧写操作不自动重试 |

## 3. 请求、版本与发布顺序

1. M 在校验前拒绝未知控制字段。宿主可显式提供 `requestId`（1–64 位 ASCII 字母数字及下划线、连字符），缺省由 M 为该次写入生成 UUID，所有返回和错误都携带它。跨 MCP 调用若未重用原 ID，无法保证去重。预演不占用提交键。
2. S 规范化输入时保留字段缺省与 null 的区别、数组顺序和相对有效期，不将 Date.now() 或随机 ID 纳入请求摘要。对版本、动作、目标和参数计算服务端带密钥摘要。相同用户与 token 下同一键跨操作复用返回 409。`get_request_result` → `GET /requests/:requestId`，仅原凭据且目标权限仍有效可查。回放只使用持久化的非敏感结果引用，不返回已撤销分享凭据。
3. 业务同步写在同一数据库事务中插入唯一请求记录、执行业务写、存结果摘要、完成变更记录。并发键冲突时回滚当前事务，重新读胜者，超时返回 IN_PROGRESS；未提交行可能查不到，404 不能证明未写。失败回滚后相同键可重试。异步任务先同事务持久化任务 ID 和受理结果，后台用任务 ID 去重。保留 7 天，过期后不自动重放。
4. 涉及 Yjs 时先进入 `enqueueRecordMutation`，再经 `persistYjsMap` 和现有 mind 事务锁，使用其 beforeWrite(transaction,version) 做序列、请求唯一性和附加表检查。提交前不更新内存，不跨队列持有外层数据库事务。请求命中优先于旧版本拒绝，事务竞争或版本冲突后再查一次请求表。无变化操作只记录结果，不递增协作序列。提交后才应用内存、广播、生成封面；广播失败记录待重同步状态，不重新执行业务操作。
5. 内容的 `revision` 使用规范化画布内容摘要，绑定 mindId、mapId、持久化的画布世代。忽略 name、eventTransform、collaborationVersion 等独立元数据，保留顺序、关系、样式和坐标。新建、全量替换、历史恢复时更新世代；压缩快照、异步落库不改变世代。读取须在同一队列任务内物化内容并计算版本。提交在队列内比较 expectedRevision，并在事务中复核世代、数据库版本和 snapshot/log 最新 sequence。跨实例读发现本地副本落后时重载后再返回或 409，不能以进程内队列代替数据库检查。重置与普通协作写必须遵守相同世代约束，排除恢复后 sequence 从零开始的冲突。
6. 预演固定操作、版本与执行参数，缓存短期计划。正式执行重验权限，按计划中的 ID 映射和布局应用，比较差异摘要。过期或不一致重新预演。业务数据从 S 获取，M 不持有数据库连接。一次写入原则上限一张既有画布，多画布合并采用新建副本，避免跨多个 Yjs 房间提交。

## 4. 表、迁移及可观测性

- S 沿用 `migrations/日期_说明.sql`、`src/entities`、SequelizeModule.forFeature 和 `src/module/open/open.module.ts`。按项目实体命名约定注册新模型，检查 `src/entities/index.ts`。新增表统一 id、create_time，允许更新的表另有 update_time。与现有 user_id/mind_id/token_id 一致使用 VARCHAR(16)，map_id VARCHAR(64)，节点 ID 上限 128，新增请求、事件和变更 ID 用 VARCHAR(64) 区分大小写，时间存 UTC。JSON 不作无界日志。
- 每版提交前向迁移、校验 SQL、回填命令、暂停开关及回退操作说明。先建空表或允许空的列，再部署双读与回填，按主键断点续跑、核对数量及抽样摘要后切读。回滚先停写、停消费者并保留表，禁止回退到会绕过新权限约束的版本。清理脚本按过期时间小批执行，实体永久删除时联动清理派生数据。
- S 每种动作记录 requestId、匿名主体标识、耗时、结果码、响应字节、冲突、重放和队列年龄。M 传递关联 ID 和工具名，扩充日志路径脱敏。不得记录原始画布、任务正文、令牌、分享链接、文件内容、签名或回调密钥。运维告警用分桶指标，避免按实际 ID 建时间序列。
- 目标值按固定样本、同硬件与并发报告。每次灰度比较上个稳定版本的 p95 和错误率。出现权限泄露、错误预演写入或重复生效立即停止相关写入。新增 5xx 比例连续 10 分钟超过 1% 且至少 100 次调用时暂停扩量并排查。门槛为建议，W01 用基线修订。

## 5. 每版完成条件

M 在 tests 下补 Vitest，S 在 test/open 下补 Jest，F 在 tests 下补 Node 用例。M 维护 `tests/fixtures` 版本化 JSON，请求、响应和错误各含正反例；CI 将固定版本夹具作为制品供 S/F 校验，禁止运行时依赖相邻仓库。升级 SDK 前后比较 tools/list 和真实调用。开发环境按仓库版本要求选 Node，复用已有锁文件。以下命令各自在对应仓库执行。

```powershell
# M
npm run check
npm pack --dry-run
# S
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/jest/bin/jest.js --runInBand
# F
node .\node_modules\eslint\bin\eslint.js src --ext .vue
node --test --test-concurrency=1 (Get-ChildItem tests/*.test.mjs).FullName
npm run build:ssr
```

每版在隔离 MySQL、Redis、两实例 S、远程 HTTP 与 Stdio、浏览器编辑器上复测同一份混合文档。固定测试角色为所有者、可编辑协作者、只读协作者、无权限用户、已撤销令牌。覆盖中途撤权和老客户端。记录版本、迁移耗时、测试报告、已有失败基线与新增失败；F 模板修改遵守根目录 AGENTS.md。M 发布前对现有 8 工具、3 资源和 3 提示词做兼容回归。勾选发布清单前必须证明禁用新功能后原文档仍可读写。
