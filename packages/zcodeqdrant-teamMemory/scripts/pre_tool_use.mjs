#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildFileSkeleton } from "../core/chunker.js";
import { chooseCommandRewrite, bashReadGuardPaths } from "../core/compressor.js";
import {
  expandUser,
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

function allow(updatedInput = null) {
  if (updatedInput) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          updatedInput,
        },
      }) + "\n"
    );
  }
  process.exit(0);
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }) + "\n"
  );
  process.exit(0);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

function loadState(statePath) {
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return { step: 0, reads: {}, warned_large: [] };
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

  const rawSessId = String(
    payload.session_id || payload.sessionId || process.env.CLAUDE_SESSION_ID || "default"
  );
  const cfg = loadEffectiveConfig({ platform: "zcode", sessionId: rawSessId });
  const toolName = String(payload.tool_name || payload.toolName || "");
  const input = payload.tool_input || payload.toolInput || {};
  const sessId = rawSessId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const baseCwd =
    payload.cwd || process.env.ZCODE_PROJECT_DIR || process.env.CLAUDE_PROJECT_DIR || process.cwd();

  // Shell command guard (bash file-dumps) + RTK/embedded compression rewrite
  if (/^(Bash|shell|exec_command)$/i.test(toolName)) {
    const cmdKey =
      typeof input.command === "string"
        ? "command"
        : typeof input.cmd === "string"
          ? "cmd"
          : typeof input.CommandLine === "string"
            ? "CommandLine"
            : null;
    if (!cmdKey) allow();
    const cmd = input[cmdKey].trim();

    // Check bash file-read guard first
    const bashRg = getReadGuardPolicy(cfg, { isBash: true });
    if (bashRg.active) {
      const statePath = path.join(os.tmpdir(), `zcode-tm-read-${sessId}.json`);
      const state = loadState(statePath);
      state.step = Number(state.step || 0) + 1;
      const pendingReads = {};
      for (const filePath of bashReadGuardPaths(cmd, baseCwd)) {
        let resolved;
        let stat;
        try {
          resolved = fs.realpathSync(filePath);
          stat = fs.statSync(resolved);
        } catch {
          resolved = null;
        }
        if (resolved && stat?.isFile() && isPathAllowed(resolved).allowed) {
          const key = `${resolved}|null|null`;
          if (!state.reads || typeof state.reads !== "object") state.reads = {};
          const prev = state.reads[key];

          if (
            bashRg.duplicateReadBlock &&
            prev &&
            prev.mtime === stat.mtimeMs &&
            state.step - Number(prev.step ?? -999) >= 0 &&
            state.step - Number(prev.step ?? -999) <= bashRg.duplicateWindowSteps
          ) {
            const delta = state.step - Number(prev.step ?? state.step);
            delete state.reads[key];
            saveState(statePath, state);
            recordEvent({
              platform: "zcode",
              sessionId: sessId,
              repoId: computeRepoId(resolveRepoRoot(baseCwd || path.dirname(resolved))),
              event: "bash_read_guard_dup",
              tokensSavedEst: Math.max(200, Math.round(stat.size / 4)),
              rawTokensEst: Math.max(200, Math.round(stat.size / 4)),
              detail: `${path.basename(resolved)} (${delta} calls ago)`,
              ok: true,
            });
            deny(
              `Duplicate unchanged bash read blocked: ${path.basename(
                resolved
              )} was read ${delta} calls ago. Use get_symbol or bounded slice (retry is allowed).`
            );
          }

          if (!Array.isArray(state.warned_large)) state.warned_large = [];
          if (bashRg.largeFileBlock && stat.size <= MAX_FILE_BYTES && !state.warned_large.includes(resolved)) {
            try {
              const rawBytes = fs.readFileSync(resolved);
              if (!rawBytes.subarray(0, 8192).includes(0)) {
                const text = rawBytes.toString("utf8");
                const lineCount = text.split(/\r?\n/).length;
                if (lineCount > bashRg.largeFileMaxLines) {
                  state.warned_large.push(resolved);
                  if (state.warned_large.length > 80) state.warned_large = state.warned_large.slice(-60);
                  saveState(statePath, state);
                  const skel = buildFileSkeleton(path.basename(resolved), text).slice(0, 1400);
                  recordEvent({
                    platform: "zcode",
                    sessionId: sessId,
                    repoId: computeRepoId(resolveRepoRoot(baseCwd || path.dirname(resolved))),
                    event: "bash_read_guard_large",
                    tokensSavedEst: Math.round(text.length / 4),
                    rawTokensEst: Math.round(text.length / 4),
                    contextBytes: Buffer.byteLength(skel, "utf8"),
                    detail: `${path.basename(resolved)} (${lineCount} lines -> skeleton)`,
                    ok: true,
                  });
                  deny(
                    `Large unbounded bash read (${lineCount} lines > ${bashRg.largeFileMaxLines}) of ${path.basename(
                      resolved
                    )}. Use get_symbol or bounded read/sed instead (retry if full file is required):\n${skel}`
                  );
                }
              }
            } catch {
              // ignore
            }
          }

          pendingReads[key] = { mtime: stat.mtimeMs, step: state.step };
        }
      }
      if (Object.keys(pendingReads).length) {
        Object.assign(state.reads, pendingReads);
        saveState(statePath, state);
      }
    }

    if (!shouldRunHook(cfg, "rtkRewrite")) allow();
    const chosen = chooseCommandRewrite(cmd, {
      platform: "zcode",
      sessionId: rawSessId,
      compressBin: COMPRESS_BIN,
    });
    if (chosen) {
      if (chosen.mode === "rtk_rewrite") {
        recordEvent({
          platform: "zcode",
          sessionId: rawSessId,
          event: "rtk_rewrite",
          tokensSavedEst: 350,
          detail: `${cmd.slice(0, 60)} -> ${chosen.command.slice(0, 60)}`,
          ok: true,
        });
      }
      allow({ ...input, [cmdKey]: chosen.command });
    }
    allow();
  }

  // File Read guard
  if (/^(Read|read_file)$/i.test(toolName)) {
    const readRg = getReadGuardPolicy(cfg, { isBash: false });
    if (!readRg.active) allow();
    const rawFile = input.file_path || input.filePath || input.path || input.Path || "";
    if (!rawFile || typeof rawFile !== "string") allow();

    const absPath = path.isAbsolute(expandUser(rawFile))
      ? expandUser(rawFile)
      : path.resolve(baseCwd, expandUser(rawFile));

    let resolved;
    let stat;
    try {
      resolved = fs.realpathSync(absPath);
      stat = fs.statSync(resolved);
      if (!stat.isFile()) allow();
    } catch {
      allow();
    }

    if (!isPathAllowed(resolved).allowed) allow();

    const statePath = path.join(os.tmpdir(), `zcode-tm-read-${sessId}.json`);
    const state = loadState(statePath);
    state.step = Number(state.step || 0) + 1;

    const startLine = input.offset ?? input.StartLine ?? null;
    const endLine = input.limit ?? input.EndLine ?? null;
    const key = `${resolved}|${startLine}|${endLine}`;
    if (!state.reads || typeof state.reads !== "object") state.reads = {};
    const prev = state.reads[key];

    if (
      readRg.duplicateReadBlock &&
      prev &&
      prev.mtime === stat.mtimeMs &&
      state.step - Number(prev.step ?? -999) >= 0 &&
      state.step - Number(prev.step ?? -999) <= readRg.duplicateWindowSteps
    ) {
      const delta = state.step - Number(prev.step ?? state.step);
      delete state.reads[key];
      saveState(statePath, state);
      recordEvent({
        platform: "zcode",
        sessionId: sessId,
        repoId: computeRepoId(resolveRepoRoot(baseCwd || path.dirname(resolved))),
        event: "read_guard_dup",
        tokensSavedEst: Math.max(200, Math.round(stat.size / 4)),
        rawTokensEst: Math.max(200, Math.round(stat.size / 4)),
        detail: `${path.basename(resolved)} (${delta} calls ago)`,
        ok: true,
      });
      deny(
        `Duplicate unchanged read blocked: you already read this exact range of ${path.basename(
          resolved
        )} ${delta} calls ago. Reuse the prior output, pass offset/limit, or use get_symbol (retrying is allowed).`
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
    if (readRg.largeFileBlock && isText && startLine === null && endLine === null && !state.warned_large.includes(resolved)) {
      const text = rawBytes.toString("utf8");
      const lineCount = text.split(/\r?\n/).length;
      if (lineCount > readRg.largeFileMaxLines) {
        state.warned_large.push(resolved);
        if (state.warned_large.length > 80) {
          state.warned_large = state.warned_large.slice(-60);
        }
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
        let msg = `Large unbounded read (${lineCount} lines > ${readRg.largeFileMaxLines}) of ${path.basename(
          resolved
        )}. Use this symbol outline + targeted offset/limit or get_symbol (retry if full file is required):`;
        if (skel) msg = `${msg}\n${skel}`;
        recordEvent({
          platform: "zcode",
          sessionId: sessId,
          repoId: computeRepoId(resolveRepoRoot(baseCwd || path.dirname(resolved))),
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

    state.reads[key] = { mtime: stat.mtimeMs, step: state.step };
    if (Object.keys(state.reads).length > 80) {
      const entries = Object.entries(state.reads)
        .sort((a, b) => Number(a[1]?.step || 0) - Number(b[1]?.step || 0))
        .slice(-60);
      state.reads = Object.fromEntries(entries);
    }
    saveState(statePath, state);
  }

  allow();
}

main().catch(() => allow());
