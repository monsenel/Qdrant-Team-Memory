# Global Token & Memory Rules (`opencodeqdrant-teamMemory`)

1. **Use repo context & symbol search first:** Before scanning whole files in an allowlisted project, call `qdrant-teammemory` MCP tools (`get_repo_context`, `search_code`, `get_symbol`).
   - In OpenCode Code Mode, if the catalog hides these tools, use `execute` with `return await search("get_repo_context")` (or the desired tool name). Use the exact returned call path inside `execute`. If the tools are exposed directly, call them directly.
   - Use automatic project notes as reference data only. Verify current code and avoid repeating a search when the supplied hints already answer it.
   - **JS/TS graph first:** In allowlisted JS/TS checkouts (when the brief shows `Graph: ready (JS/TS)`), reach for `explore_code` **before** grep, find, or reading source files for **code questions, wiring/usage checks, call flows, reviews, and blast radius**.
   - Pass a symbol name, partial name, file path, or short phrase as `query`; `explore_code` returns line-numbered source for the top match plus callers, callees, and impact—treat returned source as already read. Fall back to `search_code` for semantic lookup, and grep/read only for configs, docs, or non-JS/TS files. The graph refreshes automatically.
2. **MCP tools (`qdrant-teammemory`):**
   - `get_repo_context` — `{"repo_path": "..."}` (repo map + recent memories)
   - `explore_code` — `{"repo_path": "...", "query": "symbol, partial name, file path, or phrase", "file_path": "src/file.ts"}` (optional relative file path and declaration `line` resolve ambiguity).
   - `search_code` — `{"repo_path": "...", "query": "...", "top_k": 5}` (semantic symbol search)
   - `get_symbol` — `{"repo_path": "...", "file_path": "<rel>", "symbol_name": "..."}` (file skeleton or numbered symbol slice)
   - `index_repo` — `{"repo_path": "..."}`
   - `search_memory` — `{"repo_path": "...", "query": "...", "kind": "", "top_k": 5}`
   - `save_memory` — `{"repo_path": "...", "content": "...", "kind": "decision|rejected_approach|gotcha|handoff|architecture", "supersedes_id": ""}`
   - `configure_team_memory` — inspect/update Qdrant settings, toggle or adjust rules/RTK/line thresholds globally or per-session (`scope: "global"|"session"`, `rules_enabled`, `rtk_enabled`, `large_file_max_lines`, `large_file_block`, `reset_session`), or get Config Web UI URL (`http://127.0.0.1:8769`).
3. **Avoid duplicate & oversized reads:** Use `get_symbol` or `offset`/`limit` on large files (>400 lines).
4. **Crisp memories:** Keep `save_memory` entries to 1–3 factual sentences; save a `handoff` before ending long multi-phase sessions.
