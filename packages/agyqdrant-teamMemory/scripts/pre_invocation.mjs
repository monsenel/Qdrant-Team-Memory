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
import { buildDeduplicatedHints, computeRepoId, recentMemories, resolveRepoRoot } from "../core/store.js";

const STEP_MILESTONES = [180, 350];
const MAX_RECENT_HINT_TURNS = 4;

function noop() {
  process.stdout.write("{}\n");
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
    return { last_prompt_hash: "", last_compactions: 0, nudged_steps: [], recent_hint_turns: [] };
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

  const rawConvId = String(payload.conversationId || "default");
  touchActiveSession("antigravity", rawConvId);
  const cfg = loadEffectiveConfig({ platform: "antigravity", sessionId: rawConvId });
  if (!areRulesEnabled(cfg)) noop();

  const workspacePaths = payload.workspacePaths || [];
  const rawRepo = workspacePaths[0] || payload.cwd || "";
  if (!rawRepo || !fs.existsSync(rawRepo) || !fs.statSync(rawRepo).isDirectory()) {
    noop();
  }

  const repoRoot = resolveRepoRoot(rawRepo);
  if (!isPathAllowed(repoRoot).allowed) noop();

  const convId = rawConvId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const statePath = path.join(os.tmpdir(), `agy-tm-inv-${convId}.json`);
  const state = loadState(statePath);
  const parts = [];

  const compactions = countCheckpoints(String(payload.transcriptPath || ""));
  const prevCompactions = Number(state.last_compactions || 0);
  if (compactions > prevCompactions && compactions > 0) {
    state.last_compactions = compactions;
    state.recent_hint_turns = [];
    try {
      const repoId = computeRepoId(repoRoot);
      const mems = await Promise.race([
        recentMemories(repoId, 5, cfg, true),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500)),
      ]);
      if (mems.length) {
        const lines = mems.map(
          (m) => `- [${m.kind}] (${String(m.id).slice(0, 8)}) ${String(m.content || "").replace(/\s+/g, " ").slice(0, 220)}`
        );
        parts.push(`[team-memory post-compaction recall]\n${lines.join("\n").slice(0, 900)}`);
      }
    } catch {
      // fail open
    }
  }

  if (!Array.isArray(state.recent_hint_turns)) state.recent_hint_turns = [];
  const prompt = String(payload.lastUserInput || "").trim();
  const promptHash = prompt ? crypto.createHash("sha1").update(prompt, "utf8").digest("hex") : "";
  if (shouldRunHook(cfg, "codeHints") && promptHash && promptHash !== state.last_prompt_hash) {
    state.last_prompt_hash = promptHash;
    try {
      const res = await Promise.race([
        buildDeduplicatedHints(repoRoot, prompt.slice(0, 500), state.recent_hint_turns.flat(), cfg, {
          platform: "antigravity",
          sessionId: convId,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1800)),
      ]);
      if (res?.text) {
        parts.push(res.text);
        if (Array.isArray(res.emittedKeys) && res.emittedKeys.length) {
          state.recent_hint_turns.push(res.emittedKeys);
          if (state.recent_hint_turns.length > MAX_RECENT_HINT_TURNS) {
            state.recent_hint_turns = state.recent_hint_turns.slice(-MAX_RECENT_HINT_TURNS);
          }
        }
      }
    } catch {
      // fail open
    }
  }

  const numSteps = Number(payload.initialNumSteps || 0);
  if (!Array.isArray(state.nudged_steps)) state.nudged_steps = [];
  if (shouldRunHook(cfg, "handoffNudge")) {
    const baseMilestone = Number(cfg.handoffNudgeSteps || 120);
    const milestones = baseMilestone === 120 ? STEP_MILESTONES : [baseMilestone, baseMilestone * 2];
    for (const milestone of milestones) {
      if (numSteps >= milestone && !state.nudged_steps.includes(milestone)) {
        state.nudged_steps.push(milestone);
        parts.push(
          `[team-memory] Session reached ${numSteps} steps — at the next milestone, save a handoff via save_memory and recommend starting a fresh chat to cut quadratic token costs.`
        );
        break;
      }
    }
  }

  saveState(statePath, state);
  if (!parts.length) noop();

  process.stdout.write(
    JSON.stringify({
      injectSteps: [{ systemMessage: { systemMessage: parts.join("\n\n") } }],
    }) + "\n"
  );
}

main().catch(noop);
