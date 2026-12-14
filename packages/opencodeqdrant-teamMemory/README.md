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

## Clean Uninstall

```sh
~/.config/opencode/qdrant-team-memory/uninstall.sh
```
