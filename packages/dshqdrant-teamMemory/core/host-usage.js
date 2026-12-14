import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Only retain numeric counters. Never return transcript text or tool arguments.
const cache = new Map();
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const count = (n) => Number.isSafeInteger(n) && n >= 0;

function codexFile(id, startedAt) {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  const dates = new Set();
  const created = id[14] === "7" ? parseInt(id.replaceAll("-", "").slice(0, 12), 16) : NaN;
  for (const ts of [created, Date.parse(startedAt)]) {
    if (!Number.isFinite(ts)) continue;
    const date = new Date(ts);
    dates.add([date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("/"));
    dates.add(date.toISOString().slice(0, 10).replaceAll("-", "/"));
  }
  const folders = [...dates].map(day => path.join(home, "sessions", day));
  folders.push(path.join(home, "archived_sessions"));
  for (const folder of folders) {
    try {
      const name = fs.readdirSync(folder).find(n => n.startsWith("rollout-") && n.endsWith("-" + id + ".jsonl"));
      if (name) return path.join(folder, name);
    } catch { /* no rollout for this day */ }
  }
}

function antigravityFile(id) {
  for (const host of ["antigravity", "antigravity-cli"]) {
    const folder = path.join(os.homedir(), ".gemini", host, "brain", id, ".system_generated", "logs");
    for (const name of ["transcript.jsonl", "transcript_full.jsonl"]) {
      const file = path.join(folder, name);
      if (fs.existsSync(file)) return file;
    }
  }
}

function parseCounters(file, size, codex) {
  // Codex emits cumulative totals. Antigravity needs every step, so never
  // report a truncated tail as its total.
  if (!size || (!codex && size > 32 * 1024 * 1024)) return null;
  const length = codex ? Math.min(size, 2 * 1024 * 1024) : size;
  const fd = fs.openSync(file, "r");
  const buffer = Buffer.alloc(length);
  try {
    if (fs.readSync(fd, buffer, 0, length, size - length) !== length) return null;
  } finally {
    fs.closeSync(fd);
  }
  const lines = buffer.toString("utf8").split("\n");
  const steps = new Map();
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.includes(codex ? '"total_token_usage"' : '"input_tokens"')) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (codex) {
      if (entry.type !== "event_msg" || entry.payload?.type !== "token_count") continue;
      const u = entry.payload.info?.total_token_usage;
      if (!count(u?.input_tokens) || !count(u.cached_input_tokens) || u.input_tokens < u.cached_input_tokens) continue;
      return { inputTokens: u.input_tokens - u.cached_input_tokens, cachedTokens: u.cached_input_tokens };
    }
    if (count(entry.step_index) && count(entry.input_tokens) && count(entry.cache_read_tokens) && !steps.has(entry.step_index)) {
      steps.set(entry.step_index, [entry.input_tokens, entry.cache_read_tokens]);
    }
  }
  if (!steps.size) return null;
  let inputTokens = 0, cachedTokens = 0;
  for (const [input, cached] of steps.values()) {
    inputTokens += input;
    cachedTokens += cached;
  }
  return { inputTokens, cachedTokens };
}

export function readHostUsage({ platform, sessionId, startedAt }) {
  if (process.env.QDRANT_TM_DISABLE_HOST_DB === "1" || !uuid.test(sessionId)) return null;
  if (platform !== "codex" && platform !== "antigravity") return null;
  try {
    const codex = platform === "codex";
    const file = codex ? codexFile(sessionId, startedAt) : antigravityFile(sessionId);
    if (!file) return null;
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return null;
    const last = cache.get(file);
    if (last && last.size === stat.size && last.mtime === stat.mtimeMs) return last.usage;
    const usage = parseCounters(file, stat.size, codex);
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(file, { usage, size: stat.size, mtime: stat.mtimeMs });
    return usage;
  } catch { return null; }
}
