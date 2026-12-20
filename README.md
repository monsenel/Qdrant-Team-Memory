# Qdrant Team Memory

Save a decision in Codex and recall it in OpenCode, Antigravity, ZCode or DeepSeek Harness. All five assistants can share repository memories and search code through Qdrant. Each checkout keeps its own file cache and optional JavaScript and TypeScript call graph.

[Quick start](#quick-start) · [Download a release](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) · [Dashboard](#read-the-dashboard) · [Code Graph](#explore-a-local-call-graph) · [Data handling](#data-handling) · [License](#license)

![Team Memory overview showing net token savings, code graph hits, shared memory uses and the contribution of each savings method](assets/live-dashboard.png)

In this dashboard snapshot, Team Memory estimated **1,988,997 net tokens saved**. It avoided 2,010,758 tokens and added 21,761 tokens of context. Command compression accounted for 89.6% of the gross savings. The same view shows 5 graph hits with 11 estimated file reads avoided across three platforms and 139 shared memory recalls. These figures describe one installation’s recorded activity.

## Quick start

You need **Node.js 20+**, a supported assistant and a running [Qdrant instance](https://qdrant.tech/documentation/quickstart/). Node.js 24 is recommended for development and OpenCode's optional SQLite usage lookup.

### 1. Start Qdrant

If you already have a Qdrant endpoint, skip this step. For a local instance, install Docker with Compose and run the following commands.

```sh
git clone https://github.com/pouyaSamie/Qdrant-Team-Memory.git
cd Qdrant-Team-Memory
docker compose up -d qdrant
curl -fsS http://127.0.0.1:6333/readyz
```

The included [Compose file](docker-compose.yml) binds Qdrant to localhost and keeps its data in a named volume. No GPU is required for the built-in embedder.

### 2. Install one plugin

Choose the guide for your assistant. To use the latest code on `main`, run the matching command from the repository root. The Bash installers copy files into your user configuration. Restart your assistant after installation.

| Assistant | Install from a checkout |
| --- | --- |
| [Codex](packages/codexqdrant-teamMemory/README.md) | `bash packages/codexqdrant-teamMemory/install.sh` |
| [Antigravity](packages/agyqdrant-teamMemory/README.md) | `bash packages/agyqdrant-teamMemory/install.sh` |
| [OpenCode](packages/opencodeqdrant-teamMemory/README.md) | `bash packages/opencodeqdrant-teamMemory/install.sh` |
| [ZCode](packages/zcodeqdrant-teamMemory/README.md) | `bash packages/zcodeqdrant-teamMemory/install.sh` |
| [DeepSeek Harness](packages/dshqdrant-teamMemory/README.md) | Run `node scripts/sync-and-pack.mjs` and install the generated `.tgz` using the linked guide. |

**Codex marketplace** users can also install directly from GitHub.

```sh
codex plugin marketplace add pouyaSamie/Qdrant-Team-Memory
codex plugin add codexqdrant-teammemory@qdrant-team-memory
```

**DeepSeek Harness** users can install the [published npm package](https://www.npmjs.com/package/dshqdrant-teammemory). Replace `web` with your profile.

```sh
dsh plugin --profile web add dshqdrant-teammemory
```

### 3. Connect and allow a project

1. Open the [local dashboard](http://127.0.0.1:8769) after your assistant starts. In DeepSeek Harness, open **Team Memory**.
2. In **Settings** (**Configuration** in DeepSeek Harness), set the Qdrant URL and API key if required. Choose an embedding provider, test the connection and save. Select `builtin` for local embeddings without another service.
3. In **Allowlist**, add the project root. A parent rule covers subfolders, so exclude any folders you want to keep out of the index.
4. Open the project in your assistant and ask it to index the repository. Check **Repositories** for indexed chunks.

### 4. Try it in two chats

In a project that handles user sign-in, for example, try these prompts.

> Use search_code to find where sign-in sessions expire. Use get_symbol to show just the function that checks expiry.

> Use save_memory to record a handoff that we are reviewing session expiry and still need to check the tests.

Open a new chat in the same repository and ask the assistant to use `search_memory` to recall the latest handoff. You can review or delete that example in **Memories**.

## Configure rules and RTK

Each harness inherits global defaults. Session overrides take precedence over the harness settings and expire after seven days of inactivity.

| Rule / Toggle | Default | What it controls |
| --- | --- | --- |
| **Enable all rules** (`rules.enabled` / `rules_enabled`) | `true` | Master switch to pause or re-enable all plugin rules and hooks |
| **Large-file block** (`rules.largeFileBlock`, `rules.largeFileMaxLines`) | `true`, `400` | Blocks first unbounded file/bash read above N lines (e.g. set to `4000`, or disable independently) |
| **Duplicate-read block** (`rules.duplicateReadBlock`, `rules.duplicateWindowSteps`) | `true`, `48` | Blocks repeated unchanged full reads within N steps (or disable independently) |
| **RTK / Output compression** (`hooks.rtkRewrite` / `rtk_enabled`) | `true` | Toggles both external `rtk` rewriting and embedded output compression together |
| **Lifecycle hooks & handoff steps** (`hooks.*`, `handoffNudgeSteps`) | `true`, `120` | Toggles `sessionBrief`, `codeHints`, `readGuard`, `bashReadGuard`, `postEditIndex`, `handoffNudge`, and nudge interval |

In the [dashboard](http://127.0.0.1:8769/), open **Settings → Rules & Hooks** and choose the harness to update. To change a single conversation, ask the assistant to use `configure_team_memory` (`team_memory_configure` in DeepSeek Harness).

   - *"Change the large-file block limit to 4000 lines for this session"* (`scope: "session"`, `large_file_max_lines: 4000`)
   - *"Disable the large-file block rule globally"* (`scope: "global"`, `large_file_block: false`)
   - *"Disable RTK for this session"* (`scope: "session"`, `rtk_enabled: false`)
   - *"Disable all plugin rules for this session"* (`scope: "session"`, `rules_enabled: false`)
   - *"Reset this session's rules to the harness defaults"* (`scope: "session"`, `reset_session: true`)

## Read the dashboard

Open [Overview](http://127.0.0.1:8769/) to see estimated net savings and how each method contributed. **All platforms** combines recorded activity and disables the session selector. Pick a platform to follow its **Latest session**, identified by the last activity time. Choose **Platform total** to include other sessions and background work.

| Overview metric | What it counts |
| --- | --- |
| **Estimated net tokens saved** | Tokens avoided minus the context Team Memory added. If context costs more than it saves, the dashboard shows extra tokens used. |
| **Estimated file reads avoided** | Each distinct file represented by the selected symbol, callers or callees in successful agent graph searches counts once per checkout and session. This assumes one potential read per file. Dashboard browsing and empty searches do not count. The estimate adds nothing to token savings. |
| **Shared memory uses** | Each successful search, brief or automatic hint that returned at least one memory counts once, regardless of how many notes it contained. |
| **Memories used on 2+ platforms** | Each distinct memory returned in this view that also appears on at least two platforms across retained activity. For example, recalling the same note twice in Codex and once in OpenCode gives three uses and one cross-platform memory. |
| **How you saved tokens** | The share of gross savings from each method, before deducting context costs. |

Open **Sharing details** to see the exact groups of platforms that recalled the same notes. The card follows the platform and session filters across all repositories. A third platform recalling an already shared note changes its group while the distinct count stays the same.

Cross-platform matching uses a hash of the repository and full memory ID. Older events without IDs can contribute to total uses but cannot establish reuse across platforms. The counters measure delivery to an assistant. They cannot show whether it acted on a note or would have read a file.

Open **Settings → Running plugins** to see which tools each live plugin registered. Expand a row to inspect the tool names. **Activation unverified** means no current process has reported in. Open the harness or restart it after an upgrade, then refresh Settings. For DeepSeek, restart the service for the profile you actually use. Its native graph tool is `team_memory_explore_code`. Check **Activity** for a successful graph search to confirm use during a review.

Open **Activity** for individual events, latency and two separate percentages.

- **Estimated input savings** compares net savings with estimated uncached input without Team Memory. When only some sessions report input, the dashboard shows their coverage. The net token total still includes all sessions in scope.
- **Intercepted output reduction** measures how much smaller intercepted outputs became where the original size was recorded. It covers only those outputs.

**Unavailable** means the required measurements are missing or the baseline is invalid. Token counts are estimates. Billing depends on the model, caching and provider.

## Explore a local call graph

Use `search_code` to find an implementation by purpose. Once you know a symbol name, use `explore_code` to trace its callers and callees locally without embeddings or Qdrant requests.

![Call graph showing indexRepo and indexFile calling prepareFileChunks, which calls chunkFile](assets/code-graph.png)

In this example, changing `prepareFileChunks` could affect both repository indexing and single-file updates. Select either caller to inspect its numbered source and follow the next link.

1. Install the optional TypeScript parser once per machine using Node.js and npm.

   ```sh
   npm install --prefix "${QDRANT_TEAM_MEMORY_CACHE_DIR:-$HOME/.cache/qdrant-team-memory}/graph-runtime" --ignore-scripts --no-audit --no-fund typescript@5.9.3
   ```

2. Open [Code Graph](http://127.0.0.1:8769/#graph), and enter an allowed checkout path.
3. Search for a JavaScript or TypeScript function or method. **Upstream symbols** counts distinct direct and indirect callers, excluding the selected symbol. Use **Back** to retrace your steps.

For an agent, try this prompt in the Team Memory checkout.

> Use explore_code to find the callers of prepareFileChunks in packages/shared-core/store.js. Which indexing paths should I test after changing it?

The tool takes `repo_path` and `query`. Use `file_path` and `line` to disambiguate names. DeepSeek Harness calls it `team_memory_explore_code`. The first lookup builds a snapshot. Subsequent lookups automatically refresh changed, added, removed or excluded sources. The visible graph checks for changes every 15 seconds.

The graph uses static analysis. Dynamic calls, external packages, custom module aliases and top-level calls may be missing. Anonymous callbacks appear separately. Synchronized copies can have distinct graph nodes even when semantic search groups identical results.

## Token savings compared with SpannerCG

Which tool saves more tokens depends on where the agent spends them. We haven't run a head-to-head benchmark. The dashboard estimates above cover Team Memory alone.

| Where tokens go | Which tool may save more and why |
| --- | --- |
| Repeated file reads and verbose test or build logs | **Team Memory** can limit duplicate reads and compress command output before it enters the conversation. |
| Reconstructing decisions when resuming work | **Team Memory** can retrieve a saved handoff or decision so the agent can skip repeating the investigation. |
| Tracing a call chain or checking the impact of a refactor | Both tools can trace callers and callees. Team Memory builds local JS/TS snapshots. [SpannerCG](https://github.com/cloudspannerecosystem/spannercg/blob/main/using-spannercg.md) also supports exploration of remotely indexed repositories. |

To compare them on your workload, run the same tasks with the same model and repository revision. For equally successful runs, compare total uncached input tokens across all turns, including tool results and automatically added context. Track cached input and model output separately.

## Troubleshooting and upgrades

- **No results** — Check Qdrant connectivity, the allowlist and the repository index. Use the same embedding provider, model and vector dimension across clients sharing a collection.
- **OpenCode shows no memory activity** — Run `opencode mcp list`, check that `qdrant-teammemory` is connected, then ask for an explicit `search_code` or `search_memory` call in the selected session.
- **Need the full output** — Request a bounded file slice or a symbol, raise or disable the large-file line limit (`large_file_max_lines` / `large_file_block`), or disable RTK (`rtk_enabled: false`) globally or for the current session. Prefixing a shell command with `RTK_BYPASS=1` also bypasses compression for a single command.
- **Old dashboard after upgrading** — Update each installed plugin using its guide and restart the assistant. The standalone dashboard can outlive the assistant. Restart it using the updated plugin's script. For a default OpenCode installation, run `node ~/.config/opencode/qdrant-team-memory/bin/config-ui.mjs restart`.

## Data handling

Qdrant receives code vectors, snippets and saved memory content. The selected embedding provider receives the text it embeds. Only allow projects you intend to share with those services.

Each checkout has its own file hash cache. Graph snapshots live in `~/.cache/qdrant-team-memory/graphs-v1/` by default. Snapshots include file paths, symbol locations and relationships. The dashboard reads source from disk when you select a symbol.

Settings and allowlist rules live in `~/.config/qdrant-team-memory/`. Local telemetry in `~/.cache/qdrant-team-memory/telemetry.jsonl` can include file paths, queries and memory excerpts. Per-session rule overrides (`session-overrides.json`) and recent session pointers (`active-sessions.json`) are also stored in `~/.cache/qdrant-team-memory/` and expire automatically after 7 days of inactivity. Review logs before sharing them. Telemetry periodically trims the log to 1,500 events once it exceeds 2,000.

When usage events are missing, the dashboard reads local counters from matching Codex rollout logs, Antigravity transcripts or the OpenCode database. It subtracts Codex cache reads from cumulative input and sums Antigravity uncached input once per step. It retains only usage numbers from the logs. Host counters can cover a longer period than retained plugin events. Set `QDRANT_TM_DISABLE_HOST_DB=1` in the dashboard process environment to disable all three lookups.

## Development

Use Node.js 24 to match CI. Edit shared behavior in `packages/shared-core/`. The packaging script copies it into all five plugins. Run these commands from the repository root.

```sh
node scripts/sync-and-pack.mjs
node scripts/sync-and-pack.mjs --check
node --test tests/suite.test.mjs packages/shared-core/test.mjs
node scripts/sync-and-pack.mjs --archives
```

The shared-core tests exercise temporary Qdrant collections when a local instance is reachable. Archive builds require `tar` and `zip` and write to `dist/`. Verify the resulting files with `(cd dist && sha256sum -c SHA256SUMS)`. See the [CI workflow](.github/workflows/ci.yml), [release workflow](.github/workflows/release.yml) and [changelog](CHANGES.md).

## License

Qdrant Team Memory uses the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), based on [The Shop’s license template](https://github.com/the-shop/mitnc). Section 2 excludes Anthropic and the related parties defined there. See the license for the redistribution conditions and the provision for independent users.
