#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  areRulesEnabled,
  isPathAllowed,
  loadEffectiveConfig,
  shouldRunHook,
  touchActiveSession,
} from "../core/config.js";
import { computeRepoId, resolveRepoRoot, searchCode } from "../core/store.js";
import { recordEvent } from "../core/telemetry.js";

const HINT_HEADER = "[team-memory code hints]";
const MAX_HINT_CHARS = 320;
const RECENT_TURNS = 5;

const TRIVIAL_RE =
  /^(yes|no|ok|okay|go|do it|continue|proceed|thanks|thank you|lgtm|looks good|sure)[\s!?.]*$/i;

function noop() {
  process.stdout.write(JSON.stringify({ continue: true }) + "\n");
  process.exit(0);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

function loadState(statePath) {
  if (!statePath) return undefined;
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return undefined;
  }
}

function saveState(statePath, state) {
  try {
    const tmp = `${statePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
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
    noop();
  }

  const convId = String(payload.session_id || payload.conversationId || "");
  touchActiveSession("codex", convId || "default");
  const cfg = loadEffectiveConfig({ platform: "codex", sessionId: convId || "default" });
  if (!areRulesEnabled(cfg) || (!shouldRunHook(cfg, "codeHints") && !shouldRunHook(cfg, "handoffNudge"))) {
    noop();
  }

  const rawRepo = payload.cwd || payload.workspace || "";
  if (!rawRepo || !fs.existsSync(rawRepo) || !fs.statSync(rawRepo).isDirectory()) {
    noop();
  }

  const repoRoot = resolveRepoRoot(rawRepo);
  if (!isPathAllowed(repoRoot).allowed) noop();

  const sessionKey = crypto.createHash("sha256").update(convId).digest("hex");
  const statePath = convId ? path.join(os.tmpdir(), `codex-tm-prompt-${sessionKey}.json`) : null;
  // Carry the handoff counter forward for sessions that predate hashed state filenames.
  const legacyPath = /^[a-zA-Z0-9._-]{1,128}$/.test(convId)
    ? path.join(os.tmpdir(), `codex-tm-prompt-${convId}.json`)
    : null;
  const state = loadState(statePath) ?? loadState(legacyPath) ?? { turns: 0, nudged: false };
  state.turns = Number(state.turns || 0) + 1;
  state.hints = (state.hints || []).filter(({ turn }) => turn >= state.turns - RECENT_TURNS);

  const repoId = computeRepoId(repoRoot);
  const prompt = String(payload.prompt || payload.user_prompt || payload.input || "").trim();
  const started = Date.now();
  let hintBlock = "";
  let emittedCount = 0;
  if (shouldRunHook(cfg, "codeHints") && prompt.length >= 15 && !prompt.startsWith("/") && !TRIVIAL_RE.test(prompt)) {
    try {
      const res = await Promise.race([
        searchCode(repoRoot, prompt.slice(0, 500), 4, cfg, { skipEvent: true }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1800).unref()),
      ]);
      const lines = [HINT_HEADER];
      let size = HINT_HEADER.length;
      const recent = new Set(state.hints.map(({ key }) => key));
      for (const hit of res.results || []) {
        if (hit.score < 0.48 || !hit.file_path || !hit.symbol_name) continue;
        const key = JSON.stringify([repoId, hit.file_path, hit.symbol_name, hit.start_line, hit.end_line]);
        if (recent.has(key)) continue;
        const line = `- ${hit.file_path}:L${hit.start_line}-${hit.end_line} (${hit.symbol_name})`;
        if (size + line.length + 1 > MAX_HINT_CHARS) continue;
        lines.push(line);
        size += line.length + 1;
        recent.add(key);
        state.hints.push({ key, turn: state.turns });
        if (++emittedCount === 2) break;
      }
      if (emittedCount) hintBlock = lines.join("\n");
    } catch {
      // fail open
    }
  }

  let nudge = "";
  const turnThreshold =
    Number(cfg.handoffNudgeSteps || 120) === 120
      ? 25
      : Math.max(2, Math.round(Number(cfg.handoffNudgeSteps || 120) / 5));
  if (shouldRunHook(cfg, "handoffNudge") && state.turns >= turnThreshold && !state.nudged) {
    state.nudged = true;
    nudge = `[team-memory] Session reached ${state.turns} turns — consider saving a concise handoff via save_memory before starting a fresh thread.`;
  }

  if (statePath) saveState(statePath, state);
  const context = [hintBlock, nudge].filter(Boolean).join("\n\n");
  if (!context) noop();
  recordEvent({
    platform: "codex",
    sessionId: convId || "default",
    repoId,
    event: hintBlock ? "code_hints" : "handoff_nudge",
    latencyMs: Date.now() - started,
    contextBytes: Buffer.byteLength(context, "utf8"),
    detail: hintBlock ? `${emittedCount} hints emitted` : "",
  });

  process.stdout.write(
    JSON.stringify({
      continue: true,
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext: context,
      },
    }) + "\n",
    () => process.exit(0)
  );
}

main().catch(noop);
