# Qdrant Team Memory

[![CI](https://github.com/pouyaSamie/Qdrant-Team-Memory/actions/workflows/ci.yml/badge.svg)](https://github.com/pouyaSamie/Qdrant-Team-Memory/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/pouyaSamie/Qdrant-Team-Memory)](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest)
[![npm (DSH)](https://img.shields.io/npm/v/dshqdrant-teammemory?label=npm%20(DSH))](https://www.npmjs.com/package/dshqdrant-teammemory)
[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)
[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-blue)](LICENSE)

Shared persistent memory, semantic code search, local JS/TS call-graph exploration, and token-saving guards for **Codex**, **Antigravity**, **OpenCode**, **ZCode**, and **DeepSeek Harness**—all backed by **Qdrant**.

[Features](#features) · [Quick Start](#quick-start) · [Tools](#available-tools) · [Code Graph](#local-jsts-call-graph) · [Dashboard](#dashboard--telemetry) · [Privacy](#privacy--data-handling) · [Releases](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) · [License](#license)

![Team Memory dashboard overview showing estimated net token savings, code graph hits, shared memory reuse, and savings breakdown](assets/live-dashboard.png)

*Sample dashboard snapshot from a multi-assistant workspace. Token figures are local estimates calculated from recorded activity.*

## Features

- **Cross-Assistant Persistent Memory** — Save decisions, architecture notes, gotchas, rejected approaches, and session handoffs in one assistant and recall them in any other sharing the same Qdrant instance.
- **Semantic Code Search & Targeted Symbol Reads** — Incrementally index repositories (SHA-1 diff) into Qdrant and fetch matching symbols or bounded line ranges instead of dumping whole files. Supports JS/TS, Python, Go, Rust, Java, C/C++, C#, PHP, Ruby, and Markdown.
- **Local JS/TS Call Graph** — Trace callers, callees, and transitive upstream impact locally using static analysis—no embeddings or Qdrant round-trips required.
- **Read Guards & Shell Output Compression** — Block unbounded large-file reads (default `400` lines) and repeated unchanged reads, and compress verbose CLI output (`git`, test runners, linters, builds, and search) with a built-in zero-dependency compressor plus optional external `rtk`.
- **Local Web Dashboard (`http://127.0.0.1:8769`)** — Inspect estimated token savings, activity logs, the interactive Code Graph, indexed repositories, saved memories, allowlist rules, runtime plugin status, and per-harness or per-session rule overrides.
- **Zero-GPU Default, Flexible Embeddings** — Works out of the box with a local built-in hashing embedder, or connects to Ollama (`bge-m3`, etc.) or any OpenAI-compatible `/v1/embeddings` server (including the included optional GPU `llama.cpp` Docker profile).

## How It Works

```mermaid
flowchart LR
    subgraph Assistants["Supported Assistants"]
        A1["Codex"]
        A2["Antigravity"]
        A3["OpenCode"]
        A4["ZCode"]
        A5["DeepSeek Harness"]
    end

    subgraph Local["Local Plugin Layer"]
        P1["MCP / Native Tools"]
        P2["Lifecycle Hooks & Read Guards"]
        P3["Local Cache & JS/TS Call Graph"]
        UI["Web Dashboard (127.0.0.1:8769)"]
    end

    subgraph Services["Vector & Embedding Services"]
        Q["Qdrant (code_chunks, team_memories)"]
        E["Embedder (builtin / Ollama / OpenAI-compatible)"]
    end

    Assistants --> P1
    Assistants --> P2
    P1 --> P3
    P2 --> P3
    P1 --> Q
    P1 --> E
    P2 --> E
    UI --> P3
    UI --> Q
```

Each checkout keeps its own local file-hash cache and optional call-graph snapshot, while Qdrant stores shared code chunks and repository memories across all connected assistants.

## Quick Start

### Prerequisites

- **Node.js 20+** (Node.js 24 is recommended for development and OpenCode's optional SQLite usage lookup)
- One or more supported coding assistants
- A running [Qdrant instance](https://qdrant.tech/documentation/quickstart/) (local Docker, self-hosted server, or Qdrant Cloud)

### 1. Start Qdrant

If you already have a Qdrant endpoint, skip to step 2. To run Qdrant locally with Docker Compose:

```sh
git clone https://github.com/pouyaSamie/Qdrant-Team-Memory.git
cd Qdrant-Team-Memory
docker compose up -d qdrant
curl -fsS http://127.0.0.1:6333/readyz
```

The included [docker-compose.yml](docker-compose.yml) binds Qdrant to `127.0.0.1:6333` with a persistent named volume (`qdrant_storage`). No GPU is required for the built-in embedder. For optional local GPU embeddings via `llama.cpp`, copy [.env.example](.env.example) to `.env`, set your model paths, and run `docker compose --profile llama-embed up -d`.

### 2. Install a Plugin

Choose the plugin for your assistant. The Bash installers copy plugin files into your user configuration directory and preserve existing settings. Restart your assistant after installation.

| Assistant | Recommended Install | Install from Source (`main`) | Guides |
| --- | --- | --- | --- |
| **Codex** | Marketplace (below) or [Release archive](dist/README.md) | `bash packages/codexqdrant-teamMemory/install.sh` | [README](packages/codexqdrant-teamMemory/README.md) · [EN](packages/codexqdrant-teamMemory/INSTALL_EN.md) · [FA](packages/codexqdrant-teamMemory/INSTALL_FA.md) |
| **Antigravity** | [Release archive](dist/README.md) | `bash packages/agyqdrant-teamMemory/install.sh` | [README](packages/agyqdrant-teamMemory/README.md) · [EN](packages/agyqdrant-teamMemory/INSTALL_EN.md) · [FA](packages/agyqdrant-teamMemory/INSTALL_FA.md) |
| **OpenCode** | [Release archive](dist/README.md) | `bash packages/opencodeqdrant-teamMemory/install.sh` | [README](packages/opencodeqdrant-teamMemory/README.md) |
| **ZCode** | [Release archive](dist/README.md) | `bash packages/zcodeqdrant-teamMemory/install.sh` | [README](packages/zcodeqdrant-teamMemory/README.md) |
| **T3 Code** | [Release archive](dist/README.md) | `bash packages/t3codeqdrant-teamMemory/install.sh` | [README](packages/t3codeqdrant-teamMemory/README.md) |
| **DeepSeek Harness** | [npm](https://www.npmjs.com/package/dshqdrant-teammemory) or [Release `.tgz`](dist/README.md) | `node scripts/sync-and-pack.mjs` (see guide) | [README](packages/dshqdrant-teamMemory/README.md) · [EN](packages/dshqdrant-teamMemory/INSTALL_EN.md) · [FA](packages/dshqdrant-teamMemory/INSTALL_FA.md) |

**Codex Marketplace** (install directly from GitHub):

```sh
codex plugin marketplace add pouyaSamie/Qdrant-Team-Memory
codex plugin add codexqdrant-teammemory@qdrant-team-memory
```

**DeepSeek Harness** (install from npm; replace `web` with your profile name):

```sh
dsh plugin --profile web add dshqdrant-teammemory
```

### 3. Connect Qdrant & Allowlist a Project

1. Open the local dashboard at [http://127.0.0.1:8769](http://127.0.0.1:8769) after your assistant starts (in DeepSeek Harness, open **Team Memory**).
2. In **Settings** (**Configuration** in DeepSeek Harness), set your Qdrant URL and API key if required. Pick an embedding provider (`builtin` requires no extra service), test the connection, and save.
3. In **Allowlist**, add your project root directory. Parent rules cover subdirectories; prefix a path with `!` to exclude a subfolder, or place an empty `.team-memory-ignore` file in any folder to opt it out.
4. Open the project in your assistant and ask it to run `index_repo`. Check **Repositories** in the dashboard to confirm indexed chunks.

### 4. Try It Across Two Chats

In an indexed project that handles user sign-in, for example, try these prompts:

> Use search_code to find where sign-in sessions expire. Use get_symbol to show only the function that checks expiry.

> Use save_memory to record a handoff that we are reviewing session expiry and still need to check the tests.

Open a new chat—in the same assistant or a different one connected to the same Qdrant instance—and ask it to use `search_memory` to recall the handoff. You can inspect or delete saved entries anytime in the **Memories** tab.

## Available Tools

All MCP-based plugins expose the following 8 tools. DeepSeek Harness provides native equivalents prefixed with `team_memory_` (for example, `team_memory_explore_code` and `team_memory_configure`).

| Tool | Description |
| --- | --- |
| `get_repo_context` | Return a compact repository map, git status, and up to 5 active memories. |
| `explore_code` | Query the local JS/TS call graph for a symbol's numbered source, callers, callees, and transitive caller count. |
| `search_code` | Run semantic AST symbol search in Qdrant and return matching symbols and line ranges. |
| `get_symbol` | Return a file's AST outline (when `symbol_name` is omitted) or numbered lines for a single symbol. |
| `index_repo` | Incrementally index changed files (SHA-1 diff) into the Qdrant code collection. |
| `search_memory` | Search saved decisions, gotchas, rejected approaches, architecture notes, and handoffs. |
| `save_memory` | Save a durable memory (`decision`, `rejected_approach`, `gotcha`, `handoff`, or `architecture`) with optional `supersedes_id`. |
| `configure_team_memory` | Inspect or update Qdrant, embeddings, rules, hooks, and RTK settings globally or per-session, or return the dashboard URL. |

## Local JS/TS Call Graph

Use `search_code` to find code by purpose. Once you know a symbol name, use `explore_code` to trace callers and callees locally without embeddings or Qdrant requests.

![Call graph showing indexRepo and indexFile calling prepareFileChunks, which calls chunkFile](assets/code-graph.png)

1. Install the optional TypeScript parser once per machine:

   ```sh
   npm install --prefix "${QDRANT_TEAM_MEMORY_CACHE_DIR:-$HOME/.cache/qdrant-team-memory}/graph-runtime" --ignore-scripts --no-audit --no-fund typescript@5.9.3
   ```

2. Open [Code Graph](http://127.0.0.1:8769/#graph) and enter an allowlisted checkout path.
3. Search for a JavaScript or TypeScript function or method. **Upstream symbols** counts distinct direct and indirect callers (excluding the selected symbol). Click any caller or callee to inspect its numbered source, and use **Back** to retrace your steps. The open graph automatically checks for file changes every 15 seconds.

In an agent chat inside this repository, try:

> Use explore_code to find the callers of prepareFileChunks in packages/shared-core/store.js. Which indexing paths should I test after changing it?

`explore_code` (`team_memory_explore_code` in DeepSeek Harness) accepts `repo_path` and `query`, plus optional `file_path` and `line` to disambiguate matching names. The first lookup builds a snapshot; subsequent lookups refresh changed, added, removed, or excluded files automatically.

> [!NOTE]
> The call graph uses static analysis. Dynamic calls, external packages, custom module aliases, and top-level calls may be omitted. Anonymous callbacks appear separately, and synchronized file copies retain distinct graph nodes even when semantic search deduplicates identical chunks.

## Embedding Providers

| Provider | How It Works | GPU Required |
| --- | --- | --- |
| `auto` *(default)* | Uses Ollama if reachable with the configured model; otherwise falls back to `builtin`. | No |
| `builtin` | Zero-dependency local token and character-trigram hashing embedder. | No |
| `ollama` | Calls a local or remote Ollama server (`/api/embed`, default model `bge-m3`). | Optional |
| `openai` | Calls any OpenAI-compatible `/v1/embeddings` endpoint, including the optional `llama.cpp` server (`docker compose --profile llama-embed up -d` with `.env` from [.env.example](.env.example)). | Optional |

> [!IMPORTANT]
> Every assistant sharing a Qdrant collection must use the same embedding provider, model, and vector dimension (`embedDim`, default `1024`).

## Rules, Hooks & Output Compression

Settings follow a three-level precedence chain: **Global defaults → Per-harness overrides → Per-session overrides**. Unset fields inherit from the parent level, and inactive session overrides expire automatically after 7 days.

| Rule / Toggle | Default | What It Controls |
| --- | --- | --- |
| **Enable all rules** (`rules.enabled` / `rules_enabled`) | `true` | Master switch to pause or re-enable all plugin rules and hooks. |
| **Large-file block** (`rules.largeFileBlock`, `rules.largeFileMaxLines`) | `true`, `400` | Blocks the first unbounded file or shell read above N lines. |
| **Duplicate-read block** (`rules.duplicateReadBlock`, `rules.duplicateWindowSteps`) | `true`, `48` | Blocks repeated unchanged full reads within N steps. |
| **RTK / Output compression** (`hooks.rtkRewrite` / `rtk_enabled`) | `true` | Toggles both external `rtk` command rewriting and embedded output compression. |
| **Lifecycle hooks & handoff steps** (`hooks.*`, `handoffNudgeSteps`) | `true`, `120` | Toggles `sessionBrief`, `codeHints`, `readGuard`, `bashReadGuard`, `postEditIndex`, `handoffNudge`, and nudge interval. |

You can adjust rules in the dashboard under **Settings → Rules & Hooks**, or ask your assistant to call `configure_team_memory` (`team_memory_configure` in DeepSeek Harness):

- *"Change the large-file block limit to 4000 lines for this session"* (`scope: "session"`, `large_file_max_lines: 4000`)
- *"Disable the large-file block rule globally"* (`scope: "global"`, `large_file_block: false`)
- *"Disable RTK for this session"* (`scope: "session"`, `rtk_enabled: false`)
- *"Disable all plugin rules for this session"* (`scope: "session"`, `rules_enabled: false`)
- *"Reset this session's rules to the harness defaults"* (`scope: "session"`, `reset_session: true`)

Prefix any single shell command with `RTK_BYPASS=1` to skip output compression once without changing settings.

## Dashboard & Telemetry

The local web dashboard at [http://127.0.0.1:8769](http://127.0.0.1:8769) provides **Overview**, **Activity**, **Code Graph**, **Repositories**, **Memories**, **Allowlist**, and **Settings** views. In **Overview**, choose **All platforms** for combined metrics, or select a specific platform to inspect its **Latest session** or **Platform total**.

| Metric | What It Counts |
| --- | --- |
| **Estimated net tokens saved** | Gross tokens avoided minus context added by Team Memory. Negative values indicate extra context used. |
| **Estimated file reads avoided** | Distinct files represented by the selected symbol, callers, or callees in successful agent graph searches (counted once per checkout and session). |
| **Shared memory uses** | Successful searches, session briefs, or automatic hints returning at least one memory (counted once per event). |
| **Memories reused across platforms** | Distinct memories returned in the current view that also appeared on 2+ platforms across retained activity. |
| **How you saved tokens** | Each method's share of gross savings before deducting added context. |
| **Estimated input savings** | Net savings divided by estimated uncached input without Team Memory (shown in **Activity**). |
| **Intercepted output reduction** | Reduction achieved on intercepted outputs where original size was recorded (shown in **Activity**). |

<details>
<summary>Metric methodology &amp; plugin verification details</summary>

- **Sharing details & cross-platform matching** — Expand **Sharing details** in **Overview** to see exact groups of platforms that recalled the same notes across repositories. Matching uses a hash of the repository and full memory ID. Older events without IDs count toward total uses but cannot establish cross-platform reuse. Counters measure delivery to an assistant, not whether it acted on a note or would have read a file.
- **Verifying live plugins** — Open **Settings → Running plugins** to see which tools each running plugin process has registered. Expand a row to inspect tool names. **Activation unverified** means no active process has checked in yet; open or restart the assistant after an upgrade and refresh Settings. For DeepSeek Harness, restart the service for the profile you actually use.
- **Missing baselines & estimates** — **Unavailable** means required measurements are missing or the baseline is invalid. When only some sessions report input usage, coverage is shown alongside the net token total. All token figures are estimates; actual billing depends on your model, prompt caching, and provider.

</details>

## Privacy & Data Handling

**Sent to configured services**
- Qdrant receives indexed code vectors, code snippets, and saved memory content.
- The selected embedding provider receives the text it embeds.
- Only allowlist repositories you intend to share with those configured services.

**Stored locally**
- **Configuration & allowlist:** `~/.config/qdrant-team-memory/` (`config.json` and `allow.txt`). Opt out any directory with an empty `.team-memory-ignore` file.
- **Caches & telemetry:** `~/.cache/qdrant-team-memory/` stores per-checkout file hash caches, call-graph snapshots (`graphs-v1/` containing paths, symbol locations, and relationships; source code is read from disk when viewed), `telemetry.jsonl` (may contain file paths, queries, and memory excerpts; automatically trimmed to 1,500 events after exceeding 2,000), and `session-overrides.json` / `active-sessions.json` (7-day inactivity TTL). Review telemetry logs before sharing them.
- **Optional host usage lookup:** When usage events are missing, the dashboard reads local token counters from matching Codex rollout logs, Antigravity transcripts, or the OpenCode SQLite database, retaining only numeric usage totals. Set `QDRANT_TM_DISABLE_HOST_DB=1` in the dashboard process environment to disable all three lookups.

## Troubleshooting & Upgrades

- **No search results** — Check Qdrant connectivity, allowlist rules, and the repository index in **Repositories**. Confirm every client sharing a collection uses the same embedding provider, model, and `embedDim`.
- **OpenCode shows no memory activity** — Run `opencode mcp list` to verify `qdrant-teammemory` is connected, then trigger an explicit `search_code` or `search_memory` call in the selected session.
- **Need full untruncated output** — Request a bounded file slice or symbol, raise or disable `large_file_max_lines` / `large_file_block`, disable RTK (`rtk_enabled: false`), or prefix a single command with `RTK_BYPASS=1`.
- **Old dashboard after upgrading** — Update each installed plugin, restart the assistant, and restart the standalone dashboard if it outlived the assistant process (for example, on OpenCode: `node ~/.config/opencode/qdrant-team-memory/bin/config-ui.mjs restart`, or run `bin/config-ui.mjs restart` from your installed plugin directory).

## Development & Contributing

Use **Node.js 24** to match CI. Shared logic lives in `packages/shared-core/` and is synced into all five plugins by `scripts/sync-and-pack.mjs`. Run these commands from the repository root:

```sh
node scripts/sync-and-pack.mjs
node scripts/sync-and-pack.mjs --check
node --test tests/suite.test.mjs packages/shared-core/test.mjs
node scripts/sync-and-pack.mjs --archives
(cd dist && sha256sum -c SHA256SUMS)
```

`packages/shared-core/test.mjs` exercises temporary Qdrant collections when a local instance is reachable. Archive builds require `tar` and `zip` and write to `dist/`. See the [CI workflow](.github/workflows/ci.yml), [release workflow](.github/workflows/release.yml), and [changelog](CHANGES.md).

## License

Qdrant Team Memory is licensed under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), based on [The Shop's license template](https://github.com/the-shop/mitnc). Section 2 excludes Anthropic and the related parties defined therein. See [LICENSE](LICENSE) for full terms, redistribution conditions, and the provision for independent users.
