import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { recordEvent } from "./telemetry.js";
import { createHash, randomUUID } from "node:crypto";
import { getCacheDir, isPathAllowed } from "./config.js";
import { computeCheckoutId, computeRepoId, resolveRepoRoot, listRepoFiles } from "./store.js";

export const graphTool = {
  name: "explore_code",
  description: "Explore JS/TS code in the local checkout before grep or file reads: accepts a symbol name, partial name, file path, or short phrase; returns matching symbols, line-numbered source for the top match, direct callers, callees, and transitive caller count. Builds and refreshes automatically.",
  inputSchema: {
    type: "object",
    required: ["repo_path", "query"],
    properties: {
      repo_path: { type: "string", description: "Absolute repository or workspace directory path." },
      query: { type: "string", description: "Function/method name, partial symbol name, file path (e.g. 'graph.js'), or short phrase (e.g. 'graph search')." },
      file_path: { type: "string", description: "Optional repo-relative file path to disambiguate matching symbols." },
      line: { type: "integer", description: "Optional 1-based declaration line number to disambiguate matching symbols." },
      rebuild: { type: "boolean", description: "Force a full local graph rebuild before querying." }
    }
  }
};
const GRAPH_STOPWORDS = new Set([
  "the","for","and","with","from","how","does","do","we","use","is","are","in","of","to","on",
  "a","an","all","this","that","repo","code","file","function","method","call","calls","callers",
  "callees","where","who","what","check","find","trace","wired","wiring","used"
]);
export function isGraphRuntimeReady() {
  return fs.existsSync(path.join(getCacheDir(), "graph-runtime", "node_modules/typescript/lib/typescript.js"));
}
const builds = new Map();
// Check membership too. A new file can add callers without changing any old file.
export function inventory(root) {
  const stamps = [];
  for (const f of listRepoFiles(root).sort()) {
    if (!/\.[cm]?[jt]sx?$/i.test(f)) continue;
    const stat = fs.statSync(f, {throwIfNoEntry:false});
    if (!stat || fs.realpathSync(f) !== f || !isPathAllowed(f).allowed) continue;
    stamps.push([path.relative(root,f), stat.mtimeMs, stat.ctimeMs, stat.size]);
    if (stamps.length > 10000) throw Error("Graph exceeds 10,000 source files.");
  }
  return stamps;
}
function build(root, file, stamps) {
  if (builds.has(root)) return builds.get(root);
  const task = new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./graph-worker.js", import.meta.url), {
      workerData: { root, stamps }, resourceLimits: { maxOldGenerationSizeMb: 512 }, execArgv: []
    });
    const timer = setTimeout(() => { worker.terminate(); reject(Error("Graph build timed out")); }, 120000);
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => { clearTimeout(timer); reject(Error("Graph worker stopped")); });
  }).then(data => {
    if (JSON.stringify(inventory(root)) !== JSON.stringify(data.stamps)) return null;
    const tmp = file + "." + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(data), {mode: 0o600});
    fs.renameSync(tmp, file);
    return data;
  }).finally(() => builds.delete(root));
  builds.set(root, task);
  return task;
}

// Count only explicit agent requests. UI navigation and index builds are not savings.
export async function exploreCode(args, meta = {}) {
  const start = performance.now();
  const event = { ...meta, event: "graph_search" };
  try {
    if (!String(args.query || "").trim()) throw Error("Enter a function or method name.");
    const result = await graphQuery(args);
    const root = resolveRepoRoot(args.repo_path);
    const repoId = computeRepoId(root);
    const checkout = computeCheckoutId(root, repoId);
    const files = new Set([result.focus, ...result.callers, ...result.callees].filter(Boolean).map(n => n.file));
    const graphFiles = [...files].map(f => createHash("sha256").update(checkout + "/" + f).digest("hex").slice(0,24));
    recordEvent({ ...event, repoId, graphFiles, latencyMs: result.ms,
      detail: result.focus ? files.size + " files represented in call graph" : "No matching symbols" });
    return result;
  } catch (err) {
    recordEvent({ ...event, latencyMs: performance.now()-start, ok: false, detail: "Graph search unavailable" });
    throw err;
  }
}

export async function graphQuery(args, dashboard = false) {
  const start = performance.now();
  const dir = path.join(getCacheDir(), "graphs-v1");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (dashboard && args.action === "list") {
    const indexes = [];
    for (const name of fs.readdirSync(dir)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      try {
        const {root, built} = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
        if (isPathAllowed(root).allowed && fs.existsSync(root)) indexes.push({root,built});
      } catch { /* skip invalid snapshots */ }
    }
    return {roots: indexes.sort((a,b) => b.built-a.built).map(x => x.root)};
  }
  if (!args.repo_path || !isPathAllowed(args.repo_path).allowed) throw Error("Select an allowlisted repository.");
  const root = resolveRepoRoot(args.repo_path);
  if (!isPathAllowed(root).allowed || !fs.statSync(root).isDirectory()) throw Error("Repository unavailable or excluded.");
  const file = path.join(dir, computeCheckoutId(root) + ".json");
  let graph;
  let stampsNow = inventory(root);
  if (!args.rebuild && args.action !== "build") {
    try {
      const cached = JSON.parse(fs.readFileSync(file,"utf8"));
      if (cached.root === root && Array.isArray(cached.nodes) && Array.isArray(cached.edges) &&
          JSON.stringify(cached.stamps) === JSON.stringify(stampsNow)) graph = cached;
    } catch { /* Missing or incomplete snapshots repair themselves on lookup. */ }
  }
  for (let attempt = 0; !graph && attempt < 2; attempt++) {
    if (attempt) stampsNow = inventory(root);
    graph = await build(root, file, stampsNow);
  }
  if (!graph) throw Error("Files are still changing. Try the search again in a moment.");
  const {nodes, edges, stamps, built} = graph;
  if (dashboard && args.action === "watch" && args.built === built) return {unchanged:true};
  const allowed = new Map();
  function valid(n) {
    if (!allowed.has(n.file)) {
      const abs = path.resolve(root, n.file);
      let ok = false;
      try { ok = abs.startsWith(root + path.sep) && fs.realpathSync(abs) === abs && isPathAllowed(abs).allowed; } catch {}
      allowed.set(n.file, ok);
    }
    return allowed.get(n.file);
  }

  const rawQuery = String(args.query || "").trim().toLowerCase();
  const rawTokens = rawQuery.split(/[\s/\\:,()?!]+/).filter(t => t.length >= 2);
  const meaningfulTokens = rawTokens.filter(t => !GRAPH_STOPWORDS.has(t));
  const tokens = meaningfulTokens.length ? meaningfulTokens : (rawTokens.length ? rawTokens : (rawQuery ? [rawQuery] : []));
  function scoreNode(n) {
    const name = n.name.toLowerCase();
    const file = n.file.toLowerCase();
    const combined = `${name} ${file}`;
    let base = Infinity;
    if (!rawQuery || name === rawQuery) base = 0;
    else if (name.includes(rawQuery)) base = 1;
    else if (tokens.length) {
      const nameHits = tokens.filter(t => name.includes(t)).length;
      const combinedHits = tokens.filter(t => combined.includes(t)).length;
      if (nameHits === tokens.length) base = 2;
      else if (file.includes(rawQuery)) base = 2.5;
      else if (combinedHits === tokens.length) base = 3 + (nameHits > 0 ? 0 : 0.25);
      else if (nameHits > 0) base = 4 + (tokens.length - nameHits) * 2;
      else if (combinedHits > 0) base = 4 + (tokens.length - combinedHits) * 2 + 1;
    } else if (file.includes(rawQuery)) {
      base = 2.5;
    }
    if (!Number.isFinite(base)) return Infinity;
    return base + (n.file.startsWith("packages/shared-core/") ? 0 : 0.1) + Math.min(n.name.length, 200) / 1000;
  }
  const scored = [];
  for (const n of nodes) {
    if ((args.file_path && args.file_path !== n.file) || (args.line && args.line !== n.line)) continue;
    const score = scoreNode(n);
    if (!Number.isFinite(score) || !valid(n)) continue;
    scored.push({ n, score });
  }
  const bestScore = scored.length ? Math.min(...scored.map(x => x.score)) : Infinity;
  const keepPartial = bestScore >= 4;
  const matches = scored
    .filter(x => keepPartial || x.score < 4)
    .sort((a, b) => a.score - b.score)
    .map(x => x.n);
  const query = rawQuery;
  const focus = dashboard && Number.isInteger(args.id)
    ? (args.built === built ? nodes[args.id] :
      matches.find(n => n.name === args.symbol && n.file === args.sourceFile) || matches[0])
    : matches[0];
  if (focus && !valid(focus)) throw Error("The selected source is no longer available.");
  const incoming = new Map(), callees = [];
  for (const [from,to] of edges) {
    if (!incoming.has(to)) incoming.set(to, []);
    incoming.get(to).push(nodes[from]);
    if (from === focus?.id) callees.push(nodes[to]);
  }
  const callers = incoming.get(focus?.id) || [];
  const reached = new Set([focus?.id]);
  for (const id of reached) {
    for (const n of incoming.get(id) || []) if (valid(n)) reached.add(n.id);
  }
  const cap = dashboard ? 60 : 10;
  const alternatives = dashboard || args.file_path || !query || matches.length > 50 ? matches :
    matches.filter(n => !/^packages\/[^/]+qdrant-teamMemory\/core\//.test(n.file) ||
      !matches.some(m => m.name === n.name && m.file === "packages/shared-core/" + path.basename(n.file) &&
        m.line === n.line && m.end === n.end && fs.readFileSync(path.join(root,n.file)).equals(fs.readFileSync(path.join(root,m.file)))));
  const result = { built, matches: alternatives.slice(0, dashboard ? 80 : 5), focus: focus || null,
    callers: callers.filter(valid).slice(0,cap), callees: callees.filter(valid).slice(0,cap),
    impact: reached.size - 1, truncated: callers.length > cap || callees.length > cap };
  if (dashboard) {
    Object.assign(result, {root, files: stamps.length, symbols: nodes.length, edges: edges.length, total: matches.length});
    if (focus) result.source = fs.readFileSync(path.join(root,focus.file),"utf8").split(/\r?\n/).slice(focus.line-1,focus.end).join("\n");
  } else if (focus) {
    const lines = fs.readFileSync(path.join(root, focus.file), "utf8").split(/\r?\n/);
    const startIdx = Math.max(0, focus.line - 1);
    const totalLines = Math.max(0, focus.end - startIdx);
    const slice = lines.slice(startIdx, Math.min(focus.end, startIdx + 60));
    result.source = slice.map((line, i) => `${startIdx + 1 + i}: ${line}`).join("\n");
    if (totalLines > 60) result.sourceTruncated = true;
  }
  result.ms = Math.round(performance.now()-start);
  return result;
}
