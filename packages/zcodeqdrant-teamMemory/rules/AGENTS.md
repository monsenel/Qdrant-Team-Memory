# Global Token & Memory Rules (`zcodeqdrant-teamMemory`)

1. **Use injected context & symbol search first:** Read the `SessionStart` brief and `UserPromptSubmit` code hints before opening full files.
2. **MCP tools (`zcodeqdrant-teammemory`):**
   - `get_repo_context` — `{"repo_path": "..."}` (repo map + recent memories)
   - `search_code` — `{"repo_path": "...", "query": "...", "top_k": 5}` (semantic symbol search)
   - `get_symbol` — `{"repo_path": "...", "file_path": "<rel>", "symbol_name": "..."}` (file outline or numbered symbol slice)
   - `index_repo` — `{"repo_path": "..."}`
   - `search_memory` — `{"repo_path": "...", "query": "...", "kind": "", "top_k": 5}`
   - `save_memory` — `{"repo_path": "...", "content": "...", "kind": "decision|rejected_approach|gotcha|handoff|architecture", "supersedes_id": ""}`
   - `configure_team_memory` — inspect/update Qdrant settings, toggle or adjust rules/RTK/line thresholds globally or per-session (`scope: "global"|"session"`, `session_id`, `rules_enabled`, `rtk_enabled`, `large_file_max_lines`, `large_file_block`, `reset_session`), or get Config Web UI URL (`http://127.0.0.1:8769`).
3. **Avoid duplicate & oversized reads:** Use `get_symbol` or `offset`/`limit` on large files (>400 lines).
4. **Crisp memories:** Keep `save_memory` entries to 1–3 factual sentences; save a `handoff` before ending long multi-phase tasks.
