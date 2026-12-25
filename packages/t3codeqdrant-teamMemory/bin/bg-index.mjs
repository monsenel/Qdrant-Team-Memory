#!/usr/bin/env node
import { loadConfig } from "../core/config.js";
import { indexFile, indexRepo } from "../core/store.js";

const [, , mode, repoPath, filePath] = process.argv;

async function main() {
  const cfg = loadConfig();
  const meta = {
    ...(process.env.QDRANT_TM_PLATFORM ? { platform: process.env.QDRANT_TM_PLATFORM } : {}),
    ...(process.env.QDRANT_TM_SESSION_ID ? { sessionId: process.env.QDRANT_TM_SESSION_ID } : {}),
  };
  if (mode === "repo" && repoPath) {
    await indexRepo(repoPath, cfg, meta);
  } else if (mode === "file" && repoPath && filePath) {
    await indexFile(repoPath, filePath, cfg, meta);
  }
}

main().catch(() => {
  process.exit(0);
});
