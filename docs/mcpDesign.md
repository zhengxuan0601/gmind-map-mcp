# GimiMind MCP 生态接入详细设计文档（v2.0）

> 本文档为 **GimiMind 生态建设 Phase 1** 正式设计方案，涵盖三个仓库协同：
> - `gmind-map-mcp`（`D:\zxprojects\gmind-map-mcp`）
> - `gmind-map-server`（`D:\zxprojects\gmind-map-server`）
> - `gmind-map-front`（`D:\zxprojects\gmind-map-front`）
>
> 已确认核心决策：
> 1. **纯账号授权登录模式**（无匿名临时导图）：提供 **CLI 浏览器一键授权登录（`login`）** + **Personal Access Token（PAT）** 双授权方式，并预留 v1.5 Remote MCP OAuth 2.1。
> 2. **独立仓库 `gmind-map-mcp`**，与前后端仓库解耦。
> 3. **v1.0 原生同时支持「思维导图（7 大结构族）」与「流程图（含泳道 Swimlane 与分区 Group）」**，由服务端自动完成排版布局与端口布线。

---

## 1. 目标与范围

### 1.1 核心目标
1. **接入主流 AI Agent 生态**：发布官方 `@gimimind/mcp-server`（Stdio 首发，预留 Streamable HTTP）与配套 `SKILL.md`，支持 Claude Desktop、Cursor、Codex、Antigravity、Cherry Studio、Dify、Coze 等客户端调用。
2. **零服务端大模型成本**：大模型推理消耗用户自身 AI 客户端额度；GimiMind 服务端仅提供结构化建图、自动布局、增量编辑、Yjs 实时同步、分享嵌入与导出能力。
3. **超越 Mermaid 的可视化体验**：AI 生成的思维导图、逻辑图、鱼骨图、时间轴、**流程图与跨职能泳道图**直接落入用户 GimiMind 云端工作台，打开即可拖拽编辑、多人协作、演说演示并导出 PNG/SVG/XMind/PPTX。
4. **沉淀生态公共底座**：PAT、CLI 浏览器授权协议、Open API 与 `?embed=1` 嵌入视图，可直接复用至后续 Obsidian/VS Code 插件、浏览器剪藏与自动化工作流。

### 1.2 仓库职责边界

| 仓库 | 本地路径 | 本期职责 |
| :--- | :--- | :--- |
| `gmind-map-mcp`（新建） | `D:\zxprojects\gmind-map-mcp` | MCP Server（Tools/Resources/Prompts）、CLI 登录与状态命令（`login/logout/whoami`）、Open API SDK Client、本地凭证管理、配套 `SKILL.md` |
| `gmind-map-server` | `D:\zxprojects\gmind-map-server` | `user_api_token` 数据表、PAT 与 CLI 浏览器授权接口、`/api/v1/open/*` Open API、思维导图增量操作引擎、**流程图自动布局与映射引擎**、Yjs 实时推送、Puppeteer 导出 |
| `gmind-map-front` | `D:\zxprojects\gmind-map-front` | `/mcp/authorize` 浏览器授权确认页、`/account/tokens` 令牌与一键复制配置页、`/share/:id?embed=1` 纯净嵌入视图 |

---

## 2. 总体架构

```mermaid
flowchart LR
    subgraph Clients["AI Agent 客户端 (自带大模型与 Token)"]
        C1["Claude / Cursor / Codex / Antigravity"]
        C2["Cherry Studio / Dify / Coze"]
    end

    subgraph RepoMCP["gmind-map-mcp (@gimimind/mcp-server)"]
        CLI["CLI: login / logout / whoami"]
        Cred["本地凭证存储 (~/.gimimind/credentials.json)"]
        Stdio["Stdio Transport (P0)"]
        HTTP["Streamable HTTP Transport (P1)"]
        Registry["8 Tools + 3 Resources + 3 Prompts"]
        SdkClient["Open API Client (Bearer gm_pat_xxx)"]
        CLI --> Cred
        Stdio --> Registry
        HTTP --> Registry
        Registry --> SdkClient
        Cred --> SdkClient
    end

    subgraph RepoServer["gmind-map-server (/api/v1/open/*)"]
        Guard["OpenApiAuthGuard (PAT + Scope 校验)"]
        AuthFlow["McpAuthService (PKCE + Redis 状态机)"]
        OpenCtrl["OpenMindController / OpenTokenController"]
        MindEngine["ServerMindOpEngine (复用 AiChatOperation)"]
        FlowEngine["ServerFlowchartEngine (自动布局 + 泳道 + 端口布线)"]
        YjsSync["YjsCollaborationService + CollaborationPublisher"]
        ExportSvc["PuppeteerService / Markdown / Mermaid 导出"]
        Guard --> OpenCtrl
        OpenCtrl --> MindEngine
        OpenCtrl --> FlowEngine
        MindEngine --> YjsSync
        FlowEngine --> YjsSync
        OpenCtrl --> ExportSvc
    end

    subgraph RepoFront["gmind-map-front"]
        AuthPage["/mcp/authorize (浏览器一键授权页)"]
        TokenPage["/account/tokens (PAT 管理 + 客户端配置生成)"]
        EditorPage["/mind-map/:id (实时接收 Yjs 更新)"]
        EmbedPage["/share/:id?embed=1 (纯净嵌入视图)"]
    end

    C1 --> Stdio
    C2 --> HTTP
    CLI -. "打开浏览器授权" .-> AuthPage
    AuthPage --> AuthFlow
    SdkClient --> Guard
    YjsSync -. "Socket.IO 实时推送" .-> EditorPage
    OpenCtrl -. "返回 editUrl / shareUrl / embedHtml" .-> Clients
```

---

## 3. 登录授权体系设计

凭证加载优先级：`环境变量 GIMIMIND_API_TOKEN` > `本地凭证文件 ~/.gimimind/credentials.json`。

### 3.1 方式一：CLI 浏览器一键授权登录（`npx @gimimind/mcp-server login`）
复用 `gmind-map-server/src/module/auth/desktop-oauth.service.ts` 的 PKCE + Redis Lua 原子状态机 + Redis Pub/Sub 设计，支持用户使用 GimiMind 任意登录方式完成后在网页点「同意授权」：
1. CLI 生成 PKCE `verifier` 与 `challenge = sha256(verifier)`，调用 `POST /api/v1/open/auth/start` 获取 `requestId` 与 `authorizeUrl`。
2. CLI 打开系统浏览器访问 `/mcp/authorize?requestId=...`，同时监听 SSE `/api/v1/open/auth/stream`（带轮询兜底）。
3. 浏览器调用 `POST /api/v1/open/auth/approve`（需 Web JWT），用户只能在申请范围内选择权限。`expiresInDays` 可选 30、90 或 `null`（永不过期），省略时默认 90 天。服务端将授权信息和一次性票据写入 Redis 并通知 CLI。
4. CLI 携带 `requestId`、`verifier` 和 `ticket` 调用 `POST /api/v1/open/auth/consume`。服务端原子消费票据后签发 PAT，有效期从领取时算起。授权请求有效 5 分钟，票据有效期最多 60 秒且不能超过原请求的截止时间。未领取的票据不占用令牌额度。CLI 将凭证写入同目录临时文件，再替换 `~/.gimimind/credentials.json`。保存失败时尝试注销新令牌。
5. 配套命令：`logout`（远程注销 + 删除本地凭证）、`whoami`（校验凭证状态并打印当前账号）。

### 3.2 方式二：Personal Access Token（PAT）手动配置
- 格式：`gm_pat_<8位随机前缀>_<32位高熵随机串>`。
- 存储：明文仅展示一次；数据库仅存 `token_prefix` 与加盐 `SHA-256` 哈希。
- Scopes：`mind:read`、`mind:write`、`share:write`。
- 未登录调用任何 MCP Tool 时，返回明确引导文案提示运行 `npx -y @gimimind/mcp-server login` 或配置 `GIMIMIND_API_TOKEN`。

### 3.3 数据库表设计：`user_api_token`

```sql
CREATE TABLE `user_api_token` (
  `id` VARCHAR(16) NOT NULL COMMENT '主键id',
  `user_id` VARCHAR(16) NOT NULL COMMENT '所属用户id',
  `name` VARCHAR(64) NOT NULL COMMENT '令牌名称，如 Cursor / Claude Desktop',
  `source` VARCHAR(16) NOT NULL DEFAULT 'manual' COMMENT '来源：manual=手动创建，cli_oauth=CLI浏览器授权',
  `token_prefix` VARCHAR(24) NOT NULL COMMENT '脱敏前缀，如 gm_pat_a7k9m2x4',
  `token_hash` CHAR(64) NOT NULL COMMENT '加盐 SHA-256 哈希值',
  `scopes` JSON NOT NULL COMMENT '权限范围，如 ["mind:read","mind:write","share:write"]',
  `last_used_at` DATETIME NULL COMMENT '最近使用时间',
  `last_used_ip` VARCHAR(64) NULL COMMENT '最近使用IP',
  `expires_at` DATETIME NULL COMMENT '过期时间，NULL 表示永不过期',
  `revoked_at` DATETIME NULL COMMENT '注销时间，NULL 表示有效',
  `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_token_hash` (`token_hash`),
  KEY `idx_user_active` (`user_id`, `revoked_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户 Open API / MCP 个人访问令牌';
```

---

## 4. 流程图（Flowchart）v1.0 核心架构与契约设计

严格对齐前端 `initXmindMapJson({ flowchartMode: true })`、`flowchart.js`、`flowchartLayoutOptions.js`、`swimlane.js`、`canvasArea.js`、`config/node/shape.js`：采用 **“LLM 输出声明式拓扑 + 服务端确定性自动排版”** 模式。

### 4.1 声明式流程图输入契约
- 支持直接传入结构化 `nodes[]` + `edges[]` + 可选 `swimlane`（泳池与泳道）+ 可选 `groups[]`（分区框）+ `direction`（`TB | LR | BT | RL`）+ `theme`。
- 同时支持直接传入 `mermaid`（`flowchart TD/LR` 语法），由服务端解析转为同一套声明式结构。
- 精选形状白名单：
  - 基础流程：`ellipticRect`, `rect`, `circleRect`, `diamond`, `parallelogram`, `subprocess`
  - 数据与文档：`database`, `documentShape`, `multipleDocuments`, `dataStorage`, `manualInput`, `delay`
  - 架构与组件：`server`, `computer`, `mobilePhone`, `user`, `cloud`, `folder`
  - 辅助与标注：`circle`, `polygonSide6`, `stickyNote`, `annotation`

### 4.2 服务端自动布局引擎（`ServerFlowchartEngine`）与前端 `mindJson` 映射
1. **画布底盘**：`skeleton: 'flowchart-defaultSkeleton'`，`theme: 'flowchartDefault-0'`，`gloabConfig: { showComments: false, flowchartMode: true, centerTopicHidden: true, backgroundTexture: 'engineering-grid' }`。
2. **尺寸与分层排版**：中英文文本宽度估算 + 形状最小宽高；常规图采用 Sugiyama 分层（去环回边 + 重心法减交叉）；泳道图按 `laneId` 落位并动态撑开 `poolGeometry`（`lane.size` 与 `pool.length`）；分区框计算成员联合外包盒 + padding 写入 `sheet.canvasAreas`。
3. **节点与连线**：节点作为 `rootTopic.children` 成员携带 `pos: { x, y }`、`zIndex`、`swimlaneId?`、`customStyle`；连线写入源节点 `relations[relationId]`，包含 `sourceInfo/targetInfo`（自动选定最优 `flowchartPort` 端口）及 `style: { lineShape: 'roundedZigzag', lineStyle }`。
4. **增量编辑指令集（`FlowchartOperation[]`）**：`addNode / updateNode / deleteNode / addEdge / updateEdge / deleteEdge / addLane / renameLane / deleteLane / addGroup / updateGroup / deleteGroup / relayout`，支持 `autoRelayout: true`。

---

## 5. 服务端 Open API 契约设计（`/api/v1/open/*`）

### 5.1 授权与令牌接口
- `POST /api/v1/open/auth/start`：CLI 发起 PKCE 浏览器登录事务
- `POST /api/v1/open/auth/stream` / `status`：CLI 通过 SSE 或轮询监听授权完成，`requestId` 和 `verifier` 只在 JSON 请求体中传递
- `POST /api/v1/open/auth/approve`（Web JWT）用于确认权限和令牌有效期，生成领取票据。
- `POST /api/v1/open/auth/consume`：CLI 消费换取明文 PAT
- `GET /api/v1/open/auth/me`（PAT）：校验凭证返回账号信息
- `POST /api/v1/open/auth/revoke-self`（PAT）：CLI 登出并注销当前 PAT
- `GET/POST/DELETE /api/v1/open/tokens`（Web JWT）：Web 账号中心管理 PAT

### 5.2 导图与流程图核心 Open API（均需 `OpenApiAuthGuard` 校验 PAT + Scope）
- `GET /api/v1/open/catalog`（`mind:read`）：返回结构族、主题、流程图形状与方向枚举
- `GET /api/v1/open/minds`（`mind:read`）：查询工作台导图与流程图列表
- `POST /api/v1/open/minds`（`mind:write`）：创建思维导图（`tree` / `markdown`）
- `POST /api/v1/open/flowcharts`（`mind:write`）：创建流程图（声明式拓扑 / `mermaid`）
- `GET /api/v1/open/minds/:mindId/outline`（`mind:read`）：读取紧凑结构大纲（优先读 Yjs 最新态）
- `POST /api/v1/open/minds/:mindId/operations`（`mind:write`）：原子批量编辑思维导图（复用 `AiChatOperation[]`）
- `POST /api/v1/open/flowcharts/:mindId/operations`（`mind:write`）：原子批量编辑流程图（`FlowchartOperation[]`）
- `POST /api/v1/open/minds/:mindId/share`（`share:write`）：管理公开分享与生成 Embed 代码
- `POST /api/v1/open/minds/:mindId/export`（`mind:read`）：导出 `markdown / mermaid / json / png`

### 5.3 Yjs 实时协作一致性
- 同一画布的 MCP 编辑和浏览器编辑共用 Yjs 写队列。服务端在队列中校验画布类型并生成增量，在数据库事务中校验版本、保存更新日志和画布 JSON，提交后通过 `CollaborationPublisher.publishYjsUpdate` 推送到在线协作房间。

---

## 6. `gmind-map-mcp` 工程设计

### 6.1 MCP Tools（8 个高内聚工具）
1. `gimimind_create_mindmap`
2. `gimimind_create_flowchart`
3. `gimimind_edit_mindmap`
4. `gimimind_edit_flowchart`
5. `gimimind_get_diagram`
6. `gimimind_list_diagrams`
7. `gimimind_share_diagram`
8. `gimimind_export_diagram`

### 6.2 Resources & Prompts
- **Resources**：`gimimind://catalog/structures`、`gimimind://catalog/themes`、`gimimind://catalog/flowchart-shapes`
- **Prompts**：`codebase-to-architecture`、`doc-to-mindmap`、`process-to-swimlane`

### 6.3 运行时与依赖
- Node.js >= 20、`@modelcontextprotocol/sdk`、`zod`、`open`、`tsup`、`vitest`。
- 入口兼容 CLI 子命令（`login / logout / whoami`）与默认 Stdio MCP Server 启动，并预留 Streamable HTTP 入口。

---

## 7. 前端配套改造（`gmind-map-front`）
1. **三处导航入口联动**：
   - 官网顶栏 `HOME_MENUS` 新增 `连接 MCP`（`/mcp`），同步出现在移动端抽屉菜单；
   - 工作空间侧边栏 `home/index.vue` 新增快捷入口直达 `/mcp`；
   - 账号中心 `ACCOUNT_MENU` 新增 `MCP 令牌`（`/account/tokens`）。
2. **`/mcp` 连接 MCP 展示与接入中心（`src/pages/mcp/index.vue`，支持 SSR + SEO）**：
   - Hero 价值介绍、思维导图 & 泳道流程图能力展示、8 个 Tools 速览、多客户端（Cursor/Claude/Codex/Antigravity/Cherry Studio）一键复制接入配置、浏览器一键 `login` 与 PAT 两种方式切换、高频 Prompt 示例与 FAQ 折叠面板，并在 `seo/pageHead.ts` 配置专属 SEO 元信息。
3. **`/mcp/authorize`（`src/pages/mcp/Authorize.vue`）**：浏览器一键授权确认页。
4. **`/account/tokens`（`src/pages/account/tokens/index.vue`）**：PAT 管理与多客户端配置生成页。
5. **`/share/:id?embed=1`**：纯净嵌入视图（兼容思维导图与流程图），仅对 `/share/*` 放行 `frame-ancestors *`。

---

## 8. 安全、限流与里程碑
- **限流与容量**：思维导图 ≤ 300 节点 / 深度 ≤ 12；流程图 ≤ 120 节点 / 240 边 / 10 泳道；Redis 按用户限流 + Puppeteer 导出并发队列（最大并发 2）与 10 分钟内容哈希缓存。
- **Milestone 1（Week 1）**：服务端 `user_api_token`、PKCE 授权接口、`ServerMindOpEngine`、`ServerFlowchartEngine`、Open API + Yjs 同步 + 单测。
- **Milestone 2（Week 2）**：`gmind-map-mcp` 完整实现（CLI + 8 Tools + 3 Resources + 3 Prompts + `SKILL.md`）+ 前端 3 个页面改造。
- **Milestone 3（Week 3）**：主流 AI 客户端端到端联调、压测、发布 `@gimimind/mcp-server` 到 npm 与 MCP 生态目录。
