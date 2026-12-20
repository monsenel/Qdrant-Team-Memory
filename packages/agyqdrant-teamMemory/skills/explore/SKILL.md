---
name: explore
description: Answer code questions, check wiring/usage, trace call paths, review JS/TS changes, and check blast radius using the local `explore_code` call graph before running grep, find, or reading source files. Skip for configs, docs, or non-JS/TS languages.
---

# Exploring JS/TS Code (`agyqdrant-teamMemory`)

When the `SessionStart` brief shows `Graph: ready (JS/TS)` in an allowlisted checkout, call `explore_code` (via `call_mcp_tool` on `ServerName: "agyqdrant-teamMemory_qdrant"`, or `"qdrant"` if registered globally) **before** grep, find, or reading source files for:
- Code questions (*"how does X work?"*, *"where is X handled?"*)
- Usage and wiring checks (*"do we use X?"*, *"is X wired up?"*, *"who calls X?"*)
- JS/TS change reviews and blast radius (after inspecting the diff)

## Query patterns

1. **Exact or partial symbol name** — pass `query: "graphQuery"` or `query: "graph"`.
2. **File path** — pass `query: "graph.js"` or `query: "packages/shared-core/graph.js"` to inspect symbols defined in that file.
3. **Short phrase** — pass `query: "graph search"` or `query: "do we use target"`. Matching tokenizes phrases, ignores common question words, and ranks exact/substring symbol matches first.
4. **Disambiguate** — pass repo-relative `file_path` and 1-based declaration `line` when multiple symbols match.
5. **Force refresh** — snapshots refresh automatically when files change, are added, or removed. Pass `rebuild: true` only if a result looks stale.

## Handling tool output

- **Treat returned `source` as already read** — agent calls return line-numbered source (up to 60 lines) for `focus` alongside direct `callers`, `callees`, and transitive `impact`. Do not immediately re-read the same lines unless `sourceTruncated: true` or you need surrounding context.
- **Static analysis caveats** — dynamic dispatch, external packages, custom module aliases, and top-level calls may be missing. Never treat an empty `callers` list as proof that code is dead; verify with targeted search only when needed.
- **When to skip** — skip `explore_code` for docs, formatting, configs, or non-JS/TS code. Use `search_code` for semantic discovery and `get_symbol` / bounded reads for unindexed details.
