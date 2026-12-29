# Changelog

All notable changes to `@gimimind/mcp-server` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-29

### Added

- Initial release of `@gimimind/mcp-server` (Stdio MCP Server + CLI + reserved Streamable HTTP entry).
- Browser PKCE login workflow (`login`), account inspection (`whoami`), and remote/local revocation (`logout`).
- 8 MCP tools:
  - `gimimind_create_mindmap`
  - `gimimind_create_flowchart`
  - `gimimind_edit_mindmap`
  - `gimimind_edit_flowchart`
  - `gimimind_get_diagram`
  - `gimimind_list_diagrams`
  - `gimimind_share_diagram`
  - `gimimind_export_diagram`
- 3 MCP resources: `gimimind://catalog/structures`, `gimimind://catalog/themes`, `gimimind://catalog/flowchart-shapes`.
- 3 MCP prompts: `codebase-to-architecture`, `doc-to-mindmap`, `process-to-swimlane`.
- Bundled Agent skill at `skill/gimimind-diagram/SKILL.md`.
