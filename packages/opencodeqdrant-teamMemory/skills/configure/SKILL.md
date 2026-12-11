---
name: qdrant-team-memory-configure
description: Inspect or update opencodeqdrant-teamMemory Qdrant URL, API key, embedding backend, allowlist folders, or open the Config Web UI (http://127.0.0.1:8769).
---

# Configure `opencodeqdrant-teamMemory`

1. Call MCP tool `qdrant-teammemory` → `configure_team_memory`:
   - Pass `{}` to inspect current settings, Qdrant connectivity, and the live **Config Web UI URL** (`http://127.0.0.1:8769`).
   - Or pass `qdrant_url`, `qdrant_api_key`, `embed_provider` (`auto|ollama|openai|builtin`), `ollama_url`, `ollama_model`, or `test_only: true`.
2. Direct the user to open `http://127.0.0.1:8769` in their browser to manage Qdrant settings, `allow.txt` folders, repositories, or memories.
3. To start the Config Web UI manually outside a session, run:
   `node ~/.config/opencode/qdrant-team-memory/bin/config-ui.mjs`
