# `zcodeqdrant-teamMemory`

Self-contained Qdrant-backed **persistent team memory**, **semantic symbol search**, **ZCode lifecycle hooks** (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`), and a **Live Session Telemetry & Config Web UI** (`http://127.0.0.1:8769`).

Shares the exact same `~/.config/qdrant-team-memory/` configuration, `allow.txt`, Qdrant collections (`code_chunks`, `team_memories`), and live telemetry stream with Antigravity, Codex, OpenCode, and DeepSeek Harness.

## Installation

```sh
cd zcodeqdrant-teamMemory
chmod +x install.sh
./install.sh
```

Then restart **ZCode Desktop** and confirm `zcodeqdrant-teammemory` is connected under **Settings → MCP**.

### What `./install.sh` Configures Safely
- Copies the runtime into `~/.zcode/qdrant-team-memory/`.
- Backs up `~/.zcode/cli/config.json` to `config.json.bak-zcodeqdrant`, registers the `zcodeqdrant-teammemory` stdio MCP server under `mcp.servers`, and enables `SessionStart`, `UserPromptSubmit`, `PreToolUse` (`Bash|Read`), and `PostToolUse` (`Write|Edit|ApplyPatch`) process hooks under `hooks.events`.
- Installs `/qdrant-team-memory-handoff` and `/qdrant-team-memory-configure` skills into `~/.zcode/skills/`.
- Appends a marked rules block into `~/.zcode/AGENTS.md` without modifying your existing instructions.

## Clean Uninstall

```sh
~/.zcode/qdrant-team-memory/uninstall.sh
```
