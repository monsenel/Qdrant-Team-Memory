# Changelog

## Unreleased — OpenCode & ZCode Harnesses, Dashboard Platform Support, and Docker Compose

### Summary of New Additions

| # | Scope | Files Added / Modified | Summary |
|---|---|---|---|
| 1 | OpenCode Harness | `packages/opencodeqdrant-teamMemory/` | Added full OpenCode plugin package (MCP stdio server, OpenCode v2 `setup()` / v1 `server()` hooks, skills, rules, `install.sh`, `uninstall.sh`) |
| 2 | ZCode Harness | `packages/zcodeqdrant-teamMemory/` | Added full ZCode plugin package (MCP stdio server, strict-schema `SessionStart`/`UserPromptSubmit`/`PreToolUse`/`PostToolUse` process hooks, `.zcode-plugin/plugin.json`, skills, rules, `install.sh`, `uninstall.sh`) |
| 3 | Dashboard UI | `packages/shared-core/config-ui-html.js`, `packages/dshqdrant-teamMemory/client.js` | Added dedicated platform badge styling for `opencode` (orange) and `zcode` (cyan) across both the standalone Web UI and DeepSeek Harness panel |
| 4 | Docker Compose | `docker-compose.yml`, `.env.example`, `docker/Dockerfile.llama-embed` | Added persistent Qdrant + optional GPU `llama.cpp` embedding server (`--profile llama-embed`) with `restart: unless-stopped` and no hardcoded host paths |
| 5 | Packaging, CI & Docs | `scripts/sync-and-pack.mjs`, `.github/workflows/release.yml`, `README.md`, `dist/README.md`, `tests/suite.test.mjs` | Extended `shared-core` parity sync, release archive builds, version checks, documentation, and automated tests to cover all 5 harnesses |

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
- `node --test tests/suite.test.mjs packages/shared-core/test.mjs` — **27 / 27 passed** (0 failures).
