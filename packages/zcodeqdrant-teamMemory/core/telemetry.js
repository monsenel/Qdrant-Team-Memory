import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import { readHostUsage } from "./host-usage.js";
import { getCacheDir } from "./config.js";

const require = createRequire(import.meta.url);

const MAX_LINES = 2000;
const KEEP_LINES = 1500;
const ACTIVE_WINDOW_MS = 15 * 60 * 1000;

export function getTelemetryPath() {
  return path.join(getCacheDir(), "telemetry.jsonl");
}

function maybeTrim(filePath) {
  const lockPath = `${filePath}.trim.lock`;
  let lockFd = null;
  try {
    try {
      lockFd = fs.openSync(lockPath, "wx");
    } catch (err) {
      if (err?.code === "EEXIST") {
        // Recover stale lock older than 10s
        try {
          const st = fs.statSync(lockPath);
          if (Date.now() - st.mtimeMs > 10_000) {
            fs.unlinkSync(lockPath);
            lockFd = fs.openSync(lockPath, "wx");
          } else {
            return;
          }
        } catch {
          return;
        }
      } else {
        return;
      }
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length <= MAX_LINES) return;
    const kept = lines.slice(-KEEP_LINES);
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, kept.join("\n") + "\n", "utf8");
    fs.renameSync(tmp, filePath);
  } catch {
    // ignore trim errors
  } finally {
    if (lockFd !== null) {
      try {
        fs.closeSync(lockFd);
      } catch {
        // ignore
      }
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // ignore
      }
    }
  }
}

export function recordEvent({
  platform = "unknown",
  sessionId = "default",
  repoId = "",
  event = "op",
  latencyMs = 0,
  tokensSavedEst = 0,
  rawTokensEst,
  graphFiles,
  memoryIds,
  contextBytes,
  inputTokens,
  cachedTokens,
  detail = "",
  ok = true,
} = {}) {
  try {
    const tPath = getTelemetryPath();
    fs.mkdirSync(path.dirname(tPath), { recursive: true });
    const memoryKeys = Array.isArray(memoryIds) && repoId
      ? [...new Set(memoryIds.filter(Boolean).map(id =>
        crypto.createHash("sha256").update(JSON.stringify([repoId,String(id)])).digest("hex")))]
      : undefined;
    const rec = {
      ...(memoryKeys ? {memoryKeys} : {}),
      ...(Array.isArray(graphFiles) ? {graphFiles} : {}),
      id: crypto.randomUUID().slice(0, 12),
      ts: new Date().toISOString(),
      platform: String(platform || process.env.QDRANT_TM_PLATFORM || "unknown"),
      sessionId: String(sessionId || process.env.QDRANT_TM_SESSION_ID || "default"),
      repoId: String(repoId || ""),
      event: String(event || "op"),
      latencyMs: Math.max(0, Math.round(Number(latencyMs) || 0)),
      tokensSavedEst: Math.max(0, Math.round(Number(tokensSavedEst) || 0)),
      ...(Number.isSafeInteger(rawTokensEst) && rawTokensEst >= 0 ? { rawTokensEst } : {}),
      ...(Number.isSafeInteger(contextBytes) && contextBytes >= 0 ? { contextBytes } : {}),
      ...(Number.isSafeInteger(inputTokens) && inputTokens >= 0 ? { inputTokens } : {}),
      ...(Number.isSafeInteger(cachedTokens) && cachedTokens >= 0 ? { cachedTokens } : {}),
      detail: String(detail || "").slice(0, 260),
      ok: ok !== false,
    };
    fs.appendFileSync(tPath, JSON.stringify(rec) + "\n", "utf8");
    if (Math.random() < 0.05) maybeTrim(tPath);
    return rec;
  } catch {
    return null;
  }
}

export function clearTelemetry() {
  try {
    const tPath = getTelemetryPath();
    if (fs.existsSync(tPath)) {
      fs.writeFileSync(tPath, "", "utf8");
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

function readAllEvents() {
  const tPath = getTelemetryPath();
  if (!fs.existsSync(tPath)) return [];
  try {
    const raw = fs.readFileSync(tPath, "utf8");
    const out = [];
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim();
      if (!s) continue;
      try {
        out.push(JSON.parse(s));
      } catch {
        // skip corrupt line
      }
    }
    return out;
  } catch {
    return [];
  }
}

function categoryForEvent(ev) {
  switch (ev) {
    case "read_guard_large":
    case "bash_read_guard_large":
      return "guard_large";
    case "read_guard_dup":
    case "bash_read_guard_dup":
      return "guard_dup";
    case "get_symbol":
    case "search_code":
      return "symbol_slice";
    case "code_hints":
    case "memory_hints":
    case "session_start":
    case "get_repo_context":
    case "search_memory":
    case "handoff_nudge":
      return "hints";
    case "rtk_rewrite":
    case "rtk_compress":
      return "rtk";
    default:
      return "other";
  }
}

function isSkeletonEvent(ev) {
  return (ev.event === "read_guard_large" || ev.event === "bash_read_guard_large")
    && ev.rawTokensEst > 0 && ev.contextBytes != null;
}

function eventMeasuredTokens(ev) {
  if (isSkeletonEvent(ev)) {
    const raw = Number(ev.rawTokensEst);
    return { raw, saved: Math.max(0, raw - Math.round(ev.contextBytes / 4)) };
  }
  const saved = Math.max(0, Number(ev.tokensSavedEst || 0));
  if (Number(ev.rawTokensEst) > 0) {
    return { raw: Math.round(Number(ev.rawTokensEst)), saved };
  }
  const m = String(ev.detail || "").match(/\((\d+)\s*->\s*(\d+)\s*chars\)/);
  if (m) {
    return { raw: Math.round(Number(m[1]) / 4), saved };
  }
  if (ev.event === "read_guard_dup" || ev.event === "bash_read_guard_dup") {
    return { raw: saved, saved };
  }
  if ((ev.event === "read_guard_large" || ev.event === "bash_read_guard_large") && saved > 0) {
    return { raw: saved + 350, saved };
  }
  return { raw: 0, saved: 0 };
}

function loadOpenCodeSessionUsage(sessionIds) {
  const out = new Map();
  if (!Array.isArray(sessionIds) || !sessionIds.length || process.env.QDRANT_TM_DISABLE_HOST_DB === "1") {
    return out;
  }
  const dbPath =
    process.env.OPENCODE_DB_PATH || path.join(os.homedir(), ".local", "share", "opencode", "opencode.db");
  if (!fs.existsSync(dbPath)) return out;
  const ids = [...new Set(sessionIds.map((id) => String(id || "").trim()).filter(Boolean))];
  if (!ids.length) return out;
  try {
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const placeholders = ids.map(() => "?").join(",");
      const rows = db
        .prepare(
          `SELECT id, tokens_input, tokens_cache_read, tokens_cache_write, tokens_output FROM session_v2 WHERE id IN (${placeholders})`
        )
        .all(...ids);
      for (const row of rows) {
        if (!row?.id) continue;
        out.set(String(row.id), {
          inputTokens: Math.max(0, Math.round(Number(row.tokens_input) || 0)),
          cachedTokens: Math.max(0, Math.round(Number(row.tokens_cache_read) || 0)),
          cacheWriteTokens: Math.max(0, Math.round(Number(row.tokens_cache_write) || 0)),
          outputTokens: Math.max(0, Math.round(Number(row.tokens_output) || 0)),
        });
      }
    } finally {
      db.close();
    }
  } catch {
    // fail open if node:sqlite is unavailable or DB is unreadable
  }
  return out;
}

function computeNetTokenMetrics({
  tokensSavedEst = 0,
  rawTokensEst = 0,
  measuredSavedEst = 0,
  contextBytes = 0,
  inputTokens = 0,
  cachedTokens = 0,
  missingUsageSessions = 0,
}) {
  const saved = Number(tokensSavedEst || 0);
  const bytes = Math.max(0, Number(contextBytes || 0));
  const emittedContextTokensEst = Math.round(bytes / 4);
  const netTokensSavedEst = saved - emittedContextTokensEst;
  const inp = Math.max(0, Number(inputTokens || 0));
  const cached = Math.max(0, Number(cachedTokens || 0));
  const raw = Math.max(0, Number(rawTokensEst || 0));
  const mSaved = Math.max(0, Number(measuredSavedEst || 0));
  const denom = inp + netTokensSavedEst;
  const hasBaseline = missingUsageSessions === 0 && inp > 0 && denom > 0;
  const netSavingsPct =
    hasBaseline
      ? Math.round((netTokensSavedEst / denom) * 1000) / 10
      : null;
  const baselineSource = hasBaseline ? "actual" : "intercepted";
  const baselineTokensEst = baselineSource === "actual" ? denom : raw;
  const interceptedSavingsPct =
    raw > 0 ? Math.max(0, Math.min(100, Math.round((mSaved / raw) * 1000) / 10)) : null;
  const savingsPct = baselineSource === "actual" ? netSavingsPct : interceptedSavingsPct;
  return {
    contextBytes: bytes,
    emittedContextTokensEst,
    netTokensSavedEst,
    inputTokens: inp,
    cachedTokens: cached,
    missingUsageSessions,
    inputBaselineTokensEst: hasBaseline ? denom : null,
    netSavingsPct,
    rawTokensEst: raw,
    interceptedRawTokensEst: raw,
    interceptedSavedEst: mSaved,
    interceptedSavingsPct,
    baselineTokensEst,
    baselineSource,
    savingsPct,
  };
}

function savingsMeta(tokens) {
  const tok = Math.max(0, Number(tokens || 0));
  return {
    equivFullReadsAvoided: Math.round(tok / 1200),
    estCostSavedUsd: {
      deepseek: Number(((tok / 1_000_000) * 0.28).toFixed(4)),
      standard: Number(((tok / 1_000_000) * 3.0).toFixed(4)),
    },
  };
}

function buildTimelineBuckets(events, numBuckets = 12) {
  if (!events.length) {
    return Array.from({ length: numBuckets }, (_, i) => ({
      label: `#${i + 1}`,
      events: 0,
      tokensSaved: 0,
      guards: 0,
      searches: 0,
      memory: 0,
    }));
  }
  const times = events.map((e) => Date.parse(e.ts) || 0);
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const span = maxT - minT;
  const useTime = span >= 1000;

  const buckets = Array.from({ length: numBuckets }, (_, idx) => {
    let label = `#${idx + 1}`;
    if (useTime) {
      const bt = new Date(minT + ((idx + 0.5) * span) / numBuckets);
      label = bt.toISOString().slice(11, 16);
    }
    return { label, events: 0, tokensSaved: 0, guards: 0, searches: 0, memory: 0 };
  });

  events.forEach((ev, idx) => {
    let bIdx;
    if (useTime) {
      const t = Date.parse(ev.ts) || minT;
      bIdx = Math.min(numBuckets - 1, Math.floor(((t - minT) / span) * numBuckets));
    } else {
      bIdx = Math.min(numBuckets - 1, Math.floor((idx / events.length) * numBuckets));
    }
    const b = buckets[Math.max(0, bIdx)];
    b.events += 1;
    b.tokensSaved += Number(ev.tokensSavedEst || 0);
    if (
      ev.event.startsWith("read_guard") ||
      ev.event.startsWith("bash_read_guard") ||
      ev.event === "rtk_rewrite" ||
      ev.event === "rtk_compress"
    ) {
      b.guards += 1;
    } else if (ev.event === "search_code" || ev.event === "graph_search" || ev.event === "auto_search_code" || ev.event === "code_hints" || ev.event === "get_symbol") {
      b.searches += 1;
    } else if (
      ev.event.includes("memory") ||
      ev.event === "session_start" ||
      ev.event === "get_repo_context" ||
      ev.event === "handoff_nudge"
    ) {
      b.memory += 1;
    }
  });

  return buckets;
}

export function memoryDelivered(ev) {
  if (!ev || ev.ok === false) return false;
  if (Array.isArray(ev.memoryKeys)) return ev.memoryKeys.length > 0 &&
    ["search_memory","get_repo_context","session_start","memory_hints"].includes(ev.event);
  const detail = String(ev.detail || "");
  switch (ev.event) {
    case "search_memory":
      return /^[1-9]\d* hits?\b/.test(detail);
    case "session_start":
    case "get_repo_context":
      return /^[1-9]\d* memor(?:y|ies)\b/.test(detail);
    case "memory_hints":
      return /\b[1-9]\d*\s+results?\b/.test(detail);
    default:
      return false;
  }
}

function crossPlatformReuse(all, scoped) {
  const order = ['codex','antigravity','opencode','zcode','t3code','dsh'];
  const supported = new Set(order);
  const platformsByMemory = Object.create(null);
  for (const e of all) {
    if (!supported.has(e.platform) || !memoryDelivered(e) || !Array.isArray(e.memoryKeys)) continue;
    for (const k of e.memoryKeys) {
      if (!platformsByMemory[k]) platformsByMemory[k] = new Set();
      platformsByMemory[k].add(e.platform);
    }
  }
  const seen = new Set(), groups = {};
  for (const e of scoped) {
    if (!supported.has(e.platform) || !memoryDelivered(e) || !Array.isArray(e.memoryKeys)) continue;
    for (const k of e.memoryKeys) {
      if (seen.has(k)) continue;
      seen.add(k);
      const platforms = platformsByMemory[k];
      if (!platforms || platforms.size < 2) continue;
      const key = order.filter(p => platforms.has(p)).join(',');
      groups[key] = (groups[key] || 0) + 1;
    }
  }
  const memoryPlatformGroups = Object.entries(groups).map(([k, count]) => ({
    platforms: k.split(','), count
  })).sort((a, b) => b.count - a.count);
  const total = memoryPlatformGroups.reduce((s, g) => s + g.count, 0);
  let trackableRecalls = 0, untrackableRecalls = 0;
  for (const e of scoped) {
    if (!memoryDelivered(e)) continue;
    if (supported.has(e.platform) && e.memoryKeys?.length) trackableRecalls++;
    else untrackableRecalls++;
  }
  const sharingPlatforms = order.filter(p => memoryPlatformGroups.some(g => g.platforms.includes(p)));
  return { crossPlatformMemories: seen.size === 0 ? null : total, memoryPlatformGroups,
    trackableRecalls, untrackableRecalls, sharingPlatforms };
}

export function usageCounts(scoped) {
  let sharedMemoryUses = 0;
  let graphSearches = 0, graphPrompts = 0, graphAttempts = 0;
  const graphPlatforms = new Set();
  const distinctFilesPerScope = new Map();

  for (const ev of scoped) {
    if (ev.event === "graph_guidance") graphPrompts++;
    if (ev.event === "graph_search") graphAttempts++;
    if (ev.ok === false) continue;

    if (memoryDelivered(ev)) {
      sharedMemoryUses++;
    }

    if (ev.event === "graph_search") {
      const files = ev.graphFiles;
      if (!Array.isArray(files) || !files.length) continue;
      graphSearches++;
      if (ev.platform) graphPlatforms.add(ev.platform);
      const scopeKey = JSON.stringify([ev.platform, ev.sessionId, ev.repoId]);
      let fileSet = distinctFilesPerScope.get(scopeKey);
      if (!fileSet) {
        fileSet = new Set();
        distinctFilesPerScope.set(scopeKey, fileSet);
      }
      for (const f of files) {
        if (f) fileSet.add(String(f));
      }
    }
  }

  let graphReadsSavedEst = 0;
  for (const fileSet of distinctFilesPerScope.values()) {
    graphReadsSavedEst += fileSet.size;
  }

  return { sharedMemoryUses, graphSearches, graphReadsSavedEst, graphAttempts, graphPrompts, graphPlatforms:[...graphPlatforms] };
}

export function readTelemetry({ sessionId = "", platform = "", limit = 300, latest = false } = {}) {
  const all = readAllEvents();
  // Large guards historically logged savings after subtracting the skeleton.
  // Restore gross avoided input before the shared context deduction.
  for (const ev of all) {
    if (isSkeletonEvent(ev)) ev.tokensSavedEst = ev.rawTokensEst;
  }
  const now = Date.now();

  const sessMap = new Map();
  for (const ev of all) {
    const key = `${ev.platform || "unknown"}:${ev.sessionId || "default"}`;
    let s = sessMap.get(key);
    if (!s) {
      s = {
        key,
        sessionId: ev.sessionId || "default",
        platform: ev.platform || "unknown",
        repoId: ev.repoId || "",
        startedAt: ev.ts,
        lastEventAt: ev.ts,
        active: false,
        eventCount: 0,
        tokensSavedEst: 0,
        rawTokensEst: 0,
        measuredSavedEst: 0,
        contextBytes: 0,
        inputTokens: 0,
        cachedTokens: 0,
        readBlocks: 0,
        rtkRewrites: 0,
        hintsInjected: 0,
        memoryOps: 0,
        searchOps: 0,
        indexOps: 0,
        _dbInputTokens: 0,
        _dbCachedTokens: 0,
        _latSum: 0,
        _latCnt: 0,
      };
      sessMap.set(key, s);
    }
    if (ev.ts < s.startedAt) s.startedAt = ev.ts;
    if (ev.ts > s.lastEventAt) {
      s.lastEventAt = ev.ts;
      if (ev.repoId) s.repoId = ev.repoId;
    }
    if (memoryDelivered(ev) || (ev.event === "graph_search" && ev.ok && ev.graphFiles?.length)) s.hasUsage = true;
    s.eventCount += 1;
    s.tokensSavedEst += Number(ev.tokensSavedEst || 0);
    const meas = eventMeasuredTokens(ev);
    s.rawTokensEst += meas.raw;
    s.measuredSavedEst += meas.saved;
    s.contextBytes += Math.max(0, Number(ev.contextBytes || 0));
    s.inputTokens += Math.max(0, Number(ev.inputTokens || 0));
    s.cachedTokens += Math.max(0, Number(ev.cachedTokens || 0));
    if (
      ev.event === "read_guard_large" ||
      ev.event === "read_guard_dup" ||
      ev.event === "bash_read_guard_large" ||
      ev.event === "bash_read_guard_dup"
    ) {
      s.readBlocks += 1;
    }
    if (ev.event === "rtk_rewrite" || ev.event === "rtk_compress") s.rtkRewrites += 1;
    if (ev.event === "code_hints") s.hintsInjected += 1;
    if (ev.event === "save_memory" || ev.event === "search_memory") s.memoryOps += 1;
    if (ev.event === "search_code" || ev.event === "graph_search" || ev.event === "get_symbol") s.searchOps += 1;
    if (ev.event === "index_repo" || ev.event === "index_file") s.indexOps += 1;
    if (ev.latencyMs > 0) {
      s._latSum += Number(ev.latencyMs);
      s._latCnt += 1;
    }
  }

  const openCodeIdsNeedingUsage = [];
  for (const s of sessMap.values()) {
    if (s.platform === "opencode" && s.inputTokens === 0 && s.sessionId && s.sessionId !== "default") {
      openCodeIdsNeedingUsage.push(s.sessionId);
    }
  }
  const openCodeUsage = loadOpenCodeSessionUsage(openCodeIdsNeedingUsage);
  for (const s of sessMap.values()) {
    if (s.inputTokens > 0) continue;
    const usage = s.platform === "opencode" ? openCodeUsage.get(s.sessionId) : readHostUsage(s);
    if (usage?.inputTokens > 0) {
      s._dbInputTokens = s.inputTokens = usage.inputTokens;
      s._dbCachedTokens = s.cachedTokens = usage.cachedTokens;
    }
  }

  const sessions = [...sessMap.values()]
    .map((s) => ({
      key: s.key,
      sessionId: s.sessionId,
      platform: s.platform,
      repoId: s.repoId,
      startedAt: s.startedAt,
      lastEventAt: s.lastEventAt,
      active: now - (Date.parse(s.lastEventAt) || 0) <= ACTIVE_WINDOW_MS,
      hasUsage: !!s.hasUsage,
      eventCount: s.eventCount,
      tokensSavedEst: s.tokensSavedEst,
      ...computeNetTokenMetrics({ ...s, missingUsageSessions: s.inputTokens ? 0 : 1 }),
      readBlocks: s.readBlocks,
      rtkRewrites: s.rtkRewrites,
      hintsInjected: s.hintsInjected,
      memoryOps: s.memoryOps,
      searchOps: s.searchOps,
      indexOps: s.indexOps,
      avgLatencyMs: s._latCnt ? Math.round(s._latSum / s._latCnt) : 0,
    }))
    .sort((a, b) => String(b.lastEventAt).localeCompare(String(a.lastEventAt)));

  // Ignore aggregate MCP and background buckets when choosing the latest conversation.
  const latestSession = platform && sessions.find(s => s.platform === platform && s.sessionId &&
    !["mcp","default","unknown","dsh-session","background"].includes(s.sessionId));
  const filterKey = latest && platform ? latestSession?.key || "" : String(sessionId || "").trim();
  const scoped = all.filter(e => (!platform || (e.platform || "unknown") === platform) &&
    (!filterKey || e.sessionId === filterKey || (e.platform || "unknown") + ":" + (e.sessionId || "default") === filterKey));

  const groups = new Map();
  for (const s of sessions) {
    if (!groups.has(s.platform)) groups.set(s.platform, { platform: s.platform, gross: 0, bytes: 0, count: 0 });
    const group = groups.get(s.platform);
    group.gross += s.tokensSavedEst;
    group.bytes += s.contextBytes;
    if (s.netTokensSavedEst !== 0 || s.hasUsage) group.count++;
  }
  const platforms = [...groups.values()].map(g => ({
    platform: g.platform, sessionCount: g.count, netTokensSavedEst: g.gross - Math.round(g.bytes / 4),
  })).filter(g => g.sessionCount || g.netTokensSavedEst).sort((a,b) => a.platform.localeCompare(b.platform));

  const summary = {
    ...usageCounts(scoped),
    ...crossPlatformReuse(all, scoped),
    totalEvents: scoped.length,
    tokensSavedEst: 0,
    rawTokensEst: 0,
    measuredSavedEst: 0,
    contextBytes: 0,
    inputTokens: 0,
    cachedTokens: 0,
    readBlocksDup: 0,
    readBlocksLarge: 0,
    rtkRewrites: 0,
    hintsInjected: 0,
    symbolSlices: 0,
    autoMemorySearches: 0,
    autoCodeSearches: 0,
    memoryHints: 0,
    searches: 0,
    memoriesSaved: 0,
    memoriesRecalled: 0,
    filesIndexed: 0,
    avgLatencyMs: 0,
    errorCount: 0,
  };

  const catTotals = {
    guard_large: 0,
    guard_dup: 0,
    symbol_slice: 0,
    hints: 0,
    rtk: 0,
    other: 0,
  };

  const opMap = new Map();
  let latSum = 0;
  let latCnt = 0;

  const scopedKeys = new Set();
  for (const ev of scoped) {
    scopedKeys.add(`${ev.platform || "unknown"}:${ev.sessionId || "default"}`);
    const tok = Number(ev.tokensSavedEst || 0);
    summary.tokensSavedEst += tok;
    const meas = eventMeasuredTokens(ev);
    summary.rawTokensEst += meas.raw;
    summary.measuredSavedEst += meas.saved;
    summary.contextBytes += Math.max(0, Number(ev.contextBytes || 0));
    summary.inputTokens += Math.max(0, Number(ev.inputTokens || 0));
    summary.cachedTokens += Math.max(0, Number(ev.cachedTokens || 0));
    if (ev.ok === false) summary.errorCount += 1;
    if (ev.latencyMs > 0) {
      latSum += Number(ev.latencyMs);
      latCnt += 1;
    }

    switch (ev.event) {
      case "read_guard_dup":
      case "bash_read_guard_dup":
        summary.readBlocksDup += 1;
        break;
      case "read_guard_large":
      case "bash_read_guard_large":
        summary.readBlocksLarge += 1;
        break;
      case "rtk_rewrite":
      case "rtk_compress":
        summary.rtkRewrites += 1;
        break;
      case "auto_search_code":
        summary.autoCodeSearches += 1;
        break;
      case "auto_search_memory":
        summary.autoMemorySearches += 1;
        break;
      case "memory_hints":
        summary.memoryHints += 1;
        break;
      case "code_hints":
        summary.hintsInjected += 1;
        break;
      case "get_symbol":
        summary.symbolSlices += 1;
        break;
      case "search_code":
        summary.searches += 1;
        break;
      case "save_memory":
        summary.memoriesSaved += 1;
        break;
      case "search_memory":
      case "get_repo_context":
      case "session_start":
        if (memoryDelivered(ev)) summary.memoriesRecalled += 1;
        break;
      case "index_repo":
      case "index_file":
        summary.filesIndexed += 1;
        break;
    }

    const cat = categoryForEvent(ev.event);
    if (cat in catTotals) catTotals[cat] += tok;

    let op = opMap.get(ev.event);
    if (!op) {
      op = { event: ev.event, count: 0, _latSum: 0, _latCnt: 0, tokensSavedEst: 0 };
      opMap.set(ev.event, op);
    }
    op.count += 1;
    op.tokensSavedEst += tok;
    if (ev.latencyMs > 0) {
      op._latSum += Number(ev.latencyMs);
      op._latCnt += 1;
    }
  }

  // Never divide savings from multiple sessions by a subset of their host input.
  summary.missingUsageSessions = 0;
  summary.coveredSessions = 0;
  let coveredGross = 0, coveredBytes = 0;
  for (const key of scopedKeys) {
    const s = sessMap.get(key);
    if (s.inputTokens) {
      summary.coveredSessions++;
      coveredGross += s.tokensSavedEst;
      coveredBytes += s.contextBytes;
    } else if (s.tokensSavedEst || s.contextBytes) {
      summary.missingUsageSessions++;
    }
    if (s && s._dbInputTokens > 0) {
      summary.inputTokens += s._dbInputTokens;
      summary.cachedTokens += s._dbCachedTokens;
    }
  }

  const covered = computeNetTokenMetrics({ inputTokens: summary.inputTokens, tokensSavedEst: coveredGross, contextBytes: coveredBytes });
  summary.coveredNetSavingsPct = covered.netSavingsPct;
  summary.coveredNetTokensSavedEst = covered.netTokensSavedEst;
  summary.coveredBaselineTokensEst = covered.inputBaselineTokensEst;
  summary.avgLatencyMs = latCnt ? Math.round(latSum / latCnt) : 0;
  Object.assign(summary, savingsMeta(summary.tokensSavedEst), computeNetTokenMetrics(summary));

  const byPlatform = {};
  let lifetimeTokens = 0;
  let lifetimeRawTokens = 0;
  let lifetimeMeasuredSaved = 0;
  let lifetimeContextBytes = 0;
  let lifetimeInputTokens = 0;
  let lifetimeCachedTokens = 0;
  for (const ev of all) {
    const tok = Number(ev.tokensSavedEst || 0);
    lifetimeTokens += tok;
    const meas = eventMeasuredTokens(ev);
    lifetimeRawTokens += meas.raw;
    lifetimeMeasuredSaved += meas.saved;
    lifetimeContextBytes += Math.max(0, Number(ev.contextBytes || 0));
    lifetimeInputTokens += Math.max(0, Number(ev.inputTokens || 0));
    lifetimeCachedTokens += Math.max(0, Number(ev.cachedTokens || 0));
    const p = String(ev.platform || "unknown");
    byPlatform[p] = (byPlatform[p] || 0) + tok;
  }
  for (const s of sessMap.values()) {
    if (s._dbInputTokens > 0) {
      lifetimeInputTokens += s._dbInputTokens;
      lifetimeCachedTokens += s._dbCachedTokens;
    }
  }
  const lifetime = {
    tokensSavedEst: lifetimeTokens,
    totalEvents: all.length,
    sessionCount: sessions.length,
    activeSessions: sessions.filter((s) => s.active).length,
    avgTokensSavedPerSession: sessions.length ? Math.round(lifetimeTokens / sessions.length) : 0,
    ...savingsMeta(lifetimeTokens),
    ...computeNetTokenMetrics({
      tokensSavedEst: lifetimeTokens,
      rawTokensEst: lifetimeRawTokens,
      measuredSavedEst: lifetimeMeasuredSaved,
      contextBytes: lifetimeContextBytes,
      inputTokens: lifetimeInputTokens,
      cachedTokens: lifetimeCachedTokens,
      missingUsageSessions: sessions.filter((s) => !s.inputTokens && (s.tokensSavedEst || s.contextBytes)).length,
    }),
    byPlatform,
  };

  const currentSession = filterKey
    ? sessions.find((s) => scopedKeys.has(s.key)) || null
    : null;

  const savingsBreakdown = [
    { key: "guard_large", label: "Read Guard (Large)", tokens: catTotals.guard_large, color: "#4f8cff" },
    { key: "guard_dup", label: "Read Guard (Duplicate)", tokens: catTotals.guard_dup, color: "#22c55e" },
    { key: "symbol_slice", label: "AST Search & Slicing", tokens: catTotals.symbol_slice, color: "#a855f7" },
    { key: "hints", label: "Memory & Code Briefs", tokens: catTotals.hints, color: "#f59e0b" },
    { key: "rtk", label: "RTK Compression", tokens: catTotals.rtk, color: "#06b6d4" },
  ];
  if (catTotals.other > 0) {
    savingsBreakdown.push({ key: "other", label: "Other Savings", tokens: catTotals.other, color: "#94a3b8" });
  }

  const opStats = [...opMap.values()]
    .map((o) => ({
      event: o.event,
      count: o.count,
      avgLatencyMs: o._latCnt ? Math.round(o._latSum / o._latCnt) : 0,
      tokensSavedEst: o.tokensSavedEst,
    }))
    .sort((a, b) => b.count - a.count);

  const timeline = buildTimelineBuckets(scoped, 12);
  const recentEvents = [...scoped].reverse().slice(0, Math.max(1, Math.min(Number(limit) || 300, 500)))
    .map(({memoryKeys, ...event}) => event);

  return {
    platforms,
    latestSession: latestSession || null,
    sessions,
    currentSession,
    lifetime,
    summary,
    savingsBreakdown,
    timeline,
    opStats,
    recentEvents,
  };
}
