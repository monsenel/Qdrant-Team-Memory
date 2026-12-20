# Qdrant Team Memory for DeepSeek Harness

Search indexed project code and recall saved memories in DeepSeek Harness. The plugin runs on Node.js and uses your Qdrant instance for storage.

## Installation

[Download the release archive](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest) or build the plugin from source. [English guide](https://github.com/pouyaSamie/Qdrant-Team-Memory/blob/main/packages/dshqdrant-teamMemory/INSTALL_EN.md) · [راهنمای فارسی](https://github.com/pouyaSamie/Qdrant-Team-Memory/blob/main/packages/dshqdrant-teamMemory/INSTALL_FA.md)

### Install from npm

```sh
dsh plugin --profile web add dshqdrant-teammemory
```

Replace `web` if you use a different profile, then restart DeepSeek Harness.

### Install from an archive

- **Command line (`dsh web`):** Run this command, then restart `dsh web`:

  ```sh
  dsh plugin --profile web add /path/to/dshqdrant-teamMemory-0.1.0.tgz
  ```

- **Custom profile:** Replace `web` with your actual profile name:

  ```sh
  dsh plugin --profile <profile> add /path/to/dshqdrant-teamMemory-0.1.0.tgz
  ```

- **DSH Desktop app:** Running `dsh plugin --profile web add ...` updates `profiles/web`, which is separate if your Desktop app manages its own profile. Install through **Plugins → Add plugin** in the Desktop app (choosing the `.tgz` tarball), then restart the app.

---

## Where to Open the UI

1. **Inside every conversation:** Click the **`Memory`** tab right next to `Chat | Trajectory | Context | Fleet`. It opens on **Live Session** telemetry scoped to your current thread (with a quick switcher for **All Sessions**).
2. **Global control center:** Click **`Team Memory`** in the left sidebar.
3. **Configuration settings:** Open **Settings → `dshqdrant-teamMemory`**.

---

## First-time configuration

1. Open the **`Configuration`** tab.
2. Set **Qdrant URL** (default `http://127.0.0.1:6333`) and optional **Qdrant API Key**.
3. Click **Test Connection** → verify it reports `Connected`, then click **Save Configuration**.
4. Choose your **Embedding Backend** (default `auto`):
   - `auto`: uses Ollama (`bge-m3` on `http://127.0.0.1:11434`) if running, else OpenAI-compatible `/embeddings` if a Base URL is configured, else the built-in zero-dependency SHA-1 trigram embedder.
   - All embeddings share the configured **Vector Dim** (`1024` default). Do not change vector dim on an existing non-empty collection.
5. Open the **`Allowlist`** tab and add your main workspace root (for example `/home/user/workspace`).
   - All existing subfolders and any new projects you create inside that root are automatically included.
   - Add an exclusion (`+ Exclude (!)` or prefix `!`) for folders you never want indexed (e.g. `!/home/user/workspace/models`), or place an empty `.team-memory-ignore` file inside any folder.

---

## Live session dashboard

The **Live Session** tab auto-refreshes every **5 seconds** and tracks telemetry across all sessions (`~/.cache/qdrant-team-memory/telemetry.jsonl`):

- **Session Switcher Bar:** Switch between **All Sessions** or any individual thread (`DSH`, `AGY`, or `Codex` badge + live green active indicator + saved token total).
- **KPI Strip:** Estimated Tokens Saved, Read Guards & Rewrites, Memories & Searches, and Average Qdrant Latency (ms).
- **Token Savings Breakdown (Donut Chart):** Visual share of tokens saved by `Read Guard (Large)`, `Read Guard (Duplicate)`, `Symbol Slicing`, and `Code Hints & Briefs`.
- **Activity & Savings Timeline:** 12 chronological buckets plotting event volume bars against the tokens-saved trend line.
- **Operation Breakdown & Repo Footprint:** Per-tool call counts with average Qdrant latency (ms), plus chunk vs. memory size across repositories.
- **Live Event Stream & Inspector:** Filter by `all | guards | search | memory | index` and click any row to inspect its exact timestamp, repo, latency, token savings, and detail.

---

## Tools & Lifecycle Hooks Included

### Model Tools
| Tool | Purpose |
|---|---|
| `team_memory_get_repo_context` | Compact repo map, git branch/recent commits, and up to 5 active memories |
| `team_memory_explore_code` | Trace JS/TS callers and callees during reviews. Supply `repo_path` and one symbol as `query`. See [local graph setup](../../README.md#explore-a-local-call-graph). |
| `team_memory_search_code` | Semantic AST symbol search returning file paths, symbol names, and line ranges |
| `team_memory_get_symbol` | Returns a file's compact `## Symbols` outline or a single symbol's numbered lines |
| `team_memory_index_repo` | Incremental SHA-1 diff indexing into Qdrant (respects `allow.txt`) |
| `team_memory_search_memory` | Semantic search over persistent `decision`, `gotcha`, `rejected_approach`, `handoff`, and `architecture` notes |
| `team_memory_save_memory` | Stores a durable 1–3 sentence memory in Qdrant (optionally superseding an older ID) |
| `team_memory_configure` | Inspects or updates Qdrant/embedding settings, hook toggles, and rule/RTK thresholds globally or per-session |

### Hooks & Rules (Configurable globally or per-session in `Configuration` / `Live Session` or via `team_memory_configure`)
- **Master Switch (`rules.enabled`):** Pause or re-enable all plugin rules and hooks globally or for a specific session.
- **Prompt Instructions (`sessionBrief`):** Injects concise tool usage reminders into the system prompt.
- **Read Guard (`readGuard`, `bashReadGuard`, `rules.*`):** Blocks duplicate unchanged `read` / `bash` dump calls (default 48-step window) and first unbounded large reads (default 400 lines) while returning a compact symbol outline inline (both independently toggleable/configurable).
- **RTK / Output Compression (`rtkRewrite`):** Compresses noisy `bash` / `job_output` text in-process.
- **Post-Edit Auto Index (`postEditIndex`):** Automatically re-indexes modified allowlisted files after `edit`/`write` calls.

---

## Troubleshooting

- **Qdrant unreachable banner:** Ensure Qdrant is running (`curl http://127.0.0.1:6333/collections`), update the URL in **Configuration**, and click **Test Connection**.
- **Switching from `auto` to `builtin` vs `ollama`:** All embeddings default to `1024` dims so switching `Qdrant` works cleanly, though semantic quality is much higher with `ollama` (`bge-m3`) or an OpenAI-compatible embedding model.
- **GPU VRAM cleanup:** Click **Free VRAM** in the top hero bar to immediately unload the Ollama model (`keep_alive: 0`).
