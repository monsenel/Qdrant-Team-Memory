# Qdrant Team Memory

Qdrant-backed plugins that give Codex, Antigravity, OpenCode, ZCode, and DeepSeek Harness shared project memory and semantic code search across sessions.

## Install

You need Node.js 20 or later, your harness, and a running [Qdrant instance](https://qdrant.tech/documentation/quickstart/) (or run `docker compose up -d` using the included [docker-compose.yml](docker-compose.yml)). On the same machine, all five plugins share their Qdrant settings and workspace allowlist.

| Harness | Download or install | Setup guide |
| --- | --- | --- |
| Codex | [Codex archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) or the marketplace catalog below | [Codex guide](packages/codexqdrant-teamMemory/README.md) |
| Antigravity | [Antigravity archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) | [Antigravity guide](packages/agyqdrant-teamMemory/README.md) |
| OpenCode | [OpenCode archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) | [OpenCode guide](packages/opencodeqdrant-teamMemory/README.md) |
| ZCode | [ZCode archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) | [ZCode guide](packages/zcodeqdrant-teamMemory/README.md) |
| DeepSeek Harness | [npm package](https://www.npmjs.com/package/dshqdrant-teammemory) or [release archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) | [DeepSeek Harness guide](packages/dshqdrant-teamMemory/README.md) |

For Codex, add the GitHub-backed catalog and install the plugin:

```sh
codex plugin marketplace add pouyaSamie/Qdrant-Team-Memory
codex plugin add codexqdrant-teammemory@qdrant-team-memory
```

For DeepSeek Harness, install from npm and restart the harness:

```sh
dsh plugin --profile web add dshqdrant-teammemory
```

See the [archive installation guide](dist/README.md) for the filenames and commands to use with release downloads.

## Configure your workspace

1. Reopen your harness. In Codex, Antigravity, OpenCode, or ZCode, the plugin starts the standalone **Config & Live Session Web UI** in the background at `http://127.0.0.1:8769`. In DeepSeek Harness, open **Team Memory**.
2. Under **Configuration**, enter your Qdrant endpoint and an API key if required. Test the connection and save.
3. Under **Allowlist**, add the project folder you want to index. Adding a parent folder includes its subfolders. Use an exclude rule to omit a subfolder.
4. Open an allowlisted project. Try asking the assistant to find a function or recall a project decision.

### Live Session & Config Web UI

![Live Session & Token Savings Dashboard](assets/live-dashboard.png)

Open **`http://127.0.0.1:8769`** in any browser to inspect live savings and manage Qdrant:

- **Live Session:** Filter by **All Sessions** or click any session pill (`antigravity`, `opencode`, `codex`, `zcode`, `dsh`) to scope the **Token Savings Spotlight** (saved tokens, `%` of baseline, net overhead, cost avoided, and category breakdown), timeline, and event inspector.
- **Configuration & Allowlist:** Update Qdrant URL/API key, embedding provider (`auto`, `ollama`, `openai`, `builtin`), hook toggles, and workspace allowlist/exclude rules.
- **Repositories & Memories:** Inspect indexed chunks per repository and browse or prune stored memories.

The Web UI runs as a detached background process independent of your IDE/CLI. Manage it anytime from any terminal:

```sh
# Start in foreground, or manage the background daemon:
node ~/.gemini/config/plugins/agyqdrant-teamMemory/bin/config-ui.mjs status
node ~/.gemini/config/plugins/agyqdrant-teamMemory/bin/config-ui.mjs restart
node ~/.gemini/config/plugins/agyqdrant-teamMemory/bin/config-ui.mjs stop
```
*(In Codex, OpenCode, or ZCode, replace `agyqdrant-teamMemory` with that plugin's installed `bin/config-ui.mjs` path, or pass `PORT=<port>` to use a custom port.)*

> **OpenCode CLI & OpenCode Desktop UI upgrades:** Both OpenCode CLI (`~/.opencode/bin/`) and OpenCode Desktop UI (`~/.config/ai.opencode.desktop/`) keep their own binaries separate from user configuration in `~/.config/opencode/` and `~/.config/qdrant-team-memory/`. Upgrading or installing OpenCode UI/CLI preserves the plugin, MCP registration, and allowlist automatically.

## Token-efficiency & guardrails

- **Embedded RTK-style output compression:** Zero-dependency pure-JS compressor strips ANSI/progress noise, collapses passing test output while preserving failures/stack traces, trims verbose diffs/listings, and caps oversized command output (`RTK_BYPASS=1` returns raw output). Runs in-process on DeepSeek Harness and OpenCode, and via `tm-compress.mjs` fallback (alongside external `rtk` when installed) on Antigravity and Codex.
- **Read & Bash file-dump guard:** Catches duplicate unchanged full reads and unbounded reads (`read` plus shell `cat`/`nl`/`head`/`tail`/`sed`) on >400-line allowlisted files, returning a compact AST skeleton and steering to `get_symbol` or bounded slices (retrying once is allowed).
- **Cache-safe context & handoffs:** Injects ≤400-character startup briefs, ≤320-character deduplicated code hints, and long-session handoff nudges without mutating system prompts.

## Data handling

The plugin sends code vectors, snippets, and saved memory content to the Qdrant endpoint you configure. Embedding providers receive the text they embed. Choose the built-in provider for on-device embedding. Use the same provider, model, and vector dimension across harnesses sharing a collection.

Local settings and the allowlist live in `~/.config/qdrant-team-memory/`. Local telemetry lives in `~/.cache/qdrant-team-memory/telemetry.jsonl` and can include file paths, query excerpts, or excerpts from saved memories. The dashboard reports token savings as estimates.

## Build and test from source

Clone the repository and run from its root:

```sh
node scripts/sync-and-pack.mjs --check
node --test tests/suite.test.mjs
node --test packages/shared-core/test.mjs
node scripts/sync-and-pack.mjs --archives
```

The canonical implementation lives in `packages/shared-core/`. The packaging script copies it into each plugin and writes the archives to `dist/`. Archive builds use `tar` and `zip`. The shared-core suite exercises live Qdrant when a local instance is reachable.

## Publish a release

Set the new version in all five plugin manifests (`packages/agyqdrant-teamMemory/plugin.json`, `packages/codexqdrant-teamMemory/.codex-plugin/plugin.json`, `packages/opencodeqdrant-teamMemory/package.json`, `packages/zcodeqdrant-teamMemory/.zcode-plugin/plugin.json`, `packages/dshqdrant-teamMemory/package.json`) and push a matching `vX.Y.Z` tag. `.github/workflows/ci.yml` runs parity, tests, and archive builds on every push to `main` and pull request; `.github/workflows/release.yml` publishes GitHub release archives and `dshqdrant-teammemory` to npm using [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/).
