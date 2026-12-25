# Changelog

## Unreleased

- **T3 Code harness package (`packages/t3codeqdrant-teamMemory/`):**
  - Added self-contained `t3codeqdrant-teamMemory` package with MCP stdio server (`bin/mcp-server.mjs`, `bin/mcp-server.sh`, `bin/config-ui.mjs`, `bin/bg-index.mjs`), `explore`/`handoff`/`configure` skills, `rules/AGENTS.md`, `install.sh`, and `uninstall.sh`.
  - Installer backs up `~/.t3/userdata/settings.json` and registers `mcpServers["t3codeqdrant-teammemory"]` using T3 Code's native stdio transport schema (`enabled: true`, `transport: { type: "stdio", command, args: [], env: [] }`), installs skills to `~/.t3/skills/`, and links/enables `agyqdrant-teamMemory` inside any T3 Code Antigravity provider profiles (`~/.t3/userdata/providers/antigravity/*/config/`) when present.
  - Added `t3code` platform support and amber badge styling across `packages/shared-core/` (`config.js`, `telemetry.js`, `savings-home.js`, `config-ui-html.js`), `scripts/sync-and-pack.mjs`, CI/release workflows, docs, and `tests/suite.test.mjs`.

- **ZCode & OpenCode hook/installer parity (`packages/zcodeqdrant-teamMemory/`, `packages/opencodeqdrant-teamMemory/`):**
  - Updated ZCode `scripts/session_start.mjs` to pass `isGraphRuntimeReady()` into `formatSessionBrief` and record `contextBytes` in telemetry so ZCode sessions advertise `Graph: ready (JS/TS)` when the local graph runtime is available.
  - Added `bashReadGuard` (duplicate and large unbounded shell file-dump protection) and embedded `bin/tm-compress.mjs` fallback command rewriting (`chooseCommandRewrite`) to ZCode `scripts/pre_tool_use.mjs`, plus `rawTokensEst` and `contextBytes` telemetry fields.
  - Updated `uninstall.sh` in both OpenCode and ZCode packages to remove `qdrant-team-memory-explore`, and updated both `install.sh` scripts to restart a running `config-ui` daemon on upgrade (and include `bashReadGuard` / `handoffNudge` in ZCode's default `config.json` template).
  - Expanded `tests/suite.test.mjs` to verify ZCode `bashReadGuard`, embedded `tm-compress.mjs` rewrite, `SessionStart` graph readiness advertisement, and OpenCode/ZCode `explore` skill install/uninstall cleanup.

## v0.3.0

- **Code Graph interactive network view & Workspace Access path autocomplete (`packages/shared-core/graph.js`, `graph-panel.js`, `config-ui-html.js`):**
  - Added an icon view switcher inside the Code Graph stage card to toggle in-place between the `Callers → Selected Symbol → Callees` flow view and an interactive zero-dependency HTML5 Canvas force-directed network graph (`action: "network"`).
  - Implemented Barnes-Hut quadtree force layout with module-clustered coloring, screen-space node/edge scaling (sharp nodes and directional caller/callee arrowheads at up to 12× zoom), collision-avoiding labels, hover HUD, interactive cluster legend chips, node drag/pan/zoom/fit/fullscreen controls, equal-height `Matches` sidebar alignment, and refined dark scrollbars.
  - Added allowlist-scoped path autocomplete (`action: "suggest"`) to the Code Graph repository path input, suggesting recent graphed repos, Workspace Access roots, and subdirectories with keyboard navigation (`↑`/`↓`, `Tab` drill-down, `Enter`, `Esc`) while strictly hiding paths outside `allow.txt`.
  - Added automated tests for `action: "network"`, `action: "suggest"` allowlist enforcement, and inline dashboard script compilation.

- **Local JS/TS call graph & dashboard graph view:** Added shared `graph.js`, `graph-worker.js`, and `graph-panel.js` modules, checkout isolation and caches, runtime reporting, graph routing/sharing groups, and tests covering graph routing, sharing groups, and checkout isolation.
- **Unified DeepSeek Harness dashboard:** DSH now serves and embeds the shared dashboard at `/api/dshqdrant-teammemory/ui` (with parameterized `API_BASE`, query-param initial tab, and session pinning) so the in-app **Team Memory** panel stays in sync with **Overview**, **Activity**, **Code Graph**, **Sharing details**, and **Settings → Running plugins**, while preserving the native header savings pill and per-session composer rules dock.
- **Configurable rules & session overrides:** Added global and per-session configurable rules, API, and Web UI; wired hooks, MCP tools, OpenCode/DSH plugins, dashboard panel, and configure tools to session rules; scoped dashboard settings and session overrides by harness; documented rules and RTK controls.
- **Retrieval, telemetry & prompt filtering:** Isolated checkout caches, tracked shared retrieval telemetry, filtered low-signal prompts and `goal_round` wrappers in the store, and expanded test coverage.
- **OpenCode 2.x cache-safe context hook & compaction reset (`packages/opencodeqdrant-teamMemory/plugin/opencodeqdrant-teamMemory.js`):**
  - Switched OpenCode 2.x `setup()` reminder injection from `session.hook("prompt")` to `session.hook("context")`, injecting `<system-reminder>` blocks onto user messages in `event.messages` across `content` array, `parts` array, and plain string `content` formats.
  - Added a bounded per-session `promptReminders` cache (max 120 entries, keyed by message ID or turn index + SHA-1) so reconstructed conversation histories deterministically replay identical reminders without re-querying Qdrant or invalidating prompt caches.
  - Added optional `session.hook("compaction")` reset handling in `setup()`, cleared `promptReminders` on `session.compacted` in `server()` and on workspace directory switches, and guarded against caching empty results if compaction occurs mid-retrieval.
  - Expanded `tests/suite.test.mjs` with coverage for OpenCode 2.x `context` and `compaction` hooks.
- **Public repository docs & licensing:** Rewrote `README.md`, updated the dashboard screenshot, and adopted the MIT + NO CLAUDE license.

## v0.2.1

- Added shared `retrieval.js` and `host-usage.js` core modules, telemetry and config dashboard updates, and an OpenCode retrieval benchmark (`scripts/benchmark-opencode-retrieval.mjs`).

## v0.2.0 — OpenCode & ZCode Harnesses, Embedded RTK Compression, DSH Hook Fixes, and CI/Docker

### Summary of New Additions

| # | Scope | Files Added / Modified | Summary |
|---|---|---|---|
| 1 | OpenCode Harness | `packages/opencodeqdrant-teamMemory/` | Added full OpenCode plugin package (MCP stdio server, `tool.execute.before` Read & Bash file-dump guard, `tool.execute.after` embedded RTK compression & re-indexing, `chat.message` 400-char brief / 320-char hints / handoff nudges, skills, rules, `install.sh`, `uninstall.sh`) |
| 2 | ZCode Harness | `packages/zcodeqdrant-teamMemory/` | Added full ZCode plugin package (MCP stdio server, strict-schema `SessionStart`/`UserPromptSubmit`/`PreToolUse`/`PostToolUse` process hooks, `.zcode-plugin/plugin.json`, skills, rules, `install.sh`, `uninstall.sh`) |
| 3 | Embedded Compression & DSH Fixes | `packages/shared-core/compressor.js`, `packages/dshqdrant-teamMemory/index.js`, `packages/{agy,codex}qdrant-teamMemory/` | Added zero-dependency pure-JS RTK output compressor (`compressor.js` & `tm-compress.mjs`), bash file-dump guard, compact `getRepoContext`, fixed DSH `exec.arguments` / `{reason}` / `tools/post-execute` / cache-safe `agent/pre-step`, and resolved Codex semicolon-batched & marketplace hook paths |
| 4 | Dashboard UI | `packages/shared-core/config-ui-html.js`, `packages/dshqdrant-teamMemory/client.js` | Added dedicated platform badge styling for `opencode` (orange) and `zcode` (cyan) and new hook toggles/telemetry filters across both the standalone Web UI and DeepSeek Harness panel |
| 5 | Docker Compose | `docker-compose.yml`, `.env.example`, `docker/Dockerfile.llama-embed` | Added persistent Qdrant + optional GPU `llama.cpp` embedding server (`--profile llama-embed`) with `restart: unless-stopped` and no hardcoded host paths |
| 6 | Packaging, CI & Docs | `scripts/sync-and-pack.mjs`, `.github/workflows/{ci,release}.yml`, `README.md`, `dist/README.md`, `tests/suite.test.mjs`, `packages/shared-core/test.mjs` | Extended `shared-core` parity sync, added CI workflow on `main`/PRs, updated release builds/version checks across all 5 harnesses, and expanded test suites (32/32 passing) |

---

### Detailed Rationale

#### 1. OpenCode Plugin Package (`packages/opencodeqdrant-teamMemory/`)
- **What changed:** Added a self-contained OpenCode package mirroring `packages/shared-core/` with:
  - `bin/mcp-server.mjs` + `bin/mcp-server.sh` tagging telemetry with `platform: "opencode"`.
  - `plugin/opencodeqdrant-teamMemory.js` supporting both OpenCode v2 (`ctx.tool.hook("execute.before" | "execute.after")`) and OpenCode v1 (`server()`), implementing Read Guard (allowlist-aware duplicate and >400-line read blocking), optional strict `rtk` shell compression, session-start incremental repo indexing, and post-edit background re-indexing (`edit`, `write`, `patch`, `apply_patch`, `multiedit`).
  - `install.sh` / `uninstall.sh` safely backing up `~/.config/opencode/opencode.json`, registering `mcp.servers["qdrant-teammemory"]`, installing the plugin entrypoint and skills, and merging marked rules into `~/.config/opencode/AGENTS.md`.
- **Why:** Enables OpenCode users to share the exact same Qdrant collections (`code_chunks`, `team_memories`), `allow.txt`, and live telemetry dashboard alongside Antigravity, Codex, ZCode, and DeepSeek Harness.

#### 2. ZCode Plugin Package (`packages/zcodeqdrant-teamMemory/`)
- **What changed:** Added a native ZCode package mirroring `packages/shared-core/` with:
  - `.zcode-plugin/plugin.json`, `.mcp.json`, and `hooks/hooks.json` following ZCode's plugin manifest specification.
  - `bin/mcp-server.mjs` tagging telemetry with `platform: "zcode"`.
  - Four hook scripts (`scripts/session_start.mjs`, `scripts/user_prompt_submit.mjs`, `scripts/pre_tool_use.mjs`, `scripts/post_tool_use.mjs`) emitting ZCode's strict `hookSpecificOutput` JSON (and empty stdout + exit `0` on no-op/allow to avoid strict schema validation failures).
  - `install.sh` / `uninstall.sh` safely backing up `~/.zcode/cli/config.json`, registering the `zcodeqdrant-teammemory` stdio MCP server (using `process.execPath` to avoid PATH `ENOENT`), enabling `hooks.enabled: true` with `type: "process"` hooks for `SessionStart`, `UserPromptSubmit`, `PreToolUse` (`Bash|Read`), and `PostToolUse` (`Write|Edit|ApplyPatch`), installing skills into `~/.zcode/skills/`, and merging marked rules into `~/.zcode/AGENTS.md`.
- **Why:** Brings full lifecycle hook automation, Read Guard, post-edit indexing, and shared Qdrant memory/code search to ZCode Desktop while strictly adhering to ZCode's configuration and hook JSON schemas.

#### 3. Live Dashboard Platform Badges (`opencode` & `zcode`)
- **What changed:** Added `.pbadge.opencode` / `.dqtm-pbadge.opencode` (orange) and `.pbadge.zcode` / `.dqtm-pbadge.zcode` (cyan) styles in `packages/shared-core/config-ui-html.js` and `packages/dshqdrant-teamMemory/client.js`, synced to all 5 packages.
- **Why:** Allows users switching across Antigravity, Codex, OpenCode, ZCode, and DeepSeek Harness to visually distinguish per-platform sessions, token savings, and live events in the shared dashboard (`http://127.0.0.1:8769`).

#### 4. Portable Docker Compose Stack (`docker-compose.yml`, `.env.example`, `docker/Dockerfile.llama-embed`)
- **What changed:** Added a `docker-compose.yml` running `qdrant/qdrant:latest` with a persistent `qdrant_storage` volume and `restart: unless-stopped`, plus an optional `llama-embed` profile (`docker compose --profile llama-embed up -d`) serving local GGUF embedding models (e.g., `bge-m3-Q8_0.gguf`) via `llama.cpp` over an OpenAI-compatible `/v1/embeddings` endpoint with NVIDIA GPU runtime. All host directories and ports are configured via `.env` (documented in `.env.example`).
- **Why:** Provides reproducible, restart-safe local infrastructure for Qdrant and optional GPU embeddings without hardcoding machine-specific paths.

#### 5. Packaging, CI & Test Coverage
- **What changed:**
  - Updated `scripts/sync-and-pack.mjs` to sync `packages/shared-core/` across all 5 packages and package `.tar.gz`/`.zip` archives for OpenCode and ZCode alongside Antigravity, Codex, and DeepSeek Harness.
  - Updated `.github/workflows/release.yml`, `README.md`, and `dist/README.md` to include OpenCode and ZCode.
  - Added automated tests in `tests/suite.test.mjs` verifying OpenCode v2 plugin hooks & MCP, ZCode MCP, strict hook JSON output, `install.sh`/`uninstall.sh` preservation of existing `ZCODE_HOME` state, and dashboard `.pbadge.zcode` / `.pbadge.opencode` rendering.
- **Why:** Guarantees parity across all 5 packages and prevents schema or packaging regressions in CI.

---

## Verification

- `node scripts/sync-and-pack.mjs --check` — passed across all **5** packages (`agyqdrant-teamMemory`, `codexqdrant-teamMemory`, `opencodeqdrant-teamMemory`, `zcodeqdrant-teamMemory`, `dshqdrant-teamMemory`).
- `node --test tests/suite.test.mjs packages/shared-core/test.mjs` — **32 / 32 passed** (0 failures).
