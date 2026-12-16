# Team Memory guidance for Antigravity

1. **Use injected context & symbol pointers first:** Read the `SessionStart` brief and `[team-memory code hints]` first before calling `read_file`.
2. **MCP cheat sheet (`call_mcp_tool` with `ServerName: "agyqdrant-teamMemory_qdrant"` when installed as a plugin, or `"qdrant"` if registered globally):**
   - `get_repo_context` — `{"repo_path": "..."}` (repo map + recent memories)
   - `search_code` — `{"repo_path": "...", "query": "...", "top_k": 5}` (AST symbol search)
   - `get_symbol` — `{"repo_path": "...", "file_path": "<rel>", "symbol_name": "..."}` (AST outline if `symbol_name` omitted, or exact lines)
   - `index_repo` — `{"repo_path": "..."}`
   - `search_memory` — `{"repo_path": "...", "query": "...", "kind": "", "top_k": 5}`
   - `save_memory` — `{"repo_path": "...", "content": "...", "kind": "decision|rejected_approach|gotcha|handoff|architecture", "supersedes_id": ""}`
   - `configure_team_memory` — inspect/update Qdrant settings, toggle or adjust rules/RTK/line thresholds globally or per-session (`scope: "global"|"session"`, `session_id`, `rules_enabled`, `rtk_enabled`, `large_file_max_lines`, `large_file_block`, `reset_session`), or get the Web Config UI URL (`http://127.0.0.1:8769`).
3. **Avoid full-file & duplicate reads:** Call `get_symbol` before reading large files; use targeted `StartLine`/`EndLine` ranges only when editing.
4. Keep saved memories to 1–3 factual sentences. Use a handoff to record verified work, any blocker, and the next step when switching sessions.
