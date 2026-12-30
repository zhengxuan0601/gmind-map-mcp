# V0.2　编辑可靠性与工作空间

[排期 W01–08](mcpRoadmap.md) · [接口、权限与事务约定](mcpContracts.md) · [下一版](mcpV03.md)

**直接复制**　[开发提示词](#开发提示词) · [独立审查提示词](#独立审查提示词) · [可选并行开发](mcpRoadmap.md#并行开发提示词) · [跨会话续做](mcpRoadmap.md#续做提示词)

**交付场景**　用户从共享文档中找到第二张退款流程图，预演新增申诉分支。若同事先修改了图，AI 能重新读取并解释差异。提交超时后能找回结果。所有者可以查询并撤销公开链接。

## 02A　停止静默误写，统一工具契约

M 当前在 `src/tools/schemas.ts` 暴露 shape，`registerTools.ts` 只转发已解析字段。SDK 的输入解析先于工具回调，回调无法恢复被过滤的 dryRun、坐标或 taskProgress。S 的 `open-mind.controller.ts` 虽拒绝流程图 dryRun，字段被上游丢弃时该保护不会生效。

1. M 先交付可独立发布的兼容补丁。将写工具 schema 及每层对象改为严格 Zod 对象，包含 discriminatedUnion 的每个分支、swimlane、groups、properties、customStyle。已安装 SDK 版本与 package 声明的最低版本分别做 tools/list 和 callTool 验证，若最低版本无法传入严格对象，提升依赖下限并更新锁文件。禁止仅在 callback 中二次解析。对未支持的 dryRun 显式拒绝，能力探测通过后才支持。
2. S 新增严格 DTO 校验，未知字段、空 update、空格标题、重复 ID、悬空引用均返回路径。保留 orientation/direction 兼容别名，相互矛盾时报错。有效字段值与原值完全一致时成功返回 changed=false。新增 v2 编辑策略，老路由也补上保护任务状态的修复。
3. 在 `server-mind-op.engine.ts` 中对未完成任务重复写 taskValue=false 保留 taskProgress、taskStatus，已完成改为未完成设 pending/0，true 设 completed/100。关闭 isTask 会清除任务属性，预演列出受影响字段。V0.3 前拒绝不支持的进度字段。F 的 `utils/ai/aiNodeProperties.ts`、`utils/nodeTask.js` 同步行为，防止浏览器 AI 修改再次覆盖进度。
4. M 新增 `src/tools/results.ts` 和 `src/tools/contracts.ts`，统一输出及错误，保留原 PNG 图片块。`src/resources/registerResources.ts` 返回服务器与本地支持集合的交集，避免目录推荐 Zod 不接受的形状。F 在 `src/pages/mcp/index.vue` 展示版本能力、限制与正确示例。补使用说明中“仅导图可预演”的升级提示，直到新 S 启用。

## 02B　预演、正式提交和去重

| 工具 | API，写请求加 /v2 | 权限 | 新增参数或结果 |
|---|---|---|---|
| edit_mindmap / edit_flowchart | POST /minds/:mindId/operations 或 /flowcharts/:mindId/operations | RW | mapId、operations、dryRun、expectedRevision、planId、requestId，流程图另有 autoRelayout |
| create_mindmap / create_flowchart | POST /minds 或 /flowcharts | W，可选 P | requestId，返回实际 mindId、mapId、editUrl、nodeCount、revision 和分享状态 |
| get_request_result | GET /requests/:requestId | 原调用权限 | state、action、changeId、目标 ID、结果摘要和过期时间 |
| get_capabilities | GET /capabilities | 有效令牌 | 可用能力、配额、格式、scope |

新版编辑必须提供 mapId 和 expectedRevision。M 接受现有调用形态，若只有一张画布可补齐 mapId；多画布写缺 ID 返回 MAP_REQUIRED。缺 expectedRevision 时只允许先发起预演并返回 confirmationRequired，不能在后台偷读最新版本直接写。含删除、清任务、全局重排、覆盖既有关系时强制预演并提交相同 planId。其余操作允许拿已读版本直接提交。宿主负责展示及获取用户确认，planId 仅证明操作未变，不证明有人确认。

```json
{
  "mindId": "m1",
  "mapId": "flow02",
  "expectedRevision": "r17",
  "dryRun": true,
  "autoRelayout": false,
  "operations": [
    {"type":"addNode","id":"appeal","text":"发起申诉","laneId":"support"},
    {"type":"addEdge","from":"reject","to":"appeal","label":"申请复核"}
  ]
}
```

```json
{
  "dryRun": true,
  "changed": true,
  "planId": "p101",
  "revision": "r17",
  "nodeCount": 15,
  "changes": {"addedNodes":1,"addedEdges":1,"removedNodes":0,"removedEdges":0,"movedNodes":0},
  "warnings": [],
  "expiresInSeconds": 600
}
```

提交时保留同一组操作、布局参数、版本和画布，改为 `dryRun:false`，加 `planId:"p101"` 及新的 requestId。成功返回实际 idMapping、revision、changeId、editUrl、appliedCount、changed 和受影响计数。差异项最多 50 条，另给总数和 truncated。预演不能增加业务内容版本、历史、更新日志、封面或广播；短期缓存和审计指标除外。

### 数据与事务落点

| 设施 | 主要字段和约束 | 用途 |
|---|---|---|
| open_request | user_id、token_id、request_id、action、input_digest、target_ref、result_ref、expires_at；唯一 (user_id,token_id,request_id)，过期索引 | 请求去重 7 天，不存原始分享密码 |
| open_map_generation | mind_id、map_id、generation；唯一 (mind_id,map_id) | 已有画布无行视为初始世代，首次写时建行，替换与恢复时更换，删除后保留墓碑 |
| open_change | change_id 唯一，mind_id、map_id、actor_id、token_id、before_rev、after_rev、summary、create_time；索引 (mind_id,map_id,create_time) | V0.2 记录变更摘要，V0.3 起另存可逆数据。摘要默认 90 天 |
| Redis open:plan:{planId} | actor、token、mind、map、baseRevision、规范化操作摘要、影响摘要、预分配 ID、必要参数 | 10 分钟，限制单主体并发计划数，过期重新预演；丢失时不退回直接写 |

S 在 `src/module/open` 新增预演协调服务，两引擎共用 prepare/apply。当前导图 apply 在 dryRun 下返回 source，应将“计算目标副本”和“是否持久化”拆开。流程图也只修改副本。抽出 ID 生成器和时钟，由计划提供固定值。差异按节点 ID、父级、顺序、字段、边、泳道和分区比较，列出级联删除及媒体/公式阻止原因。保持原限制和 AI 编辑白名单。

```mermaid
sequenceDiagram
  participant H as 宿主与M
  participant S as Open API
  participant Y as 协作队列
  participant D as MySQL
  H->>S: 预演操作和基准版本
  S->>Y: 取快照并检查版本
  Y-->>S: 副本及差异
  S-->>H: planId 和风险清单
  H->>S: 已确认的计划及 requestId
  S->>S: 校验授权，查已完成请求
  S->>Y: 队列内重验版本和计划
  Y->>D: 同事务写画布、序列、请求和变更
  D-->>Y: 提交完成
  Y-->>S: 更新内存，再广播
  S-->>H: changeId 和新版本
```

S 在 `yjs-collaboration.service.ts` 扩展 mutateMapJson，保留现有 sequence 与 persistedVersion 校验，接入 [共同事务顺序](mcpContracts.md)。对 applyUpdate、dispatchMindMap、replaceMapJson、resetMindDocuments 与 map.service 的删除、新建同步处理世代，锁顺序统一 mind → generation → snapshot → log。原 getMapJson 增加携带 revision 的读取方法。新建复用 `MindService.createMindRecord`，允许传 transaction，使用 Mind.contentFields 保持 listJsonLength；封面放在提交之后。createPublicShare=true 需在同一事务创建分享，任一失败整体回滚，返回链接时按当前授权读取。不要嵌套调用会自己开启事务的旧公开方法。

## 02C　定位、文件夹与局部读取

| 工具 / API | 权限 | 契约与边界 |
|---|---|---|
| list_folders · GET /folders | R+O | parentId、cursor、limit，省略为根，返回 id、name、parentId、hasChildren 和 path；最多 100 条 |
| manage_folder · POST /folders/operations | W+O | create、rename、move；name 1–24，移动到根显式 parentId=null，返回实际 id、path。禁止移动到自身或后代 |
| list_diagrams · GET /minds | R | scope=owned/shared/all，默认 owned。原 kind 默认首画布，matchAnyMap=true 按画布匹配并去重，返回 matchedMaps、实际权限。共享文件不披露所有者目录 |
| list_maps · GET /minds/:mindId/maps | R | 依文档顺序返回 mapId、name、kind、index、isDefault。name 来自持久化元数据 |
| get_diagram · GET /minds/:mindId/outline | R | 增加 rootId、fields、cursor、limit、maxDepth，流程图支持 nodeIds、hops=0–3、direction=in/out/both |
| manage_diagram · POST /minds/:mindId/manage | W+O | rename、move、copy，检查目标目录。复制读当前画布副本，清除公开链接和协作元数据，返回新文档和画布映射 |

S 在 OpenModule 引入 FolderModule 和 ShareMind 实体。文件夹 create 现不返回 id，拆出事务版并锁父链；管理类请求也使用 requestId，重命名与移动带 expectedMetadataRevision，列表按 name、parentId、记录更新时间生成 metadataRevision。目录变动串行化到同一用户，祖先链带 visited 和最大深度检查。V0.2 不开放永久删除。列表查询合并本人和定向共享关系，count 与 page 使用相同条件，避免重复记录。

子树按先序返回，深度从选中根记 1。使用新参数时返回扁平 nodes，含 id、parentId、index、childCount 和所选字段；老调用保留 root。返回 totalNodeCount、returnedNodeCount、hasMore、nextCursor、revision，明确 total 为整张画布。默认 50 项，最多 200 项，正文预算 128 KiB。游标绑定用户、mapId、revision、筛选摘要和偏移，5 分钟失效。跨页更新报 CURSOR_STALE。流程图按广度优先去重并给 boundaryEdges，不能据此推断外部节点被删。大纲增加 hasImage、hasFormula、rangeProtected、editableActions，长备注按需取。

容量策略先分离编辑预算与创建上限。创建仍按 300 节点/12 层和流程图 120 节点/240 边。对存量超限图启用单独开关，首期只放行无增长改名、任务属性更新与满足保护规则的缩减；每个超限维度不得恶化。建议保护线 2,000 节点、32 层、5 MiB、100 条操作，超出只给分支读取与拆分建议。先做迭代遍历、复用节点和父级索引，避免每步重新建树，压测再开放。

## 02D　公开分享生命周期

- `get_share` → GET /minds/:mindId/share，P。默认返回 exists、status、permission、hasPassword、expiresAt、shareRevision，不含 token。显式 includeUrl=true 才给有效链接。
- `share_diagram` → POST /minds/:mindId/share，P。action 默认 ensure，首次才默认只读。已有记录只返回当前状态，参数与旧配置不同则要求改用 update。update/rotate/revoke 必传 expectedShareRevision 和 requestId。password 缺省保留、null 清除，expiresAt 同理；expiresInDays 与 expiresAt 互斥。密码统一 4–64 字符且 UTF-8 不超过 72 字节。
- S 复用 `mind.service.ts` 的所有者校验和公开链接序列化，在 mind_public_share 增加 share_revision（每次新建或更新生成全新随机值），先锁 mind 行，再核对链接版本，普通网页写入也更新 revision。旧链接已过期返回 expired，不能报告可用。替换令牌或撤销后通知已连接会话。F 明确“整份文档、影响已有持有者”，显示变更前后权限。P 操作没有权限读取私有正文。

新增管理操作在 M 侧按 action 使用互斥参数校验。S 在旧分享路由同步补上“已有记录且参数会改变原配置时返回 SHARE_CONFIRMATION_REQUIRED”的保护，避免旧版 M 自动补 permission=1 时意外降权。旧版读取已失效链接需引导升级。原网页端通过同一领域服务实际变更时也刷新 share_revision。

## 02E　交付、故障与验收

PR 顺序为 M 严格校验补丁 → S 表与兼容读 → S 两类编辑事务 → S 工作空间与分享 → M 工具及 F 页面 → 双传输灰度。按 02B/02C/02D 独立开关；回退时保留严格拒绝和请求查询，过期计划重做。F 更新 `src/apis/open.api.ts`、`src/pages/mcp/index.vue`、`src/pages/mind-map/index.vue` 的定位与冲突入口，网页登录走原 JWT 控制器，预演内容由宿主展示。

| 用例 | 操作 | 通过条件 |
|---|---|---|
| 02-01 | 未支持预演的 S、未知嵌套属性、仅 x/y 的 updateNode | M 不发业务写请求，直接请求 S 同样拒绝 |
| 02-02 | 两类图预演后拒绝，再预演并提交 | 拒绝后内容、序列、历史和广播计数不变；通过时 ID 与预览一致 |
| 02-03 | 预演后浏览器写入，或历史恢复使序列归零 | 冲突且不覆盖；重读重做成功 |
| 02-04 | 双实例并发同键、提交后断线、不同入参复用键 | 一次业务变更，重放原结果，不同参数 409 |
| 02-05 | 混合文档第二画布、共享编辑者、8 层树、301 节点改名 | 类型和授权正确，截断明示；超限开关启用时安全改名 |
| 02-06 | 可编辑旧链接 ensure、过期、清除密码、撤销、旧会话重连 | ensure 不降权，过期不报可用，撤销后不能继续访问 |
| 02-07 | 阻塞 70% 写 false，循环移动文件夹，旧客户端调用 | 状态保留、目录不变；原工具兼容性与限制有记录 |

## V0.2 实施说明

- 02A 的旧行为描述对应 M 5f27099。实测 SDK 1.12.0 的 shape 会过滤未知字段，无法直接传严格对象。依赖下限提高到 1.32.3。M 在 SDK 的 ListToolsRequestSchema 和 CallToolRequestSchema 入口直接注册严格解析，先校验再取得业务客户端，这样校验错误也能携带 requestId、字段路径和操作下标。M 的 schemas.ts 与 S 的 dto/tool-inputs.ts 分别构建，版本夹具由 M CI 输出，三仓无运行时源码依赖。
- 新版实际写地址为 /api/v1/open/v2 下的资源，POST 带 contractVersion=2 和 requestId。缺 expectedRevision 只允许在队列内取得预演基准，预演键仅用于关联。无 mapId 的自动定位依赖 02C。旧 S 仍能服务普通列表、大纲和导出。新版 M 不向其发送业务写请求。没有调用工具能力的网页通过 JWT GET /api/v1/open/tokens/capabilities 查看部署信息，实际权限以 PAT 的 GET /api/v1/open/capabilities 为准。
- Redis 存储绑定身份和操作的摘要、基准版本、随机种子、固定时钟及影响摘要。复算 ID 和差异后逐次核对，避免把操作正文和密码写进计划。每位用户最多 30 份有效计划。summary、outBorder、relate 和 updateEdge 统一要求预演，避免漏判覆盖关系。宿主展示 changes、warnings 和 truncated 并获得确认，计划本身不表示用户同意。
- 同步写先查已提交请求。在事务内取得实际目标及结果后一次写入唯一请求行，免存半成品记录。Yjs 在 beforeWrite 里执行，其他领域写入与请求表共用事务。唯一键竞争时整笔回滚，并在事务外重读胜者。查询及重放只返回脱敏摘要，链接由所有者按当前权限通过 get_share(includeUrl=true) 再取。
- 只指定旧参数和 maxDepth 1–12 时导图仍返回 root。使用 limit、rootId、fields、cursor 或 maxDepth 大于 12 进入扁平读取。GET 参数 fields、nodeIds 为 URL 编码的 JSON 数组。目录和文档移动的目标统一用 parentId，根目录传 null。旧链接版本允许迁移期间为空，回填完成后再启用 02D。
- [启用、回退与隔离复测](../../deploy/v02.md) · [实际结果和未验证项](mcpProgress.md)

## 开发提示词

复制下方整段到开发会话。需要多 Agent 时，在同一条消息末尾追加[并行开发提示词](mcpRoadmap.md#并行开发提示词)。

```text
请直接实施 GimiMind MCP V0.2，完成本版 02A 至 02E 的开发、测试与联调。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
先阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV02.md 的设计及验收正文。文档里的其他提示词仅供复制，不自动执行。

检查三仓工作区、已有改动和 mcpProgress.md。若进度文件不存在，在上述目录创建并按模块编号登记。先复现旧版工具对未知字段的处理，记录现有 8 个工具、3 个资源和 3 个提示词的兼容基线。先解决阻塞本版的必要依赖，其他可独立工作继续推进。

02A 严格校验顶层和嵌套参数，保护已有任务进度，统一能力探测和结构化结果。
02B 打通两类图的预演、差异确认、版本冲突、幂等提交和断线查询。
02C 实现文件夹、文档和多画布定位、局部读取与存量大图保护。
02D 实现分享状态查询、更新、轮换和撤销，保护原链接权限。
02E 完成双传输联调、旧客户端回归及灰度开关和回退验证。

逐项核对实际代码，优先复用已有服务、组件和工具。涉及接口时同步完成 S、M、F 所需改动，涉及数据库时提供增量迁移、数据校验和回退步骤。保留旧客户端兼容性。若实现与设计冲突，说明取舍并同步文档，不能自行降低验收标准。不要用占位代码、TODO 或模拟业务实现替代正式功能。

每完成一项就自查、补测试、运行相关校验，修复本次变更引入的问题。按 mcpContracts.md 第 5 节执行三仓回归，并在隔离环境验证 02-01 至 02-07 和 G2。逐项在 mcpProgress.md 记录状态、变更文件、测试命令、实际结果、证据、遗留风险和下一步。无法验证的项目标明原因，不能记为通过。

保护用户已有改动，避免无关修改。不要操作生产环境、发布、提交或推送 Git。持续完成所有可执行工作，最后汇报本版交付范围、验收结果和阻塞项。完成后停在本版，不自动启动下一版。
```

## 独立审查提示词

建议在新会话中复制下方整段，审查范围包括已经提交的相关实现。

```text
请独立审查并修复 GimiMind MCP V0.2 的实现。
工作区包含 D:\projects\gmind-map-mcp、D:\projects\gmind-map-server、D:\projects\gmind-map-front。下文档名均相对 MCP 仓库的 docs/mcp-roadmap/。
阅读各仓库适用的 AGENTS.md、mcpRoadmap.md、mcpContracts.md 和 mcpV02.md 的设计及验收正文。参考 mcpProgress.md（如有）定位实现，独立核对三仓代码和变更记录，不以已有进度、测试结论或当前未提交的 diff 作为唯一依据。

建立 02A 至 02E 的需求、实现文件和验证证据对应表。重点核对工具参数、Open API、存储迁移、授权、Yjs 一致性、异常恢复、性能和旧版兼容。逐条复验 02-01 至 02-07 和 G2，增加能发现现有测试盲点的反例。

对不支持预演的旧服务端传 dryRun=true，确认没有业务写请求。对新服务端检查预演前后的数据库、Yjs 序列和广播。用混合文档第二画布验证预演后浏览器并发修改、双实例同键重放、提交断线查询。复核阻塞任务重复写 false、已有分享权限、文件夹循环移动与 301 节点存量图。

对确认的问题先保留可复现证据，再做最小修复并增加回归用例，按公共约定重跑受影响的测试和三仓联调。不要放宽断言或更改验收标准来消除失败。对缺失功能和无法验证项单独列出影响与原因。

将报告写入 MCP 仓库 docs/mcp-roadmap/mcpV02Review.md，按严重程度列出发现、文件位置、复现步骤、修复和复测证据，区分已通过、已修复、仍失败和未验证。更新同目录 mcpProgress.md，给出 G2 是否满足及阻塞项。只在隔离环境测试，保留用户改动，不操作生产、不发布、不提交或推送 Git。
```
