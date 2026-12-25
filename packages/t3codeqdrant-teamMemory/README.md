# t3codeqdrant-teamMemory

Self-contained Qdrant-backed persistent team memory, semantic AST symbol search, local JS/TS call graph (`explore_code`), and Live Session dashboard for [T3 Code](https://github.com/pingdotgg/t3code).

## Prerequisites

- Node.js `>= 20`
- A running Qdrant instance (default: `http://127.0.0.1:6333`)
- T3 Code Desktop or CLI (`~/.t3`)

## Installation

```bash
bash packages/t3codeqdrant-teamMemory/install.sh
```

What the installer does:
1. Installs the package to `~/.t3/qdrant-team-memory` (respects `T3CODE_HOME`).
2. Backs up `~/.t3/userdata/settings.json` to `settings.json.bak-qdrant-tm` and registers `mcpServers["t3codeqdrant-teammemory"]` using T3 Code's native stdio transport schema (`enabled: true`, `transport: { type: "stdio", command, args: [], env: [] }`).
3. If `agyqdrant-teamMemory` is installed under `~/.gemini/config/plugins/agyqdrant-teamMemory` and T3 Code has Antigravity provider profiles under `~/.t3/userdata/providers/antigravity/*/config/`, symlinks and enables `agyqdrant-teamMemory` inside those profiles so Antigravity threads in T3 Code also receive full lifecycle hooks (`SessionStart`, `PreInvocation`, Read Guard, and post-edit indexing).
4. Installs `explore`, `handoff`, and `configure` skills to `~/.t3/skills/`.
5. Preserves any existing `~/.config/qdrant-team-memory/config.json` and restarts a running Config Web UI daemon.

> OpenCode and Codex providers launched inside T3 Code continue to read their native `~/.config/opencode/` and `~/.codex/` configurations automatically.

## Verification

1. Restart T3 Code Desktop or `t3 serve`.
2. Open **Settings → MCP servers** in T3 Code and confirm `t3codeqdrant-teammemory` is listed and enabled.
3. Open the Live Dashboard at `http://127.0.0.1:8769` to check **Settings → Running plugins → T3 Code**, Qdrant status, and `allow.txt` workspace folders.

## Uninstall

```bash
bash ~/.t3/qdrant-team-memory/uninstall.sh
```
