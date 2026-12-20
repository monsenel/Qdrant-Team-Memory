# Qdrant Team Memory for Codex

Search indexed project code and recall saved memories in Codex. The plugin runs on Node.js and uses your Qdrant instance for storage.

## Installation

[Download the release archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) or build the plugin from source. [English guide](INSTALL_EN.md) · [راهنمای فارسی](INSTALL_FA.md)

### Marketplace catalog

```sh
codex plugin marketplace add pouyaSamie/Qdrant-Team-Memory
codex plugin add codexqdrant-teammemory@qdrant-team-memory
```

Reopen Codex. To remove this installation, run `codex plugin remove codexqdrant-teammemory@qdrant-team-memory`.

### Archive installer

1. Extract the archive and run the installer:

   ```sh
   tar -xzf codexqdrant-teamMemory-0.1.0.tar.gz
   cd codexqdrant-teamMemory
   ./install.sh
   ```

2. Quit and reopen **Codex Desktop** / **Codex CLI** (`codexqdrant-teamMemory` appears under **Customize -> Plugins -> Installed** and **Personal** via the local `local-qdrant-plugins` marketplace).

### What the archive installer changes
- Creates a local Codex Marketplace (`$CODEX_HOME/marketplaces/local-qdrant-plugins/`) and installs `codexqdrant-teammemory@local-qdrant-plugins` via `codex plugin marketplace add` + `codex plugin add` (backing up `config.toml` to `config.toml.bak-codexqdrant` first, with automatic standalone MCP+skills fallback if `codex` CLI is unavailable).
- Installs stable hook scripts to `$CODEX_HOME/plugins/codexqdrant-teamMemory/` and merges the 4 hook definitions into `$CODEX_HOME/hooks.json` without overwriting your existing hooks.
- Appends a marked rules block to `$CODEX_HOME/AGENTS.md`.
- Initializes `~/.config/qdrant-team-memory/config.json` if absent.

*(Clean removal anytime: `~/.codex/plugins/codexqdrant-teamMemory/uninstall.sh`.)*

---

## Configure Qdrant

When Codex starts the `codexqdrant_teammemory` MCP server, the **Live Session & Configuration Dashboard** starts automatically at:

- **`http://127.0.0.1:8769`**

If you used the archive installer, you can run the dashboard manually:

```sh
node ~/.codex/plugins/codexqdrant-teamMemory/bin/config-ui.mjs
```

### Quick setup

1. Open `http://127.0.0.1:8769` → click **`Configuration`**.
2. Set **Qdrant URL** (default `http://127.0.0.1:6333`) and optional **Qdrant API Key**.
3. Click **Test Connection** → **Save Configuration**.
   *(Or ask Codex directly to call `configure_team_memory` with your `qdrant_url`.)*
4. Go to **`Allowlist`** → add your workspace root folder (all subfolders & new projects inside it are automatically included; use `+ Exclude (!)` or `.team-memory-ignore` for opt-outs).

---

## Live session dashboard

Switch to **`Live Session`** (`5s` auto-refresh) to monitor your Codex threads in real time:

- **Session Switcher:** Filter across all sessions or inspect a single thread (`Codex`, `AGY`, `DSH` badges + active dot).
- **KPI Cards & SVG Charts:** Est. Tokens Saved, Read Guards & RTK Compressions, Memories & Code Searches, Avg Qdrant Latency (ms), **Token Savings Donut Chart**, and **12-Bucket Activity & Savings Timeline**.
- **Operation Performance & Repo Footprint:** Latency bars per operation and chunk/memory ratios per repository.
- **Live Event Stream & Inspector:** Click a hook or MCP call to inspect its metadata and any estimated savings. New Codex startup and prompt hook events record `contextBytes` in local telemetry when they add context. Memory retrieval events no longer receive fixed savings credits.

---

## Hooks, Skills & MCP Tools

### MCP Tools (`codexqdrant_teammemory`)
- `get_repo_context` / `explore_code` / `search_code` / `get_symbol` / `index_repo`
- `search_memory` / `save_memory` (`decision`, `gotcha`, `rejected_approach`, `handoff`, `architecture`)
- `configure_team_memory`

### Codex hooks
| Event | Behavior |
|---|---|
| `SessionStart` | Injects up to two active memories within 400 characters and starts the detached repo indexer. Use `get_repo_context` for the full repo map. |
| `UserPromptSubmit` | Adds up to two AST symbol locations within 320 characters, skips locations emitted in the last five turns, and provides a 25-turn handoff reminder. |
| `PreToolUse` | Configurable read guard on `Read`/`read_file` & `Bash`/`shell` (default 400 lines / 48-call dup window) + optional `rtk`/embedded compression on `Bash`/`shell` |
| `PostToolUse` | Parses `apply_patch` / `Write` / `Edit` paths and updates Qdrant incrementally in the background |

*(All hooks, line/window thresholds, and RTK compression can be toggled or overridden globally or per-session via the dashboard or `configure_team_memory`.)*

---

## Measure context changes

From the repo root, run `node scripts/benchmark-codex-context.mjs <baseline-commit> <model> <reasoning-effort>`. The benchmark uses local Qdrant on port 6333 and existing file-backed Codex authentication. It runs a synthetic project in temporary Codex homes with isolated collections and compares cached input, uncached input, output tokens, and answer checks across nine paired trials.

## Troubleshooting

- **Hooks not firing in Codex:** Check `codex features list | grep hooks` (`hooks` must be `true`, default in modern Codex CLI) and confirm `~/.codex/hooks.json` contains the `codexqdrant-teamMemory` entries.
- **Uninstalling the archive installation:** Run `~/.codex/plugins/codexqdrant-teamMemory/uninstall.sh` — it cleanly removes only `codexqdrant-teamMemory` entries while preserving your `config.toml`, other `hooks.json` entries, and `AGENTS.md` content.
