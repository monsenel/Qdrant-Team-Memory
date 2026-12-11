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

1. Reopen your harness. In Codex or Antigravity, open the dashboard at `http://127.0.0.1:8769` after the plugin starts. In DeepSeek Harness, open **Team Memory**.
2. Under **Configuration**, enter your Qdrant endpoint and an API key if required. Test the connection and save.
3. Under **Allowlist**, add the project folder you want to index. Adding a parent folder includes its subfolders. Use an exclude rule to omit a subfolder.
4. Open an allowlisted project. Try asking the assistant to find a function or recall a project decision.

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

Set the new version in the three plugin manifests and push a matching `vX.Y.Z` tag. The release workflow runs the tests, builds the GitHub release archives, and publishes the DeepSeek Harness package to npm using [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/).
