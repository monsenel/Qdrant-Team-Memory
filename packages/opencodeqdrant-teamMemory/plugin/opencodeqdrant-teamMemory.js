// opencodeqdrant-teamMemory plugin for OpenCode v2 (setup) and v1 (server).
// Provides Read Guard, optional RTK shell compression, automatic background
// repository & post-edit Qdrant indexing, and shared live session telemetry.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildFileSkeleton } from "../core/chunker.js";
import { expandUser, isPathAllowed, loadConfig } from "../core/config.js";
import { computeRepoId, resolveRepoRoot } from "../core/store.js";
import { recordEvent } from "../core/telemetry.js";

const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BG_INDEX_SCRIPT = path.join(PLUGIN_DIR, "bin", "bg-index.mjs");

const READ_WINDOW = 12;
const LARGE_LINE_THRESHOLD = 400;
const MAX_READ_BYTES = 2 * 1024 * 1024;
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

const locationHash = [...import.meta.url].reduce(
  (h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0,
  7
);
const sessionStates = (globalThis.__opencodeQdrantTmSessions ??= new Map());
const indexedSessions = (globalThis.__opencodeQdrantTmIndexed ??= new Set());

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

function getFileSha1(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    if (stat.size > 4_000_000) return `${stat.size}:${Math.trunc(stat.mtimeMs)}`;
    const buf = fs.readFileSync(filePath);
    return crypto.createHash("sha1").update(buf).digest("hex");
  } catch {
    return null;
  }
}

function spawnBgIndex(mode, repoPath, filePath, sessionId) {
  try {
    if (!fs.existsSync(BG_INDEX_SCRIPT)) return;
    const args = mode === "file" ? [BG_INDEX_SCRIPT, "file", repoPath, filePath] : [BG_INDEX_SCRIPT, "repo", repoPath];
    const child = spawn(process.execPath, args, {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        QDRANT_TM_PLATFORM: "opencode",
        QDRANT_TM_SESSION_ID: String(sessionId || "opencode"),
      },
    });
    child.unref();
  } catch {
    // fail open
  }
}

function maybeQueueInitialRepoIndex(sessionKey, directory, cfg) {
  if (!cfg.hooks.postEditIndex || !directory) return;
  const key = `${sessionKey}:${directory}`;
  if (indexedSessions.has(key)) return;
  indexedSessions.add(key);
  if (indexedSessions.size > 60) {
    const first = indexedSessions.values().next().value;
    if (first !== undefined) indexedSessions.delete(first);
  }
  try {
    const repoRoot = resolveRepoRoot(directory);
    if (isPathAllowed(repoRoot).allowed) {
      spawnBgIndex("repo", repoRoot, "", sessionKey);
    }
  } catch {
    // fail open
  }
}

function handleBeforeTool(toolName, args, directory, sessionKey) {
  const cfg = loadConfig();
  maybeQueueInitialRepoIndex(sessionKey, directory, cfg);

  // 1. Optional RTK shell compression
  if (/^(shell|bash)$/i.test(toolName) && cfg.hooks.rtkRewrite && typeof args?.command === "string") {
    const cmd = args.command.trim();
    if (isSafeAllowlisted(cmd)) {
      const rtkBin = findRtk();
      if (rtkBin) {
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
            platform: "opencode",
            sessionId: sessionKey,
            repoId: directory ? computeRepoId(resolveRepoRoot(directory)) : "",
            event: "rtk_rewrite",
            tokensSavedEst: 350,
            detail: `${cmd.slice(0, 60)} -> ${rewritten.slice(0, 60)}`,
            ok: true,
          });
          return { modifiedArgs: { ...args, command: rewritten } };
        }
      }
    }
    return null;
  }

  // 2. Read Guard (duplicate unchanged reads & oversized unbounded reads)
  if (/^(read|read_file)$/i.test(toolName) && cfg.hooks.readGuard) {
    const rawFile = String(args?.filePath || args?.file_path || args?.path || "").trim();
    if (!rawFile) return null;
    const baseDir = directory || process.cwd();
    const absPath = path.isAbsolute(expandUser(rawFile))
      ? expandUser(rawFile)
      : path.resolve(baseDir, expandUser(rawFile));

    let resolved;
    let stat;
    try {
      resolved = fs.realpathSync(absPath);
      stat = fs.statSync(resolved);
      if (!stat.isFile()) return null;
    } catch {
      return null;
    }

    if (!isPathAllowed(resolved).allowed) return null;

    let st = sessionStates.get(sessionKey);
    if (!st) {
      if (sessionStates.size >= 50) {
        const oldestKey = sessionStates.keys().next().value;
        if (oldestKey !== undefined) sessionStates.delete(oldestKey);
      }
      st = { step: 0, reads: new Map(), largeWarned: new Set() };
      sessionStates.set(sessionKey, st);
    }
    st.step += 1;

    const offset = args?.offset;
    const limit = args?.limit;
    const isBounded = offset !== undefined && limit !== undefined && Number(limit) > 0;
    const sha1 = getFileSha1(resolved);

    if (!isBounded && sha1) {
      const repoId = computeRepoId(resolveRepoRoot(directory || path.dirname(resolved)));
      const prev = st.reads.get(resolved);
      if (prev && prev.sha1 === sha1 && st.step - prev.step <= READ_WINDOW) {
        st.reads.delete(resolved);
        recordEvent({
          platform: "opencode",
          sessionId: sessionKey,
          repoId,
          event: "read_guard_dup",
          tokensSavedEst: Math.max(200, Math.round(stat.size / 4)),
          detail: `${path.basename(resolved)} (unchanged since step ${prev.step})`,
          ok: true,
        });
        throw new Error(
          `Blocked duplicate unchanged read of ${path.basename(
            resolved
          )} (unchanged since step ${prev.step}). Reuse prior output, pass offset+limit, or call get_symbol (retrying is allowed).`
        );
      }

      if (stat.size <= MAX_READ_BYTES) {
        const raw = fs.readFileSync(resolved);
        if (!raw.subarray(0, 8192).includes(0)) {
          const text = raw.toString("utf8");
          const lineCount = text.split(/\r?\n/).length;
          if (lineCount > LARGE_LINE_THRESHOLD) {
            const warnKey = `${resolved}:${sha1}`;
            if (!st.largeWarned.has(warnKey)) {
              st.largeWarned.add(warnKey);
              if (st.largeWarned.size > 80) {
                st.largeWarned = new Set([...st.largeWarned].slice(-60));
              }
              let skel = buildFileSkeleton(path.basename(resolved), text);
              if (skel.length > 1400 && skel.includes("## Symbols")) {
                skel = skel.slice(skel.indexOf("## Symbols"), skel.indexOf("## Symbols") + 1400);
              }
              recordEvent({
                platform: "opencode",
                sessionId: sessionKey,
                repoId,
                event: "read_guard_large",
                tokensSavedEst: Math.max(250, Math.round((text.length - skel.length) / 4)),
                detail: `${path.basename(resolved)} (${lineCount} lines -> skeleton)`,
                ok: true,
              });
              throw new Error(
                `Large unbounded read (${lineCount} lines) of ${path.basename(
                  resolved
                )}. Use offset+limit or qdrant-teammemory get_symbol (retry once if full file is required):\n${skel}`
              );
            }
          }
        }
      }

      st.reads.set(resolved, { step: st.step, sha1 });
      if (st.reads.size > 80) {
        const kept = [...st.reads.entries()]
          .sort((a, b) => Number(a[1]?.step || 0) - Number(b[1]?.step || 0))
          .slice(-60);
        st.reads = new Map(kept);
      }
    }
  }

  return null;
}

function handleAfterTool(toolName, args, directory, sessionKey) {
  try {
    const cfg = loadConfig();
    if (!cfg.hooks.postEditIndex) return;
    if (!/^(edit|write|patch|apply_patch|multiedit)$/i.test(toolName)) return;

    const baseDir = directory || process.cwd();
    const rawFile = String(args?.filePath || args?.file_path || args?.path || "").trim();
    if (rawFile) {
      const absPath = path.isAbsolute(expandUser(rawFile))
        ? expandUser(rawFile)
        : path.resolve(baseDir, expandUser(rawFile));
      const repoRoot = resolveRepoRoot(directory || path.dirname(absPath));
      if (isPathAllowed(repoRoot).allowed && isPathAllowed(absPath).allowed) {
        spawnBgIndex("file", repoRoot, absPath, sessionKey);
      }
      return;
    }

    if (baseDir) {
      const repoRoot = resolveRepoRoot(baseDir);
      if (isPathAllowed(repoRoot).allowed) {
        spawnBgIndex("repo", repoRoot, "", sessionKey);
      }
    }
  } catch {
    // fail open
  }
}

export default {
  id: `opencodeqdrant-teammemory-${locationHash.toString(16)}`,

  // OpenCode v2 runtime
  async setup(ctx) {
    const getDir = () => ctx?.location?.directory || process.cwd();

    if (typeof ctx?.tool?.hook === "function") {
      await ctx.tool.hook("execute.before", (event) => {
        const res = handleBeforeTool(
          String(event?.tool || ""),
          event?.input || {},
          getDir(),
          String(event?.sessionID || "opencode")
        );
        if (res?.modifiedArgs) {
          event.input = res.modifiedArgs;
        }
      });

      await ctx.tool.hook("execute.after", (event) => {
        handleAfterTool(
          String(event?.tool || ""),
          event?.input || {},
          getDir(),
          String(event?.sessionID || "opencode")
        );
      });
    }
  },

  // OpenCode v1 runtime fallback
  async server({ directory }) {
    return {
      "tool.execute.before": async (input, output) => {
        const res = handleBeforeTool(
          String(input?.tool || ""),
          output?.args || {},
          directory || process.cwd(),
          String(input?.sessionID || directory || "opencode")
        );
        if (res?.modifiedArgs) {
          output.args = res.modifiedArgs;
        }
      },
      "tool.execute.after": async (input, output) => {
        handleAfterTool(
          String(input?.tool || ""),
          output?.args || input?.args || {},
          directory || process.cwd(),
          String(input?.sessionID || directory || "opencode")
        );
      },
    };
  },
};
