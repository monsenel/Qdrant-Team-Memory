# Qdrant Team Memory

Give your coding assistant a searchable index of your project and a record of decisions that survives a new chat. Codex, Antigravity, OpenCode, ZCode and DeepSeek Harness can share the same Qdrant collections.

Use it to find a function by purpose, read a single symbol, or pick up a task in another assistant. The plugins also reduce repetitive file reads and verbose shell output. A local dashboard shows what each session saved and what the plugin added to context.

[Download a release](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) · [Archive installation](dist/README.md) · [Configure rules & RTK](#configure-rules-and-rtk) · [Read the dashboard](#read-the-dashboard) · [Data handling](#data-handling)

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
2. In **Configuration**, set the Qdrant URL and API key if required. Choose an embedding provider, test the connection and save. Select `builtin` for local embeddings without another service.
3. In **Allowlist**, add the project root. A parent rule covers subfolders, so exclude any folders you want to keep out of the index.
4. Open the project in your assistant and ask it to index the repository. Check **Repositories** for indexed chunks.

### 4. Try it in two chats

In a project that handles user sign-in, for example, try these prompts.

> Use search_code to find where sign-in sessions expire. Use get_symbol to show just the function that checks expiry.

> Use save_memory to record a handoff that we are reviewing session expiry and still need to check the tests.

Open a new chat in the same repository and ask the assistant to use `search_memory` to recall the latest handoff. You can review or delete that example in **Memories**.

## Configure rules and RTK

All five plugins share a two-level rule system: **Global (whole plugin)** defaults and optional **Per-Session** partial overrides. Unset fields in a session inherit from Global, can be reset to Global with one click, and inactive session overrides are auto-pruned after 7 days.

| Rule / Toggle | Default | What it controls |
| --- | --- | --- |
| **Enable all rules** (`rules.enabled` / `rules_enabled`) | `true` | Master switch to pause or re-enable all plugin rules and hooks |
| **Large-file block** (`rules.largeFileBlock`, `rules.largeFileMaxLines`) | `true`, `400` | Blocks first unbounded file/bash read above N lines (e.g. set to `4000`, or disable independently) |
| **Duplicate-read block** (`rules.duplicateReadBlock`, `rules.duplicateWindowSteps`) | `true`, `48` | Blocks repeated unchanged full reads within N steps (or disable independently) |
| **RTK / Output compression** (`hooks.rtkRewrite` / `rtk_enabled`) | `true` | Toggles both external `rtk` rewriting and embedded output compression together |
| **Lifecycle hooks & handoff steps** (`hooks.*`, `handoffNudgeSteps`) | `true`, `120` | Toggles `sessionBrief`, `codeHints`, `readGuard`, `bashReadGuard`, `postEditIndex`, `handoffNudge`, and nudge interval |

You can change or disable rules in two ways:

1. **Web Config UI** (`http://127.0.0.1:8769`, or **Team Memory** in DeepSeek Harness):
   - Use the **Configuration Scope** selector at the top of **Configuration** to edit **Global** defaults or any active/tracked **Session**, with **Reset Session to Global**.
   - Use the **Session Rules (Quick Overrides)** bar in **Live Session** when a session is selected for instant toggles and inline **Max Lines** updates.
2. **In-chat via the assistant** (`configure_team_memory`, or `team_memory_configure` in DSH):
   - *"Change the large-file block limit to 4000 lines for this session"* (`scope: "session"`, `large_file_max_lines: 4000`)
   - *"Disable the large-file block rule globally"* (`scope: "global"`, `large_file_block: false`)
   - *"Disable RTK for this session"* (`scope: "session"`, `rtk_enabled: false`)
   - *"Disable all plugin rules for this session"* (`scope: "session"`, `rules_enabled: false`)
   - *"Reset this session's rules back to global defaults"* (`scope: "session"`, `reset_session: true`)

## Read the dashboard

![Live Session dashboard showing 10,000 net tokens saved, 20% estimated input savings and 74.2% intercepted output reduction with sample sessions](assets/live-dashboard.png)

Choose **All platforms** for the combined report or select a platform for its totals. Use the **Session** dropdown to drill down. Zero-net sessions stay in the totals and event history but are hidden from the picker. The example above uses sample data.

| Metric | How to read it |
| --- | --- |
| **Est. net tokens saved** | Gross avoided tokens minus context added by the plugin. In the example, 10,450 − 450 = 10,000. A negative result means the plugin added more than it saved. |
| **Est. input savings** | Net savings divided by estimated input without the plugin. With 40,000 uncached input tokens and 10,000 saved, the estimate is 10,000 ÷ 50,000 = **20%**. Cached tokens are excluded. |
| **Intercepted output reduction** | Savings on outputs with an available size baseline divided by their raw size. In the example, 9,650 ÷ 13,000 = **74.2%**. This covers only the intercepted outputs. |
| **Gross savings breakdown** | Each category's share of gross savings. A category showing 100% contributed all the recorded savings. |
| **Memories & Searches** | Counts saved memories, recall events, code searches and automatic hint injections. Connecting the MCP server alone adds no activity. |

**Unavailable** means the required measurements are missing or the baseline is invalid. When only some sessions have host usage, the percentage includes only those sessions and displays its coverage. Net savings still include all sessions in scope. An assistant can report compressed output sizes without reporting total input. Hints and command rewrites alone cannot establish raw output size. Estimates use approximate token counts and heuristic savings for some events. Billing depends on your actual model, caching and provider.

## Troubleshooting and upgrades

- **No results** — Check Qdrant connectivity, the allowlist and the repository index. Use the same embedding provider, model and vector dimension across clients sharing a collection.
- **OpenCode shows no memory activity** — Run `opencode mcp list`, check that `qdrant-teammemory` is connected, then ask for an explicit `search_code` or `search_memory` call in the selected session.
- **Need the full output** — Request a bounded file slice or a symbol, raise or disable the large-file line limit (`large_file_max_lines` / `large_file_block`), or disable RTK (`rtk_enabled: false`) globally or for the current session. Prefixing a shell command with `RTK_BYPASS=1` also bypasses compression for a single command.
- **Old dashboard after upgrading** — Update each installed plugin using its guide and restart the assistant. The standalone dashboard can outlive the assistant. Restart it using the updated plugin's script. For a default OpenCode installation, run `node ~/.config/opencode/qdrant-team-memory/bin/config-ui.mjs restart`.

## Data handling

Qdrant receives code vectors, snippets and saved memory content. The selected embedding provider receives the text it embeds. Only allow projects you intend to share with those services.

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
