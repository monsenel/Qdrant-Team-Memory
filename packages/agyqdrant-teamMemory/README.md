# Qdrant Team Memory for Antigravity

Search indexed project code and recall saved memories in Antigravity. The plugin runs on Node.js and uses your Qdrant instance for storage.

## Installation

[Download the release archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) or build the plugin from source. [English guide](INSTALL_EN.md) · [راهنمای فارسی](INSTALL_FA.md)

1. Extract the archive and run the installer:

   ```sh
   tar -xzf agyqdrant-teamMemory-0.1.0.tar.gz
   cd agyqdrant-teamMemory
   ./install.sh
   ```

2. Reload Antigravity (the plugin appears under **Customizations → Plugins** as **`agyqdrant-teamMemory`**).

*The installer creates `~/.config/qdrant-team-memory/config.json` (if missing) and installs a real directory copy into `~/.gemini/config/plugins/agyqdrant-teamMemory/` with resolved script paths.*

---

## Configure Qdrant

Once Antigravity loads the MCP server, the standalone **Live Session & Configuration Dashboard** starts in the background at:

- **`http://127.0.0.1:8769`**

It runs independently of Antigravity. You can start, inspect, restart, or stop it anytime from any terminal:

```sh
node ~/.gemini/config/plugins/agyqdrant-teamMemory/bin/config-ui.mjs status
node ~/.gemini/config/plugins/agyqdrant-teamMemory/bin/config-ui.mjs restart
node ~/.gemini/config/plugins/agyqdrant-teamMemory/bin/config-ui.mjs stop
```

### Quick setup

1. Open `http://127.0.0.1:8769` → click **`Configuration`**.
2. Enter your **Qdrant URL** (default `http://127.0.0.1:6333`) and optional **Qdrant API Key**.
3. Click **Test Connection** → **Save Configuration**.
   *(Alternatively, just ask Antigravity to call `configure_team_memory` with your `qdrant_url`.)*
4. Go to **`Allowlist`** → add your workspace root folder (all subfolders & future projects inside it are automatically included; use `+ Exclude (!)` to opt a subfolder out, or place `.team-memory-ignore` inside any folder).

---

## Live session dashboard

The **`Live Session`** tab (auto-refreshes every 5s) shows estimated token savings and recent indexing activity:

- **Session Switcher:** Filter across all sessions or drill into an individual conversation (`AGY`, `DSH`, `Codex` badges + active status dot).
- **KPI Strip:** Est. Tokens Saved, Guards & Rewrites, Memories & Searches, Avg Qdrant Latency (ms).
- **Token Savings Breakdown (SVG Donut Chart):** Read Guard (Large), Read Guard (Duplicate), Symbol Slicing, Code Hints & Briefs, and RTK Compression.
- **Activity & Savings Timeline:** 12-bucket chart showing event density vs. token savings over time.
- **Operation Breakdown & Repo Footprint:** Average Qdrant latency per tool + indexed chunks vs. memories per repo.
- **Live Event Stream & Inspector:** Click any event row to view exact timestamp, session, repo, latency, and token savings.

---

## Hooks & MCP Tools Reference

### MCP Tools (`agyqdrant-teamMemory_qdrant`)
- `get_repo_context` — Repo map + git branch/recent commits + top 5 active memories
- `explore_code` — Trace a changed JS/TS function after reviewing the diff. Supply `repo_path` and one symbol as `query`. See [local graph setup](../../README.md#explore-a-local-call-graph).
- `search_code` — Semantic AST symbol search returning file + line ranges
- `get_symbol` — Compact `## Symbols` outline or numbered symbol slice
- `index_repo` — Incremental SHA-1 repo indexer (respects `allow.txt`)
- `search_memory` / `save_memory` — Persistent `decision`, `gotcha`, `rejected_approach`, `handoff`, and `architecture` storage
- `configure_team_memory` — Inspect/update Qdrant settings, change or disable rules/RTK globally or per-session, or retrieve the Config Web UI URL

### Antigravity Lifecycle Hooks (`hooks.json`)
| Hook | Purpose |
|---|---|
| `SessionStart` | Injects `[team-memory]` brief + queues detached incremental repo index |
| `PreInvocation` | Injects AST symbol hints (`score >= 0.48`), post-compaction memory recall, and step 180/350 handoff nudge |
| `PreToolUse` (`read_file`, `view_file`) | Blocks unchanged duplicate reads (configurable window, default 48 steps) & first unbounded large reads (configurable threshold, default 400 lines) with inline outline |
| `PreToolUse` (`run_command`) | Bash read guard + optional `rtk` / embedded output compression for read-only/test commands |
| `PostToolUse` | Spawns detached incremental file re-indexing after edits on allowlisted paths |

*(All hooks, rule thresholds, and RTK compression are fail-open and configurable globally or per-session in the dashboard's **Configuration** / **Live Session** tabs or via `configure_team_memory` / `/configure`.)*

---

## Troubleshooting

- **Plugin page is missing or outdated:** Reopen Antigravity and confirm the plugin is enabled.
- **Port `8769` already in use:** If another harness is serving the Team Memory dashboard, open that dashboard. Otherwise, set a different `configUiPort` in `~/.config/qdrant-team-memory/config.json` and restart the dashboard.
- **Unload Ollama VRAM:** Click **Free Ollama VRAM** in the top bar of the Web UI.
