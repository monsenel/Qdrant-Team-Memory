# `opencodeqdrant-teamMemory`

Self-contained Qdrant-backed **persistent team memory**, **semantic symbol search**, **OpenCode v2 plugin hooks** (`tool.execute.before` Read & Bash File-Dump Guard, `tool.execute.after` embedded RTK output compression & incremental Qdrant re-indexing, `chat.message` 400-char brief / 320-char deduplicated code hints / handoff nudges), and a **Live Session Telemetry & Config Web UI** (`http://127.0.0.1:8769`).

Shares the exact same `~/.config/qdrant-team-memory/` configuration, `allow.txt`, Qdrant collections (`code_chunks`, `team_memories`), and live telemetry stream with Antigravity, Codex, and DeepSeek Harness.

## Installation

```sh
cd opencodeqdrant-teamMemory
chmod +x install.sh
./install.sh
```

Then restart **OpenCode Desktop / CLI**.

## Upgrades & OpenCode UI Persistence

- **Survives OpenCode CLI & UI upgrades:** OpenCode CLI (`~/.opencode/bin/`) and OpenCode Desktop UI (`~/.config/ai.opencode.desktop/cli/`) store their app binaries separately from your user config. Plugins (`~/.config/opencode/plugins/opencodeqdrant-teamMemory.js`), MCP config (`~/.config/opencode/opencode.json` under `mcp["qdrant-teammemory"]`), skills, `AGENTS.md`, and shared Qdrant settings (`~/.config/qdrant-team-memory/`) stay untouched when you install or upgrade OpenCode Desktop or CLI.
- **Upgrading the plugin itself:** Re-run `bash install.sh` from a new archive or checkout to refresh the plugin files in `~/.config/opencode/qdrant-team-memory/` without overwriting `~/.config/qdrant-team-memory/config.json` or `allow.txt`.
- **Verify live wiring:**
  - `opencode mcp list` should show `✓ qdrant-teammemory  connected`.
  - `opencode debug config` should include `mcp["qdrant-teammemory"]` with `"type": "local"`.
  - `~/.local/share/opencode/log/opencode.log` should show `message="mcp connected" server=qdrant-teammemory tools=7` and `msg="loading plugin" id=.../opencodeqdrant-teamMemory.js` after restarting OpenCode.

## Clean Uninstall

```sh
~/.config/opencode/qdrant-team-memory/uninstall.sh
```
