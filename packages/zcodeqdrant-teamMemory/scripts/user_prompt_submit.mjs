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
import { codeHints, computeRepoId, recentMemories, resolveRepoRoot } from "../core/store.js";

const TRIVIAL_RE =
  /^(yes|no|ok|okay|go|do it|continue|proceed|thanks|thank you|lgtm|looks good|sure)[\s!?.]*$/i;

function noop() {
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
    return { last_prompt_hash: "", turns: 0, nudged: false };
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
    noop();
  }

  const rawConvId = String(
    payload.session_id || payload.sessionId || process.env.CLAUDE_SESSION_ID || "default"
  );
  touchActiveSession("zcode", rawConvId);
  const cfg = loadEffectiveConfig({ platform: "zcode", sessionId: rawConvId });
  if (!areRulesEnabled(cfg) || (!shouldRunHook(cfg, "codeHints") && !shouldRunHook(cfg, "handoffNudge"))) {
    noop();
  }

  const rawRepo =
    payload.cwd ||
    payload.workspace ||
    process.env.ZCODE_PROJECT_DIR ||
    process.env.CLAUDE_PROJECT_DIR ||
    "";
  if (!rawRepo || !fs.existsSync(rawRepo) || !fs.statSync(rawRepo).isDirectory()) {
    noop();
  }

  const repoRoot = resolveRepoRoot(rawRepo);
  if (!isPathAllowed(repoRoot).allowed) noop();

  const convId = rawConvId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const statePath = path.join(os.tmpdir(), `zcode-tm-prompt-${convId}.json`);
  const state = loadState(statePath);
  state.turns = Number(state.turns || 0) + 1;

  const parts = [];
  const prompt = String(payload.prompt || payload.user_prompt || payload.input || "").trim();
  const promptHash = prompt ? crypto.createHash("sha1").update(prompt, "utf8").digest("hex") : "";

  if (shouldRunHook(cfg, "codeHints") && promptHash && promptHash !== state.last_prompt_hash) {
    state.last_prompt_hash = promptHash;
    if (prompt.length >= 15 && !prompt.startsWith("/") && !TRIVIAL_RE.test(prompt)) {
      try {
        const res = await Promise.race([
          codeHints(repoRoot, prompt.slice(0, 500), 4, 0.48, cfg, {
            platform: "zcode",
            sessionId: convId,
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1800)),
        ]);
        if (res?.hint_block) parts.push(res.hint_block);
      } catch {
        // fail open
      }
    }
  }

  const turnThreshold =
    Number(cfg.handoffNudgeSteps || 120) === 120
      ? 25
      : Math.max(2, Math.round(Number(cfg.handoffNudgeSteps || 120) / 5));
  if (shouldRunHook(cfg, "handoffNudge") && state.turns >= turnThreshold && !state.nudged) {
    state.nudged = true;
    try {
      const repoId = computeRepoId(repoRoot);
      const mems = await Promise.race([
        recentMemories(repoId, 2, cfg, true),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 800)),
      ]);
      if (Array.isArray(mems)) {
        parts.push(
          `[team-memory] Session reached ${state.turns} turns — consider saving a concise handoff via save_memory before starting a fresh task.`
        );
      }
    } catch {
      parts.push(
        `[team-memory] Session reached ${state.turns} turns — consider saving a concise handoff via save_memory before starting a fresh task.`
      );
    }
  }

  saveState(statePath, state);
  if (!parts.length) noop();

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext: parts.join("\n\n"),
      },
    }) + "\n"
  );
}

main().catch(noop);
