import { filterCheckoutHits } from "./checkout-hits.js";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { buildFileSkeleton, chunkFile, extractSymbolSlice } from "./chunker.js";
import { expandUser, getCacheDir, isPathAllowed, loadConfig } from "./config.js";
import { checkEmbedderHealth, embedBatch } from "./embedder.js";
import {
  deleteByFilter,
  deletePointsByIds,
  ensureCollection,
  facetRepoCounts,
  getPointsByIds,
  qdrantHealth,
  scrollPoints,
  searchPoints,
  setPayload,
  upsertPoints,
} from "./qdrant.js";
import { recordEvent } from "./telemetry.js";

const VALID_KINDS = new Set(["decision", "rejected_approach", "gotcha", "handoff", "architecture"]);
const MAX_FILE_BYTES = 200_000;
const MAX_SYMBOL_FILE_BYTES = 2 * 1024 * 1024;
const MAX_MEMORY_SCROLL = 5000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_PREFIX_RE = /^[0-9a-f][0-9a-f-]{3,35}$/i;
const MAX_REPO_MAP_CHARS = 5000;
const MAX_CTX_REPO_MAP_CHARS = 1600;
const MAX_BRIEF_CHARS = 1800;
const COMPACT_BRIEF_CHARS = 400;
const COMPACT_HINT_CHARS = 320;
export const TRIVIAL_PROMPT_RE =
  /^(yes|no|ok|okay|go|do it|continue|proceed|thanks|thank you|lgtm|looks good|sure)[\s!?.]*$/i;
const GENERIC_CONTINUATION_RE =
  /^(please\s+)?(continue|resume|proceed|keep going|carry on|go ahead|next|next step|what'?s next|finish|finish up|wrap up|check status|status)(\s+(?:(?:the|this|my|our|with|on|to|current|previous|last|existing|remaining|same|next)\s+)*(goal|task|work|plan|session|step|handoff|item|items|todo|todos|job|run))?[\s!?.]*$/i;

export function normalizePromptForRetrieval(promptText) {
  let text = String(promptText || "")
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, " ")
    .trim();
  if (/^<goal_round>(?:\s|$)/i.test(text)) {
    const m = text.match(/^Objective:\s*(.+)$/m);
    if (!m) return "";
    let obj = m[1].trim();
    if (obj.startsWith('"') && obj.endsWith('"')) {
      try {
        obj = JSON.parse(obj);
      } catch {
        obj = obj.slice(1, -1);
      }
    }
    text = String(obj || "")
      .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, " ")
      .trim();
  }
  return text;
}

export function isLowSignalPrompt(promptText) {
  const raw = String(promptText || "").trim();
  if (!raw || raw.startsWith("/")) return true;
  const norm = normalizePromptForRetrieval(raw);
  return (
    norm.length < 12 ||
    norm.startsWith("/") ||
    TRIVIAL_PROMPT_RE.test(norm) ||
    GENERIC_CONTINUATION_RE.test(norm)
  );
}
const bgIndexQueued = new Set();
const IGNORE_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  "target",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  "coverage",
  ".cache",
  "vendor",
  ".idea",
  ".vscode",
]);

const NAMESPACE_URL_BYTES = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");

function uuidv5Url(name) {
  const hash = crypto.createHash("sha1").update(NAMESPACE_URL_BYTES).update(name, "utf8").digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function unavailable(err, extra = {}) {
  const detail = String(err?.message || err || "unavailable").slice(0, 200);
  const status = Number(err?.status || 0);
  let message =
    "Qdrant or embedding backend is unreachable; continuing offline without memory/search.";
  if (err?.isQdrantHttpError && status >= 400 && status < 500) {
    if (status === 401 || status === 403) {
      message = `Qdrant authentication failed (HTTP ${status}); check qdrantApiKey.`;
    } else if (/dim|vector|size/i.test(detail)) {
      message = `Qdrant vector dimension mismatch (HTTP ${status}); verify embedDim matches the existing collection.`;
    } else {
      message = `Qdrant rejected the request (HTTP ${status}).`;
    }
  }
  const out = {
    unavailable: true,
    message,
    detail,
    ...extra,
  };
  if (status) out.status = status;
  return out;
}

function runGit(repoDir, args) {
  try {
    return execFileSync("git", ["-C", repoDir, ...args], {
      encoding: "utf8",
      timeout: 5000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

export function resolveRepoRoot(inputPath) {
  const raw = expandUser(String(inputPath || "").trim());
  if (!raw) return process.cwd();
  let target = path.resolve(raw);
  try {
    target = fs.realpathSync(target);
  } catch {
    // keep resolved path
  }
  let dir = target;
  try {
    if (fs.existsSync(target) && fs.statSync(target).isFile()) {
      dir = path.dirname(target);
    }
  } catch {
    dir = path.dirname(target);
  }
  const top = runGit(dir, ["rev-parse", "--show-toplevel"]);
  if (top) {
    try {
      return fs.realpathSync(top);
    } catch {
      return path.resolve(top);
    }
  }
  return dir;
}

export function normalizeRemoteUrl(url) {
  const cleaned = String(url || "").trim();
  if (!cleaned) return "";
  let normalized = "";
  const sshMatch = cleaned.match(/^(?:ssh:\/\/)?[^@]+@([^:/]+)[:/](.+)$/);
  if (sshMatch) {
    normalized = `${sshMatch[1]}/${sshMatch[2]}`;
  } else {
    normalized = cleaned.replace(/^[a-zA-Z0-9+.-]+:\/\//, "").replace(/^[^@/]+@/, "");
  }
  normalized = normalized.replace(/\/+$/, "");
  if (normalized.endsWith(".git")) normalized = normalized.slice(0, -4);
  return normalized.toLowerCase();
}

export function computeRepoId(repoRoot) {
  const remote = runGit(repoRoot, ["remote", "get-url", "origin"]);
  if (remote) {
    const normalized = normalizeRemoteUrl(remote);
    if (normalized) return normalized;
  }
  const digest = crypto.createHash("sha1").update(repoRoot, "utf8").digest("hex").slice(0, 8);
  return `local/${path.basename(repoRoot)}-${digest}`;
}

export function gitMetadata(repoRoot) {
  let branch = runGit(repoRoot, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch === null) {
    return { is_git: false, branch: "", recent_commits: [] };
  }
  if (branch === "HEAD") {
    const sha = runGit(repoRoot, ["rev-parse", "--short", "HEAD"]) || "detached";
    branch = `detached@${sha}`;
  }
  const logOut = runGit(repoRoot, ["log", "-n", "5", "--oneline"]) || "";
  const recentCommits = logOut
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return { is_git: true, branch, recent_commits: recentCommits };
}

export function computeCheckoutId(repoRoot, repoId = computeRepoId(repoRoot)) {
  let canonical = repoRoot;
  try { canonical = fs.realpathSync(repoRoot); } catch {}
  const digest = crypto.createHash("sha256").update(repoId + "\x00" + canonical, "utf8").digest("hex");
  return digest;
}

function cachePathFor(repoId, repoRoot) {
  return path.join(getCacheDir(), `checkout-v1-${computeCheckoutId(repoRoot, repoId)}.json`);
}

function loadRepoCache(repoId, repoRoot) {
  const p = cachePathFor(repoId, repoRoot);
  if (!fs.existsSync(p)) return { repo_id: repoId, checkout_id: computeCheckoutId(repoRoot, repoId), files: {}, symbols: {}, repo_map: "" };
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
    return {
      repo_id: repoId,
      checkout_id: parsed.checkout_id,
      files: parsed.files || {},
      symbols: parsed.symbols || {},
      repo_map: parsed.repo_map || "",
    };
  } catch {
    return { repo_id: repoId, checkout_id: computeCheckoutId(repoRoot, repoId), files: {}, symbols: {}, repo_map: "" };
  }
}

function saveRepoCache(repoId, cache, repoRoot) {
  const p = cachePathFor(repoId, repoRoot);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const out = { ...cache, checkout_id: computeCheckoutId(repoRoot, repoId) };
  const tmp = path.join(path.dirname(p), `.${path.basename(p)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(out), "utf8");
  fs.renameSync(tmp, p);
}

function listAllCachedFileCounts() {
  const dir = getCacheDir();
  const out = {};
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (!/^(?:checkout-v1-[a-f0-9]{64}|[a-f0-9]{16})\.json$/.test(name)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      if (data?.repo_id) {
        out[data.repo_id] = Object.keys(data.files || {}).length;
      }
    } catch {
      // ignore
    }
  }
  return out;
}

function isIndexableTextFile(absPath, maxBytes = MAX_FILE_BYTES) {
  try {
    const lst = fs.lstatSync(absPath);
    if (!lst.isFile() || lst.isSymbolicLink() || lst.size === 0 || lst.size > maxBytes) {
      return false;
    }
    const fd = fs.openSync(absPath, "r");
    try {
      const buf = Buffer.alloc(4096);
      const n = fs.readSync(fd, buf, 0, 4096, 0);
      return !buf.subarray(0, n).includes(0);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

export function listRepoFiles(repoRoot, maxBytes = MAX_FILE_BYTES) {
  if (!fs.existsSync(repoRoot)) return [];
  const trackedRaw = runGit(repoRoot, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  if (trackedRaw) {
    const files = [];
    for (const rel of trackedRaw.split("\0")) {
      if (!rel) continue;
      const parts = rel.split(/[\\/]/);
      if (parts.some((p) => IGNORE_DIRS.has(p))) continue;
      const abs = path.join(repoRoot, rel);
      if (isIndexableTextFile(abs, maxBytes)) files.push(abs);
    }
    return files;
  }

  const results = [];
  const stack = [repoRoot];
  while (stack.length) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (IGNORE_DIRS.has(ent.name)) continue;
      if (ent.name.startsWith(".team-memory")) continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory() && !ent.isSymbolicLink()) {
        stack.push(full);
      } else if (ent.isFile() && isIndexableTextFile(full, maxBytes)) {
        results.push(full);
      }
    }
  }
  results.sort();
  return results;
}

function buildRepoMap(repoId, fileHashes, fileSymbols) {
  const rels = Object.keys(fileHashes).sort();
  if (!rels.length) return `Repo ${repoId}: no indexable files.`;
  const byDir = new Map();
  for (const rel of rels) {
    const parent = path.posix.dirname(rel);
    const key = parent === "." ? "." : parent;
    if (!byDir.has(key)) byDir.set(key, []);
    byDir.get(key).push(rel);
  }
  const lines = [`Repo Map (${repoId}, ${rels.length} files):`];
  for (const dirName of [...byDir.keys()].sort()) {
    const files = byDir.get(dirName);
    lines.push(`[${dirName}/] (${files.length} files)`);
    for (const rel of files.slice(0, 15)) {
      const syms = fileSymbols[rel] || [];
      let symPreview = syms.length ? ` -> ${syms.slice(0, 6).join(", ")}` : "";
      if (syms.length > 6) symPreview += ` (+${syms.length - 6})`;
      lines.push(`  - ${path.posix.basename(rel)}${symPreview}`);
    }
    if (files.length > 15) {
      lines.push(`  ... (+${files.length - 15} more files)`);
    }
  }
  let rendered = lines.join("\n");
  if (rendered.length > MAX_REPO_MAP_CHARS) {
    rendered = rendered.slice(0, MAX_REPO_MAP_CHARS - 20) + "\n... (truncated)";
  }
  return rendered;
}

function prepareFileChunks(repoId, rel, sha1, text) {
  const chunks = chunkFile(rel, text);
  const symNames = chunks.filter((c) => c.symbolKind !== "block").map((c) => c.symbolName);
  const ids = [];
  const texts = [];
  const payloads = [];
  chunks.forEach((chunk, idx) => {
    const key = `${repoId}:${rel}:${sha1}:${idx}`;
    ids.push(uuidv5Url(key));
    texts.push(
      `file: ${rel}\nsymbol: ${chunk.symbolName} (${chunk.symbolKind})\nsignature: ${chunk.signature}\n${chunk.text}`
    );
    payloads.push({
      repo_id: repoId,
      file_path: rel,
      symbol_name: chunk.symbolName,
      symbol_kind: chunk.symbolKind,
      signature: chunk.signature,
      start_line: chunk.startLine,
      end_line: chunk.endLine,
      snippet: chunk.text.slice(0, 600),
      file_sha1: sha1,
    });
  });
  return { symNames, ids, texts, payloads };
}

async function replaceCodePoints(cfg, repoId, filePaths, points, repoRoot) {
  const replacementIds = new Set(points.map((point) => point.id));
  const protectedKeys = new Set();
  if (!filePaths.length) return;
  const cacheDir = getCacheDir();
  const current = path.basename(cachePathFor(repoId, repoRoot));
  if (fs.existsSync(cacheDir)) {
    for (const name of fs.readdirSync(cacheDir)) {
      if (!/^checkout-v1-[a-f0-9]{64}\.json$/.test(name) || name === current) continue;
      let data;
      try { data = JSON.parse(fs.readFileSync(path.join(cacheDir, name), "utf8")); }
      catch { continue; }
      if (data.repo_id !== repoId) continue;
      for (const fp of filePaths) {
        if (data.files?.[fp]) protectedKeys.add(fp + "\x00" + data.files[fp]);
      }
    }
  }
  const staleIds = [];
  const batchSize = 200;
  for (let i = 0; i < filePaths.length; i += batchSize) {
    const filter = {
      must: [
        { key: "repo_id", match: { value: repoId } },
        { key: "file_path", match: { any: filePaths.slice(i, i + batchSize) } },
      ],
    };
    let offset = null;
    do {
      const page = await scrollPoints(cfg, cfg.codeCollection, filter, batchSize, offset);
      for (const point of page.points) {
        if (!replacementIds.has(String(point.id))) {
          const p = point.payload || {};
          if (protectedKeys.size && protectedKeys.has((p.file_path || "") + "\x00" + (p.file_sha1 || ""))) continue;
          staleIds.push(point.id);
        }
      }
      offset = page.nextOffset;
    } while (offset !== null);
  }

  // A failed or partial upsert must leave the prior points available for search.
  await upsertPoints(cfg, cfg.codeCollection, points);
  for (let i = 0; i < staleIds.length; i += batchSize) {
    await deletePointsByIds(cfg, cfg.codeCollection, staleIds.slice(i, i + batchSize));
  }
}

async function ensureCodeCollection(cfg) {
  await ensureCollection(cfg, cfg.codeCollection, cfg.embedDim, [
    ["repo_id", "keyword"],
    ["file_path", "keyword"],
  ]);
}

async function ensureMemoryCollection(cfg) {
  await ensureCollection(cfg, cfg.memoryCollection, cfg.embedDim, [
    ["repo_id", "keyword"],
    ["kind", "keyword"],
    ["active", "bool"],
  ]);
}

export async function getHealth(cfg = loadConfig()) {
  const [qdrant, embedder] = await Promise.all([qdrantHealth(cfg), checkEmbedderHealth(cfg)]);
  return {
    status: qdrant.ok ? "ok" : "degraded",
    qdrant,
    embedder,
    ollama: embedder,
  };
}

export async function testQdrantConnection(qdrantUrl, qdrantApiKey = "") {
  const baseCfg = loadConfig();
  const testCfg = {
    ...baseCfg,
    qdrantUrl: String(qdrantUrl || baseCfg.qdrantUrl).trim().replace(/\/+$/, ""),
    qdrantApiKey: String(qdrantApiKey ?? baseCfg.qdrantApiKey).trim(),
  };
  const qRes = await qdrantHealth(testCfg);
  const embRes = await checkEmbedderHealth(testCfg);
  return {
    ok: qRes.ok,
    qdrantUrl: testCfg.qdrantUrl,
    qdrant: qRes,
    embedder: embRes,
  };
}

// Shared content IDs require serialization across local checkouts of one repository.
async function acquireIndexLock(repoId) {
  fs.mkdirSync(getCacheDir(), { recursive: true });
  const key = crypto.createHash("sha256").update(repoId).digest("hex");
  const lockDir = path.join(getCacheDir(), key + ".index-lock");
  const owner = path.join(lockDir, String(process.pid));
  const deadline = Date.now() + 10_000;
  while (true) {
    try {
      fs.mkdirSync(lockDir);
      fs.writeFileSync(owner, "");
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      // Remove only the observed owner's marker. A competing writer may have won the lock.
      let pid;
      try { [pid] = fs.readdirSync(lockDir); } catch { /* released */ }
      if (pid && /^\d+$/.test(pid)) {
        try { process.kill(Number(pid), 0); } catch (e) {
          if (e.code === "ESRCH") {
            try {
              fs.unlinkSync(path.join(lockDir, pid));
              fs.rmdirSync(lockDir);
            } catch { /* another waiter reclaimed it */ }
          }
        }
      }
      if (Date.now() >= deadline) throw new Error(`Index lock timeout for ${repoId}`);
      await new Promise(r => setTimeout(r, 50 + Math.random() * 100));
    }
  }
  return () => {
    fs.unlinkSync(owner);
    fs.rmdirSync(lockDir);
  };
}

export async function indexRepo(repoPath, cfg = loadConfig(), meta = {}) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const policy = isPathAllowed(repoRoot);
  if (!policy.allowed) {
    return { repo_id: repoId, skipped: true, reason: policy.reason };
  }

  let release;
  try {
    release = await acquireIndexLock(repoId);
    await ensureCodeCollection(cfg);
    const cache = loadRepoCache(repoId, repoRoot);
    const prevHashes = { ...(cache.files || {}) };
    const prevSymbols = { ...(cache.symbols || {}) };

    const diskFiles = listRepoFiles(repoRoot);
    const currentHashes = {};
    const currentSymbols = {};
    const changed = [];

    for (const absPath of diskFiles) {
      const rel = path.relative(repoRoot, absPath).split(path.sep).join("/");
      let rawBytes;
      try {
        rawBytes = fs.readFileSync(absPath);
      } catch {
        continue;
      }
      const sha1 = crypto.createHash("sha1").update(rawBytes).digest("hex");
      currentHashes[rel] = sha1;
      if (prevHashes[rel] === sha1) {
        currentSymbols[rel] = prevSymbols[rel] || [];
      } else {
        changed.push({ rel, sha1, text: rawBytes.toString("utf8") });
      }
    }

    const deleted = Object.keys(prevHashes).filter((rel) => !(rel in currentHashes));

    const batchIds = [];
    const batchTexts = [];
    const batchPayloads = [];

    for (const item of changed) {
      const prep = prepareFileChunks(repoId, item.rel, item.sha1, item.text);
      currentSymbols[item.rel] = prep.symNames;
      batchIds.push(...prep.ids);
      batchTexts.push(...prep.texts);
      batchPayloads.push(...prep.payloads);
    }

    const allPoints = [];
    if (batchTexts.length > 0) {
      const BATCH = 32;
      for (let i = 0; i < batchTexts.length; i += BATCH) {
        const subTexts = batchTexts.slice(i, i + BATCH);
        const vectors = await embedBatch(subTexts, cfg);
        for (let j = 0; j < subTexts.length; j++) {
          allPoints.push({
            id: batchIds[i + j],
            vector: vectors[j],
            payload: batchPayloads[i + j],
          });
        }
      }
    }

    const affectedPaths = [...deleted, ...changed.map((item) => item.rel)];
    await replaceCodePoints(cfg, repoId, affectedPaths, allPoints, repoRoot);
    const chunksUpserted = allPoints.length;

    const repoMap = buildRepoMap(repoId, currentHashes, currentSymbols);
    saveRepoCache(repoId, {
      repo_id: repoId,
      files: currentHashes,
      symbols: currentSymbols,
      repo_map: repoMap,
    }, repoRoot);

    if (!meta.skipEvent) {
      recordEvent({
        ...meta,
        repoId,
        event: "index_repo",
        latencyMs: Date.now() - t0,
        detail: `${changed.length} files, ${chunksUpserted} chunks`,
        ok: true,
      });
    }

    return {
      repo_id: repoId,
      total_files: Object.keys(currentHashes).length,
      files_indexed: changed.length,
      files_skipped: Object.keys(currentHashes).length - changed.length,
      files_deleted: deleted.length,
      chunks_upserted: chunksUpserted,
    };
  } catch (err) {
    if (!meta.skipEvent) {
      recordEvent({
        ...meta,
        repoId,
        event: "index_repo",
        latencyMs: Date.now() - t0,
        detail: String(err?.message || err),
        ok: false,
      });
    }
    return unavailable(err, { repo_id: repoId, indexed: 0 });
  } finally {
    release?.();
  }
}

export async function indexFile(repoPath, filePath, cfg = loadConfig(), meta = {}) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const policy = isPathAllowed(repoRoot);
  if (!policy.allowed) {
    return { repo_id: repoId, skipped: true, reason: policy.reason };
  }

  let abs = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(repoRoot, filePath);
  try {
    abs = fs.realpathSync(abs);
  } catch {
    // missing / deleted
  }
  const rel = path.relative(repoRoot, abs).split(path.sep).join("/");
  if (!rel || rel.startsWith("..")) {
    return { repo_id: repoId, file_path: filePath, skipped: true };
  }

  let release;
  try {
    release = await acquireIndexLock(repoId);
    await ensureCodeCollection(cfg);
    const cache = loadRepoCache(repoId, repoRoot);
    const files = { ...(cache.files || {}) };
    const symbols = { ...(cache.symbols || {}) };

    if (!fs.existsSync(abs) || !isIndexableTextFile(abs)) {
      await replaceCodePoints(cfg, repoId, [rel], [], repoRoot);
      delete files[rel];
      delete symbols[rel];
      const repoMap = buildRepoMap(repoId, files, symbols);
      saveRepoCache(repoId, { repo_id: repoId, files, symbols, repo_map: repoMap }, repoRoot);
      return { repo_id: repoId, file_path: rel, deleted: true, chunks_upserted: 0 };
    }

    const rawBytes = fs.readFileSync(abs);
    const sha1 = crypto.createHash("sha1").update(rawBytes).digest("hex");
    if (files[rel] === sha1) {
      return { repo_id: repoId, file_path: rel, skipped: true, chunks_upserted: 0 };
    }

    const prep = prepareFileChunks(repoId, rel, sha1, rawBytes.toString("utf8"));
    let points = [];
    if (prep.texts.length > 0) {
      const vectors = await embedBatch(prep.texts, cfg);
      points = prep.ids.map((id, idx) => ({
        id,
        vector: vectors[idx],
        payload: prep.payloads[idx],
      }));
    }

    await replaceCodePoints(cfg, repoId, [rel], points, repoRoot);

    files[rel] = sha1;
    symbols[rel] = prep.symNames;
    const repoMap = buildRepoMap(repoId, files, symbols);
    saveRepoCache(repoId, { repo_id: repoId, files, symbols, repo_map: repoMap }, repoRoot);
    recordEvent({
      ...meta,
      repoId,
      event: "index_file",
      latencyMs: Date.now() - t0,
      detail: `${rel} (${prep.ids.length} chunks)`,
      ok: true,
    });
    return { repo_id: repoId, file_path: rel, chunks_upserted: prep.ids.length };
  } catch (err) {
    recordEvent({
      ...meta,
      repoId,
      event: "index_file",
      latencyMs: Date.now() - t0,
      detail: `${rel}: ${String(err?.message || err)}`,
      ok: false,
    });
    return unavailable(err, { repo_id: repoId, file_path: rel });
  } finally {
    release?.();
  }
}

const SEARCH_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "what", "when", "where",
  "which", "into", "onto", "about", "have", "does", "are", "was", "were", "can",
  "could", "should", "would", "how", "why", "use", "using", "src", "packages",
  "test", "tests", "js", "ts", "mjs", "cjs", "tsx", "jsx", "py", "go", "md",
  "json", "yml", "yaml",
]);

function extractSearchTokens(query) {
  const raw = String(query || "").toLowerCase().match(/[a-z0-9_]{3,}/g) || [];
  const out = [];
  const seen = new Set();
  for (const tok of raw) {
    if (SEARCH_STOPWORDS.has(tok) || seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

function lexicalBoost(queryTokens, filePath, symbolName) {
  if (!queryTokens.length) return 0;
  const symLower = String(symbolName || "").toLowerCase();
  const pathLower = String(filePath || "").toLowerCase();
  const baseLower = path.basename(pathLower, path.extname(pathLower));
  let boost = 0;
  let matched = 0;
  for (const tok of queryTokens) {
    if (tok === symLower || tok === baseLower) {
      boost += 0.15;
    } else if (symLower.includes(tok) || pathLower.includes(tok)) {
      matched++;
    }
  }
  boost += matched * 0.05;
  return Math.min(0.22, boost);
}

export async function searchCode(repoPath, query, topK = 5, cfg = loadConfig(), meta = {}) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const limit = Math.max(1, Math.min(Number(topK) || 5, 15));
  const candidateLimit = Math.min(100, Math.max(30, limit * 6));
  try {
    if (!meta.queryVector) await ensureCodeCollection(cfg);
    const vec = meta.queryVector ?? (await embedBatch([query], cfg))[0];
    const hits = await searchPoints(
      cfg,
      cfg.codeCollection,
      vec,
      { must: [{ key: "repo_id", match: { value: repoId } }] },
      candidateLimit
    );
    const queryTokens = extractSearchTokens(query);
    const results = filterCheckoutHits(repoRoot, hits, query, cfg)
      .map((h) => {
        const p = h.payload || {};
        const denseScore = Number(h.score || 0);
        const boost =
          denseScore >= 0.30 ? lexicalBoost(queryTokens, p.file_path || "", p.symbol_name || "") : 0;
        const combined = Math.min(1, Math.max(0, denseScore + boost));
        return {
          file_path: p.file_path || "",
          symbol_name: p.symbol_name || "",
          symbol_kind: p.symbol_kind || "",
          start_line: p.start_line || 1,
          end_line: p.end_line || 1,
          signature: p.signature || "",
          score: Math.round(combined * 10000) / 10000,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    if (!meta.skipEvent) {
      recordEvent({
        ...meta,
        repoId,
        event: "search_code",
        latencyMs: Date.now() - t0,
        detail: `${results.length} hits for "${String(query || "").slice(0, 60)}"`,
        ok: true,
      });
    }
    return { results };
  } catch (err) {
    if (!meta.skipEvent) {
      recordEvent({
        ...meta,
        repoId,
        event: "search_code",
        latencyMs: Date.now() - t0,
        detail: String(err?.message || err),
        ok: false,
      });
    }
    return unavailable(err, { results: [] });
  }
}

export async function codeHints(repoPath, query, topK = 4, minScore = 0.48, cfg = loadConfig(), meta = {}) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const res = await searchCode(repoPath, query, topK, cfg, { ...meta, skipEvent: true });
  if (res.unavailable) {
    return { hits: [], hint_block: "", unavailable: true };
  }
  const hits = (res.results || []).filter((h) => (h.score || 0) >= minScore);
  if (!hits.length) return { hits: [], hint_block: "" };
  const lines = ["[team-memory code hints] Relevant symbols (use get_symbol before full read):"];
  for (const h of hits) {
    lines.push(`- ${h.file_path}:L${h.start_line}-${h.end_line} (${h.symbol_name}) — ${h.signature}`);
  }
  recordEvent({
    ...meta,
    repoId,
    event: "code_hints",
    latencyMs: Date.now() - t0,
    tokensSavedEst: Math.min(1200, hits.length * 250),
    detail: `${hits.length} hints (${hits[0].symbol_name})`,
    ok: true,
  });
  return { hits, hint_block: lines.join("\n").slice(0, 650) };
}

export function getSymbol(repoPath, filePath, symbolName = "", meta = {}) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const target = path.isAbsolute(filePath)
    ? path.resolve(expandUser(filePath))
    : path.resolve(repoRoot, filePath);
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    return { found: false, error: `File not found: ${filePath}` };
  }
  let realTarget = target;
  try {
    realTarget = fs.realpathSync(target);
  } catch {
    return { found: false, error: `File not accessible: ${filePath}` };
  }
  const relRaw = path.relative(repoRoot, realTarget);
  if (!relRaw || relRaw.startsWith("..") || path.isAbsolute(relRaw)) {
    return { found: false, error: `Access denied: path is outside repository root (${filePath}).` };
  }
  const policy = isPathAllowed(realTarget);
  if (!policy.allowed) {
    return { found: false, error: `Access denied by allowlist policy (${policy.reason}).` };
  }
  const stat = fs.statSync(realTarget);
  if (stat.size > MAX_SYMBOL_FILE_BYTES) {
    return {
      found: false,
      error: `File exceeds maximum size (${MAX_SYMBOL_FILE_BYTES} bytes) for get_symbol: ${filePath}`,
    };
  }
  const rawBytes = fs.readFileSync(realTarget);
  if (rawBytes.subarray(0, 8192).includes(0)) {
    return { found: false, error: `Binary file is not supported by get_symbol: ${filePath}` };
  }
  const rel = relRaw.split(path.sep).join("/");
  const text = rawBytes.toString("utf8");
  const res = !String(symbolName || "").trim()
    ? {
        found: true,
        file_path: rel,
        mode: "skeleton",
        content: buildFileSkeleton(rel, text),
      }
    : extractSymbolSlice(rel, text, symbolName);
  const savedChars = res.found && res.content ? Math.max(0, text.length - res.content.length) : 0;
  recordEvent({
    ...meta,
    repoId,
    event: "get_symbol",
    latencyMs: Date.now() - t0,
    tokensSavedEst: Math.round(savedChars / 4),
    rawTokensEst: Math.round(text.length / 4),
    detail: `${rel}${symbolName ? `#${symbolName}` : " (skeleton)"}`,
    ok: Boolean(res.found),
  });
  return res;
}

export async function saveMemory(
  { repoPath, content, kind, branch = "", supersedesId = "" },
  cfg = loadConfig(),
  meta = {}
) {
  const t0 = Date.now();
  const normalizedKind = String(kind || "").trim().toLowerCase();
  if (!VALID_KINDS.has(normalizedKind)) {
    throw new Error(`Invalid kind '${kind}'. Must be one of: ${[...VALID_KINDS].sort().join(", ")}`);
  }
  const trimmed = String(content || "").trim().slice(0, 2000);
  if (!trimmed) {
    throw new Error("Memory content cannot be empty.");
  }

  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const effectiveBranch = String(branch || "").trim() || gitMetadata(repoRoot).branch || "";

  try {
    await ensureMemoryCollection(cfg);
    const explicitlySuperseded = new Set();
    if (String(supersedesId || "").trim()) {
      const resolved = await resolveMemoryPointId(supersedesId, cfg, {
        must: [{ key: "repo_id", match: { value: repoId } }],
      });
      if (resolved.status === "found") {
        await setPayload(cfg, cfg.memoryCollection, { active: false }, resolved.matches);
        for (const pid of resolved.matches) explicitlySuperseded.add(pid);
      }
    }

    // Collect active same-branch handoffs before upsert so we only deactivate them after upsert succeeds.
    const priorHandoffIds = [];
    if (normalizedKind === "handoff") {
      let offset = null;
      const filter = {
        must: [
          { key: "repo_id", match: { value: repoId } },
          { key: "kind", match: { value: "handoff" } },
          { key: "active", match: { value: true } },
        ],
      };
      while (true) {
        const { points, nextOffset } = await scrollPoints(cfg, cfg.memoryCollection, filter, 200, offset);
        for (const pt of points) {
          if (String(pt.payload?.branch || "") === effectiveBranch) {
            priorHandoffIds.push(String(pt.id));
          }
        }
        if (nextOffset === null || nextOffset === undefined) break;
        offset = nextOffset;
      }
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const [vector] = await embedBatch([`[${normalizedKind}] ${trimmed}`], cfg);
    const payload = {
      repo_id: repoId,
      kind: normalizedKind,
      content: trimmed,
      branch: effectiveBranch,
      created_at: createdAt,
      active: true,
    };
    await upsertPoints(cfg, cfg.memoryCollection, [{ id, vector, payload }]);

    const toDeactivate = priorHandoffIds.filter((pid) => pid !== id && !explicitlySuperseded.has(pid));
    if (toDeactivate.length) {
      await setPayload(cfg, cfg.memoryCollection, { active: false }, toDeactivate);
    }

    recordEvent({
      ...meta,
      repoId,
      event: "save_memory",
      latencyMs: Date.now() - t0,
      detail: `[${normalizedKind}] ${trimmed.slice(0, 80)}`,
      ok: true,
    });
    return {
      id,
      ...payload,
      ...(toDeactivate.length ? { superseded_handoffs: toDeactivate.length } : {}),
    };
  } catch (err) {
    recordEvent({
      ...meta,
      repoId,
      event: "save_memory",
      latencyMs: Date.now() - t0,
      detail: String(err?.message || err),
      ok: false,
    });
    return unavailable(err, { saved: false });
  }
}

export async function searchMemory(
  { repoPath, query, kind = "", topK = 5 },
  cfg = loadConfig(),
  meta = {}
) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const limit = Math.max(1, Math.min(Number(topK) || 5, 15));
  const must = [
    { key: "repo_id", match: { value: repoId } },
    { key: "active", match: { value: true } },
  ];
  const k = String(kind || "").trim().toLowerCase();
  if (k) {
    if (!VALID_KINDS.has(k)) {
      throw new Error(`Invalid kind '${kind}'. Must be one of: ${[...VALID_KINDS].sort().join(", ")}`);
    }
    must.push({ key: "kind", match: { value: k } });
  }

  try {
    if (!meta.queryVector) await ensureMemoryCollection(cfg);
    const vec = meta.queryVector ?? (await embedBatch([query], cfg))[0];
    const hits = await searchPoints(cfg, cfg.memoryCollection, vec, { must }, limit);
    const results = hits.map((h) => {
      const p = h.payload || {};
      return {
        id: String(h.id),
        kind: p.kind || "",
        content: p.content || "",
        branch: p.branch || "",
        created_at: p.created_at || "",
        score: Math.round(Number(h.score || 0) * 10000) / 10000,
      };
    });
    if (!meta.skipEvent) recordEvent({
      ...meta,
      repoId,
      event: "search_memory",
      memoryIds: results.map(r => r.id),
      latencyMs: Date.now() - t0,
      tokensSavedEst: meta.platform === "codex" ? 0 : results.length * 150,
      detail: `${results.length} hits for "${String(query || "").slice(0, 60)}"`,
      ok: true,
    });
    return { results };
  } catch (err) {
    if (!meta.skipEvent) recordEvent({
      ...meta,
      repoId,
      event: "search_memory",
      latencyMs: Date.now() - t0,
      detail: String(err?.message || err),
      ok: false,
    });
    return unavailable(err, { results: [] });
  }
}

function sanitizePositiveInt(val, fallback, max) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.trunc(n), max);
}

export async function recentMemories(repoPathOrId, limit = 5, cfg = loadConfig(), isRepoId = false) {
  const repoId = isRepoId ? repoPathOrId : computeRepoId(resolveRepoRoot(repoPathOrId));
  const safeLimit = sanitizePositiveInt(limit, 5, 200);
  await ensureMemoryCollection(cfg);
  const all = [];
  let offset = null;
  const filter = {
    must: [
      { key: "repo_id", match: { value: repoId } },
      { key: "active", match: { value: true } },
    ],
  };
  while (true) {
    const { points, nextOffset } = await scrollPoints(cfg, cfg.memoryCollection, filter, 200, offset);
    for (const pt of points) {
      const p = pt.payload || {};
      all.push({
        id: String(pt.id),
        repo_id: p.repo_id || repoId,
        kind: p.kind || "",
        content: p.content || "",
        branch: p.branch || "",
        created_at: p.created_at || "",
      });
    }
    if (nextOffset === null || nextOffset === undefined || all.length >= MAX_MEMORY_SCROLL) break;
    offset = nextOffset;
  }
  all.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return all.slice(0, safeLimit);
}

export async function listMemories(repoId = "", limit = 200, cfg = loadConfig()) {
  const safeLimit = sanitizePositiveInt(limit, 200, 2000);
  await ensureMemoryCollection(cfg);
  const must = [{ key: "active", match: { value: true } }];
  if (repoId && repoId.trim()) {
    must.push({ key: "repo_id", match: { value: repoId.trim() } });
  }
  const items = [];
  let offset = null;
  while (true) {
    const { points, nextOffset } = await scrollPoints(
      cfg,
      cfg.memoryCollection,
      { must },
      200,
      offset
    );
    for (const pt of points) {
      const p = pt.payload || {};
      items.push({
        id: String(pt.id),
        repo_id: p.repo_id || "",
        kind: p.kind || "",
        content: p.content || "",
        branch: p.branch || "",
        created_at: p.created_at || "",
      });
    }
    if (nextOffset === null || nextOffset === undefined || items.length >= MAX_MEMORY_SCROLL) break;
    offset = nextOffset;
  }
  items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return items.slice(0, safeLimit);
}

/** Resolve a full memory UUID or unique hex prefix against Qdrant. */
async function resolveMemoryPointId(idOrPrefix, cfg, filter = undefined) {
  const needle = String(idOrPrefix || "").trim();
  if (!needle) return { status: "not_found", matches: [] };
  if (UUID_RE.test(needle)) {
    const found = await getPointsByIds(cfg, cfg.memoryCollection, [needle]);
    if (!found.length) return { status: "not_found", matches: [] };
    return { status: "found", matches: [String(found[0].id)] };
  }
  if (!UUID_PREFIX_RE.test(needle)) {
    return { status: "invalid", matches: [] };
  }

  let match = null;
  let offset = null;
  do {
    const page = await scrollPoints(cfg, cfg.memoryCollection, filter, 200, offset);
    for (const pt of page.points) {
      const id = String(pt.id);
      if (!id.startsWith(needle)) continue;
      if (match !== null) return { status: "ambiguous", matches: [match, id] };
      match = id;
    }
    offset = page.nextOffset;
  } while (offset !== null);

  if (match === null) return { status: "not_found", matches: [] };
  return { status: "found", matches: [match] };
}

export async function deleteMemory(idOrPrefix, cfg = loadConfig()) {
  const needle = String(idOrPrefix || "").trim();
  if (!needle) return { status: "not_found", matches: [] };
  await ensureMemoryCollection(cfg);

  const res = await resolveMemoryPointId(needle, cfg);
  if (res.status !== "found") {
    return { status: res.status === "invalid" ? "not_found" : res.status, matches: res.matches };
  }
  await deletePointsByIds(cfg, cfg.memoryCollection, res.matches);
  return { status: "deleted", matches: res.matches };
}

export async function pruneHandoffs(repoId, keep = 3, cfg = loadConfig()) {
  const targetRepo = String(repoId || "").trim();
  if (!targetRepo) throw new Error("repo_id is required");
  await ensureMemoryCollection(cfg);
  const filter = {
    must: [
      { key: "repo_id", match: { value: targetRepo } },
      { key: "kind", match: { value: "handoff" } },
      { key: "active", match: { value: true } },
    ],
  };
  const handoffs = [];
  let offset = null;
  while (true) {
    const { points, nextOffset } = await scrollPoints(cfg, cfg.memoryCollection, filter, 100, offset);
    for (const pt of points) {
      handoffs.push({
        id: String(pt.id),
        created_at: String(pt.payload?.created_at || ""),
      });
    }
    if (nextOffset === null || nextOffset === undefined) break;
    offset = nextOffset;
  }
  handoffs.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const keepN = Math.max(0, Number(keep) || 0);
  const stale = handoffs.slice(keepN).map((h) => h.id);
  if (stale.length) {
    await setPayload(cfg, cfg.memoryCollection, { active: false }, stale);
  }
  return {
    repo_id: targetRepo,
    kept: Math.min(handoffs.length, keepN),
    deactivated: stale.length,
  };
}

export async function listRepos(cfg = loadConfig()) {
  const [codeCounts, memCounts] = await Promise.all([
    facetRepoCounts(cfg, cfg.codeCollection),
    facetRepoCounts(cfg, cfg.memoryCollection),
  ]);
  const fileCounts = listAllCachedFileCounts();
  const ids = new Set([
    ...Object.keys(codeCounts),
    ...Object.keys(memCounts),
    ...Object.keys(fileCounts),
  ]);
  const repos = [...ids].map((rid) => ({
    repo_id: rid,
    code_chunks: codeCounts[rid] || 0,
    team_memories: memCounts[rid] || 0,
    cached_files: fileCounts[rid] || 0,
  }));
  repos.sort(
    (a, b) => b.code_chunks - a.code_chunks || b.team_memories - a.team_memories
  );
  return repos;
}

export async function purgeRepo({ repoId = "", repoPath = "", keepMemories = false }, cfg = loadConfig()) {
  let rid = String(repoId || "").trim();
  if (!rid) {
    if (!String(repoPath || "").trim()) {
      throw new Error("Provide repo_id or repo_path");
    }
    rid = computeRepoId(resolveRepoRoot(repoPath));
  }
  try {
    await deleteByFilter(cfg, cfg.codeCollection, {
      must: [{ key: "repo_id", match: { value: rid } }],
    });
  } catch {
    // collection might not exist
  }
  let removedCache = false;
  try {
    const cacheDir = getCacheDir();
    if (fs.existsSync(cacheDir)) {
      for (const name of fs.readdirSync(cacheDir)) {
        if (!/^(?:checkout-v1-[a-f0-9]{64}|[a-f0-9]{16})\.json$/.test(name)) continue;
        try {
          const data = JSON.parse(fs.readFileSync(path.join(cacheDir, name), "utf8"));
          if (data?.repo_id === rid) {
            fs.unlinkSync(path.join(cacheDir, name));
            removedCache = true;
          }
        } catch {}
      }
    }
  } catch {}
  if (!keepMemories) {
    try {
      await deleteByFilter(cfg, cfg.memoryCollection, {
        must: [{ key: "repo_id", match: { value: rid } }],
      });
    } catch {
      // collection might not exist
    }
  }
  return {
    repo_id: rid,
    purged_code: true,
    purged_memories: !keepMemories,
    removed_cache: removedCache,
  };
}

export function queueBackgroundIndex(repoPath, cfg = loadConfig(), meta = {}) {
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const checkoutId = computeCheckoutId(repoRoot, repoId);
  if (bgIndexQueued.has(checkoutId)) return false;
  if (!isPathAllowed(repoRoot).allowed) return false;
  bgIndexQueued.add(checkoutId);
  void indexRepo(repoRoot, cfg, { ...meta, skipEvent: true }).catch(() => {
    bgIndexQueued.delete(checkoutId);
  });
  return true;
}

export async function getRepoContext(repoPath, cfg = loadConfig(), meta = {}) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  const cache = loadRepoCache(repoId, repoRoot);
  const gitMeta = gitMetadata(repoRoot);
  const allowed = isPathAllowed(repoRoot).allowed;
  let memories = [];
  let memoriesUnavailable = false;
  try {
    memories = await recentMemories(repoId, 5, cfg, true);
  } catch {
    memoriesUnavailable = true;
  }

  const compactMemories = (memories || []).map((m) => {
    const cleanContent = String(m.content || "").replace(/\s+/g, " ").trim();
    const maxLen = m.kind === "handoff" ? 900 : 320;
    const content = cleanContent.length > maxLen ? `${cleanContent.slice(0, maxLen - 3)}...` : cleanContent;
    return {
      id: meta.fullMemoryIds ? String(m.id || "") : String(m.id || "").slice(0, 12),
      kind: m.kind,
      branch: m.branch || "",
      content,
      created_at: m.created_at || "",
      updated_at: m.updated_at || m.created_at || "",
    };
  });

  const commits = (gitMeta.recent_commits || [])
    .slice(0, 5)
    .map((c) => String(c).replace(/\s+/g, " ").slice(0, 90));

  let repoMap = cache.repo_map || "";
  let indexingQueued = false;
  if (!repoMap) {
    if (!allowed) {
      repoMap = "Not indexed (path outside allowlist).";
    } else if (meta.autoIndex !== false) {
      indexingQueued = queueBackgroundIndex(repoRoot, cfg, meta);
      repoMap = "Indexing queued in background; call search_code or get_symbol shortly.";
    } else {
      repoMap = "Not indexed yet. Call index_repo(repo_path).";
    }
  } else if (repoMap.length > MAX_CTX_REPO_MAP_CHARS) {
    let clipped = repoMap.slice(0, MAX_CTX_REPO_MAP_CHARS);
    const lastNl = clipped.lastIndexOf("\n");
    if (lastNl > 400) clipped = clipped.slice(0, lastNl);
    repoMap = `${clipped}\n... (truncated; use search_code or get_symbol)`;
  }

  const out = {
    repo_id: repoId,
    branch: gitMeta.branch || "",
    recent_commits: commits,
    memories: compactMemories,
    repo_map: repoMap,
  };
  if (indexingQueued) out.indexing_queued = true;
  if (memoriesUnavailable) out.memories_unavailable = true;
  if (!meta.skipEvent) {
    recordEvent({
      ...meta,
      repoId,
      event: "get_repo_context",
      memoryIds: memories.map(m => m.id),
      latencyMs: Date.now() - t0,
      tokensSavedEst: meta.platform === "codex" ? 0 : compactMemories.length * 120 + (cache.repo_map ? 400 : 0),
      detail: `${compactMemories.length} memories`,
      ok: !memoriesUnavailable,
    });
  }
  return out;
}

export function formatSessionBrief(repoId, meta, memories, repoMap, indexingQueued = false, maxChars = MAX_BRIEF_CHARS, graphReady = false) {
  const budget = Math.max(200, Number(maxChars || MAX_BRIEF_CHARS));
  const compact = budget <= 500;
  const lines = [`[team-memory] repo=${repoId}`];
  if (meta?.is_git) {
    lines.push(`Branch: ${meta.branch || ""}`);
    if (Array.isArray(meta.recent_commits) && meta.recent_commits.length) {
      if (compact) {
        const maxCommitsLine = Math.min(115, Math.floor(budget * 0.3));
        const clipped = meta.recent_commits
          .slice(0, 2)
          .map((c) => {
            const s = String(c).replace(/\s+/g, " ").trim();
            return s.length > 44 ? `${s.slice(0, 41)}...` : s;
          });
        let commitLine = `Recent commits: ${clipped.join(" | ")}`;
        if (commitLine.length > maxCommitsLine && clipped.length > 1) {
          commitLine = `Recent commits: ${clipped[0]}`;
        }
        if (commitLine.length > maxCommitsLine) {
          commitLine = `${commitLine.slice(0, Math.max(20, maxCommitsLine - 3))}...`;
        }
        lines.push(commitLine);
      } else {
        lines.push(`Recent commits: ${meta.recent_commits.slice(0, 4).join(" | ")}`);
      }
    }
  }
  if (graphReady) {
    lines.push(compact ? "Graph: ready (JS/TS)" : "Graph: ready (JS/TS) — call explore_code before grep/read");
  }
  if (Array.isArray(memories) && memories.length) {
    lines.push("Active memories:");
    if (compact) {
      let used = lines.join("\n").length;
      const capCount = Math.min(2, memories.length);
      for (let i = 0; i < capCount; i++) {
        const mem = memories[i];
        const prefix = `- [${mem.kind}] (${String(mem.id).slice(0, 8)}) `;
        const remaining = budget - used - 1 - prefix.length;
        if (remaining < (i === 0 ? 24 : 48)) break;
        const clean = String(mem.content || "").replace(/\s+/g, " ").trim();
        const cap = Math.min(i === 0 ? 180 : 100, remaining);
        const snippet =
          clean.length > cap ? (cap > 10 ? `${clean.slice(0, cap - 3)}...` : clean.slice(0, cap)) : clean;
        lines.push(prefix + snippet);
        used += 1 + prefix.length + snippet.length;
      }
    } else {
      for (const mem of memories.slice(0, 5)) {
        const snippet = String(mem.content || "").replace(/\s+/g, " ").slice(0, 220);
        lines.push(`- [${mem.kind}] (${String(mem.id).slice(0, 8)}) ${snippet}`);
      }
    }
  } else {
    lines.push("Active memories: none recorded yet.");
  }

  if (repoMap && budget > 450) {
    const used = lines.reduce((acc, l) => acc + l.length + 1, 0);
    const remaining = budget - used - 40;
    if (remaining > 120) {
      let excerpt = repoMap.slice(0, remaining);
      if (repoMap.length > remaining) {
        const lastNl = excerpt.lastIndexOf("\n");
        if (lastNl > 0) excerpt = excerpt.slice(0, lastNl);
        excerpt += "\n...";
      }
      lines.push(excerpt);
    }
  } else if (indexingQueued) {
    lines.push("Code index: initial background AST indexing queued.");
  }
  return lines.join("\n").slice(0, budget);
}

// IDs in the rendered brief are abbreviated. Match by position so truncating
// a brief cannot credit a later memory whose ID has the same prefix.
export function deliveredMemoryIds(text, memories) {
  const section = text.split("\nActive memories:\n")[1] || "";
  const lines = section.split("\n");
  const ids = [];
  for (const [i, memory] of memories.entries()) {
    const prefix = `- [${memory.kind}] (${String(memory.id).slice(0,8)}) `;
    if (!lines[i]?.startsWith(prefix) || !lines[i].slice(prefix.length).trim()) break;
    ids.push(memory.id);
  }
  return ids;
}

export async function buildCompactBrief(repoPath, cfg = loadConfig(), meta = {}) {
  const t0 = Date.now();
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  if (!isPathAllowed(repoRoot).allowed) {
    return { repoId, text: "", indexingQueued: false };
  }
  const gitMeta = gitMetadata(repoRoot);
  const cache = loadRepoCache(repoId, repoRoot);
  let memories = [];
  try {
    memories = await recentMemories(repoId, 3, cfg, true);
  } catch {
    memories = [];
  }
  let indexingQueued = false;
  if (!cache.repo_map && meta.autoIndex !== false) {
    indexingQueued = queueBackgroundIndex(repoRoot, cfg, meta);
  }
  const graphReady = fs.existsSync(path.join(getCacheDir(), "graph-runtime", "node_modules/typescript/lib/typescript.js"));
  const text = formatSessionBrief(repoId, gitMeta, memories, cache.repo_map || "", indexingQueued, COMPACT_BRIEF_CHARS, graphReady);
  const memoryIds = deliveredMemoryIds(text, memories);
  const brief = { repoId, text, indexingQueued, memoryIds, latencyMs: Date.now() - t0 };
  if (!meta.skipEvent) recordDeliveredBrief(brief, meta);
  return brief;
}

// Call only after the host accepts a brief, never inside a timed-out retrieval.
export function recordDeliveredBrief({repoId, text, memoryIds, latencyMs}, meta) {
  if (!text?.trim()) return;
  recordEvent({ ...meta, repoId, event: "session_start", memoryIds, latencyMs,
    tokensSavedEst: 0, contextBytes: Buffer.byteLength(text, "utf8"),
    detail: `${memoryIds.length} memories (${text.length}ch)`, ok: true });
}

export async function buildDeduplicatedHints(repoPath, promptText, recentPointers = [], cfg = loadConfig(), meta = {}) {
  const t0 = Date.now();
  const normalized = normalizePromptForRetrieval(promptText);
  if (isLowSignalPrompt(promptText) || isLowSignalPrompt(normalized)) {
    return { text: "", emittedKeys: [], tokensSavedEst: 0 };
  }
  const repoRoot = resolveRepoRoot(repoPath);
  const repoId = computeRepoId(repoRoot);
  if (!isPathAllowed(repoRoot).allowed) {
    return { text: "", emittedKeys: [], tokensSavedEst: 0 };
  }

  const res = await searchCode(repoRoot, normalized.slice(0, 500), 4, cfg, { ...meta, skipEvent: true });
  if (res.unavailable || !Array.isArray(res.results) || !res.results.length) {
    return { text: "", emittedKeys: [], tokensSavedEst: 0 };
  }

  const seen = new Set(Array.isArray(recentPointers) ? recentPointers : []);
  const header = "[team-memory code hints]";
  const lines = [header];
  let size = header.length;
  const emittedKeys = [];

  for (const hit of res.results) {
    if ((hit.score || 0) < 0.48 || !hit.file_path || !hit.symbol_name) continue;
    const key = `${hit.file_path}:${hit.symbol_name}:${hit.start_line}-${hit.end_line}`;
    if (seen.has(key)) continue;
    const line = `- ${hit.file_path}:L${hit.start_line}-${hit.end_line} (${hit.symbol_name})`;
    if (size + line.length + 1 > COMPACT_HINT_CHARS) continue;
    lines.push(line);
    size += line.length + 1;
    seen.add(key);
    emittedKeys.push(key);
    if (emittedKeys.length >= 3) break;
  }

  if (!emittedKeys.length) {
    return { text: "", emittedKeys: [], tokensSavedEst: 0 };
  }
  const text = lines.join("\n").slice(0, COMPACT_HINT_CHARS);
  const tokensSavedEst = Math.min(900, emittedKeys.length * 250);
  if (!meta.skipEvent) {
    recordEvent({
      ...meta,
      repoId,
      event: "code_hints",
      latencyMs: Date.now() - t0,
      tokensSavedEst,
      contextBytes: Buffer.byteLength(text, "utf8"),
      detail: `${emittedKeys.length} hints (${text.length}ch)`,
      ok: true,
    });
  }
  return { text, emittedKeys, tokensSavedEst };
}
