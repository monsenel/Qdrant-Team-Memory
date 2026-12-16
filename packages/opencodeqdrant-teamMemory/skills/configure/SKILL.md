---
name: qdrant-team-memory-configure
description: Inspect or update opencodeqdrant-teamMemory Qdrant URL, API key, embedding backend, allowlist folders, or open the Config Web UI (http://127.0.0.1:8769).
---

# Configure `opencodeqdrant-teamMemory`

1. Call MCP tool `qdrant-teammemory` → `configure_team_memory`:
   - Pass `{}` to inspect current settings, Qdrant connectivity, and the live **Config Web UI URL** (`http://127.0.0.1:8769`).
   - Pass `qdrant_url`, `qdrant_api_key`, `embed_provider` (`auto|ollama|openai|builtin`), `ollama_url`, `ollama_model`, or `test_only: true`.
   - To change or disable rules/RTK for the **whole plugin** (`scope: "global"`, default) or **current session only** (`scope: "session"`, session ID auto-injected when called via OpenCode):
     - `rules_enabled` (`boolean`), `rtk_enabled` (`boolean`), `large_file_block` (`boolean`), `large_file_max_lines` (`integer`, default `400`, `0` disables), `duplicate_read_block` (`boolean`), `duplicate_window_steps` (`integer`, default `48`, `0` disables), `handoff_nudge_steps` (`integer`, default `120`), `hooks` (partial object), `reset_session: true`.
2. Direct the user to open `http://127.0.0.1:8769` in their browser to manage global/per-session rules, Qdrant settings, `allow.txt` folders, repositories, or memories.
3. To start the Config Web UI manually outside a session, run:
   `node ~/.config/opencode/qdrant-team-memory/bin/config-ui.mjs`
