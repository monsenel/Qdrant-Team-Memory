#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildFileSkeleton } from "../core/chunker.js";
import { chooseCommandRewrite, bashReadGuardPaths } from "../core/compressor.js";
import {
  getReadGuardPolicy,
  isPathAllowed,
  loadEffectiveConfig,
  shouldRunHook,
} from "../core/config.js";
import { computeRepoId, resolveRepoRoot } from "../core/store.js";
import { recordEvent } from "../core/telemetry.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPRESS_BIN = path.resolve(HERE, "../bin/tm-compress.mjs");
const MAX_FILE_BYTES = 2 * 1024 * 1024;

function allow(overwriteCmd = null) {
  const out = { decision: "allow" };
  if (overwriteCmd) out.overwrite = { CommandLine: overwriteCmd };
  process.stdout.write(JSON.stringify(out) + "\n");
  process.exit(0);
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: "deny", reason }) + "\n");
  process.exit(0);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

function countCheckpoints(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return 0;
  try {
    const buf = fs.readFileSync(transcriptPath);
    let count = 0;
    const needle = Buffer.from('"type":"CHECKPOINT"');
    let idx = 0;
    while ((idx = buf.indexOf(needle, idx)) !== -1) {
      count++;
      idx += needle.length;
    }
    return count;
  } catch {
    return 0;
  }
}

function loadState(statePath) {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return { compactions: 0, reads: {}, warned_large: [] };
  }
}

function saveState(statePath, state) {
  try {
    const tmp = `${statePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), "utf8");
    fs.renameSync(tmp, statePath);
  } catch {
    // ignore
  }
}

function formatSkeleton(filePath, text) {
  let skel = buildFileSkeleton(path.basename(filePath), text);
  if (skel.length > 1400) {
    const symIdx = skel.indexOf("## Symbols");
    if (symIdx !== -1) {
      const header = skel.split("\n")[0];
      skel = `${header}\n${skel.slice(symIdx)}`.slice(0, 1400);
    } else {
      skel = skel.slice(0, 1400);
    }
  }
  return skel;
}

function checkBashReadGuard(cmd, baseCwd, payload, convId, rg) {
  const paths = bashReadGuardPaths(cmd, baseCwd);
  if (!paths.length) return;
  const statePath = path.join(os.tmpdir(), `agy-tm-read-${convId}.json`);
  let state = loadState(statePath);
  const compactions = countCheckpoints(String(payload.transcriptPath || ""));
  if (compactions > Number(state.compactions || 0)) {
    state = { compactions, reads: {}, warned_large: [] };
  }

  const stepIdx = Number(payload.stepIdx || 0);
  const pendingReads = {};
  for (const filePath of paths) {
    let resolved;
    let stat;
    try {
      resolved = fs.realpathSync(filePath);
      stat = fs.statSync(resolved);
      if (!stat.isFile()) continue;
    } catch {
      continue;
    }
    if (!isPathAllowed(resolved).allowed) continue;

    const key = `${resolved}|null|null`;
    if (!state.reads || typeof state.reads !== "object") state.reads = {};
    const prev = state.reads[key];

    if (
      rg.duplicateReadBlock &&
      prev &&
      prev.mtime === stat.mtimeMs &&
      stepIdx - Number(prev.step ?? -999) >= 0 &&
      stepIdx - Number(prev.step ?? -999) <= rg.duplicateWindowSteps
    ) {
      const delta = stepIdx - Number(prev.step ?? stepIdx);
      delete state.reads[key];
      saveState(statePath, state);
      recordEvent({
        platform: "antigravity",
        sessionId: convId,
        repoId: computeRepoId(resolveRepoRoot(path.dirname(resolved))),
        event: "bash_read_guard_dup",
        tokensSavedEst: Math.max(200, Math.round(stat.size / 4)),
        rawTokensEst: Math.max(200, Math.round(stat.size / 4)),
        detail: `${path.basename(resolved)} (${delta} steps ago)`,
        ok: true,
      });
      deny(
        `Duplicate unchanged bash read blocked: ${path.basename(resolved)} was read ${delta} steps ago. Use get_symbol or a bounded slice (retrying will be allowed).`
      );
    }

    let isText = false;
    let rawBytes = Buffer.alloc(0);
    if (stat.size <= MAX_FILE_BYTES) {
      try {
        rawBytes = fs.readFileSync(resolved);
        isText = !rawBytes.subarray(0, 8192).includes(0);
      } catch {
        continue;
      }
    }

    if (!Array.isArray(state.warned_large)) state.warned_large = [];
    if (rg.largeFileBlock && isText && !state.warned_large.includes(resolved)) {
      const text = rawBytes.toString("utf8");
      const lineCount = text.split(/\r?\n/).length;
      if (lineCount > rg.largeFileMaxLines) {
        state.warned_large.push(resolved);
        if (state.warned_large.length > 80) state.warned_large = state.warned_large.slice(-60);
        saveState(statePath, state);
        const skel = formatSkeleton(resolved, text);
        let msg = `Large unbounded bash read (${lineCount} lines > ${rg.largeFileMaxLines}) of ${path.basename(
          resolved
        )}. Use get_symbol or bounded sed/head/tail (retry is allowed):`;
        if (skel) msg = `${msg}\n${skel}`;
        recordEvent({
          platform: "antigravity",
          sessionId: convId,
          repoId: computeRepoId(resolveRepoRoot(path.dirname(resolved))),
          event: "bash_read_guard_large",
          tokensSavedEst: Math.round(text.length / 4),
          rawTokensEst: Math.round(text.length / 4),
          contextBytes: Buffer.byteLength(skel, "utf8"),
          detail: `${path.basename(resolved)} (${lineCount} lines -> skeleton)`,
          ok: true,
        });
        deny(msg);
      }
    }

    pendingReads[key] = { mtime: stat.mtimeMs, step: stepIdx };
  }
  Object.assign(state.reads, pendingReads);
  if (Object.keys(state.reads).length > 80) {
    const entries = Object.entries(state.reads)
      .sort((a, b) => Number(a[1]?.step || 0) - Number(b[1]?.step || 0))
      .slice(-60);
    state.reads = Object.fromEntries(entries);
  }
  saveState(statePath, state);
}

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    allow();
  }

  const rawConvId = String(payload.conversationId || "default");
  const cfg = loadEffectiveConfig({ platform: "antigravity", sessionId: rawConvId });
  const args = payload?.toolCall?.args || {};
  const cmd = String(args.CommandLine || "").trim();
  const convId = rawConvId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const baseCwd = args.Cwd || payload.cwd || payload.workspacePaths?.[0] || process.cwd();

  const rg = getReadGuardPolicy(cfg, { isBash: true });
  if (rg.active && cmd) {
    checkBashReadGuard(cmd, baseCwd, payload, convId, rg);
  }

  if (!shouldRunHook(cfg, "rtkRewrite")) allow();

  const chosen = chooseCommandRewrite(cmd, {
    platform: "antigravity",
    sessionId: convId,
    compressBin: COMPRESS_BIN,
  });

  if (chosen) {
    if (chosen.mode === "rtk_rewrite") {
      recordEvent({
        platform: "antigravity",
        sessionId: convId,
        event: "rtk_rewrite",
        tokensSavedEst: 350,
        detail: `${cmd.slice(0, 60)} -> ${chosen.command.slice(0, 60)}`,
        ok: true,
      });
    }
    allow(chosen.command);
  }
  allow();
}

main().catch(() => allow());
