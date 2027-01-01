# GimiMind MCP 全网生态上架与首发传播资产包（Launch Kit）

> **核心定位**：免装 Node.js、粘贴一个远程地址即可连接的 AI 思维导图 & 跨部门泳道流程图 MCP Server（支持 OAuth 2.1 自动授权 + 实时协作画布 + 文档嵌入回流）。
>
> **关键地址**：
> - 远程 MCP 地址：`https://mind.zdxblog.cn/mcp-server`
> - 接入中心：`https://mind.zdxblog.cn/mcp`
> - 令牌管理：`https://mind.zdxblog.cn/account/tokens`
> - npm 包：`@gimimind/mcp-server`（`v0.1.0`）
> - GitHub 仓库：`https://github.com/zhengxuan0601/gmind-map-mcp`

---

## 一、MCP 生态目录上架包

### 1. Official MCP Registry（`server.json`）

已生成根目录 [server.json](../../server.json) 并在 `package.json` 中写入 `"mcpName": "io.github.zhengxuan0601/gimimind"`。

**发布前步骤**：
1. 先发布 npm 包：`npm publish --access public`
2. 确认公网 `https://mind.zdxblog.cn/.well-known/oauth-protected-resource` 与 `https://mind.zdxblog.cn/.well-known/oauth-authorization-server` 可访问
3. 使用官方 CLI 发布至 MCP Registry：
   ```bash
   mcp-publisher login github
   mcp-publisher publish
   ```

### 2. Smithery（`smithery.yaml`）

已生成根目录 [smithery.yaml](../../smithery.yaml)。

**上架填报信息**：
- **Display Name**: `GimiMind`
- **Qualified Name**: `@gimimind/mcp-server`
- **Remote URL**: `https://mind.zdxblog.cn/mcp-server`
- **Short Description**: `Create, incrementally edit, share, and export editable cloud mind maps and auto-laid-out cross-department swimlane flowcharts — zero local setup via Remote MCP + OAuth 2.1.`
- **Tags**: `mindmap`, `flowchart`, `swimlane`, `mermaid`, `diagram`, `productivity`, `collaboration`

### 3. Glama（glama.ai/mcp/servers）

**提交表单文案**：
- **Name**: `GimiMind MCP Server`
- **Repository URL**: `https://github.com/zhengxuan0601/gmind-map-mcp`
- **Homepage**: `https://mind.zdxblog.cn/mcp`
- **Remote Endpoint**: `https://mind.zdxblog.cn/mcp-server` (Streamable HTTP + OAuth 2.1)
- **Summary**:
  > Turn any AI conversation into editable cloud mind maps (7 structures, 24 themes) and auto-laid-out cross-department swimlane flowcharts. Supports zero-install Remote MCP (OAuth 2.1) and local Stdio (`npx -y @gimimind/mcp-server`), Yjs real-time browser sync, iframe embedding, and PNG/Markdown/Mermaid export.

### 4. Cursor Directory（cursor.directory/mcp）

**推荐远程一键配置（免装 Node.js）**：
```json
{
  "mcpServers": {
    "gimimind": {
      "url": "https://mind.zdxblog.cn/mcp-server"
    }
  }
}
```

**简介文案**：
> Generate editable architecture flowcharts, cross-department swimlane diagrams, and structured mind maps directly from your Cursor codebase chat. Zero local Node.js setup — paste the Remote MCP URL and authorize via OAuth 2.1. Edits sync live to your browser canvas.

### 5. `awesome-mcp-servers` PR 模板（punkpeye / modelcontextprotocol）

- **PR Title**: `Add GimiMind MCP Server (Remote HTTP + Stdio for Mind Maps & Swimlane Flowcharts)`
- **Category**: `Art & Culture` / `Knowledge & Memory` / `Productivity`（按目标列表分类放入 `Diagramming` / `Productivity`）
- **List Entry (Markdown)**:
  ```markdown
  - [zhengxuan0601/gmind-map-mcp](https://github.com/zhengxuan0601/gmind-map-mcp) 📇 ☁️ - Official GimiMind MCP Server (Remote Streamable HTTP + OAuth 2.1 & Local Stdio) for creating, incrementally editing, sharing, and exporting editable cloud mind maps and auto-laid-out cross-department swimlane flowcharts.
  ```
- **PR Description**:
  ```markdown
  ### What does this server do?
  `@gimimind/mcp-server` connects Claude, Cursor, Codex, Cherry Studio, Dify, and Coze to GimiMind to generate and incrementally edit:
  - Structured mind maps (7 structure families, 24 theme families)
  - Auto-laid-out flowcharts, cross-functional swimlane diagrams, and grouped architecture diagrams (including Mermaid upgrade to editable canvas)
  - Real-time Yjs browser canvas sync, public iframe embeds, and PNG/Markdown/Mermaid export

  ### Key highlights
  - Supports **zero-install Remote Streamable HTTP + OAuth 2.1** (`https://mind.zdxblog.cn/mcp-server`) as well as local Stdio (`npx -y @gimimind/mcp-server`).
  - Uses the user's own AI client quota (no extra LLM fees).
  - Open-source MIT licensed with unit tests and bundled Agent `SKILL.md`.
  ```

---

## 二、差异化社区首发文案

### 1. V2EX（节点：`/go/share` 或 `/go/create`）

**标题**：`给自己的思维导图/流程图产品做了个免装 Node.js 的远程 MCP（支持 OAuth 2.1 + 跨部门泳道图 + 实时画布同步）`

**正文**：
> 之前给自己的在线思维导图 & 流程图工具 GimiMind（https://mind.zdxblog.cn）做了一版本地 Stdio MCP，发现一个很现实的问题：只要教程里出现“请先安装 Node.js 20+ 并执行 npx 命令”，80% 的非开发者和旧 Node 环境用户就直接关页面了。
>
> 这两天顺手把 **Remote Streamable HTTP + 标准 MCP OAuth 2.1** 补齐了，现在接入只需要复制一个地址：
>
> `https://mind.zdxblog.cn/mcp-server`
>
> - **Claude 网页/桌面端**：Connectors 里贴 URL → 自动弹 GimiMind 授权页点同意即可
> - **Cursor**：`mcp.json` 写一行 `"url": "https://mind.zdxblog.cn/mcp-server"`，自动触发 OAuth 登录
> - **Cherry Studio / Dify / Coze / n8n**：填 URL + Bearer PAT 即可
> - **开发者习惯本地命令行**：原来的 `npx -y @gimimind/mcp-server login` 和 Stdio 模式完全保留
>
> **为什么要做这个而不是直接用 Mermaid？**
> 1. Mermaid 超过 15 个节点或者画跨部门泳道图时，排布和微调非常痛苦；GimiMind 服务端内置确定性自动排版与泳道/分区框计算，AI 只要输出声明式拓扑（或者直接丢一段 Mermaid），服务端直接排成可拖拽编辑的工程流程图。
> 2. 支持 Yjs 实时协作同步——你浏览器开着画布，在 Cursor 里让 AI“把风控审批分支拆成人工复核和自动拦截两条”，页面上的图会直接无刷新更新。
> 3. 零额外 AI 费用：大模型额度走你自己的客户端，GimiMind 免费负责建图、排版、导出和 iframe 嵌入。
>
> 接入文档：https://mind.zdxblog.cn/mcp
> MCP 开源仓库：https://github.com/zhengxuan0601/gmind-map-mcp
>
> 欢迎大家拿自己手头的项目代码或需求文档实测拍砖，有兼容问题我直接改。

---

### 2. 掘金（技术深度分享型）

**标题**：`告别静态 Mermaid：我如何用 Remote Streamable HTTP + OAuth 2.1 打造“0 门槛”思维导图与泳道流程图 MCP`

**大纲与开头**：
1. **痛点切入**：为什么 90% 的 MCP Server 停留在极客玩具阶段？（本地 Node.js 门槛 + 复杂 JSON 配置 + 静态图不可微调）
2. **架构拆解**：
   - RFC 9728 / RFC 8414 元数据发现 + DCR 动态注册 + PKCE S256 授权码全链路实现要点（含 NestJS 协议直出与 `WWW-Authenticate` 401 挑战）
   - 为什么采用“LLM 输出声明式拓扑 + 服务端确定性 Sugiyama / 泳道自动排版”而不是让模型硬算坐标
   - MCP 增量编辑（8 个高内聚 Tools）如何通过 Yjs 实时推送到浏览器画布
3. **30 秒实战演示**：附下方 3 个高视觉冲击力 Prompt 与前后对比截图
4. **接入地址与开源仓库**：`https://mind.zdxblog.cn/mcp`

---

### 3. GitHub Release（`v0.1.0` 双语）

**Tag**: `v0.1.0`  
**Title**: `v0.1.0 — Zero-Install Remote MCP (OAuth 2.1) + Local Stdio CLI`

```markdown
## Highlights

- **Zero-Install Remote MCP (`https://mind.zdxblog.cn/mcp-server`)**: Connect Claude, Cursor, Cherry Studio, Dify, Coze, and n8n without installing Node.js or running terminal commands. Full MCP OAuth 2.1 discovery (`WWW-Authenticate` + RFC 9728 / RFC 8414 + DCR + PKCE S256) and direct PAT Bearer auth.
- **Mind Maps & Auto-Laid-Out Swimlane Flowcharts**: 8 cohesive MCP tools supporting 7 mind map structure families (24 themes), cross-department swimlanes, grouped architecture blocks, Mermaid import, real-time Yjs browser sync, public `<iframe>` embeds, and PNG/Markdown/Mermaid export.
- **Local Stdio & Browser PKCE CLI**: `npx -y @gimimind/mcp-server login / whoami / logout` for developers who prefer local Stdio transport.

## 亮点速览

- **免装 Node.js 远程一键连接**：复制 `https://mind.zdxblog.cn/mcp-server` 即可在 Claude / Cursor 自动弹窗授权，在 Cherry Studio / Dify / Coze 填入 Bearer PAT 即用。
- **思维导图 + 跨部门泳道流程图**：8 个核心工具 + 3 个目录资源 + 3 个内置 Prompt + 配套 `SKILL.md`，支持浏览器实时协作同步与高清导出。
- **保留完整本地 Stdio CLI**：支持 `npx -y @gimimind/mcp-server login` 一键浏览器 PKCE 登录。
```

---

### 4. 即刻（短平快产品体）

> 给 GimiMind 做了个不用装 Node.js、不用敲命令的远程 MCP 🎉
>
> 只要把 `https://mind.zdxblog.cn/mcp-server` 贴进 Claude 或 Cursor，弹框点一下同意授权，AI 就能直接帮你画出**可拖拽微调的思维导图和跨部门泳道流程图**，改完浏览器画布实时同步，还能一键生成 iframe 嵌进飞书/Notion，别人点一下就能复制到自己工作台。
>
> 消耗的是你自己的 AI 客户端额度，GimiMind 这边 0 额外收费。
> 接入指南：https://mind.zdxblog.cn/mcp

---

### 5. 小红书（大众效率社区）

**标题**（3 选 1）：
- `不用装代码环境！Claude 直接帮我画出跨部门泳道图，还能拖拽改！`
- `写方案/画流程图的打工人狂喜：复制 1 个链接，AI 秒出可编辑思维导图`
- `告别丑哭的文字流程图！30 秒把 AI 接进免费在线画图工作台`

**正文结构**：
- **开头痛点**：让 AI 画流程图，给的总是密密麻麻的 Mermaid 代码，文字重叠改不动、放 PPT 里老板直摇头…
- **解决方案（30 秒 3 步，0 代码）**：
  1. 复制一个远程链接：`https://mind.zdxblog.cn/mcp-server`
  2. 打开 Claude 设置 → Connectors → 粘贴链接（用 Cherry Studio 也能直接填）
  3. 弹窗登录 GimiMind 点同意，直接发需求：“帮我画一张包含用户、运营、研发、财务 4 个部门的退款审批泳道流程图”
- **核心亮点**：
  - 不用装 Node.js、不用开黑框终端
  - 生成后直接进云端画布，想拖哪拖哪，还能一键导出高清图 / XMind / PPT
  - 不多花一分钱，用的是你原本的 AI 额度
- **标签**：`#AI效率工具 #思维导图 #流程图 #产品经理日常 #Claude #MCP #打工人神器`

---

### 6. 微信公众号（深度种草长文骨架）

- **标题**：`别再手画流程图了：粘贴一个链接，让 Claude / Cursor 直接帮你画出可编辑泳道图与思维导图`
- **结构**：
  1. **场景共鸣**：PRD 拆解、跨部门协作泳道图、代码架构梳理，手动画图 2 小时、改需求又 1 小时；Mermaid 虽然快但无法精细微调和汇报演说。
  2. **为什么以前 MCP 用不起来**：需要装 Node.js、配命令行环境变量，非技术同学直接劝退。
  3. **0 门槛新玩法演示**：截图展示 Claude Connectors 贴入 `https://mind.zdxblog.cn/mcp-server` → 授权确认页点同意 → 30 秒产出带泳道和分区框的流程图。
  4. **3 个高频实战案例**：直接复用下方 3 个演示 Prompt，展示「AI 生成 → 浏览器实时微调 → 嵌入飞书/Notion → 读者一键保存到自己工作台」闭环。
  5. **文末入口**：引导点击阅读原文直达 `https://mind.zdxblog.cn/mcp`。

---

## 三、3 个高视觉冲击力演示 Prompt 脚本

### 演示 1：代码库秒变分层架构流程图（开发者最爱 · Cursor / Claude）

> **录制建议**：左右分屏——左边 Cursor/Claude 对话框，右边打开 GimiMind 画布，录下“生成 → 追问增量修改 → 画布实时刷新”全过程。

```text
请先扫描当前仓库的目录结构和核心调用链路，然后使用 GimiMind MCP（gimimind_create_flowchart）画一张从左到右（direction: "LR"）的系统分层架构图：
1. 使用 groups 分区框清晰划分「客户端与接入层」「核心业务服务层」「异步与数据存储层」3 个区域；
2. 节点按组件类型选用语义化形状（user / mobilePhone / server / subprocess / database / cloud），主调用链路用实线、异步消息与回调通知用虚线并标明协议或动作；
3. 生成后同时调用 gimimind_share_diagram 开启公开只读分享，给我编辑链接和高清 PNG 预览。
```

**第二轮追问（演示 Yjs 实时无刷新增量更新）**：
```text
帮我在这张架构图的接入层补充一个「限流与 WAF 网关」节点插在客户端和 API 网关之间，并把风控审计异步写入队列用虚线连到数据层，记得开启 autoRelayout 保持排版整洁。
```

---

### 演示 2：跨部门业务泳道流程图（产品 / 运营 / 项目管理最炸裂）

> **录制建议**：展示 AI 一句话直接输出 4 条对齐泳道 + 菱形决策分叉 + 红色/虚线异常回退路径，对比手画 Visio/ProcessOn 的耗时。

```text
请用 GimiMind MCP（gimimind_create_flowchart）画一张「电商大促下单、风控审核、支付履约与异常退款」跨部门纵向泳道流程图（swimlane.orientation: "vertical"）：
1. 划分 4 条泳道：用户端、订单中心、风控引擎、支付与财务；
2. 完整覆盖：提交订单 → 库存预占 → 风控实时评分（菱形判断：低风险直通 / 中风险人工复核 / 高风险拦截取消）→ 发起支付 → 支付回调更新状态 → 履约发货；
3. 用虚线标出「支付超时释放库存」和「审核驳回原路退款」两条异常回退分支，并在关键风险节点旁加一条 stickyNote 标注 SLA 要求；
4. 直接给我 GimiMind 编辑链接，方便我打开直接拖拽和开会演说。
```

---

### 演示 3：长文档 / Mermaid 升级可编辑画布 + 文档嵌入回流（内容创作者 & 团队协作）

> **录制建议**：把一段凌乱的 Mermaid 或会议纪要丢给 AI → 瞬间升级成带 24 套主题与任务复选框的 GimiMind 云端图 → 复制 `<iframe>` 嵌进飞书/Notion → 演示访客点击「保存到工作台」一键复制成自己的可编辑副本。

```text
我下面有一段旧的 Mermaid 流程图草稿（排布很乱且没法直接给老板汇报）。请你：
1. 调用 GimiMind MCP（gimimind_create_flowchart）把这段 Mermaid 转成可编辑的 GimiMind 工程流程图；
2. 再基于同一主题用 gimimind_create_mindmap 补充一张「Q3 落地行动计划」逻辑图（logicChart-defaultSkeleton + aurora-0 主题），把核心交付项标成待办任务（isTask: true）并打上 P0/P1 标签；
3. 为两张图都生成公开分享链接和可嵌入飞书/Notion 的 iframe 代码。

```mermaid
flowchart LR
    A[收集用户反馈] --> B{是否高频痛点}
    B -->|是| C[立项评审]
    B -->|否| D[进入需求池]
    C --> E[方案设计与排期]
    E --> F[研发联调]
    F --> G[灰度发布]
    G --> H[数据复盘]
```
```
