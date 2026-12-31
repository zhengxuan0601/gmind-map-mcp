# @gimimind/mcp-server

[English](./README.md) | **简体中文**

让任意 AI 客户端直接为你画出**可拖拽编辑的云端思维导图**与**自动排版跨部门泳道流程图**，实时同步至 [GimiMind](https://mind.zdxblog.cn) 工作台——**免装 Node.js 远程一键连接，零额外 AI 费用**。

- **免安装远程 MCP 地址**：`https://mind.zdxblog.cn/mcp-server`（Streamable HTTP + OAuth 2.1）
- **MCP 接入中心**：https://mind.zdxblog.cn/mcp
- **个人访问令牌（PAT）管理**：https://mind.zdxblog.cn/account/tokens
- **GitHub 仓库**：https://github.com/zhengxuan0601/gmind-map-mcp

## 核心卖点

- **0 门槛远程一键连接（免装 Node.js、0 终端命令）**：在 Claude 或 Cursor 中复制粘贴一个远程地址即可自动弹出 GimiMind 登录授权框，非开发者也能 30 秒完成接入。
- **超越静态 Mermaid 的可编辑图表**：原生支持 **7 大思维导图结构族（24 套主题）** 与 **跨部门泳道流程图（Swimlane + 分区框 Group + 自动正交布线 + Mermaid 直接导入升级）**，生成即落入云端画布，支持拖拽微调、多人实时协作、演说演示与导出 PNG/SVG/XMind/PPTX。
- **实时画布同步 + 文档嵌入回流**：AI 增量修改会通过 Yjs 实时推送到已打开的浏览器画布；一键生成分享链接与 `<iframe>` 嵌入代码，支持嵌入飞书、Notion、博客与文档，访客还可一键复制副本到自己的工作台。
- **零额外大模型费用**：模型推理走你自己的 AI 客户端额度，GimiMind 仅提供确定性排版、云端同步、分享与导出能力。

---

## 方式一：远程 MCP 一键连接（免装 Node.js，推荐）

**远程服务地址：**

```text
https://mind.zdxblog.cn/mcp-server
```

### Claude（网页版 / 桌面版）

1. 打开 **Settings → Connectors → Add custom connector**。
2. 名称填写 `GimiMind`，Remote MCP server URL 粘贴 `https://mind.zdxblog.cn/mcp-server`。
3. 点击添加后会自动弹出 GimiMind 登录授权页，点击「同意授权」即可开始对话画图。

### Cursor

写入 `~/.cursor/mcp.json`（或项目根目录 `.cursor/mcp.json`），在 **Settings → MCP** 中点击连接并完成浏览器 OAuth 授权：

```json
{
  "mcpServers": {
    "gimimind": {
      "url": "https://mind.zdxblog.cn/mcp-server"
    }
  }
}
```

### Cherry Studio / Dify / Coze / n8n

前往 [账号中心 → MCP 令牌](https://mind.zdxblog.cn/account/tokens) 创建个人访问令牌（`gm_pat_...`），传输类型选择 **Streamable HTTP**：

- **URL**：`https://mind.zdxblog.cn/mcp-server`
- **Header**：`Authorization: Bearer gm_pat_替换为你的个人访问令牌`

---

## 方式二：本地命令行模式（Stdio / npx，开发者可选，需 Node.js >= 20）

### 1. 浏览器 PKCE 一键登录

```bash
npx -y @gimimind/mcp-server login
```

凭证会以受限权限保存至 `~/.gimimind/credentials.json`。随时可查看账号或注销：

```bash
npx -y @gimimind/mcp-server whoami
npx -y @gimimind/mcp-server logout
```

也可以在 CI / 容器中通过 `GIMIMIND_API_TOKEN` 环境变量传入 PAT（优先级高于本地凭证文件）。

### 2. 写入客户端配置

**Cursor / Claude Desktop / Antigravity / Cherry Studio（`mcp.json`）：**

```json
{
  "mcpServers": {
    "gimimind": {
      "command": "npx",
      "args": ["-y", "@gimimind/mcp-server"]
    }
  }
}
```

**Codex（`~/.codex/config.toml`）：**

```toml
[mcp_servers.gimimind]
command = "npx"
args = ["-y", "@gimimind/mcp-server"]
```

---

## V0.3 检索、历史和文件

先用 `gimimind_get_capabilities` 核对 03A 至 03E。用 `query_tasks` 按关键词、状态和时区查任务，`search_nodes` 查正文、标签和备注。日期上限不含当天。结果不完整时指定 mindIds、mapIds 各一个并设 live=true，写入前用 `get_diagram` 读取版本。

`list_history` 区分快照和单次变更。用 `compare_history` 核对差异，`restore_history` 的 undoChange 仅撤销无冲突的变更，copySnapshot 只创建副本。`compose_mindmaps` 同样先预演，展示未解析引用并确认后提交。

`prepare_file` 申请会话，登录文件页上传。用 `import_diagram` 预演并轮询 `get_job`，确认损失后携带 planId 提交。`export_diagram` 的 PDF 与 XMind 格式须指定 mapId 和 revision，完成后登录下载。可用 `cancel_job` 取消未完成作业。PDF 导入仅提取文字。以上工具均有 gimimind_ 前缀。参见[部署与回退](deploy/v03.md)。

## V0.2 安全升级

**请先升级本地包并重启宿主。旧 MCP 可能在请求前丢掉 dryRun，导致流程图被直接修改。** 旧服务只支持导图预演。先调用 `gimimind_get_capabilities` 确认当前令牌的能力。新版写请求只进入 /open/v2，探测失败不会回退写入。未知字段、空更新、未支持的坐标以及未启用 03B 时的任务进度都会报错。

1. 用 `gimimind_list_diagrams` 指定 `scope: "all", kind: "flowchart", matchAnyMap: true`，再用 `gimimind_list_maps` 核对第二画布。使用 get_diagram 读取 mapId 和 revision。子树用 rootId，邻域用 nodeIds 和 hops。分页游标有效 5 分钟。
2. 对 edit_flowchart 或 edit_mindmap 传入原图 ID、mapId、expectedRevision 和 dryRun=true。缺版本时只预演。向用户展示 changes、warnings 和截断提示。确认后保持操作、画布、布局和版本完全一致，带 planId、dryRun=false 和提交用的新 requestId。计划保留 10 分钟。冲突后重读并重新预演。
3. 超时用 `gimimind_get_request_result` 和提交键查询，404 也可能仍在执行。只用原键原参数重放，保留期 7 天。跨调用须由宿主保存请求键。
4. `gimimind_get_share` 默认隐藏地址，显式 includeUrl=true 才读有效链接。ensure 保留原配置。更新、轮换、撤销先展示对整份文档和现有持有者的影响，确认后传 expectedShareRevision。密码和过期时间省略保留、null 清除。

[开关、迁移及联调步骤](deploy/v02.md)

## MCP 工具一览

| 工具名 | 能力说明 |
| :--- | :--- |
| `gimimind_get_capabilities` | 契约、能力、权限、配额和格式。 |
| `gimimind_get_request_result` | 查回提交结果。 |
| `gimimind_list_maps` | 按顺序列出画布。 |
| `gimimind_list_folders` | 分页定位目录。 |
| `gimimind_manage_folder` | 创建、重命名或移动本人目录。 |
| `gimimind_manage_diagram` | 重命名、移动或复制本人文档。 |
| `gimimind_get_share` | 查询分享状态与版本。 |
| `gimimind_create_mindmap` | 用树形 JSON 或 Markdown 创建思维导图（7 大结构族、24 套主题、待办/标签/备注/批注）。 |
| `gimimind_create_flowchart` | 按声明式 `nodes`/`edges`/`swimlane`/`groups` 或直接传入 `mermaid` 生成自动排版流程图与跨部门泳道图。 |
| `gimimind_edit_mindmap` | 原子批量增量编辑思维导图（增删改移、概要、外框、关联线、切主题结构、`dryRun`），Yjs 秒级同步画布。 |
| `gimimind_edit_flowchart` | 原子批量编辑流程图节点、连线、泳道与分区框，支持 `autoRelayout` 自动重排。 |
| `gimimind_get_diagram` | 读取精简图表结构大纲，优先返回协作房间最新态。 |
| `gimimind_list_diagrams` | 按关键词、图表类型和分页检索工作台图表。 |
| `gimimind_share_diagram` | 开启或更新公开分享，返回 `shareUrl`、`?embed=1` 嵌入地址与 `<iframe>` 代码。 |
| `gimimind_export_diagram` | 导出 Markdown、Mermaid、`.gmind` JSON 或高清 PNG（直接返回 MCP `image` 图块）。 |

- **3 个 Resources**：`gimimind://catalog/structures`、`gimimind://catalog/themes`、`gimimind://catalog/flowchart-shapes`
- **3 个 Prompts**：`codebase-to-architecture`、`doc-to-mindmap`、`process-to-swimlane`
- **内置 Agent Skill**：`skill/gimimind-diagram/SKILL.md`（复制到 `.agents/skills/` 或 `~/.codex/skills/` 可进一步提升结构选型与增量编辑准确率）。

---

## 自托管 Streamable HTTP 模式

```bash
npx -y @gimimind/mcp-server --http
```

- 默认监听 `/mcp` 与 `/mcp-server`（可通过 `GIMIMIND_MCP_PATH` 配置），健康检查端点 `GET /health`。
- 未认证或令牌失效时返回标准 HTTP `401` + `WWW-Authenticate: Bearer resource_metadata="https://mind.zdxblog.cn/.well-known/oauth-protected-resource"`，支持 MCP OAuth 2.1 自动发现。

## 开源协议

[MIT](./LICENSE)
