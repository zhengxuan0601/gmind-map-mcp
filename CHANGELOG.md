# Changelog

All notable changes to `@gimimind/mcp-server` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.2] - 2027-01-02

- Added C3 free topics, canvas areas, matrix and flowchart containers, full geometry and line editing with capability discovery.
- Verified C1–C3 compatibility, collaboration, exact undo, and disabled-feature rollback. Preserved account-scoped image upload while enforcing target-document write permission and asset ownership.
- Preserved the legacy flat swimlane indexing hotfix. Large edits and PDF instability remain separate deployment risks.

## [0.3.1] - 2027-01-01

- Includes the previously unreleased V0.3 implementation and independent review, plus C1 and C2 canvas capabilities.
- Added capability-discovered canvas specifications, rich-text runs, safe Markdown comments, validated node media, and individually editable annotations, summaries, boundaries and relationships.
- Added isolated two-instance and browser validation for feature-gated C1/C2 operations, authorization, reversible edits, and backward compatibility. New capabilities remain opt-in.

- Added permission-filtered node search, task filters, statistics and task-aware outlines.
- Added change and snapshot comparison, conditional undo and previewed composition into new documents.
- Added private file sessions, cancellable conversion jobs, PDF text drafts and XMind workbook exchange.
- See [deployment, verification and rollback](deploy/v03.md) before enabling any new features.

## [0.2.1] - 2026-12-31

- Added reproducible capacity, long-running mixed read/write and recovery acceptance evidence for V0.2.
- Validated the companion server's Yjs snapshot consistency, cache reclamation, and reduced large-diagram text-edit write amplification.
- Documented staged rollout, capacity limits, remaining risks, and rollback guidance; large-diagram editing remains opt-in.

## [0.2.0] - 2026-12-30

- Strict nested input contracts, typed tool results and capability discovery. Requires SDK 1.32.3 or later.
- Versioned previews and idempotent submissions for both diagram types. Missing revisions produce previews only. Legacy clients may discard flowchart dryRun. Upgrade before editing.
- Shared and multi-sheet discovery, folder management, partial reads and bounded edits of existing large diagrams.
- Public link inspection, explicit updates, rotation and revocation. Ensure refuses permission changes.
- Synced 107 flowchart shapes with semantic selection hints and updated default flowchart skeleton (`flowchart-defaultSkeleton`).

## [0.1.0] - 2026-12-29

### Added

- **Remote Streamable HTTP MCP + OAuth 2.1 (`--http`)**:
  - Zero-install remote endpoint support (`https://mind.zdxblog.cn/mcp-server`) with RFC 9728 `WWW-Authenticate` `resource_metadata` 401 challenge for Claude, Cursor, and OAuth-capable clients.
  - Direct `Authorization: Bearer gm_pat_...` support for Cherry Studio, Dify, Coze, and n8n with short-lived token verification caching.
  - Production hardening: 2MB request body limit (`413`), strict JSON validation (`400`), CORS headers & `OPTIONS` preflight, structured `stderr` logs, `GET /health`, graceful `SIGINT`/`SIGTERM` shutdown, plus Nginx / PM2 / Docker deployment templates.
- **Local Stdio MCP Server & CLI**:
  - Browser PKCE login (`login`), account inspection (`whoami`), remote/local revocation (`logout`), and `GIMIMIND_API_TOKEN` env override.
- **8 MCP Tools**:
  - `gimimind_create_mindmap`
  - `gimimind_create_flowchart`
  - `gimimind_edit_mindmap`
  - `gimimind_edit_flowchart`
  - `gimimind_get_diagram`
  - `gimimind_list_diagrams`
  - `gimimind_share_diagram`
  - `gimimind_export_diagram`
- **3 MCP Resources**: `gimimind://catalog/structures`, `gimimind://catalog/themes`, `gimimind://catalog/flowchart-shapes`.
- **3 MCP Prompts**: `codebase-to-architecture`, `doc-to-mindmap`, `process-to-swimlane`.
- **Bundled Agent Skill**: `skill/gimimind-diagram/SKILL.md`.
- **Bilingual Documentation**: English `README.md` and Chinese `README.zh-CN.md`.
