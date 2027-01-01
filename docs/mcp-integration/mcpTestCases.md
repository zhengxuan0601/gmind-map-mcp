# GimiMind MCP 生态接入测试用例规格文档（v1.0）

> 本文档与 [mcpDesign.md](./mcpDesign.md)（v2.0）配套，覆盖 `gmind-map-server`、`gmind-map-mcp`、`gmind-map-front` 三个仓库的单元测试（L1）、接口集成测试（L2）与端到端验收测试（L3）。

## 0. 测试分层与通过标准

| 层级 | 执行载体 | 目标覆盖范围 | 发布门槛 |
| :--- | :--- | :--- | :--- |
| **L1 单元测试** | `gmind-map-server`（Jest/TS）、`gmind-map-mcp`（Vitest） | 双引擎校验/排版/布局算法、Markdown/Mermaid 解析、PKCE/PAT 加密逻辑、MCP Zod Schema 与凭证管理 | **P0/P1 用例 100% 通过** |
| **L2 接口集成测试** | `gmind-map-server`（MySQL + Redis + Socket.IO） | `/api/v1/open/*` 全接口、鉴权与越权、并发限流、Yjs 快照同步、Puppeteer 导出队列 | **P0/P1 用例 100% 通过** |
| **L3 端到端联调（E2E）** | 真实 AI 客户端 + 浏览器 | Cursor / Claude Desktop / Antigravity / Cherry Studio 全链路、`/mcp/authorize`、`/account/tokens`、`/share/:id?embed=1` | **所有 P0 主干闭环通过** |

---

## 1. 模块一：PKCE 浏览器一键授权登录与 CLI 凭证管理

| 用例 ID | 优先级 | 测试场景 | 前置条件 | 测试步骤 / 输入 | 预期结果 | 测试层级 |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| **AUTH-01** | P0 | CLI 发起浏览器一键授权主流程 | 服务端与 Redis 正常，用户已有 GimiMind 账号 | 1. 运行 `npx @gimimind/mcp-server login`<br>2. 浏览器打开 `/mcp/authorize?requestId=...` 并登录<br>3. 点击「同意授权」 | 1. CLI 收到就绪通知并用 `verifier` 换取明文 PAT<br>2. 本地生成 `~/.gimimind/credentials.json`（POSIX 权限 `0600`）<br>3. 终端打印已绑定账号名及客户端 JSON 配置片段<br>4. `user_api_token` 新增记录，`source='cli_oauth'` | L2 / L3 |
| **AUTH-02** | P0 | 未登录浏览器态自动跳转登录并回跳 | 浏览器无 GimiMind 登录态 | 打开 `/mcp/authorize?requestId=xxx` | 自动跳转 `/signin?redirect=/mcp/authorize?requestId=xxx`；登录完成后自动回到授权确认页，不丢失 `requestId` | L3 |
| **AUTH-03** | P0 | PKCE 一次性消费防重放 | 已完成一次 `consume` 成功 | 使用同一 `requestId` 和 `verifier` 再次调用 `POST /api/v1/open/auth/consume` | 返回 `403`，提示登录事务已失效或已消费；Redis 中对应 Key 已被原子删除 | L2 |
| **AUTH-04** | P0 | PKCE `verifier` 篡改校验 | 授权事务已处于 `approved` | 使用错误的 `verifier` 调用 `consume` | 返回 `403`，无法换取 PAT，原事务不被泄露 | L2 |
| **AUTH-05** | P1 | 授权事务超时失效 | CLI 发起 `start` 后等待超过 5 分钟 | 超过 5 分钟后在浏览器点击「同意授权」或 CLI 尝试 `consume` | 服务端返回事务已过期错误；前端展示过期提示并引导重新运行 `login` | L2 |
| **AUTH-06** | P1 | 用户在浏览器拒绝/取消授权 | 浏览器打开授权页 | 用户点击「拒绝/取消」 | 事务状态更新为 `cancelled`/`failed`；CLI 收到通知后优雅退出，不写入本地凭证 | L2 / L3 |
| **AUTH-07** | P1 | 发起登录接口 IP 限流 | 同一 IP 5 分钟内连续调用 `POST /open/auth/start` 超过阈值（如 10 次） | 第 11 次发起 `start` | 返回 `429 Too Many Requests`，提示请求过多稍后重试 | L2 |
| **AUTH-08** | P0 | CLI `whoami` 校验当前账号 | 本地已有有效凭证或配置了 `GIMIMIND_API_TOKEN` | 运行 `npx @gimimind/mcp-server whoami` | 输出当前账号昵称/邮箱、凭证来源（环境变量或本地文件）、Scopes 与过期时间 | L1 / L3 |
| **AUTH-09** | P0 | CLI `logout` 远程注销 + 本地清理 | 已通过 `login` 登录 | 运行 `npx @gimimind/mcp-server logout`，随后用原 Token 调 `GET /open/auth/me` | 1. 服务端对应 PAT `revoked_at` 置为当前时间<br>2. 本地凭证文件被清除<br>3. 原 Token 立刻失效返回 `401` | L2 / L3 |
| **AUTH-10** | P1 | 凭证加载优先级校验 | 同时存在环境变量 `GIMIMIND_API_TOKEN=A` 和本地凭证文件 `B` | 启动 MCP Server 发起请求 | 优先使用环境变量 `A`；未设置环境变量时自动回退使用本地文件 `B` | L1 |
| **AUTH-11** | P1 | 权限与有效期 | 只申请读取权限 | 尝试增加写权限，再以 30 天有效期确认 | 越权被拒绝，仍可在原请求内确认，令牌有效期从领取时算起 | L1 / L2 |
| **AUTH-12** | P1 | 领取与额度 | 用户已同意 | 模拟票据过期、并发领取和凭证落盘失败 | 未领取时无 PAT，并发只签发一次，保存失败时尝试注销新 PAT | L1 / L2 |
| **AUTH-13** | P1 | 客户端超时 | 模拟响应头已返回，正文或事件流停滞 | 让事件流停止心跳，或让授权事务到期 | 静默 35 秒后取消读取并轮询，沿用原截止时间，过期后不再发起领取 | L1 |

---

## 2. 模块二：PAT 令牌管理、Scope 校验与防越权

| 用例 ID | 优先级 | 测试场景 | 前置条件 | 测试步骤 / 输入 | 预期结果 | 测试层级 |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| **PAT-01** | P0 | Web 账号中心创建 PAT | 用户已登录 `/account/tokens` | 创建名称为 `Cursor`、Scopes 为 `["mind:read","mind:write"]` 的令牌 | 1. 返回唯一一次明文 `gm_pat_...`<br>2. 数据库仅存 `token_prefix` 与 64 位 SHA-256 哈希，不存明文<br>3. 列表刷新后仅展示脱敏前缀，不可再次查看明文 | L2 / L3 |
| **PAT-02** | P0 | 有效 PAT 鉴权与活跃信息更新 | 拥有有效 PAT | 携带 `Authorization: Bearer gm_pat_...` 调用 `GET /api/v1/open/minds` | 返回 `200`；异步更新 `last_used_at` 与 `last_used_ip` | L2 |
| **PAT-03** | P0 | 已注销 PAT 立即失效 | 在 `/account/tokens` 注销某 PAT | 立即使用该 PAT 调用任意 Open API | 返回 `401 Unauthorized`（`errorCode: TOKEN_REVOKED`） | L2 |
| **PAT-04** | P0 | 已过期 PAT 被拦截 | 数据库存在 `expires_at < NOW()` 的 PAT | 使用该 PAT 调用 Open API | 返回 `401 Unauthorized`（`errorCode: TOKEN_EXPIRED`） | L2 |
| **PAT-05** | P0 | Scope 越权拦截（只读 Token 写操作） | 创建仅含 `["mind:read"]` 的 PAT | 调用 `POST /open/minds`、`POST /open/minds/:id/operations`、`POST /open/minds/:id/share` | 均返回 `403 Forbidden`（`errorCode: INSUFFICIENT_SCOPE`），明确告知缺少的 Scope | L2 |
| **PAT-06** | P0 | 跨用户导图越权拦截 | 用户 A 拥有私有导图 `M1`，用户 B 无任何协作权限 | 使用用户 B 的 PAT 调用 `GET /outline`、`POST /operations`、`POST /share`、`POST /export` 操作 `M1` | 均返回 `403` 或 `404`（不泄露 `M1` 内容与元数据） | L2 |
| **PAT-07** | P1 | 协作权限一致性校验 | 用户 A 将 `M1` 分享给用户 B：`只读(1)` 与 `可编辑(3)` 两种情况 | 用户 B 分别调用 `GET /outline` 与 `POST /operations` | 只读协作者允许 `outline`/`export`，拒绝 `operations`（`403`）；可编辑协作者允许 `operations` | L2 |
| **PAT-08** | P1 | 单用户活跃 PAT 上限控制 | 用户已存在 10 个未注销 PAT | 尝试创建第 11 个 PAT | 返回 `400`，提示活跃令牌已达上限，请先注销不用的令牌 | L2 |
| **PAT-09** | P1 | 非法/伪造 Token 格式拦截 | 无 | 传入 `Bearer invalid`、空 Header、或普通 Web JWT 访问 `/api/v1/open/minds` | 返回 `401`，不触发 500 异常 | L2 |

---

## 3. 模块三：思维导图引擎与 Open API（`ServerMindOpEngine`）

| 用例 ID | 优先级 | 测试场景 | 前置条件 | 测试步骤 / 输入 | 预期结果 | 测试层级 |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| **MIND-01** | P0 | 树形 JSON 创建思维导图 | 有效 PAT（`mind:write`） | `POST /open/minds` 传入 3 层 `tree`、`structure: "logicChart-defaultSkeleton"`、`theme: "aurora-0"` | 1. 成功入库并返回 `mindId`、`mapId`、`editUrl`、`nodeCount`<br>2. 所有节点均生成唯一 `_id`，无重复 ID<br>3. 前端打开 `editUrl` 正常渲染逻辑图与极光主题 | L2 / L3 |
| **MIND-02** | P0 | 7 大结构族全覆盖创建 | 有效 PAT | 分别传入 `mindMap`、`logicChart`、`orgChart`、`fishBone`、`timeLineMap`、`braceMap`、`treeMap` 的合法变体 | 全部创建成功，且前端预览无布局报错 | L1 / L2 |
| **MIND-03** | P0 | Markdown 文本一键建图 | 有效 PAT | `POST /open/minds` 传入含 `# / ## / ###`、多级无序列表、`- [ ]` / `- [x]` 任务项与 `>` 备注块的 Markdown | 正确解析层级结构；任务项映射为 `isTask: true` + `taskValue`；备注块映射为 `comment`/`annotation` | L1 / L2 |
| **MIND-04** | P1 | 非法 `structure` 或 `theme` 自纠错提示 | 有效 PAT | 传入 `structure: "unknown-1"` 或 `theme: "invalid-9"` | 返回 `400`（`errorCode: INVALID_STRUCTURE` / `INVALID_THEME`），并在响应中附带合法枚举或提示查询 catalog | L1 / L2 |
| **MIND-05** | P0 | 节点规模、深度与内容安全边界拦截 | 有效 PAT | 分别测试：① 301 个节点；② 嵌套 13 层；③ 节点标题 205 字；④ 节点链接 `javascript:alert(1)` | 全部被拒绝并返回 `400` 及精确字段错误原因，不入库 | L1 |
| **MIND-06** | P0 | 读取精简大纲 `GET /outline` | 存在已有导图（含坐标/样式/缓存字段） | 调用 `GET /open/minds/:mindId/outline?maxDepth=3` | 1. 返回 `kind: "mindmap"`、当前 `structure`、`theme` 及紧凑节点树（含 `id`、`text` 与非空业务属性）<br>2. 不包含 `pos` / `eventTransform` 等大体积渲染缓存<br>3. `maxDepth=3` 正确截断并标明 `truncatedChildrenCount` | L1 / L2 |
| **MIND-07** | P0 | 批量 `AiChatOperation[]` 正常执行与临时 ID 映射 | 存在已有导图 | `POST /open/minds/:id/operations` 一次传入：`add(id="tmp_1", parentId=root)` → `add(id="tmp_2", parentId="tmp_1")` → `relate(tmp_1 -> tmp_2)` → `summary` → `outBorder` → `theme` → `structure` | 1. 所有临时 ID 替换为合法唯一 UUID<br>2. `relate / summary / outBorder` 引用全部正确指向新 UUID<br>3. 响应返回完整 `idMapping` | L1 / L2 |
| **MIND-08** | P0 | 批量编辑原子性回滚（关键用例） | 存在已有导图 | 单次 `operations` 包含 3 条合法操作 + 第 4 条非法操作（如 `parentId` 不存在） | 整批拒绝返回 `400`（标明 `operationIndex: 3`），前 3 条操作**不得落库**，原导图零变更 | L1 / L2 |
| **MIND-09** | P0 | 禁止循环移动与误删媒体分支 | 导图某分支含图片（`imageInfo`）或公式（`latex`） | 分别测试：① `move` 将父节点移入自己的子孙节点下；② `delete` 删除包含图片/公式的节点或其祖先 | 均整批拒绝并给出明确业务提示，保护已有图片与公式资源不被破坏 | L1 |
| **MIND-10** | P1 | `dryRun: true` 预校验模式 | 存在已有导图 | 传入合法 `operations` 且 `dryRun: true` | 返回校验通过结果与预计影响摘要，但不修改数据库与 Yjs 快照 | L2 |
| **MIND-11** | P1 | 查询导图列表与筛选 | 用户工作台有思维导图、流程图、文件夹、回收站导图 | 调用 `GET /open/minds?keyword=架构&kind=mindmap&page=1&pageSize=10` | 正确过滤关键词与类型，排除 `deleteFlag=true` 的回收站导图，分页准确 | L2 |

---

## 4. 模块四：流程图引擎与 Open API（`ServerFlowchartEngine`）

| 用例 ID | 优先级 | 测试场景 | 前置条件 | 测试步骤 / 输入 | 预期结果 | 测试层级 |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| **FLOW-01** | P0 | 标准声明式流程图创建（四方向） | 有效 PAT | `POST /open/flowcharts` 分别以 `direction = TB / LR / BT / RL` 创建 8 节点、9 条边的流程图 | 1. `gloabConfig.flowchartMode === true`、`centerTopicHidden === true`、`skeleton === 'flowchart-defaultSkeleton'`<br>2. 所有节点位于 `rootTopic.children` 且具备有效数值 `pos: { x, y }`、`zIndex`、`customStyle`<br>3. 几何断言：**任意两个节点外包框零重叠**<br>4. 主方向上子节点坐标严格遵循方向顺序（如 `TB` 时目标 `y > 源 y`） | L1 / L2 |
| **FLOW-02** | P0 | 形状白名单校验与默认尺寸计算 | 无 | 使用白名单全部 20+ 形状（`ellipticRect / rect / diamond / subprocess / database / server / cloud / ...`）及一个非法形状 | 白名单形状均正确写入 `customStyle.shape`、`widthMode: 'outer'`、`flowchartMinWidth`、`flowchartMinHeight`；非法形状返回 `400` 并附带白名单 | L1 |
| **FLOW-03** | P0 | 有环流程（回边）与条件分支排版 | 无 | 创建含循环回边（`审核不通过 -> 修改申请`）与菱形多分支（`是 / 否 / 异常`）的流程图 | 1. 布局算法正常终止（无死循环/栈溢出）<br>2. 所有节点无重叠<br>3. 正向边与回边均生成合法 `relations` 及 `sourceInfo/targetInfo.point.flowchartPort`，菱形分支自动分流到不同端口 | L1 / L2 |
| **FLOW-04** | P0 | 纵向与横向泳道流程图（Swimlane） | 有效 PAT | 传入含 3 条泳道（用户端/订单服务/支付网关）、10 个跨泳道节点的 `swimlane` 配置，分别测 `vertical` 与 `horizontal` | 1. `sheet.swimlanes[poolId]` 结构与前端 `poolGeometry` 100% 兼容<br>2. 每个节点 `swimlaneId` 正确绑定对应泳道 ID<br>3. 几何断言：**每个节点外包框完全包含在所属泳道矩形区域内，不越界、不遮挡泳道标题栏**<br>4. 跨泳道连线端口方向合理，前端打开可直接拖拽泳道且成员跟随移动 | L1 / L2 / L3 |
| **FLOW-05** | P0 | 分区框（CanvasArea / Groups）生成 | 有效 PAT | 传入 `groups: [{ id: 'g1', title: '服务层', nodeIds: ['n1','n2','n3'] }]` | 1. `sheet.canvasAreas[areaId]` 生成合法矩形，完全包裹 `n1/n2/n3` 且留有 padding（≥ 20px）<br>2. 分区框 `zIndex` 小于节点 `zIndex`，不遮挡节点文字与点击交互 | L1 / L2 |
| **FLOW-06** | P0 | Mermaid `flowchart` 语法直转 GimiMind 流程图 | 有效 PAT | `POST /open/flowcharts` 传入带 `flowchart LR`、`subgraph`、不同形状括号（`[] / () / {} / [(DB)]`）、实线 `-->`、虚线 `-.->` 与边标签 `-->|通过|` 的 Mermaid 文本 | 1. 正确解析为对应节点形状、`edges`（含 `label` 与 `lineStyle: 'dashed'`）与 `groups`（来自 `subgraph`）<br>2. 服务端自动排版落库，前端打开渲染效果完整 | L1 / L2 |
| **FLOW-07** | P1 | 非法 Mermaid 语法错误兜底 | 有效 PAT | 传入语法错误或不支持图表类型（如 `pie`、`gantt`）的 Mermaid 文本 | 返回 `400`（`errorCode: MERMAID_PARSE_ERROR`），清晰告知不支持的类型或出错行号，建议改用结构化 `nodes/edges` | L1 |
| **FLOW-08** | P0 | 流程图精简大纲读取 `GET /outline` | 存在已有流程图（含泳道、分区、连线） | 调用 `GET /open/minds/:mindId/outline` | 返回 `kind: "flowchart"`、`direction`、`theme`、紧凑 `nodes[]`（`id, text, shape, laneId`）、`edges[]`（`id, from, to, label, lineStyle`）、`swimlanes[]`、`groups[]`，无冗余像素路由数组 | L1 / L2 |
| **FLOW-09** | P0 | 流程图增量编辑 `FlowchartOperation[]` + 自动重排 | 存在已有流程图 | `POST /open/flowcharts/:id/operations` 依次执行：`addNode(tmp_n)`、`addEdge(old -> tmp_n)`、`updateNode`、`deleteNode(x)`、`autoRelayout: true` | 1. `deleteNode(x)` 时自动级联清理所有以 `x` 为起点或终点的悬空连线，并从 `groups` 中移除 `x`<br>2. 开启 `autoRelayout: true` 后重新排版，新节点不与旧节点重叠<br>3. 原子回滚特性同 MIND-08 | L1 / L2 |
| **FLOW-10** | P1 | 流程图规模与孤立引用上限拦截 | 有效 PAT | 分别测试：① 121 节点；② 241 条边；③ 11 条泳道；④ 边引用不存在的 `to` 节点 ID；⑤ 节点引用不存在的 `laneId` | 全部返回 `400` 并给出具体错误原因，不落库 | L1 |

---

## 5. 模块五：Yjs 实时协作一致性、分享 Embed 与导出

| 用例 ID | 优先级 | 测试场景 | 前置条件 | 测试步骤 / 输入 | 预期结果 | 测试层级 |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| **SYNC-01** | P0 | 读取活跃 Yjs 房间最新未落库状态 | 浏览器打开导图并刚编辑了一个新节点（1.5s 防抖落库前） | 立刻通过 Open API 调用 `GET /outline` | 读到的结果**包含**浏览器刚编辑的新节点（优先从 `YjsCollaborationService` 内存态物化），不丢改动 | L2 |
| **SYNC-02** | P0 | MCP 编辑后浏览器画布实时刷新 | 浏览器已打开 `/mind-map/:id` 并建立协作连接 | 通过 MCP 调 `edit_mindmap` 或 `edit_flowchart` 修改节点与主题 | 浏览器无需手动刷新，2 秒内通过 `mind:yjs:update` 实时渲染出最新节点与主题，后续手动继续编辑无版本冲突 | L2 / L3 |
| **SYNC-03** | P1 | 同一导图并发 Open API 写入串行化 | 存在已有导图 | 并发同时发起 5 个 `POST /operations` 请求添加不同子节点 | 请求按 `mindId:mapId` 队列串行执行，最终 5 个子节点全部保留，无互相覆盖或 Yjs 快照损坏 | L2 |
| **SHARE-01** | P0 | 生成公开分享与 Embed 嵌入代码 | 拥有 `share:write` 权限 PAT | 调用 `POST /open/minds/:id/share`（`permission: 1`, `expiresInDays: 30`） | 返回有效 `shareUrl`、`embedUrl`（带 `?embed=1`）和完整 `<iframe>` `embedHtml` | L2 |
| **SHARE-02** | P0 | `/share/:id?embed=1` 纯净嵌入模式验收 | 分别准备 1 张思维导图和 1 张泳道流程图公开分享链接 | 将 `embedUrl` 嵌入独立测试 HTML 页面的 `<iframe>`（如 `800×500`）打开 | 1. 无 `X-Frame-Options` / CSP 拦截，成功加载<br>2. 顶部导航与侧边栏隐藏，画布自动 `fitView` 居中<br>3. 右下角支持缩放、居中、演说与「在 GimiMind 中打开」新标签跳转<br>4. 非 `/share/*` 页面（如 `/signin`、`/home`）仍禁止被外部 iframe 嵌入 | L3 |
| **EXP-01** | P0 | 导出 Markdown / Mermaid / JSON | 思维导图与流程图各 1 张 | 分别调用 `POST /open/minds/:id/export`（`format: markdown / mermaid / json`） | 思维导图输出规范 Markdown；流程图输出可被 Mermaid 正确渲染的 `flowchart` 语法；JSON 与 `.gmind` 契约一致 | L1 / L2 |
| **EXP-02** | P0 | 导出高清 PNG 与缓存/并发队列 | Puppeteer 服务可用 | 1. 调用 `export(format="png")`<br>2. 未修改导图情况下立即再次请求<br>3. 同时并发发起 5 个不同导图的 PNG 导出 | 1. 返回有效非空 PNG（Magic Bytes `89 50 4E 47`）<br>2. 第 2 次命中版本缓存，响应时间 < 100ms<br>3. 5 个并发请求由信号量队列（并发 2）平稳完成，不出现 OOM 或 Browser 崩溃 | L2 |
| **EXP-03** | P1 | 限流触发验证 | 同一用户连续调用 PNG 导出超过小时配额（20 次） | 发起第 21 次 PNG 导出 | 返回 `429`，包含重试等待秒数 `retryAfter` | L2 |

---

## 6. 模块六：`gmind-map-mcp` 协议与多客户端端到端验收

| 用例 ID | 优先级 | 测试场景 | 前置条件 | 测试步骤 / 输入 | 预期结果 | 测试层级 |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: |
| **MCP-01** | P0 | MCP Server 元数据清单完整性 | 启动 Stdio Server | 发送 `initialize`、`tools/list`、`resources/list`、`prompts/list` | 准确返回 8 个 Tools（带完整 JSON Schema 描述）、3 个 Resources、3 个 Prompts，无非法 Schema 字段 | L1 |
| **MCP-02** | P0 | 未登录调用 Tool 的友好引导 | 未设置 `GIMIMIND_API_TOKEN` 且无本地凭证文件 | 调用 `gimimind_create_mindmap` 或 `gimimind_list_diagrams` | 返回结构化错误内容（`isError: true`），清晰提示运行 `npx -y @gimimind/mcp-server login` 或配置 Token，进程不崩溃 | L1 |
| **MCP-03** | P0 | Zod 参数校验与可自纠错错误输出 | 已登录 | 调用 `gimimind_create_flowchart` 但漏传 `nodes` 与 `mermaid` | 返回明确缺失参数提示，AI Agent 能据此自动补全参数并二次调用成功 | L1 |
| **MCP-04** | P1 | Resources 动态读取验证 | 已登录 | 读取 `gimimind://catalog/structures`、`themes`、`flowchart-shapes` | 返回与服务端一致的最新结构族、24 套主题与流程图形状白名单 | L1 / L2 |
| **MCP-05** | P1 | 网络异常与服务端 5xx/429 容错 | Mock API 超时 / 返回 429 / 502 | 调用任意 Tool | Stdio 进程不退出（不写入 `stdout` 污染 JSON-RPC 帧，所有调试日志仅输出到 `stderr`），返回清晰的中文错误提示与建议动作 | L1 |
| **MCP-06** | P0 | **E2E 闭环 1（思维导图全流程）** | 在 Cursor / Antigravity / Claude Desktop 中配置 `@gimimind/mcp-server` | 1. 执行 `login` 浏览器一键授权<br>2. 提示 AI“把当前项目目录整理成逻辑图，用森屿主题”<br>3. 浏览器打开返回的 `editUrl`<br>4. 提示 AI“给后端模块增加 3 个子节点并标成任务，生成可嵌入链接” | 1. 一次生成高颜值逻辑图<br>2. 浏览器画布实时增量刷新出现 3 个任务节点<br>3. 返回的 `embedHtml` 贴入网页可正常交互预览 | L3 |
| **MCP-07** | P0 | **E2E 闭环 2（泳道流程图 + 导出）** | 客户端已连接 MCP | 1. 提示 AI“画一张电商下单支付到退款的跨部门泳道流程图（用户/订单/支付三泳道）”<br>2. 提示 AI“在支付失败后增加一条重试分支并自动重排”<br>3. 提示 AI“导出高清 PNG 预览” | 1. 泳道、节点、判断分支与连线标签整齐清晰无重叠<br>2. 增量修改自动重排后浏览器同步更新<br>3. 客户端聊天窗口收到高清 PNG 图片或下载链接 | L3 |
| **MCP-08** | P1 | **E2E 闭环 3（Mermaid 迁移升级）** | 客户端已连接 MCP | 把一段含 `subgraph` 的复杂 Mermaid 流程图发给 AI，指令“用 GimiMind 转成可编辑流程图” | AI 调用 `gimimind_create_flowchart(mermaid=...)` 成功生成对应带分区框的 GimiMind 流程图，打开即可手动拖拽调整 | L3 |
| **UI-01** | P0 | 「连接 MCP」导航入口与 `/mcp` 公开访问 | 未登录 & 已登录状态分别检查桌面端/移动端 | 1. 点击顶栏「连接 MCP」进入 `/mcp`<br>2. 登录后从工作空间侧边栏进入 `/mcp`<br>3. 账号中心进入「MCP 令牌」(`/account/tokens`) | 1. 未登录可直接完整浏览 `/mcp`（无强制跳登录，SSR 输出完整 HTML 与专属 SEO Meta）<br>2. 桌面顶栏、移动端抽屉、工作空间侧边栏入口均可准确跳转<br>3. 未登录点「管理我的令牌」跳登录并回跳；已登录直达 `/account/tokens` | L3 |
| **UI-02** | P1 | `/mcp` 多客户端配置切换与一键复制 | 打开 `/mcp` 页面 | 依次切换 Cursor / Claude Desktop / Codex / Antigravity / Cherry Studio Tab 与「浏览器登录 / PAT 配置」方式，点击复制命令、配置 JSON 及 Prompt 示例 | 对应客户端配置格式合法准确，剪贴板复制成功并弹出轻提示；明暗主题切换与移动端响应式布局无错位 | L3 |

---

## 7. 自动化测试落盘规划（开发阶段同步编写）

| 仓库 | 测试文件规划 | 对应覆盖用例 |
| :--- | :--- | :--- |
| **`gmind-map-server`** | `test/open/mcp-auth.spec.ts`<br>`test/open/pat-guard.spec.ts`<br>`test/open/mind-op-engine.spec.ts`<br>`test/open/flowchart-engine.spec.ts`<br>`test/open/open-api.e2e-spec.ts` | `AUTH-01~07`、`PAT-01~09`、`MIND-01~11`、`FLOW-01~10`、`SYNC-01~03`、`SHARE-01`、`EXP-01~03` |
| **`gmind-map-mcp`** | `tests/credentials.test.ts`<br>`tests/cliLogin.test.ts`<br>`tests/apiClient.test.ts`<br>`tests/mcpServer.test.ts`<br>`tests/editSchemas.test.ts` | `AUTH-08~10`、`AUTH-12~13`、`MCP-01~05`、导图名称与编辑参数 |
| **`gmind-map-front`** | `tests/mcpAuth.test.mjs` 与浏览器回归清单 | `AUTH-02`、`AUTH-11`、`PAT-01`、`PAT-08`、`SHARE-02`、`SYNC-02`、`MCP-06~08` |
