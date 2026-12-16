#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { buildFileSkeleton } from "../core/chunker.js";
import {
  expandUser,
  getReadGuardPolicy,
  isPathAllowed,
  loadEffectiveConfig,
} from "../core/config.js";
import { computeRepoId, resolveRepoRoot } from "../core/store.js";
import { recordEvent } from "../core/telemetry.js";

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function allow() {
  process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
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
  const rg = getReadGuardPolicy(cfg, { isBash: false });
  if (!rg.active) allow();

  const args = payload?.toolCall?.args || {};
  const filePath = args.Path || args.AbsolutePath || args.path || "";
  if (!filePath || typeof filePath !== "string") allow();

  let resolved;
  try {
    resolved = fs.realpathSync(expandUser(filePath));
  } catch {
    allow();
  }
  let stat;
  try {
    stat = fs.statSync(resolved);
    if (!stat.isFile()) allow();
  } catch {
    allow();
  }

  if (!isPathAllowed(resolved).allowed) allow();

  const convId = rawConvId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const statePath = path.join(os.tmpdir(), `agy-tm-read-${convId}.json`);
  let state = loadState(statePath);

  const compactions = countCheckpoints(String(payload.transcriptPath || ""));
  if (compactions > Number(state.compactions || 0)) {
    state = { compactions, reads: {}, warned_large: [] };
  }

  const stepIdx = Number(payload.stepIdx || 0);
  const startLine = args.StartLine ?? null;
  const endLine = args.EndLine ?? null;
  const key = `${resolved}|${startLine}|${endLine}`;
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
      event: "read_guard_dup",
      tokensSavedEst: Math.max(200, Math.round(stat.size / 4)),
      rawTokensEst: Math.max(200, Math.round(stat.size / 4)),
      detail: `${path.basename(resolved)} (${delta} steps ago)`,
      ok: true,
    });
    deny(
      `Duplicate unchanged read blocked: you already read this exact range of ${path.basename(
        resolved
      )} ${delta} steps ago in the same context window. Reuse it or request a different line range (retrying will be allowed).`
    );
  }

  let isText = false;
  let rawBytes = Buffer.alloc(0);
  if (stat.size <= MAX_FILE_BYTES) {
    try {
      rawBytes = fs.readFileSync(resolved);
      isText = !rawBytes.subarray(0, 8192).includes(0);
    } catch {
      allow();
    }
  }

  if (!Array.isArray(state.warned_large)) state.warned_large = [];
  if (rg.largeFileBlock && isText && startLine === null && endLine === null && !state.warned_large.includes(resolved)) {
    const text = rawBytes.toString("utf8");
    const lineCount = text.split(/\r?\n/).length;
    if (lineCount > rg.largeFileMaxLines) {
      state.warned_large.push(resolved);
      saveState(statePath, state);
      let skel = buildFileSkeleton(path.basename(resolved), text);
      if (skel.length > 1400) {
        const symIdx = skel.indexOf("## Symbols");
        if (symIdx !== -1) {
          const header = skel.split("\n")[0];
          skel = `${header}\n${skel.slice(symIdx)}`.slice(0, 1400);
        } else {
          skel = skel.slice(0, 1400);
        }
      }
      let msg = `Large unbounded read (${lineCount} lines > ${rg.largeFileMaxLines}) of ${path.basename(
        resolved
      )}. Use this AST outline + targeted StartLine/EndLine (or retry if full file is required):`;
      if (skel) msg = `${msg}\n${skel}`;
      recordEvent({
        platform: "antigravity",
        sessionId: convId,
        repoId: computeRepoId(resolveRepoRoot(path.dirname(resolved))),
        event: "read_guard_large",
        tokensSavedEst: Math.round(text.length / 4),
        rawTokensEst: Math.round(text.length / 4),
        contextBytes: Buffer.byteLength(skel, "utf8"),
        detail: `${path.basename(resolved)} (${lineCount} lines -> skeleton)`,
        ok: true,
      });
      deny(msg);
    }
  }

  state.reads[key] = { mtime: stat.mtimeMs, step: stepIdx };
  if (Object.keys(state.reads).length > 80) {
    const entries = Object.entries(state.reads)
      .sort((a, b) => Number(a[1]?.step || 0) - Number(b[1]?.step || 0))
      .slice(-60);
    state.reads = Object.fromEntries(entries);
  }
  saveState(statePath, state);
  allow();
}

main().catch(allow);
