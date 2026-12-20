# `opencodeqdrant-teamMemory`

OpenCode can look up project memories and code symbols automatically in allowlisted repositories. The plugin uses the shared Qdrant configuration, collections and allowlist. You can still call all seven MCP tools explicitly.

## Automatic retrieval

After installation, open [Configuration](http://127.0.0.1:8769) and check **OpenCode automatic retrieval**. Allow your project in **Allowlist**, then start a new chat there.

- The first prompt gets a startup brief. Substantive prompts of at least 12 characters trigger parallel code and memory searches using one embedding of up to 500 characters. Short acknowledgments and slash commands skip those searches.
- **Session Brief** controls the brief and enables the memory search option. **Code Hints** controls prompt symbol lookup and enables the search suggestion option.
- For simple identifiers in `rg`, `grep`, `find -name`, and native grep/glob calls, the plugin starts symbol lookup alongside the tool. It can append file paths and line ranges to the result. The original command still runs. Prefix shell commands with `RTK_BYPASS=1` to skip suggestions and compression.
- The embedding provider receives prompt excerpts and recognized search terms. Select the built-in provider or a local Ollama instance to keep embeddings on your machine. Treat project notes as reference material and verify them against current code.
- The default budgets are 400 characters for the brief, 400 for memory matches and 320 for code hints, excluding reminder tags. Lookups share a 1,500 ms network deadline. If one lookup times out, available results can still be used. Repeated context is suppressed within the session.

To configure manually, merge the following property into `~/.config/qdrant-team-memory/config.json`. Other harnesses do not run the OpenCode retrieval hooks.

```json
{
  "opencodeRetrieval": {
    "memories": true,
    "searches": true,
    "briefChars": 400,
    "memoryChars": 400,
    "hintChars": 320,
    "timeoutMs": 1500
  }
}
```

**Verify it** by asking about an indexed symbol or a saved decision. In **Live Session**, look for `auto_search_memory` and `auto_search_code` attempts, then `memory_hints` and `code_hints` for delivered results. Automatic hints add context overhead and receive no estimated savings credit. Explicit MCP calls have their own events.

In OpenCode Code Mode, the model may see the server with “8 tools, none shown.” Ask it to use `execute` with `return await search("get_repo_context")`, then call the exact path returned by discovery. This also works with `explore_code`, `get_symbol`, `search_memory` and `search_code`.

## Local benchmark

From the repository root with local Qdrant and Ollama running and `bge-m3` installed, run the following command. It requires the baseline Git commit and `tar`.

```sh
node scripts/benchmark-opencode-retrieval.mjs a079f43
```

Append the name of an installed Ollama model with tool support to measure answer accuracy, prompt evaluation counts and simulated grep calls. The benchmark uses synthetic source files and temporary collections. It runs both versions of the OpenCode prompt hook directly. It never runs model-generated commands. Prompt counts include repeated history and cannot establish billed uncached tokens.

## Installation

```sh
cd opencodeqdrant-teamMemory
chmod +x install.sh
./install.sh
```

Finish any active work and quit OpenCode Desktop or exit the CLI. If you use the shared background server, run `opencode service restart`. Reopen OpenCode and check `opencode mcp list` for `qdrant-teammemory`.

## Upgrades & OpenCode UI Persistence

- **Survives OpenCode CLI & UI upgrades:** OpenCode CLI (`~/.opencode/bin/`) and OpenCode Desktop UI (`~/.config/ai.opencode.desktop/cli/`) store their app binaries separately from your user config. Plugins (`~/.config/opencode/plugins/opencodeqdrant-teamMemory.js`), MCP config (`~/.config/opencode/opencode.json` under `mcp["qdrant-teammemory"]`), skills, `AGENTS.md`, and shared Qdrant settings (`~/.config/qdrant-team-memory/`) stay untouched when you install or upgrade OpenCode Desktop or CLI.
- **Upgrading the plugin itself:** Re-run `bash install.sh` from a new archive or checkout to refresh the plugin files in `~/.config/opencode/qdrant-team-memory/` without overwriting `~/.config/qdrant-team-memory/config.json` or `allow.txt`.
- **Verify live wiring:**
  - `opencode mcp list` should show `✓ qdrant-teammemory  connected`.
  - `opencode debug config` should include `mcp["qdrant-teammemory"]` with `"type": "local"`.
  - `~/.local/share/opencode/log/opencode.log` should show `message="mcp connected" server=qdrant-teammemory tools=7` and `msg="loading plugin" id=.../opencodeqdrant-teamMemory.js` after restarting OpenCode.

## Clean Uninstall

```sh
~/.config/opencode/qdrant-team-memory/uninstall.sh
```
