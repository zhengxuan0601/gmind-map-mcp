# @gimimind/mcp-server

Official **GimiMind MCP Server & CLI** (`@gimimind/mcp-server`).  
Connect Claude Desktop, Cursor, Codex, Antigravity, Cherry Studio, and other MCP-compatible AI clients directly to your [GimiMind](https://mind.zdxblog.cn) cloud workspace to create, incrementally edit, share, and export mind maps and auto-laid-out flowcharts (including swimlanes and groups).

- **MCP Setup Hub**: https://mind.zdxblog.cn/mcp
- **Personal Access Tokens**: https://mind.zdxblog.cn/account/tokens
- **Repository**: https://github.com/zhengxuan0601/gmind-map-mcp

## Requirements

- Node.js `>= 20`

## Quick Start

### 1. Authenticate (Recommended: Browser PKCE Login)

```bash
npx -y @gimimind/mcp-server login
```

This opens your browser to GimiMind's authorization page, securely exchanges a PKCE verifier for a Personal Access Token (PAT), saves credentials to `~/.gimimind/credentials.json` (`0600` permissions on POSIX), and prints ready-to-paste client configs.

Check current account status or log out anytime:

```bash
npx -y @gimimind/mcp-server whoami
npx -y @gimimind/mcp-server logout
```

### 2. Alternative: Manual PAT via Environment Variable

Create a token in [GimiMind Account → MCP Tokens](https://mind.zdxblog.cn/account/tokens) and set `GIMIMIND_API_TOKEN` (takes precedence over `~/.gimimind/credentials.json`):

```bash
export GIMIMIND_API_TOKEN="gm_pat_xxxxxxxx_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

### 3. Configure Your AI Client

Cursor / Claude Desktop / Antigravity / Cherry Studio (`mcp.json`):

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

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.gimimind]
command = "npx"
args = ["-y", "@gimimind/mcp-server"]
```

## Capabilities

### 8 MCP Tools

- `gimimind_create_mindmap` — Create a mind map from structured `tree` JSON or `markdown` (7 structure families, 24 theme families)
- `gimimind_create_flowchart` — Create an auto-laid-out flowchart or swimlane diagram from declarative `nodes`/`edges` or `mermaid`
- `gimimind_edit_mindmap` — Atomic batch incremental edits (`add`, `rename`, `move`, `delete`, `update`, `theme`, `structure`, `summary`, `outBorder`, `relate`, `dryRun`)
- `gimimind_edit_flowchart` — Atomic batch flowchart edits (`addNode`, `updateNode`, `deleteNode`, `addEdge`, `updateEdge`, `deleteEdge`, lanes, groups, `autoRelayout`)
- `gimimind_get_diagram` — Fetch compact diagram outline (Yjs real-time aware)
- `gimimind_list_diagrams` — Search and paginate workspace diagrams
- `gimimind_share_diagram` — Generate public `shareUrl`, `?embed=1` `embedUrl`, and `<iframe>` `embedHtml`
- `gimimind_export_diagram` — Export as `markdown`, `mermaid`, `json`, or high-DPI `png` (returns MCP `image` + `text` blocks)

### 3 MCP Resources

- `gimimind://catalog/structures`
- `gimimind://catalog/themes`
- `gimimind://catalog/flowchart-shapes`

### 3 MCP Prompts

- `codebase-to-architecture`
- `doc-to-mindmap`
- `process-to-swimlane`

### Bundled Agent Skill

This package includes a companion Agent skill at `skill/gimimind-diagram/SKILL.md` with structure/theme selection guidelines, flowchart shape conventions, and the read-before-edit incremental workflow. Copy `skill/gimimind-diagram` into your agent's skills directory (e.g. `.agents/skills/` or `~/.codex/skills/`) for higher-quality diagram generation.

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `GIMIMIND_API_TOKEN` | — | Personal Access Token (`gm_pat_...`); overrides `~/.gimimind/credentials.json` |
| `GIMIMIND_API_BASE_URL` | `https://mind.zdxblog.cn/api/v1` | Custom GimiMind Open API base URL for local or self-hosted deployments |
| `GIMIMIND_CREDENTIALS_PATH` | `~/.gimimind/credentials.json` | Custom local credentials file path |
| `GIMIMIND_DEBUG` | — | Set to `1` to emit debug logs to `stderr` (never pollutes `stdout` JSON-RPC) |
| `GIMIMIND_MCP_HOST` | `127.0.0.1` | Bind host when running experimental `--http` mode |
| `GIMIMIND_MCP_PORT` | `3100` | Bind port when running experimental `--http` mode |

## Experimental Streamable HTTP Mode

Stdio is the default and recommended transport. An experimental stateless Streamable HTTP transport is also bundled for self-hosted or remote gateway integration:

```bash
npx -y @gimimind/mcp-server --http
```

Requests to `POST /mcp` authenticate via `Authorization: Bearer <GIMIMIND_API_TOKEN>` (local `~/.gimimind/credentials.json` is intentionally disabled in HTTP mode). Health check is exposed at `GET /health`.

## Development

```bash
npm install
npm run check
npm run pack:check
```

## License

[MIT](./LICENSE)
