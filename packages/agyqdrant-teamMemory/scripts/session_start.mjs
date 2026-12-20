#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  isPathAllowed,
  loadEffectiveConfig,
  shouldRunHook,
  touchActiveSession,
} from "../core/config.js";
import {
  buildCompactBrief, recordDeliveredBrief,
  resolveRepoRoot,
} from "../core/store.js";

function failOpen() {
  process.stdout.write("{}\n");
  process.exit(0);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    failOpen();
  }

  const convId = String(payload.conversationId || "default");
  touchActiveSession("antigravity", convId);
  const cfg = loadEffectiveConfig({ platform: "antigravity", sessionId: convId });
  if (!shouldRunHook(cfg, "sessionBrief")) failOpen();

  const workspacePaths = payload.workspacePaths || [];
  const rawRepo = workspacePaths[0] || payload.cwd || "";
  if (!rawRepo || !fs.existsSync(rawRepo) || !fs.statSync(rawRepo).isDirectory()) {
    failOpen();
  }

  const repoRoot = resolveRepoRoot(rawRepo);
  if (!isPathAllowed(repoRoot).allowed) {
    failOpen();
  }

  let brief = "";
  try {
    if (shouldRunHook(cfg, "postEditIndex")) {
      const bgScript = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../bin/bg-index.mjs"
      );
      const child = spawn(process.execPath, [bgScript, "repo", repoRoot], {
        detached: true,
        stdio: "ignore",
        env: {
          ...process.env,
          QDRANT_TM_PLATFORM: "antigravity",
          QDRANT_TM_SESSION_ID: convId,
        },
      });
      child.unref();
    }
  } catch {
    // non-fatal
  }

  try {
    const res = await Promise.race([
      buildCompactBrief(repoRoot, cfg, {
        platform: "antigravity",
        sessionId: convId,
        autoIndex: false, skipEvent: true,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 3500)),
    ]);
    brief = res?.text || "";
    if (brief.trim()) recordDeliveredBrief(res, {platform:"antigravity", sessionId:convId});
  } catch {
    failOpen();
  }

  if (!brief.trim()) failOpen();
  process.stdout.write(
    JSON.stringify({
      injectSteps: [{ systemMessage: { systemMessage: brief.trim() } }],
    }) + "\n"
  );
}

main().catch(failOpen);
