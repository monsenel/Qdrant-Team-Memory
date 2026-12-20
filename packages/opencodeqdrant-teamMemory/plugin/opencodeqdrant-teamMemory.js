// opencodeqdrant-teamMemory plugin for OpenCode v2 (server) and v2-setup fallback.
// Provides Read & Bash File-Dump Guard, in-process embedded RTK output compression,
// cache-safe chat.message brief/hints/handoff nudges, background Qdrant indexing, and telemetry.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildFileSkeleton } from "../core/chunker.js";
import { compressCommandOutput, bashReadGuardPaths } from "../core/compressor.js";
import {
  areRulesEnabled,
  expandUser,
  getReadGuardPolicy,
  isPathAllowed,
  loadEffectiveConfig,
  shouldRunHook,
  touchActiveSession,
} from "../core/config.js";
import {
  computeRepoId,
  resolveRepoRoot,
} from "../core/store.js";
import { explorationQuery, retrievalState, retrieveContext } from "../core/retrieval.js";
import { recordEvent } from "../core/telemetry.js";

const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BG_INDEX_SCRIPT = path.join(PLUGIN_DIR, "bin", "bg-index.mjs");

const MAX_READ_BYTES = 2 * 1024 * 1024;

const locationHash = [...import.meta.url].reduce(
  (h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0,
  7
);
const sessionStates = (globalThis.__opencodeQdrantTmSessions ??= new Map());
const indexedSessions = (globalThis.__opencodeQdrantTmIndexed ??= new Set());

function getSessionState(sessionKey) {
  let st = sessionStates.get(sessionKey);
  if (!st) {
    if (sessionStates.size >= 50) {
      const oldestKey = sessionStates.keys().next().value;
      if (oldestKey !== undefined) sessionStates.delete(oldestKey);
    }
    st = {
      step: 0,
      reads: new Map(),
      largeWarned: new Set(),
      retrieval: retrievalState(),
      promptReminders: new Map(),
      seenUsageIds: new Set(),
      totalSteps: 0,
      lastNudgeStep: 0,
    };
    sessionStates.set(sessionKey, st);
  }
  return st;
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

/** Resolve a Node.js executable even when running inside a standalone OpenCode binary. */
export function resolveNodeBinary(execPath = process.execPath, env = process.env) {
  const override = String(env?.QDRANT_TM_NODE_BIN || "").trim();
  if (override && fs.existsSync(override)) return override;
  if (/^node(\.exe)?$/i.test(path.basename(String(execPath || "")))) return execPath;

  const binName = process.platform === "win32" ? "node.exe" : "node";
  const pathDirs = String(env?.PATH || "").split(path.delimiter).filter(Boolean);
  const candidates = pathDirs.map((dir) => path.join(dir, binName));
  if (process.platform !== "win32") {
    candidates.push("/usr/local/bin/node", "/usr/bin/node", "/opt/homebrew/bin/node");
  }

  for (const candidate of candidates) {
    try {
      if (process.platform === "win32") {
        if (fs.existsSync(candidate)) return candidate;
      } else {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      }
    } catch {
      // try next candidate
    }
  }
  return "node";
}

function spawnBgIndex(mode, repoPath, filePath, sessionId) {
  try {
    if (!fs.existsSync(BG_INDEX_SCRIPT)) return;
    const args =
      mode === "file"
        ? [BG_INDEX_SCRIPT, "file", repoPath, filePath]
        : [BG_INDEX_SCRIPT, "repo", repoPath];
    const child = spawn(resolveNodeBinary(), args, {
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
  if (!shouldRunHook(cfg, "postEditIndex") || !directory || !isPathAllowed(directory).allowed) return;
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
  touchActiveSession("opencode", sessionKey);
  const cfg = loadEffectiveConfig({ platform: "opencode", sessionId: sessionKey });
  maybeQueueInitialRepoIndex(sessionKey, directory, cfg);

  const st = getSessionState(sessionKey);
  if (st.directory !== directory) {
    st.directory = directory;
    st.retrieval = retrievalState();
    st.promptReminders.clear();
  }
  st.totalSteps += 1;

  // The MCP process is shared by sessions. Carry the ID on this call only.
  if (/^qdrant[-_]teammemory_(get_repo_context|explore_code|search_code|get_symbol|index_repo|search_memory|save_memory|configure_team_memory)$/.test(toolName)) {
    return { modifiedArgs: { ...args, _teamMemorySessionId: sessionKey } };
  }

  if (shouldRunHook(cfg, "codeHints") && cfg.opencodeRetrieval.searches && /^(grep|glob|shell|bash)$/i.test(toolName)) {
    const query = explorationQuery(toolName, args, directory);
    if (query) {
      const { pending, recent } = st.retrieval;
      const key = directory + "\n" + query;
      // Prefetch alongside the original command. Never rewrite or block a search.
      if (!pending.has(key) && Date.now() - (recent.get(key) || 0) > 60000) {
        if (pending.size >= 16) pending.delete(pending.keys().next().value);
        pending.set(key, retrieveContext(directory, query, st.retrieval, cfg,
          { platform: "opencode", sessionId: sessionKey }, "tool").catch(() => []));
      }
    }
  }

  const baseDir = directory || process.cwd();
  let paths = [];
  let isBounded = false;
  let isBash = false;

  if (/^(read|read_file)$/i.test(toolName)) {
    const rg = getReadGuardPolicy(cfg, { isBash: false });
    if (!rg.active) return null;
    const rawFile = String(args?.filePath || args?.file_path || args?.path || "").trim();
    if (!rawFile) return null;
    const expanded = expandUser(rawFile);
    paths = [path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded)];
    const offset = args?.offset;
    const limit = args?.limit;
    isBounded =
      offset !== undefined &&
      limit !== undefined &&
      Number(limit) > 0 &&
      (!rg.largeFileBlock || Number(limit) <= rg.largeFileMaxLines);
  } else if (/^(shell|bash)$/i.test(toolName)) {
    const rg = getReadGuardPolicy(cfg, { isBash: true });
    if (!rg.active) return null;
    const cmd = String(args?.command || args?.cmd || "").trim();
    paths = bashReadGuardPaths(cmd, baseDir);
    isBash = true;
  } else {
    return null;
  }

  const rg = getReadGuardPolicy(cfg, { isBash });
  if (!rg.active || !paths.length) return null;
  st.step += 1;
  const pendingReads = new Map();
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

    const sha1 = getFileSha1(resolved);

    if (!isBounded && sha1) {
      const repoId = computeRepoId(resolveRepoRoot(directory || path.dirname(resolved)));
      const prev = st.reads.get(resolved);
      if (rg.duplicateReadBlock && prev && prev.sha1 === sha1 && st.step - prev.step <= rg.duplicateWindowSteps) {
        st.reads.delete(resolved);
        recordEvent({
          platform: "opencode",
          sessionId: sessionKey,
          repoId,
          event: isBash ? "bash_read_guard_dup" : "read_guard_dup",
          tokensSavedEst: Math.max(200, Math.round(stat.size / 4)),
          rawTokensEst: Math.max(200, Math.round(stat.size / 4)),
          detail: `${path.basename(resolved)} (unchanged since step ${prev.step})`,
          ok: true,
        });
        throw new Error(
          `Blocked duplicate unchanged read of ${path.basename(
            resolved
          )} (unchanged since step ${prev.step}). Reuse prior output, pass offset+limit, or call get_symbol (retrying is allowed).`
        );
      }

      if (rg.largeFileBlock && stat.size <= MAX_READ_BYTES) {
        const raw = fs.readFileSync(resolved);
        if (!raw.subarray(0, 8192).includes(0)) {
          const text = raw.toString("utf8");
          const lineCount = text.split(/\r?\n/).length;
          if (lineCount > rg.largeFileMaxLines) {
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
                event: isBash ? "bash_read_guard_large" : "read_guard_large",
                tokensSavedEst: Math.round(text.length / 4),
                rawTokensEst: Math.round(text.length / 4),
                contextBytes: Buffer.byteLength(skel, "utf8"),
                detail: `${path.basename(resolved)} (${lineCount} lines -> skeleton)`,
                ok: true,
              });
              throw new Error(
                `Large unbounded read (${lineCount} lines > ${rg.largeFileMaxLines}) of ${path.basename(
                  resolved
                )}. Use offset+limit or discover get_symbol via execute with search("get_symbol") (retry once if full file is required):\n${skel}`
              );
            }
          }
        }
      }

      pendingReads.set(resolved, { step: st.step, sha1 });
    }
  }
  for (const [key, value] of pendingReads) st.reads.set(key, value);
  if (st.reads.size > 80) {
    const kept = [...st.reads.entries()]
      .sort((a, b) => Number(a[1]?.step || 0) - Number(b[1]?.step || 0))
      .slice(-60);
    st.reads = new Map(kept);
  }

  return null;
}

async function appendSearchHints(tool, args, result, directory, sessionKey, cfg) {
  const query = explorationQuery(tool, args, directory);
  if (!query) return;
  const state = getSessionState(sessionKey).retrieval;
  const key = directory + "\n" + query;
  const pending = state.pending.get(key);
  if (!pending) return;
  state.pending.delete(key);
  if (cfg && !shouldRunHook(cfg, "codeHints")) return;
  const blocks = await pending;
  if (state !== getSessionState(sessionKey).retrieval || !result || result.isError || result.output?.exitCode > 1 || !isPathAllowed(directory).allowed) return;
  state.recent.set(key, Date.now());
  if (state.recent.size > 64) state.recent.delete(state.recent.keys().next().value);
  for (const block of blocks) {
    if (block.keys.some((k) => state.seen.has(k))) continue;
    const note = "\n\n" + block.text;
    if (Array.isArray(result.content)) {
      result.content = [...result.content, { type: "text", text: note }];
    } else if (typeof result.content === "string") {
      result.content += note;
    } else if (typeof result.output === "string") {
      result.output += note;
    } else if (typeof result.output?.output === "string") {
      result.output = { ...result.output, output: result.output.output + note };
    } else continue;
    block.commit(note);
  }
}

async function handleAfterTool(toolName, args, outputObj, directory, sessionKey) {
  try {
    const cfg = loadEffectiveConfig({ platform: "opencode", sessionId: sessionKey });

    if (
      shouldRunHook(cfg, "rtkRewrite") &&
      /^(shell|bash)$/i.test(toolName) &&
      outputObj &&
      typeof outputObj === "object"
    ) {
      const cmd = String(args?.command || args?.cmd || toolName);
      let bestRes = null;
      const pickBest = (res) => {
        if (!res?.compressed) return;
        if (!bestRes || Number(res.tokensSavedEst || 0) > Number(bestRes.tokensSavedEst || 0)) {
          bestRes = res;
        }
      };

      if (typeof outputObj.output === "string") {
        const res = compressCommandOutput(cmd, outputObj.output);
        if (res.compressed) {
          outputObj.output = res.text;
          pickBest(res);
        }
      } else if (
        outputObj.output &&
        typeof outputObj.output === "object" &&
        typeof outputObj.output.output === "string"
      ) {
        const res = compressCommandOutput(cmd, outputObj.output.output);
        if (res.compressed) {
          outputObj.output = { ...outputObj.output, output: res.text };
          pickBest(res);
        }
      }

      if (typeof outputObj.content === "string") {
        const res = compressCommandOutput(cmd, outputObj.content);
        if (res.compressed) {
          outputObj.content = res.text;
          pickBest(res);
        }
      } else if (Array.isArray(outputObj.content)) {
        let changed = false;
        const nextContent = outputObj.content.map((entry) => {
          if (!entry || typeof entry !== "object" || typeof entry.text !== "string") return entry;
          const res = compressCommandOutput(cmd, entry.text);
          if (!res.compressed) return entry;
          changed = true;
          pickBest(res);
          return { ...entry, text: res.text };
        });
        if (changed) {
          outputObj.content = nextContent;
        }
      }

      if (bestRes) {
        const repoId = directory ? computeRepoId(resolveRepoRoot(directory)) : "";
        recordEvent({
          platform: "opencode",
          sessionId: sessionKey,
          repoId,
          event: "rtk_compress",
          tokensSavedEst: bestRes.tokensSavedEst,
          rawTokensEst: Math.round(bestRes.rawChars / 4),
          detail: `${bestRes.mode}: ${cmd.slice(0, 48)} (${bestRes.rawChars} -> ${bestRes.outChars} chars)`,
          ok: true,
        });
      }
    }

    await appendSearchHints(toolName, args, outputObj, directory, sessionKey, cfg);
    if (!shouldRunHook(cfg, "postEditIndex")) return;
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

function extractUserPromptText(parts) {
  if (!Array.isArray(parts)) return "";
  return parts
    .filter(
      (p) =>
        p &&
        p.type === "text" &&
        !p.synthetic &&
        typeof p.text === "string" &&
        !p.text.trimStart().startsWith("<system-reminder>")
    )
    .map((p) => p.text)
    .join("\n")
    .trim();
}

async function buildPromptReminders(sessionKey, directory, promptText) {
  touchActiveSession("opencode", sessionKey);
  const cfg = loadEffectiveConfig({ platform: "opencode", sessionId: sessionKey });
  if (!areRulesEnabled(cfg)) return [];
  const st = getSessionState(sessionKey);
  if (st.directory !== directory) {
    st.directory = directory;
    st.retrieval = retrievalState();
    st.promptReminders.clear();
  }
  st.totalSteps += 1;

  const meta = { platform: "opencode", sessionId: sessionKey };
  const reminders = [];

  if (!directory || !fs.existsSync(directory) || !isPathAllowed(directory).allowed) return [];
  maybeQueueInitialRepoIndex(sessionKey, directory, cfg);
  const state = st.retrieval;
  const blocks = await retrieveContext(directory, promptText, state, cfg, meta);
  if (state !== st.retrieval) return [];
  for (const block of blocks) {
    const wrapped = `<system-reminder>\n${block.text}\n</system-reminder>`;
    reminders.push(wrapped);
    block.commit(wrapped);
  }

  const threshold = Number(cfg.handoffNudgeSteps || 120);
  if (
    shouldRunHook(cfg, "handoffNudge") &&
    st.totalSteps >= threshold &&
    (st.lastNudgeStep === 0 || st.totalSteps - st.lastNudgeStep >= 60)
  ) {
    st.lastNudgeStep = st.totalSteps;
    const repoId = directory && fs.existsSync(directory) ? computeRepoId(resolveRepoRoot(directory)) : "";
    recordEvent({
      ...meta,
      repoId,
      event: "handoff_nudge",
      detail: `step ${st.totalSteps}`,
      ok: true,
    });
    reminders.push(
      `<system-reminder>\n[team-memory] Long session (${st.totalSteps} steps). Save a concise handoff via save_memory(kind="handoff") and start a fresh session to avoid quadratic context cost.\n</system-reminder>`
    );
  }

  return reminders;
}

async function handleChatMessage(sessionKey, directory, output) {
  try {
    if (!output || !Array.isArray(output.parts)) return;
    if (output.parts.some((p) => p.synthetic && p.text?.includes("[team-memory"))) return;
    const promptText = extractUserPromptText(output.parts);
    if (promptText.trim().startsWith("/")) return;
    const reminders = await buildPromptReminders(sessionKey, directory, promptText);
    for (const r of reminders) {
      output.parts.push({
        type: "text",
        text: r,
        synthetic: true,
      });
    }
  } catch {
    // fail open
  }
}

function isUserMessage(msg) {
  return Boolean(msg && (msg.role === "user" || msg.info?.role === "user"));
}

function extractMessageText(msg) {
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content.trim();
  if (Array.isArray(msg.content)) return extractUserPromptText(msg.content);
  if (Array.isArray(msg.parts)) return extractUserPromptText(msg.parts);
  return "";
}

function messageHasTeamMemory(msg) {
  if (!msg) return false;
  if (typeof msg.content === "string") return msg.content.includes("[team-memory");
  const list = Array.isArray(msg.content) ? msg.content : Array.isArray(msg.parts) ? msg.parts : null;
  if (!list) return false;
  return list.some((p) => typeof p?.text === "string" && p.text.includes("[team-memory"));
}

function userMessageKey(msg, userTurnIndex, promptText) {
  const id = msg?.id || msg?.info?.id || msg?.metadata?.id;
  if (id) return `id:${id}`;
  const digest = crypto.createHash("sha1").update(promptText).digest("hex").slice(0, 12);
  return `turn:${userTurnIndex}:${digest}`;
}

function appendRemindersToMessage(messages, index, reminders) {
  const msg = messages[index];
  if (!msg || !reminders.length || messageHasTeamMemory(msg)) return false;
  if (Array.isArray(msg.content)) {
    const extra = reminders.map((r) => ({ type: "text", text: r }));
    try {
      msg.content.push(...extra);
      return true;
    } catch {
      messages[index] = { ...msg, content: [...msg.content, ...extra] };
      return true;
    }
  }
  if (Array.isArray(msg.parts)) {
    const extra = reminders.map((r) => ({ type: "text", text: r, synthetic: true }));
    try {
      msg.parts.push(...extra);
      return true;
    } catch {
      messages[index] = { ...msg, parts: [...msg.parts, ...extra] };
      return true;
    }
  }
  if (typeof msg.content === "string") {
    const block = reminders.join("\n");
    const nextText = msg.content ? `${msg.content}\n\n${block}` : block;
    try {
      msg.content = nextText;
      return true;
    } catch {
      messages[index] = { ...msg, content: nextText };
      return true;
    }
  }
  return false;
}

async function handleSessionContext(sessionKey, directory, event) {
  try {
    if (!event || !Array.isArray(event.messages) || !event.messages.length) return;
    const st = getSessionState(sessionKey);
    if (st.directory !== directory) {
      st.directory = directory;
      st.retrieval = retrievalState();
      st.promptReminders.clear();
    }

    const userIndices = [];
    for (let i = 0; i < event.messages.length; i += 1) {
      if (isUserMessage(event.messages[i])) userIndices.push(i);
    }
    if (!userIndices.length) return;

    const lastUserPos = userIndices.length - 1;
    for (let u = 0; u < userIndices.length; u += 1) {
      const msgIdx = userIndices[u];
      const msg = event.messages[msgIdx];
      if (messageHasTeamMemory(msg)) continue;
      const promptText = extractMessageText(msg);
      if (!promptText || promptText.trim().startsWith("/")) continue;

      const key = userMessageKey(msg, u, promptText);
      let reminders = st.promptReminders.get(key);
      if (reminders === undefined) {
        if (u !== lastUserPos) continue;
        const retrievalBefore = st.retrieval;
        reminders = await buildPromptReminders(sessionKey, directory, promptText);
        if (st.retrieval !== retrievalBefore) continue;
        st.promptReminders.set(key, reminders);
        if (st.promptReminders.size > 120) {
          const oldest = st.promptReminders.keys().next().value;
          if (oldest !== undefined) st.promptReminders.delete(oldest);
        }
      }

      if (reminders.length) {
        appendRemindersToMessage(event.messages, msgIdx, reminders);
      }
    }
  } catch {
    // fail open
  }
}

export default {
  id: `opencodeqdrant-teammemory-${locationHash.toString(16)}`,

  // OpenCode v2 runtime (PluginInput -> Hooks)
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
        await handleAfterTool(
          String(input?.tool || ""),
          output?.args || input?.args || {},
          output,
          directory || process.cwd(),
          String(input?.sessionID || directory || "opencode")
        );
      },
      "chat.message": async (input, output) => {
        await handleChatMessage(
          String(input?.sessionID || directory || "opencode"),
          directory || process.cwd(),
          output
        );
      },
      event: async ({ event }) => {
        try {
          if (event?.type === "session.compacted") {
            const sid = String(event?.properties?.sessionID || directory || "opencode");
            const st = getSessionState(sid);
            st.reads.clear();
            st.largeWarned.clear();
            st.retrieval = retrievalState();
            st.promptReminders.clear();
            return;
          }
          if (event?.type !== "message.updated") return;
          const info = event?.properties?.info;
          if (!info || info.role !== "assistant" || !info.time?.completed) return;
          const inp = Number(info.tokens?.input || 0);
          if (!(inp > 0) || !info.id) return;
          const sid = String(info.sessionID || directory || "opencode");
          const st = getSessionState(sid);
          if (st.seenUsageIds.has(info.id)) return;
          st.seenUsageIds.add(info.id);
          if (st.seenUsageIds.size > 200) {
            st.seenUsageIds = new Set([...st.seenUsageIds].slice(-120));
          }
          const repoId = directory ? computeRepoId(resolveRepoRoot(directory)) : "";
          recordEvent({
            platform: "opencode",
            sessionId: sid,
            repoId,
            event: "session_usage",
            tokensSavedEst: 0,
            inputTokens: Math.round(inp),
            cachedTokens: Math.max(0, Math.round(Number(info.tokens?.cache?.read || 0))),
            detail: `msg ${String(info.id).slice(0, 12)}`,
            ok: true,
          });
        } catch {
          // fail open
        }
      },
    };
  },

  // OpenCode 2.x setup() runtime
  async setup(ctx) {
    const getDir = () => ctx?.location?.directory || process.cwd();

    if (typeof ctx?.tool?.hook === "function") {
      await ctx.tool.hook("execute.before", (event) => {
        const res = handleBeforeTool(
          String(event?.tool || ""),
          event?.input || {},
          getDir(),
          String(event?.sessionID || getDir() || "opencode")
        );
        if (res?.modifiedArgs) {
          event.input = res.modifiedArgs;
        }
      });

      await ctx.tool.hook("execute.after", async (event) => {
        if (event?.status && event.status !== "completed") {
          const directory = getDir();
          const query = explorationQuery(String(event.tool || ""), event.input || {}, directory);
          if (query) getSessionState(String(event.sessionID || directory)).retrieval.pending.delete(directory + "\n" + query);
          return;
        }
        await handleAfterTool(
          String(event?.tool || ""),
          event?.input || {},
          event?.result ?? event,
          getDir(),
          String(event?.sessionID || getDir() || "opencode")
        );
      });
    }

    if (typeof ctx?.session?.hook === "function") {
      await ctx.session.hook("context", async (event) => {
        await handleSessionContext(
          String(event?.sessionID || event?.sessionId || event?.session?.id || getDir() || "opencode"),
          getDir(),
          event
        );
      });

      try {
        await ctx.session.hook("compaction", (event) => {
          const sid = String(event?.sessionID || event?.sessionId || event?.session?.id || getDir() || "opencode");
          const st = getSessionState(sid);
          st.reads.clear();
          st.largeWarned.clear();
          st.retrieval = retrievalState();
          st.promptReminders.clear();
        });
      } catch {
        // compaction hook optional
      }
    }
  },
};
