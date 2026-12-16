---
name: configure
description: Inspect or update agyqdrant-teamMemory Qdrant URL, API key, embedding backend, allowlist folders, or launch the local Config Web UI page.
---

# Configure `agyqdrant-teamMemory`

Use this skill when the user wants to configure Qdrant, embedding settings, allowlist folders, or change/disable plugin rules & RTK (either for the whole plugin or just the current session):

1. Call `call_mcp_tool` (`ServerName: "agyqdrant-teammemory_qdrant"` when installed as a plugin, or `"qdrant"` if registered globally, `ToolName: "configure_team_memory"`):
   - Pass `{}` to inspect current settings, Qdrant health, and the live **Config Web UI URL** (default `http://127.0.0.1:8769`).
   - Or pass connection/embedding settings (`qdrant_url`, `qdrant_api_key`, `embed_provider`, `ollama_url`, `ollama_model`, `test_only: true`).
   - To change or disable rules/RTK for the **whole plugin** (`scope: "global"`, default) or **current session only** (`scope: "session"`, passing your Antigravity Conversation ID as `session_id` when available, or omit to target the latest active session):
     - `rules_enabled` (`boolean`): master switch to enable/pause all rules and hooks.
     - `rtk_enabled` (`boolean`): enable/disable RTK command rewriting and embedded output compression.
     - `large_file_block` (`boolean`) and `large_file_max_lines` (`integer`, default `400`, e.g. `4000`; `0` disables large-file blocking).
     - `duplicate_read_block` (`boolean`) and `duplicate_window_steps` (`integer`, default `48`; `0` disables duplicate blocking).
     - `handoff_nudge_steps` (`integer`, default `120`).
     - `hooks` (`object`): partial map of `sessionBrief`, `codeHints`, `readGuard`, `bashReadGuard`, `rtkRewrite`, `postEditIndex`, `handoffNudge`.
     - `reset_session: true`: revert the target session back to global defaults.
2. Direct the user to open the Config Web UI URL in their browser (`http://127.0.0.1:8769`) to visually edit global or per-session rules (Configuration scope switcher & Live Session quick controls), `allow.txt`, repositories, or memories.
3. If the standalone Config UI isn't running yet, they can also launch it anytime with:
   `node ~/.gemini/config/plugins/agyqdrant-teamMemory/bin/config-ui.mjs`
