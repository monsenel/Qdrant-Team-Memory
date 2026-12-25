import { exploreCode, graphTool, isGraphRuntimeReady } from "./core/graph.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { compressCommandOutput, bashReadGuardPaths } from "./core/compressor.js";
import { buildFileSkeleton } from "./core/chunker.js";
import {
  CONFIGURE_TOOL_PROPERTIES,
  applyConfigureArgs,
  areRulesEnabled,
  ensureDefaultConfigExists,
  expandUser,
  getConfigPath,
  getReadGuardPolicy,
  isPathAllowed,
  loadConfig,
  loadEffectiveConfig,
  shouldRunHook,
  touchActiveSession,
} from "./core/config.js";
import { createApiHandler } from "./core/http-api.js";
import {
  buildCompactBrief, recordDeliveredBrief,
  buildDeduplicatedHints,
  computeRepoId,
  getHealth,
  getRepoContext,
  getSymbol,
  indexFile,
  indexRepo,
  resolveRepoRoot,
  saveMemory,
  searchCode,
  searchMemory,
  testQdrantConnection,
} from "./core/store.js";
import { recordEvent } from "./core/telemetry.js";

import { registerRuntime } from "./core/runtime.js";
export const name = "dshqdrant-teamMemory";
export const inject = ["tools"];

const API_PREFIX = "/api/dshqdrant-teammemory";

function toLosslessJson(value) {
  return JSON.parse(JSON.stringify(value ?? {}));
}

function sessionMeta(exec) {
  const sid = String(exec?.agent?.session?.id || exec?.sessionId || "dsh-session");
  return { platform: "dsh", sessionId: sid };
}

function makeTool({ toolName, description, parameters, concurrencySafe = true, run }) {
  return {
    name: toolName,
    description,
    parameters,
    output: {
      schema: { type: "object" },
      render(_args, value) {
        return [{ type: "text", text: JSON.stringify(value) }];
      },
    },
    isConcurrencySafe: () => concurrencySafe,
    async execute(args, exec) {
      const res = await run(args || {}, sessionMeta(exec));
      return toLosslessJson(res);
    },
  };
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

export function apply(ctx) {
  ensureDefaultConfigExists();

  const tools = [
    makeTool({
      toolName: "team_memory_get_repo_context",
      description:
        "Return compact repo map, git branch/recent commits, and up to 5 active team memories for repo_path.",
      parameters: {
        type: "object",
        properties: {
          repo_path: { type: "string", description: "Absolute repository or workspace directory path." },
        },
        required: ["repo_path"],
      },
      run: async ({ repo_path }, meta) => getRepoContext(repo_path, loadConfig(), meta),
    }),
    makeTool({
      toolName: "team_memory_explore_code",
      description: graphTool.description,
      parameters: graphTool.inputSchema,
      run: (args, meta) => exploreCode(args, meta),
    }),
    makeTool({
      toolName: "team_memory_search_code",
      description:
        "Semantic AST symbol search in Qdrant returning matching functions/classes and line ranges.",
      parameters: {
        type: "object",
        properties: {
          repo_path: { type: "string", description: "Absolute repository directory path." },
          query: { type: "string", description: "Semantic code search query." },
          top_k: { type: "number", description: "Max hits (default 5)." },
        },
        required: ["repo_path", "query"],
      },
      run: async ({ repo_path, query, top_k }, meta) =>
        searchCode(repo_path, query, top_k ?? 5, loadConfig(), meta),
    }),
    makeTool({
      toolName: "team_memory_get_symbol",
      description:
        "Read a file's compact AST skeleton (if symbol_name omitted) or a single symbol's numbered lines.",
      parameters: {
        type: "object",
        properties: {
          repo_path: { type: "string", description: "Absolute repository directory path." },
          file_path: { type: "string", description: "File path relative to repo_path or absolute." },
          symbol_name: { type: "string", description: "Optional symbol name to extract." },
        },
        required: ["repo_path", "file_path"],
      },
      run: async ({ repo_path, file_path, symbol_name }, meta) =>
        getSymbol(repo_path, file_path, symbol_name || "", meta),
    }),
    makeTool({
      toolName: "team_memory_index_repo",
      description:
        "Incrementally index changed files (SHA-1 diff) into the Qdrant AST vector collection (respects allowlist).",
      parameters: {
        type: "object",
        properties: {
          repo_path: { type: "string", description: "Absolute repository directory path." },
        },
        required: ["repo_path"],
      },
      concurrencySafe: false,
      run: async ({ repo_path }, meta) => indexRepo(repo_path, loadConfig(), meta),
    }),
    makeTool({
      toolName: "team_memory_search_memory",
      description:
        "Search persistent team decisions, rejected approaches, gotchas, architecture notes, and handoffs in Qdrant.",
      parameters: {
        type: "object",
        properties: {
          repo_path: { type: "string", description: "Absolute repository directory path." },
          query: { type: "string", description: "Semantic memory search query." },
          kind: {
            type: "string",
            description: "Optional filter: decision|rejected_approach|gotcha|handoff|architecture",
          },
          top_k: { type: "number", description: "Max hits (default 5)." },
        },
        required: ["repo_path", "query"],
      },
      run: async ({ repo_path, query, kind, top_k }, meta) =>
        searchMemory(
          { repoPath: repo_path, query, kind: kind || "", topK: top_k ?? 5 },
          loadConfig(),
          meta
        ),
    }),
    makeTool({
      toolName: "team_memory_save_memory",
      description:
        "Save a concise durable memory (1-3 factual sentences) into Qdrant for cross-session persistence.",
      parameters: {
        type: "object",
        properties: {
          repo_path: { type: "string", description: "Absolute repository directory path." },
          content: { type: "string", description: "Concise 1-3 factual sentence memory." },
          kind: {
            type: "string",
            description: "One of: decision, rejected_approach, gotcha, handoff, architecture",
          },
          branch: { type: "string", description: "Optional git branch override." },
          supersedes_id: { type: "string", description: "Optional prior memory ID to deactivate." },
        },
        required: ["repo_path", "content", "kind"],
      },
      concurrencySafe: false,
      run: async ({ repo_path, content, kind, branch, supersedes_id }, meta) =>
        saveMemory(
          {
            repoPath: repo_path,
            content,
            kind,
            branch: branch || "",
            supersedesId: supersedes_id || "",
          },
          loadConfig(),
          meta
        ),
    }),
    makeTool({
      toolName: "team_memory_configure",
      description:
        "Inspect or update Qdrant / embedding settings, hook toggles, and rule thresholds (e.g. large_file_max_lines, rtk_enabled, rules_enabled) globally or for the current session.",
      parameters: {
        type: "object",
        properties: CONFIGURE_TOOL_PROPERTIES,
      },
      concurrencySafe: false,
      run: async (args, meta) => {
        const cfg = loadConfig();
        if (args.test_only) {
          const tested = await testQdrantConnection(args.qdrant_url || cfg.qdrantUrl, args.qdrant_api_key);
          return { configPath: getConfigPath(), ...tested };
        }
        const applied = applyConfigureArgs(args, {
          platform: "dsh",
          detectedSessionId: meta.sessionId,
          sessionIdSource: "session",
        });
        if (applied.error) return applied;
        const updated = applied.globalConfig;
        const health = await getHealth(updated);
        const mask = (c) => ({
          ...c,
          qdrantApiKey: c.qdrantApiKey ? "***" : "",
          openaiApiKey: c.openaiApiKey ? "***" : "",
        });
        return {
          configPath: getConfigPath(),
          scope: applied.scope,
          ...(applied.sessionKey ? { sessionKey: applied.sessionKey, sessionId: applied.sessionId, sessionIdSource: applied.sessionIdSource } : {}),
          ...(applied.reset ? { reset: true } : {}),
          sessionOverrides: applied.sessionOverrides,
          config: mask(updated),
          effectiveConfig: mask(applied.effectiveConfig),
          health,
        };
      },
    }),
  ];

  for (const toolDef of tools) {
    ctx.tools.register(toolDef);
  }

  registerRuntime("dsh", import.meta.url, tools);

  // Newer DSH versions keep cwd in a session projection, outside session.cwd.
  let workingDirectory;
  ctx.inject(["workingDirectory"], scoped => {
    workingDirectory = scoped.workingDirectory;
    return () => { workingDirectory = undefined; };
  });

  // System prompt guidance
  ctx.inject(["systemPrompt"], (scoped) => {
    const order =
      typeof scoped.systemPrompt.getSectionOrder === "function"
        ? scoped.systemPrompt.getSectionOrder("MCP_SERVERS")
        : 500;
    scoped.systemPrompt.section({
      name: "dshqdrant-teamMemory",
      order,
      interpolate: false,
      text: () => {
        const cfg = loadEffectiveConfig({ platform: "dsh" });
        if (!shouldRunHook(cfg, "sessionBrief")) return "";
        return [
          "[dshqdrant-teamMemory]",
          "- JS/TS graph first: in allowlisted checkouts (when brief shows `Graph: ready (JS/TS)`), call `team_memory_explore_code` before grep/find/read for JS/TS questions, wiring/usage checks, reviews, call flows, and impact. Pass a symbol, partial name, file path, or short phrase; treat returned line-numbered source as already read. The graph refreshes automatically.",
          "- When code hints or `team_memory_search_code` name a JS/TS symbol, pass it to `team_memory_explore_code` to verify callers/callees. Use `team_memory_get_symbol` or bounded reads for unindexed details, configs, docs, or non-JS/TS files.",
          "- Search past choices with `team_memory_search_memory` and save concise decisions, gotchas, or handoffs (1-3 factual sentences) via `team_memory_save_memory`.",
          "- After saving a `handoff` on long tasks, wrap up cleanly so work continues in a fresh session instead of compounding context cost.",
        ].join("\n");
      },
    });
  });

  // Read Guard hook: block duplicate unchanged reads & oversized unbounded reads on first attempt
  // Covers both `read` tool and `bash` file-dump commands (cat/nl/sed/head/tail) via exec.arguments.
  const sessionReads = new Map();
  ctx.tools.guard((execution) => {
    try {
      const sessKey = String(execution?.agent?.session?.id || execution?.sessionId || "dsh-session");
      touchActiveSession("dsh", sessKey);
      const cfg = loadEffectiveConfig({ platform: "dsh", sessionId: sessKey });

      const toolName = String(execution?.name || "");
      const args = execution?.arguments || execution?.args || {};
      const workspaceHint = String(
        (execution?.agent?.session && workingDirectory?.get(execution.agent.session)) ||
          execution?.agent?.session?.cwd ||
          execution?.cwd ||
          execution?.workspace ||
          ""
      ).trim();
      const baseCwd = workspaceHint || process.cwd();

      let paths = [];
      let isBounded = false;
      let isBash = false;

      if (toolName === "read") {
        const rg = getReadGuardPolicy(cfg, { isBash: false });
        if (!rg.active) return undefined;
        const rawPath = String(args.file_path || args.path || "").trim();
        if (!rawPath) return undefined;
        const expanded = expandUser(rawPath);
        paths = [path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(baseCwd, expanded)];
        const offset = args.offset;
        const limit = args.limit;
        isBounded = offset !== undefined && limit !== undefined && Number(limit) > 0;
      } else if (toolName === "bash") {
        const rg = getReadGuardPolicy(cfg, { isBash: true });
        if (!rg.active) return undefined;
        const cmd = String(args.command || args.cmd || "").trim();
        paths = bashReadGuardPaths(cmd, baseCwd);
        isBash = true;
      } else {
        return undefined;
      }

      const rg = getReadGuardPolicy(cfg, { isBash });
      if (!rg.active || !paths.length) return undefined;
      let st = sessionReads.get(sessKey);
      if (!st) {
        if (sessionReads.size >= 50) {
          const oldestKey = sessionReads.keys().next().value;
          if (oldestKey !== undefined) sessionReads.delete(oldestKey);
        }
        st = { step: 0, reads: new Map(), largeWarned: new Set() };
        sessionReads.set(sessKey, st);
      }
      st.step += 1;

      const pendingReads = new Map();
      for (const filePath of paths) {
        if (!filePath || !fs.existsSync(filePath)) continue;
        if (!isPathAllowed(filePath).allowed) continue;

        if (!fs.statSync(filePath).isFile()) continue;
        const sha1 = getFileSha1(filePath);
        if (!isBounded && sha1) {
          const repoId = computeRepoId(resolveRepoRoot(workspaceHint || path.dirname(filePath)));
          const stat = fs.statSync(filePath);
          const prev = st.reads.get(filePath);
          if (rg.duplicateReadBlock && prev && prev.sha1 === sha1 && st.step - prev.step <= rg.duplicateWindowSteps) {
            st.reads.delete(filePath);
            recordEvent({
              platform: "dsh",
              sessionId: sessKey,
              repoId,
              event: isBash ? "bash_read_guard_dup" : "read_guard_dup",
              tokensSavedEst: Math.max(200, Math.round(stat.size / 4)),
              rawTokensEst: Math.max(200, Math.round(stat.size / 4)),
              detail: `${path.basename(filePath)} (unchanged since step ${prev.step})`,
              ok: true,
            });
            return {
              reason: `Blocked duplicate full read of ${path.basename(filePath)} (unchanged since step ${prev.step}). Reuse the prior read output, pass offset+limit, or use team_memory_get_symbol (retry once if strictly required).`,
            };
          }

          if (rg.largeFileBlock && stat.isFile() && stat.size <= 2 * 1024 * 1024) {
            const raw = fs.readFileSync(filePath);
            if (!raw.subarray(0, 4096).includes(0)) {
              const text = raw.toString("utf8");
              const lineCount = text.split(/\r?\n/).length;
              if (lineCount > rg.largeFileMaxLines) {
                const warnKey = `${filePath}:${sha1}`;
                if (!st.largeWarned.has(warnKey)) {
                  st.largeWarned.add(warnKey);
                  if (st.largeWarned.size > 80) {
                    st.largeWarned = new Set([...st.largeWarned].slice(-60));
                  }
                  let skel = buildFileSkeleton(path.basename(filePath), text);
                  if (skel.length > 1400 && skel.includes("## Symbols")) {
                    skel = skel.slice(skel.indexOf("## Symbols"), skel.indexOf("## Symbols") + 1400);
                  }
                  recordEvent({
                    platform: "dsh",
                    sessionId: sessKey,
                    repoId,
                    event: isBash ? "bash_read_guard_large" : "read_guard_large",
                    tokensSavedEst: Math.round(text.length / 4),
                    rawTokensEst: Math.round(text.length / 4),
                    contextBytes: Buffer.byteLength(skel, "utf8"),
                    detail: `${path.basename(filePath)} (${lineCount} lines -> skeleton)`,
                    ok: true,
                  });
                  return {
                    reason: `File ${path.basename(filePath)} has ${lineCount} lines (>${rg.largeFileMaxLines}). Use team_memory_get_symbol or bounded read/sed instead, or retry once if a full read is strictly required.\n${skel}`,
                  };
                }
              }
            }
          }
          pendingReads.set(filePath, { step: st.step, sha1 });
        }
      }
      for (const [key, value] of pendingReads) st.reads.set(key, value);
      if (st.reads.size > 80) {
        const kept = [...st.reads.entries()]
          .sort((a, b) => Number(a[1]?.step || 0) - Number(b[1]?.step || 0))
          .slice(-60);
        st.reads = new Map(kept);
      }
    } catch {
      // Fail open on guard errors
    }
    return undefined;
  });

  const sessionPreStepState = new Map();
  function getSessionState(sessId) {
    let st = sessionPreStepState.get(sessId);
    if (!st) {
      if (sessionPreStepState.size >= 50) {
        const oldest = sessionPreStepState.keys().next().value;
        if (oldest !== undefined) sessionPreStepState.delete(oldest);
      }
      st = {
        briefSent: false,
        recentHintTurns: [],
        totalSteps: 0,
        lastNudgeStep: 0,
        usedGraph: false,
        pendingGraphNudge: false,
        graphNudgeSent: false,
      };
      sessionPreStepState.set(sessId, st);
    }
    return st;
  }

  // Post-Execute hook: incremental Qdrant indexing + embedded pure-JS RTK output compression
  ctx.on("tools/post-execute", async (execution, result, next) => {
    const decision = await next();
    try {
      const meta = sessionMeta(execution);
      const cfg = loadEffectiveConfig({ platform: "dsh", sessionId: meta.sessionId });
      const toolName = String(execution?.name || "");
      const args = execution?.arguments || execution?.args || {};
      const cwd = String(
        (execution?.agent?.session && workingDirectory?.get(execution.agent.session)) ||
          execution?.agent?.session?.cwd ||
          execution?.cwd ||
          execution?.workspace ||
          ""
      ).trim();

      const st = getSessionState(meta.sessionId);
      if (toolName === "team_memory_explore_code") {
        st.usedGraph = true;
        st.pendingGraphNudge = false;
      } else if (!st.usedGraph && !st.graphNudgeSent && cwd && isPathAllowed(cwd).allowed && isGraphRuntimeReady()) {
        const readPath = String(args.file_path || args.path || args.filePath || "");
        const isJsTsRead = (toolName === "read" || toolName === "Read") && /\.[cm]?[jt]sx?$/i.test(readPath);
        const isGrep = toolName === "grep" || toolName === "Grep" || toolName === "ripgrep";
        const isBashGrep = (toolName === "bash" || toolName === "Bash") && /\b(grep|rg|ag|ack)\b/.test(String(args.command || args.cmd || ""));
        if (isJsTsRead || isGrep || isBashGrep) {
          st.pendingGraphNudge = true;
        }
      }

      if (shouldRunHook(cfg, "postEditIndex") && (toolName === "edit" || toolName === "write")) {
        const rawPath = String(args.file_path || args.path || "").trim();
        if (rawPath) {
          const expanded = expandUser(rawPath);
          const filePath = path.isAbsolute(expanded)
            ? path.resolve(expanded)
            : path.resolve(cwd || process.cwd(), expanded);
          if (isPathAllowed(filePath).allowed) {
            const repoPath = cwd || path.dirname(filePath);
            void indexFile(repoPath, filePath, cfg, meta).catch(() => {});
          }
        }
      }

      if (
        shouldRunHook(cfg, "rtkRewrite") &&
        decision?.kind !== "block" &&
        (toolName === "bash" || toolName === "job_output")
      ) {
        const cmd = String(args.command || args.cmd || toolName);
        const rawContent = Array.isArray(decision?.content)
          ? decision.content
          : Array.isArray(result?.content)
            ? result.content
            : null;
        if (rawContent && rawContent.length > 0) {
          let anyCompressed = false;
          let savedTokens = 0;
          let rawLen = 0;
          let outLen = 0;
          let mode = "generic";
          const nextContent = rawContent.map((block) => {
            if (!block || block.type !== "text" || typeof block.text !== "string") {
              return block;
            }
            const res = compressCommandOutput(cmd, block.text);
            if (!res.compressed) return block;
            anyCompressed = true;
            savedTokens += res.tokensSavedEst;
            rawLen += res.rawChars;
            outLen += res.outChars;
            mode = res.mode;
            return { ...block, text: res.text };
          });
          if (anyCompressed) {
            const repoId = cwd ? computeRepoId(resolveRepoRoot(cwd)) : "";
            recordEvent({
              ...meta,
              repoId,
              event: "rtk_compress",
              tokensSavedEst: savedTokens,
              rawTokensEst: Math.round(rawLen / 4),
              detail: `${mode}: ${cmd.slice(0, 48)} (${rawLen} -> ${outLen} chars)`,
              ok: true,
            });
            const { value: _ignoredValue, ...restDecision } = decision || {};
            return { ...restDecision, kind: "accept", content: nextContent };
          }
        }
      }
    } catch {
      // Fail open
    }
    return decision;
  });

  // Cache-safe pre-step hook: startup brief (400ch), deduplicated code hints (320ch), and long-session handoff nudge
  function makeReminderMessage(text, form) {
    const block = Object.freeze({ type: "text", text: `<system-reminder>\n${text}\n</system-reminder>` });
    return Object.freeze({
      id: crypto.randomUUID(),
      role: "user",
      content: Object.freeze([block]),
      source: Object.freeze({ kind: "dshqdrant-teamMemory", form }),
    });
  }

  function extractLatestPromptText(messages) {
    if (!Array.isArray(messages)) return "";
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m || m.source?.kind === "dshqdrant-teamMemory") continue;
      if (m.role && m.role !== "user") continue;
      if (Array.isArray(m.content)) {
        const joined = m.content
          .filter((c) => c && c.type === "text" && typeof c.text === "string")
          .map((c) => c.text)
          .join("\n")
          .trim();
        if (joined && !joined.startsWith("<system-reminder>")) return joined;
      } else if (typeof m.content === "string" && m.content.trim() && !m.content.trim().startsWith("<system-reminder>")) {
        return m.content.trim();
      }
    }
    return "";
  }

  if (typeof ctx.on === "function") {
    ctx.on("agent/pre-step", async ({ agent, step, signal, messages }, next) => {
      const decision = await next();
      try {
        if (!decision || decision.kind === "reject" || signal?.aborted) return decision;
        const baseMessages = Array.isArray(decision.messages) ? decision.messages : [];
        if (step === 1 && baseMessages.length === 0) return decision;

        const sessId = String(agent?.session?.id || "dsh-session");
        touchActiveSession("dsh", sessId);
        const cfg = loadEffectiveConfig({ platform: "dsh", sessionId: sessId });
        if (!areRulesEnabled(cfg)) return decision;
        const st = getSessionState(sessId);
        st.totalSteps += 1;

        const workspace = String(workingDirectory?.get(agent.session) || agent?.session?.cwd || agent?.cwd || "").trim();
        const cwd = path.isAbsolute(workspace) && fs.existsSync(workspace) ? resolveRepoRoot(workspace) : "";
      if (st.cwd && st.cwd !== cwd) {
          st.cwd = cwd;
          st.briefSent = false;
          st.recentHintTurns = [];
          st.usedGraph = false;
          st.pendingGraphNudge = false;
          st.graphNudgeSent = false;
        } else if (!st.cwd) {
          st.cwd = cwd;
        }
        let deliveredBrief;
        const meta = { platform: "dsh", sessionId: sessId };
        const additions = [];
        const promptText = extractLatestPromptText(messages || baseMessages);
        const isSlashCommand = promptText.trim().startsWith("/");

        if (cwd && isPathAllowed(cwd).allowed && !isSlashCommand) {
          if (shouldRunHook(cfg, "sessionBrief") && !st.briefSent) {
            st.briefSent = true;
            try {
              const brief = await Promise.race([
                buildCompactBrief(cwd, cfg, {...meta, skipEvent:true}),
                new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500).unref()),
              ]);
              if (brief?.text) {
                additions.push(makeReminderMessage(brief.text, "brief"));
                deliveredBrief = brief;
              }
            } catch {
              // fail open
            }
          }

          if (st.pendingGraphNudge && !st.usedGraph && !st.graphNudgeSent && shouldRunHook(cfg, "sessionBrief")) {
            additions.push(makeReminderMessage(
              "Graph is ready for this JS/TS checkout — call team_memory_explore_code (symbol, partial name, file path, or short phrase) to get line-numbered source + callers/callees in one call.",
              "graph-nudge"));
            st.graphNudgeSent = true;
            st.pendingGraphNudge = false;
          }

          if (step === 1 && shouldRunHook(cfg, "sessionBrief") &&
              /\b(review|impact|callers?|callees?|wired|wiring|trace|used|usage|reachab\w*|dependenc\w*|how does|do we use|where .* called|who calls)\b/i.test(promptText) &&
              !/\b(readme|documentation|docs|formatting)\b/i.test(promptText)) {
            additions.push(makeReminderMessage(
              "For JS/TS questions, reviews, or usage/wiring checks, call team_memory_explore_code (symbol, partial name, file path, or short phrase) before grep or reading files. Skip for non-code changes.",
              "graph-route"));
          }

          if (shouldRunHook(cfg, "codeHints")) {
            if (promptText) {
              try {
                const recentKeys = st.recentHintTurns.flat();
                const hints = await Promise.race([
                  buildDeduplicatedHints(cwd, promptText, recentKeys, cfg, meta),
                  new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500).unref()),
                ]);
                if (hints?.text) {
                  st.recentHintTurns.push(hints.emittedKeys || []);
                  if (st.recentHintTurns.length > 5) {
                    st.recentHintTurns = st.recentHintTurns.slice(-5);
                  }
                  additions.push(makeReminderMessage(hints.text, "code-hints"));
                }
              } catch {
                // fail open
              }
            }
          }
        }

        const threshold = Number(cfg.handoffNudgeSteps || 120);
        if (
          shouldRunHook(cfg, "handoffNudge") &&
          st.totalSteps >= threshold &&
          (st.lastNudgeStep === 0 || st.totalSteps - st.lastNudgeStep >= 60)
        ) {
          st.lastNudgeStep = st.totalSteps;
          const repoId = cwd && fs.existsSync(cwd) ? computeRepoId(resolveRepoRoot(cwd)) : "";
          recordEvent({
            ...meta,
            repoId,
            event: "handoff_nudge",
            detail: `step ${st.totalSteps}`,
            ok: true,
          });
          additions.push(
            makeReminderMessage(
              `[team-memory] Long session (${st.totalSteps} steps). Save a concise handoff via team_memory_save_memory(kind="handoff") and start a fresh session to avoid quadratic context cost.`,
              "handoff-nudge"
            )
          );
        }

        if (!additions.length || signal?.aborted) return decision;
        if (deliveredBrief) recordDeliveredBrief(deliveredBrief, meta);
        const route = additions.find(m => m.source.form === "graph-route");
        if (route) recordEvent({...meta, repoId:computeRepoId(cwd), event:"graph_guidance",
          contextBytes:Buffer.byteLength(route.content[0].text), tokensSavedEst:0});
        return {
          ...decision,
          kind: "enter",
          messages: [...baseMessages, ...additions],
        };
      } catch {
        return decision;
      }
    });
  }

  // Web Configuration UI API mounted on DSH webServer
  ctx.inject(["webServer"], (scoped) => {
    const server = scoped.webServer;
    const apiHandler = createApiHandler({
      apiPrefix: API_PREFIX,
      uiTitle: "dshqdrant-teamMemory",
      serveHtmlAtUi: true,
      lockedPlatform: "dsh",
    });

    async function handler(req, res) {
      const conn = typeof ctx.get === "function" ? ctx.get("connection") : undefined;
      if (conn && typeof conn.admit === "function") {
        const admission = conn.admit(req);
        if (admission && typeof admission === "object" && admission.rejection !== undefined) {
          res.writeHead(admission.rejection, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: "unauthorized" }));
          return;
        }
      }
      await apiHandler(req, res);
    }

    scoped.effect(
      () => server.register({ kind: "prefix", path: API_PREFIX, handler }),
      "dshqdrant-teamMemory: web api"
    );
  });
}
