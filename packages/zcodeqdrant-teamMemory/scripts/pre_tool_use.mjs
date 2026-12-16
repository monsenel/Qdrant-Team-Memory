#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { buildFileSkeleton } from "../core/chunker.js";
import {
  expandUser,
  getReadGuardPolicy,
  isPathAllowed,
  loadEffectiveConfig,
  shouldRunHook,
} from "../core/config.js";
import { computeRepoId, resolveRepoRoot } from "../core/store.js";
import { recordEvent } from "../core/telemetry.js";

const UNSAFE_TOKENS = ["|", "||", ";", ">", "<", "$(", "`", "\n"];
const SAFE_CD_RE = /^cd\s+[^;&|`$()<>]+$/;
const ALLOW_PREFIXES = [
  "git status",
  "git diff",
  "git log",
  "git show",
  "pytest",
  "vitest",
  "jest",
  "playwright",
  "tsc",
  "eslint",
  "ruff",
  "mypy",
  "cargo test",
  "cargo check",
  "cargo build",
  "npm --prefix",
  "npm test",
  "npm run test",
  "npm run typecheck",
  "npm run check",
  "npm run lint",
  "npm run build",
  "npx vitest",
  "npx playwright",
  "npx tsc",
  "npx eslint",
  "pnpm test",
  "docker ps",
  "docker logs",
];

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

function findRtk() {
  for (const d of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(d, "rtk");
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // continue
    }
  }
  const local = path.join(os.homedir(), ".local", "bin", "rtk");
  try {
    fs.accessSync(local, fs.constants.X_OK);
    if (fs.statSync(local).isFile()) return local;
  } catch {
    // not installed
  }
  return null;
}

function isSafeAllowlisted(cmd) {
  if (!cmd || cmd.includes("RTK_BYPASS=1")) return false;
  if (UNSAFE_TOKENS.some((t) => cmd.includes(t))) return false;
  const segments = cmd.split("&&").map((s) => s.trim());
  if (segments.some((s) => !s || s.startsWith("rtk "))) return false;
  let hasAllowed = false;
  for (const seg of segments) {
    if (ALLOW_PREFIXES.some((p) => seg === p || seg.startsWith(p + " "))) {
      hasAllowed = true;
      continue;
    }
    if (!SAFE_CD_RE.test(seg)) return false;
  }
  return hasAllowed;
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

  // Shell command RTK rewrite
  if (/^(Bash|shell|exec_command)$/i.test(toolName)) {
    if (!shouldRunHook(cfg, "rtkRewrite")) allow();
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
    if (!isSafeAllowlisted(cmd)) allow();
    const rtkBin = findRtk();
    if (!rtkBin) allow();

    let rewritten = "";
    let status = 1;
    try {
      rewritten = execFileSync(rtkBin, ["rewrite", "--", cmd], {
        encoding: "utf8",
        timeout: 1000,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      status = 0;
    } catch (err) {
      status = err?.status ?? 1;
      rewritten = String(err?.stdout || "").trim();
    }

    if ((status === 0 || status === 3) && rewritten.includes("rtk ") && rewritten !== cmd) {
      recordEvent({
        platform: "zcode",
        sessionId: sessId,
        event: "rtk_rewrite",
        tokensSavedEst: 350,
        detail: `${cmd.slice(0, 60)} -> ${rewritten.slice(0, 60)}`,
        ok: true,
      });
      allow({ ...input, [cmdKey]: rewritten });
    }
    allow();
  }

  // File Read guard
  if (/^(Read|read_file)$/i.test(toolName)) {
    const readRg = getReadGuardPolicy(cfg, { isBash: false });
    if (!readRg.active) allow();
    const rawFile = input.file_path || input.filePath || input.path || input.Path || "";
    if (!rawFile || typeof rawFile !== "string") allow();

    const baseCwd =
      payload.cwd || process.env.ZCODE_PROJECT_DIR || process.env.CLAUDE_PROJECT_DIR || process.cwd();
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
          tokensSavedEst: Math.max(250, Math.round((text.length - skel.length) / 4)),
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
