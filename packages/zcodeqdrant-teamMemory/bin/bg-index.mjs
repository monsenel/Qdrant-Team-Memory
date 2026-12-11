#!/usr/bin/env node
import { loadConfig } from "../core/config.js";
import { indexFile, indexRepo } from "../core/store.js";

const [, , mode, repoPath, filePath] = process.argv;

async function main() {
  const cfg = loadConfig();
  if (mode === "repo" && repoPath) {
    await indexRepo(repoPath, cfg);
  } else if (mode === "file" && repoPath && filePath) {
    await indexFile(repoPath, filePath, cfg);
  }
}

main().catch(() => {
  process.exit(0);
});
