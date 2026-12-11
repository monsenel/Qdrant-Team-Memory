# `opencodeqdrant-teamMemory`

Self-contained Qdrant-backed **persistent team memory**, **semantic symbol search**, **OpenCode v2/v1 plugin hooks** (`execute.before` Read Guard & optional RTK compression, `execute.after` incremental Qdrant re-indexing), and a **Live Session Telemetry & Config Web UI** (`http://127.0.0.1:8769`).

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
