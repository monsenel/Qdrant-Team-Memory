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
import { isGraphRuntimeReady } from "../core/graph.js";
import {
  formatSessionBrief, deliveredMemoryIds,
  getRepoContext,
  gitMetadata,
  resolveRepoRoot,
} from "../core/store.js";
import { recordEvent } from "../core/telemetry.js";

function failOpen() {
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

  const sessId = String(
    payload.session_id || payload.sessionId || process.env.CLAUDE_SESSION_ID || "default"
  );
  touchActiveSession("zcode", sessId);
  const cfg = loadEffectiveConfig({ platform: "zcode", sessionId: sessId });
  if (!shouldRunHook(cfg, "sessionBrief")) failOpen();

  const rawRepo =
    payload.cwd ||
    payload.workspace ||
    process.env.ZCODE_PROJECT_DIR ||
    process.env.CLAUDE_PROJECT_DIR ||
    "";
  if (!rawRepo || !fs.existsSync(rawRepo) || !fs.statSync(rawRepo).isDirectory()) {
    failOpen();
  }

  const repoRoot = resolveRepoRoot(rawRepo);
  if (!isPathAllowed(repoRoot).allowed) failOpen();

  let queued = false;
  const t0 = Date.now();
  try {
    if (shouldRunHook(cfg, "postEditIndex")) {
      const bgScript = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../bin/bg-index.mjs"
      );
      const child = spawn(process.execPath, [bgScript, "repo", repoRoot], {
        detached: true,
        stdio: "ignore",
        env: { ...process.env, QDRANT_TM_PLATFORM: "zcode", QDRANT_TM_SESSION_ID: sessId },
      });
      child.unref();
      queued = true;
    }
  } catch {
    // non-fatal
  }

  let brief = "";
  try {
    const ctxData = await Promise.race([
      getRepoContext(repoRoot, cfg, {
        platform: "zcode",
        sessionId: sessId,
        autoIndex: false,
        skipEvent: true,
        fullMemoryIds: true,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 3500).unref()),
    ]);
    const meta = gitMetadata(repoRoot);
    const repoMap =
      ctxData.repo_map && !String(ctxData.repo_map).startsWith("Not indexed yet.")
        ? ctxData.repo_map
        : "";
    brief = formatSessionBrief(
      ctxData.repo_id,
      meta,
      ctxData.memories || [],
      repoMap,
      queued,
      undefined,
      isGraphRuntimeReady()
    );
    recordEvent({
      platform: "zcode",
      sessionId: sessId,
      repoId: ctxData.repo_id,
      event: "session_start",
      memoryIds: deliveredMemoryIds(brief, ctxData.memories || []),
      latencyMs: Date.now() - t0,
      tokensSavedEst: (ctxData.memories?.length || 0) * 120 + (repoMap ? 400 : 0),
      contextBytes: Buffer.byteLength(brief, "utf8"),
      detail: `${ctxData.memories?.length || 0} memories loaded`,
      ok: true,
    });
  } catch {
    failOpen();
  }

  if (!brief.trim()) failOpen();
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: brief.trim(),
      },
    }) + "\n"
  );
}

main().catch(failOpen);
