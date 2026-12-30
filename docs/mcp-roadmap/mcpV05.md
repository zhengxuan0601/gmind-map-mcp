# V0.5　细粒度授权、审计、事件与自动化

[排期 W25–32](mcpRoadmap.md) · [公共约定](mcpContracts.md) · [依赖 V0.4](mcpV04.md)

**直接复制**　[开发提示词](#开发提示词) · [独立审查提示词](#独立审查提示词) · [可选并行开发](mcpRoadmap.md#并行开发提示词) · [跨会话续做](mcpRoadmap.md#续做提示词)

**交付场景**　用户只授权某个项目文件夹。项目中的任务变化可触发工作流。外部代码适配器提交增量后，系统生成预演并等待审批。移出授权目录、撤销令牌或关闭工作流后，后续任务停止。用户可以追溯一次变更由谁、通过什么入口执行。

## 05A　授权范围

当前 `user_api_token` 有 scopes，没有文档范围。`OpenApiAuthGuard` 做令牌、配额、scope 检查，文档访问由各业务服务校验。M 的 `src/server/http.ts` 有 DEFAULT_SCOPES，S 的 `open-token.service.ts`、`mcp-auth.service.ts` 和 `mcp-oauth.service.ts` 使用 OPEN_API_SCOPES，F 的 `src/apis/open.api.ts` 有同名类型。三端同时变更。

**决策**　资源范围与操作范围分开。保留 mind:read、mind:write、share:write，新增显式申请的 events:read、automation:run 和 audit:read。区分支持列表和历史默认列表，禁止通过展开全部 OPEN_API_SCOPES 给旧客户端增加权限。OAuth 发现文档更新支持列表，CLI、OAuth、手工 PAT 的授权页只能缩小申请。老令牌不自动获得新增 scope。

```json
{
  "scopes":["mind:read","mind:write","events:read"],
  "resourcePolicy":{
    "mode":"selected",
    "folderIds":["f_project"],
    "mindIds":["m_reference"],
    "includeDescendants":true
  }
}
```

- 扩展 user_api_token，新增 policy_mode、policy_version。历史记录回填 account，未知模式拒绝。新增 open_resource_grant，唯一 (token_id,resource_type,resource_id)，include_descendants、created_by。selected 空集合为无权限。单令牌上限建议 50 个授权根。文件夹按本人所有的实时层级解析，文档显式授权不会绕过实际 ACL。范围取授权根并集，与用户当前权限及操作 scope 求交。
- 新增 OpenAccessPolicy 供列表 SQL、搜索、统计、导出、任务、历史、旧 Open API、文件下载、计划、请求查询、关联反查、S 后台 worker 共用。M 与前端的可见性提示不参与决策。v1 和 v2 仅对通过范围检查的资源返回数据。旧入口无法证明权限时拒绝 selected。目录结果不泄露授权根之上的名称。
- 新建须在许可文件夹中，只有显式文档授权不能新建兄弟文档。移动需同时拥有源、目标及所有后代权限，受限令牌不得移动授权根。复制、合并、批量操作全部目标检查通过后方可提交。不同来源的只读授权不能拼成写权限。
- 目录移动、恢复、撤权后按最新关系判断。写入在事务内复查令牌、范围和目标，按固定顺序锁授权版本与目录变更记录，再按公共约定锁画布。M 的认证缓存只能改善入口性能。撤权时令牌 policy_version 递增，旧计划失效，任务和投递在执行前与发布结果前重新验证。已经发出的有效请求不能追回，UI 明示这一点。
- F 更新 `src/pages/account/tokens/index.vue`、`src/pages/mcp/Authorize.vue`、`src/utils/mcpAuth.ts` 与 API 类型，提供“全部可访问文档 / 选定资源”选择、范围预览和移出提示。资源选择绑定登录用户、授权事务、申请上限和有效期，S 在交换授权码或 CLI 领取时使用批准时的策略；不得接受换码请求新增资源。

## 05B　事件订阅与审计

当前 `collaboration.publisher.ts` 发送实时更新与权限通知。为保证离线消费者能补读，新增与写入同事务的事件表。投递不依赖请求结束后的内存状态。

| 表 | 关键字段和索引 |
|---|---|
| open_audit | audit_id、actor_id、token_id、source、action、target_ref、request_id、change_id、result、reason_code、policy_version、created_at。按用户时间、目标和 request_id 查询，默认 180 天 |
| open_event | event_id 唯一、mind_id、map_id、revision、kind、actor_type、change_id、origin_run_id、payload_version、summary、occurred_at、published_seq、published_at。按 published_seq、文档和时间索引，默认 30 天 |
| open_event_checkpoint | 单调发布水位与消费者位置，按流名和消费者唯一。消费者只在处理成功后推进 |

业务事件覆盖 diagram.created/renamed/moved/trashed/restored、map.changed/reset、task.changed、share.changed、source.synced 和 workflow.finished。MCP 变更、普通网页接口及 WebSocket applyUpdate 都要接入。Yjs 的高频输入同事务只记 map.changed 和 dirty 标识，后台按画布合并 2 秒内更新，与 03A 上次投影比对后生成任务状态净变化事件。若中间变化已合并，标明 coalesced=true，不能拿它当逐键历史。MCP 显式任务更新和投影事件按画布版本、对象、事件种类去重。恢复和删除发重置事件，不批量伪造节点删除。

1. S 成功写入时同事务追加审计和事件。失败或被拒另写脱敏审计，不能生成成功事件。审计对象只保存必要 ID 和统计，不记录模型提示、原始输入、token、分享凭据、文件内容。审计记录与可撤销补丁保留期独立。
2. 独立发布器按批锁定已提交且未编号事件，在短事务内锁水位行、分配 published_seq 并提交。不能直接把插入时自增 ID 当已提交顺序。宕机后重新领取未编号记录，低吞吐先用单逻辑发布器，多实例竞争同一租约。
3. M 新增 `list_changes` → GET /events（events:read + R），支持 cursor、kinds、mindId、limit≤100，返回 events、nextCursor、hasMore。游标绑定过滤器、主体和策略版本，按扫描水位推进，不能通过总量暴露无权事件。超过保留期返回 410 RESYNC_REQUIRED，调用方重新拉快照再补增量。授权收窄使游标失效。
4. `list_audit` → GET /audit（audit:read + R+O）仅返回范围内审计摘要；JWT 账号页可查看本人操作及本人文档操作。关联 requestId、changeId、eventId、runId，按来源和结果筛选。MCP 来源记录可证明调用令牌和宿主自述名称，不能将其解释为已经核实的自然人或模型身份。

## 05C　Webhook 投递

账号中心新增 JWT 管理入口 `/api/v1/open/integrations/subscriptions`，GET 列表、POST 创建、PUT 更新、DELETE 停止。另有 POST /:id/verify、/rotate、/replay。登录用户选择有效且具备 events:read 的令牌作为权限上限，限制目标目录和事件。M 可经 GET /subscriptions 读取当前凭据的脱敏状态，禁止把签名密钥或任意回调地址写入聊天。没有公网接收端的宿主使用 list_changes。

| 表 | 主要字段 |
|---|---|
| open_subscription | owner_id、token_id、filter、endpoint_ref、secret_ref、state、verified_at、start_seq、last_seq、policy_version |
| open_delivery | subscription_id、event_id、attempt、state、lease_until、next_retry_at、http_status、error_code。唯一 (subscription_id,event_id)，索引 (state,next_retry_at) |

- 首期只允许部署方批准的 HTTPS 域名和端口，禁用重定向，投递前再次检查解析结果，连接到已验证目标并校验证书，出站代理限制私网、回环、链路本地及元数据地址。无法保证出站隔离时关闭投递。账号页完成一次随机挑战后才能启用，修改地址重新验证。防护设计参考 [OWASP 出站请求防护建议](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)。
- 每个订阅独立随机密钥，经受管密钥存储引用，创建仅显示一次。使用系统标准库 HMAC-SHA256 对 UTF-8 的 `timestamp + "." + deliveryId + "."` 和原始请求体字节计算签名，请求头 GimiMind-Timestamp、GimiMind-Delivery、GimiMind-Signature、GimiMind-Key-Id。接收端校验 5 分钟时间窗、恒定时间比较并按 eventId 幂等。轮换保留 24 小时双密钥校验期。签名思路参考 [GitHub Webhook 验证说明](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries)，上述字段是本项目拟议约定。
- 首期只推送最小事件，见下例。接收端按当前权限主动读取内容。投递至少一次，接收端应先持久化再回 2xx。每次尝试换时间戳和签名，eventId 保持稳定。总超时 5 秒。网络异常、408、429、5xx 按 1 分钟、5 分钟、30 分钟、2 小时、12 小时加抖动重试；其他 4xx 暂停并要求处理。耗尽后标记 dead，手动重放重新验权并计入审计。
- 事件匹配、创建投递和推进订阅水位同事务完成。撤权或目标移出范围时不再发出新请求，未发送项标记 suppressed。每用户限制并发与积压，单一故障端点不能阻塞整个发布器。

```json
{
  "schemaVersion":1,
  "eventId":"evt_31",
  "kind":"task.changed",
  "mindId":"m1",
  "mapId":"p1",
  "revision":"r31",
  "occurredAt":"2027-07-08T09:00:00Z",
  "summary":{"changedCount":2}
}
```

## 05D　跨图知识关联

当前 `topiclink` 只允许当前画布内的有效目标。保留原字段，跨文档边存放在独立关系表，避免通过导出或原图公开分享暴露另一张图的内容。

- open_knowledge_link 保存 link_id、source_mind/map/node、target_mind/map/node、kind、creator_id、state、version。源和目标三元组分别建索引，端点与类别组合唯一。kind 首期 reference、dependsOn、derivedFrom。禁止自连，允许知识引用形成环。
- `manage_link` → POST /links，源 RW、目标 R，create/remove，带两端 revision 和 requestId；按文档顺序锁定后核对端点。`get_related_nodes` → GET /links，方向 in/out/both、hops 默认 1 最大 2、limit≤100。按层去重并在每个端点独立检查权限，禁止基于隐藏节点继续遍历。
- 目标不可见时无名称、路径、统计或摘录。源编辑者可移除自身已有链接，不能由此探测目标是否仍存在。节点删除、文档回收触发挂起，永久删除清理，恢复需重新验证目标世代。F 在节点详情懒加载引用与反向链接，公开分享页面默认禁用。跨文档复制默认不带入旧链接。

## 05E　持续同步与工作流

S 新增 open_workflow（owner_id、token_id、trigger、filter、actions、approval_mode、enabled、version）和 open_run（workflow_id、trigger_event_id、workflow_version、input_ref、state、attempt、lease_owner、lease_until、plan_id、change_id、root_event_id、depth、error_code），唯一 (workflow_id,trigger_event_id)。多步骤另存 open_run_step，唯一 (run_id,step_no)。来源同步复用 open_source_binding 和 open_source_item。

1. JWT 页定义触发器、来源和白名单动作。首期支持事件触发、外部适配器推送、定时任务查询。采用现有 Nest schedule 驱动数据库租约，按时区和计划时间生成唯一触发 ID。适配器在外部读取 Git 或文档变更，用 automation:run + RW 调 `submit_source_delta` → POST /sources/:id/deltas。S 不拉取任意 URL，不执行用户脚本。按 bindingId、sourceRevision 去重，缺失前序版本进入 waitingForBaseline。
2. 触发 → 验权限额 → 运行查询/统计或诊断 → 生成计划 → 等待审批 → 再验权和版本 → 提交 → 记录结果。只读报表可自动执行；写入默认要 JWT 审批。明确开启自动模式时仅放行绑定范围内追加新节点或更新受管字段。删除、分享、跨文档复制、覆盖人工字段和全局排版必须重新审批。
3. 每个实际动作复用原权限和幂等契约，以 runId 和 stepNo 构造稳定 requestId。审批签收绑定 actor、planId、输入摘要和基准版本。10 分钟计划过期则由保存的受限输入重新计算并再次展示，不能把旧审批迁移到新计划。等待审批的输入最多保留 24 小时。F 提供预览、拒绝、暂停、重跑入口。
4. 事件携带 originRunId、rootEventId 和 depth，默认忽略本工作流产生的事件；同一根事件限制触发链 3 层，单工作流单画布串行。复用 03E 租约和故障恢复模式。跨系统没有全局事务，已提交步骤不重做，后续失败标记 partial 并列出可补偿动作。重新授权必须显式选择是否补跑。
5. `get_run` → GET /runs/:id，需原凭据、automation:run 和目标权限。JWT 管理页显示每步摘要、来源位置、待审批状态和审计链接。长期同步由外部适配器或 S worker 驱动，Stdio 退出和远程会话断开不影响已授权的服务端作业。

## 05F　部署、故障与验收

上线顺序为策略列回填和全路径授权 → 发放测试受限令牌 → 审计与事件影子写 → 对账 → 拉取 → 受控回调 → 手工审批 → 试点自动执行。回滚反向关闭新动作、订阅和领取任务；保留授权校验和审计。若必须降级到不识别 policy_mode 的 S，先吊销所有受限令牌、暂停关联工作流及任务，再切流，不能将 selected 降为 account。

| ID | 验收标准 |
|---|---|
| 05-01 | 手工 PAT、CLI、OAuth 分别覆盖 account/selected、旧令牌、目录移动、显式授权、旧接口。列表、统计、下载、历史和直接 ID 均无越界 |
| 05-02 | 创建后立刻撤权、提交前撤权、重放前撤权。已排队任务不写入、不再新投递，审计可追踪 |
| 05-03 | 业务事务回滚、乱序提交、发布器崩溃、移动端离线补读。无虚假成功事件，已提交事件可补读，游标失效有恢复路径 |
| 05-04 | 回调验证、签名不符、地址更换、密钥轮换、超时和死信重放。接收端按 eventId 只生效一次 |
| 05-05 | 引用成环、目标无权、节点删除与恢复、公开分享。反查可控，隐藏目标不泄露 |
| 05-06 | 两个 worker 抢任务，重复来源、版本缺口、审批过期、工作流自触发、部分完成。无重复业务写入，日志能定位失败步骤 |
| 05-07 | 模拟 1 万条积压，观察最老未投递年龄、恢复速度和对 API 延时影响。稳定期目标提交到可拉取 p95 ≤5 秒，首次投递 p95 ≤30 秒，异常端点独立降速 |

## 开发提示词

复制下方整段到开发会话。需要多 Agent 时，在同一条消息末尾追加[并行开发提示词](mcpRoadmap.md#并行开发提示词)。

```text
请直接实施 GimiMind MCP V0.5，完成本版 05A 至 05F 的开发、测试与联调。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
先阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV05.md 的设计及验收正文。文档里的其他提示词仅供复制，不自动执行。

检查三仓工作区、已有改动和 mcpProgress.md。若进度文件不存在，在上述目录创建并按模块编号登记。先核对 V0.2–V0.4 的旧入口、读写授权、索引、作业、预演和来源绑定，列全需要补充范围校验的调用路径。先解决阻塞本版的必要依赖，其他可独立工作继续推进。

05A 实现文档和文件夹范围授权，兼容 PAT、CLI、OAuth 及历史令牌。
05B 打通脱敏审计、事务事件、游标拉取和离线补读。
05C 实现 Webhook 订阅、目标验证、签名、重试、死信和重放。仅使用隔离测试接收端。
05D 实现跨图引用与反向查询，逐端点复核权限。
05E 实现持续同步、工作流审批、租约、去重、暂停和恢复。
05F 验证撤权、降级、积压恢复和全链路审计，回滚不得扩大授权。

逐项核对实际代码，优先复用已有服务、组件和工具。涉及接口时同步完成 S、M、F 所需改动，涉及数据库时提供增量迁移、数据校验和回退步骤。保留旧客户端兼容性。若实现与设计冲突，说明取舍并同步文档，不能自行降低验收标准。不要用占位代码、TODO 或模拟业务实现替代正式功能。

每完成一项就自查、补测试、运行相关校验，修复本次变更引入的问题。按 mcpContracts.md 第 5 节执行三仓回归，并在隔离环境验证 05-01 至 05-07 和 G5。逐项在 mcpProgress.md 记录状态、变更文件、测试命令、实际结果、证据、遗留风险和下一步。无法验证的项目标明原因，不能记为通过。

保护用户已有改动，避免无关修改。不要操作生产环境、发布、提交或推送 Git。持续完成所有可执行工作，最后汇报本版交付范围、验收结果和阻塞项。完成后给出联合回归所需的环境和数据清单。
```

## 独立审查提示词

建议在新会话中复制下方整段，审查范围包括已经提交的相关实现。

```text
请独立审查并修复 GimiMind MCP V0.5 的实现。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV05.md 的设计及验收正文。参考 mcpProgress.md（如有）定位实现，独立核对三仓代码和变更记录，不以已有进度、测试结论或当前未提交的 diff 作为唯一依据。

建立 05A 至 05F 的需求、实现文件和验证证据对应表。重点核对工具参数、Open API、存储迁移、授权、Yjs 一致性、异常恢复、性能和旧版兼容。逐条复验 05-01 至 05-07 和 G5，增加能发现现有测试盲点的反例。

逐一核对旧接口、统计、历史、文件、反向引用和后台任务的范围过滤。覆盖文档移出授权目录、执行前撤权、事务回滚、游标失效、投递超时、死信重放、审批过期和多 worker 重复领取。仅使用隔离回调接收端，核实每个业务动作只生效一次且审计不泄露正文或凭据。

对确认的问题先保留可复现证据，再做最小修复并增加回归用例，按公共约定重跑受影响的测试和三仓联调。不要放宽断言或更改验收标准来消除失败。对缺失功能和无法验证项单独列出影响与原因。

将报告写入 MCP 仓库 docs/mcp-roadmap/mcpV05Review.md，按严重程度列出发现、文件位置、复现步骤、修复和复测证据，区分已通过、已修复、仍失败和未验证。更新同目录 mcpProgress.md，给出 G5 是否满足及阻塞项。只在隔离环境测试，保留用户改动，不操作生产、不发布、不提交或推送 Git。
```
