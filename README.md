# @gimimind/mcp-server

**English** | [简体中文](./README.zh-CN.md)

Turn any AI conversation into **editable cloud mind maps** and **auto-laid-out cross-department swimlane flowcharts** in [GimiMind](https://mind.zdxblog.cn) — with **zero extra AI credits** and **zero local setup**.

- **Zero-Install Remote MCP URL**: `https://mind.zdxblog.cn/mcp-server` (Streamable HTTP + OAuth 2.1)
- **Setup Hub**: https://mind.zdxblog.cn/mcp
- **Personal Access Tokens**: https://mind.zdxblog.cn/account/tokens
- **Repository**: https://github.com/zhengxuan0601/gmind-map-mcp

## Why GimiMind MCP?

- **Zero-Install Remote Connection (No Node.js, No Terminal)**: Paste one URL into Claude or Cursor and sign in via browser OAuth 2.1 — ideal for both non-developers and engineers.
- **Beyond Static Mermaid**: AI creates structured **mind maps** (7 structure families, 24 theme families) and **flowcharts** (cross-functional **swimlanes**, **groups**, smart orthogonal port routing, and Mermaid import) that land directly in an editable, Yjs real-time collaborative canvas.
- **Live Canvas Sync & One-Click Embed**: Edits made by AI update your open browser tab in real time, and can be shared or embedded via `<iframe>` into Notion, Feishu, blogs, or docs (with one-click copy-to-workspace for readers).
- **Zero Extra LLM Cost**: Reasoning runs on your own AI client quota; GimiMind handles deterministic layout, canvas sync, sharing, and high-DPI export.

---

## Option 1: Remote MCP One-Click Connect (Recommended — No Node.js Required)

**Remote Server URL:**

```text
https://mind.zdxblog.cn/mcp-server
```

### Claude (Web & Desktop)

1. Open **Settings → Connectors → Add custom connector**.
2. Name it `GimiMind` and paste `https://mind.zdxblog.cn/mcp-server`.
3. Click **Add** — Claude discovers GimiMind's OAuth 2.1 metadata automatically and opens the GimiMind sign-in & consent page.

### Cursor

Add to `~/.cursor/mcp.json` (or project `.cursor/mcp.json`), then click Connect in **Settings → MCP** to complete browser OAuth sign-in:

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

Create a Personal Access Token (`gm_pat_...`) in [Account → MCP Tokens](https://mind.zdxblog.cn/account/tokens), select **Streamable HTTP**, and pass:

- **URL**: `https://mind.zdxblog.cn/mcp-server`
- **Header**: `Authorization: Bearer gm_pat_your_token_here`

---

## Option 2: Local Stdio Mode (Optional for Developers, Node.js >= 20)

### 1. Authenticate via Browser PKCE Login

```bash
npx -y @gimimind/mcp-server login
```

Credentials are stored locally at `~/.gimimind/credentials.json` (`0600` on POSIX). You can also inspect or revoke anytime:

```bash
npx -y @gimimind/mcp-server whoami
npx -y @gimimind/mcp-server logout
```

Or pass `GIMIMIND_API_TOKEN` via environment variable (takes precedence over `~/.gimimind/credentials.json`).

File credentials are bound to their issuing API base URL, including the path. A different endpoint requires a separate login or an explicit environment token. Use a separate `GIMIMIND_CREDENTIALS_PATH` for each deployment. Logging out an environment token leaves the file credential untouched.

Browser login requires a matching server that accepts POST requests for both `/open/auth/stream` and `/open/auth/status`. Upgrade the CLI and API together. Verifiers are never passed in query strings.

The browser can narrow the requested scopes and set the token lifetime to 30 days, 90 days (default), or no expiration. The CLI must redeem the approval within 60 seconds and before the five-minute login deadline. Only redemption issues a token. If saving it fails, the CLI attempts to revoke it and reports any cleanup failure.

### 2. Configure Your Client

**Cursor / Claude Desktop / Antigravity / Cherry Studio (`mcp.json`):**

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

**Codex (`~/.codex/config.toml`):**

```toml
[mcp_servers.gimimind]
command = "npx"
args = ["-y", "@gimimind/mcp-server"]
```

---

## Capabilities

### 8 MCP Tools

| Tool | Description |
| :--- | :--- |
| `gimimind_create_mindmap` | Create a cloud mind map from structured `tree` JSON or `markdown` (7 structure families, 24 theme families). |
| `gimimind_create_flowchart` | Create an auto-laid-out flowchart or cross-department swimlane diagram from declarative `nodes`/`edges`/`swimlane`/`groups` or `mermaid`. |
| `gimimind_edit_mindmap` | Atomic batch incremental edits (`add`, `rename`, `move`, `delete`, `update`, `theme`, `structure`, `summary`, `outBorder`, `relate`, `dryRun`) with Yjs real-time sync. |
| `gimimind_edit_flowchart` | Atomic batch flowchart edits (`addNode`, `updateNode`, `deleteNode`, `addEdge`, `updateEdge`, `deleteEdge`, lanes, groups, `autoRelayout`). |
| `gimimind_get_diagram` | Read compact diagram outline (reads live Yjs collaboration state first). |
| `gimimind_list_diagrams` | Search and paginate diagrams in your GimiMind workspace. |
| `gimimind_share_diagram` | Enable or update public sharing and return `shareUrl`, `?embed=1` `embedUrl`, and `<iframe>` `embedHtml`. |
| `gimimind_export_diagram` | Export as `markdown`, `mermaid`, `.gmind` `json`, or high-DPI `png` (returns MCP `image` + `text` blocks). |

### 3 MCP Resources & 3 MCP Prompts

- **Resources**: `gimimind://catalog/structures`, `gimimind://catalog/themes`, `gimimind://catalog/flowchart-shapes`
- **Prompts**: `codebase-to-architecture`, `doc-to-mindmap`, `process-to-swimlane`
- **Bundled Agent Skill**: `skill/gimimind-diagram/SKILL.md` (copy into `.agents/skills/` or `~/.codex/skills/` for structure/theme selection rules and read-before-edit discipline).

---

## Self-Hosting Streamable HTTP Mode

```bash
npx -y @gimimind/mcp-server --http
```

- Endpoints: `/mcp` and `/mcp-server` (configurable via `GIMIMIND_MCP_PATH`), health check at `GET /health`.
- Unauthenticated requests return HTTP `401` with `WWW-Authenticate: Bearer resource_metadata="https://mind.zdxblog.cn/.well-known/oauth-protected-resource"`.
- Supports `GIMIMIND_MCP_HOST`, `GIMIMIND_MCP_PORT`, `GIMIMIND_MCP_PATH`, `GIMIMIND_API_BASE_URL`, `GIMIMIND_OAUTH_RESOURCE_METADATA_URL`, `GIMIMIND_MCP_CORS_ORIGIN`, `GIMIMIND_MCP_MAX_BODY_BYTES`.

## License

[MIT](./LICENSE)
