#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expandUser, isPathAllowed, loadEffectiveConfig, shouldRunHook } from "../core/config.js";

function done() {
  process.stdout.write("{}\n");
  process.exit(0);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

function findGitRoot(startDir) {
  let cur = path.resolve(expandUser(startDir));
  while (true) {
    if (fs.existsSync(path.join(cur, ".git"))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return "";
    cur = parent;
  }
}

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    done();
  }

  if (payload.error) done();
  const convId = String(payload.conversationId || "default");
  const cfg = loadEffectiveConfig({ platform: "antigravity", sessionId: convId });
  if (!shouldRunHook(cfg, "postEditIndex")) done();

  const args = payload?.toolCall?.args || {};
  const filePath = args.Path || args.TargetFile || args.path || args.file_path || "";
  if (!filePath || typeof filePath !== "string") done();

  const workspacePaths = payload.workspacePaths || [];
  const repoPath =
    workspacePaths[0] || payload.cwd || findGitRoot(path.dirname(expandUser(filePath)));
  if (!repoPath) done();

  if (!isPathAllowed(repoPath).allowed || !isPathAllowed(filePath).allowed) {
    done();
  }

  try {
    const bgScript = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../bin/bg-index.mjs"
    );
    const child = spawn(process.execPath, [bgScript, "file", repoPath, filePath], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        QDRANT_TM_PLATFORM: "antigravity",
        QDRANT_TM_SESSION_ID: String(payload.conversationId || "default"),
      },
    });
    child.unref();
  } catch {
    // Fail open
  }

  done();
}

main().catch(done);
