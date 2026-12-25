import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { recordEvent } from "./telemetry.js";
import { createHash, randomUUID } from "node:crypto";
import { expandUser, getCacheDir, isPathAllowed, readPolicyState } from "./config.js";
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
  if (dashboard && args.action === "suggest") {
    const IGNORED_DIRS = new Set([
      "node_modules", ".git", ".hg", ".svn", "dist", "build", "out", "target",
      ".next", ".nuxt", ".cache", "coverage", "__pycache__", ".venv", "venv", "vendor",
    ]);
    const rawInput = String(args.input || "").trim();
    const expanded = rawInput ? expandUser(rawInput) : "";
    const recentRoots = new Set();
    for (const name of fs.readdirSync(dir)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      try {
        const { root: r } = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
        if (r && isPathAllowed(r).allowed && fs.existsSync(r)) recentRoots.add(r);
      } catch { /* skip invalid snapshots */ }
    }
    const workspaceRoots = [];
    for (const rule of readPolicyState().rules || []) {
      if (rule.kind !== "allow" || !rule.path) continue;
      try {
        const real = fs.realpathSync(expandUser(rule.path));
        if (fs.statSync(real).isDirectory() && isPathAllowed(real).allowed) {
          workspaceRoots.push(real);
        }
      } catch { /* skip missing allowlist entries */ }
    }
    const isProjectDir = (p) =>
      fs.existsSync(path.join(p, ".git")) ||
      fs.existsSync(path.join(p, "package.json")) ||
      fs.existsSync(path.join(p, "tsconfig.json"));

    const results = new Map();
    const addCandidate = (p, kind) => {
      try {
        const real = fs.realpathSync(p);
        if (!fs.statSync(real).isDirectory() || !isPathAllowed(real).allowed) return;
        const resolvedKind = recentRoots.has(real)
          ? "recent"
          : isProjectDir(real)
            ? "repo"
            : kind;
        const prev = results.get(real);
        const rank = { recent: 0, repo: 1, workspace: 2, dir: 3 };
        if (!prev || rank[resolvedKind] < rank[prev.kind]) {
          results.set(real, { path: real, kind: resolvedKind });
        }
      } catch { /* ignore unreadable dirs */ }
    };

    const listChildDirs = (parentDir, prefixLower = "", allowHidden = false, cap = 60) => {
      let entries;
      try {
        entries = fs.readdirSync(parentDir, { withFileTypes: true });
      } catch {
        return;
      }
      let added = 0;
      for (const ent of entries) {
        if (added >= cap) break;
        if (!ent.isDirectory()) continue;
        const name = ent.name;
        if (!allowHidden && name.startsWith(".")) continue;
        if (IGNORED_DIRS.has(name)) continue;
        if (prefixLower && !name.toLowerCase().startsWith(prefixLower)) continue;
        addCandidate(path.join(parentDir, name), "dir");
        added++;
      }
    };

    if (!expanded) {
      for (const r of recentRoots) addCandidate(r, "recent");
      for (const ws of workspaceRoots) {
        addCandidate(ws, "workspace");
        listChildDirs(ws, "", false, 30);
      }
    } else if (path.isAbsolute(expanded)) {
      const endsWithSep = expanded.endsWith("/") || expanded.endsWith(path.sep);
      const norm = endsWithSep && expanded.length > 1 ? expanded.slice(0, -1) : expanded;
      let isExactDir = false;
      try {
        isExactDir = fs.existsSync(norm) && fs.statSync(norm).isDirectory();
      } catch {}

      if (endsWithSep && isExactDir) {
        if (isPathAllowed(norm).allowed) {
          listChildDirs(norm, "", false, 60);
        } else {
          // Allow navigating down toward a deeper allowlisted workspace root
          for (const ws of workspaceRoots) {
            if (ws.startsWith(norm + path.sep)) addCandidate(ws, "workspace");
          }
        }
      } else {
        const parentDir = path.dirname(norm);
        const basePrefix = path.basename(norm).toLowerCase();
        const allowHidden = basePrefix.startsWith(".");
        if (isExactDir && isPathAllowed(norm).allowed) {
          addCandidate(norm, workspaceRoots.includes(norm) ? "workspace" : "dir");
          listChildDirs(norm, "", false, 35);
        }
        if (parentDir && parentDir !== norm) {
          listChildDirs(parentDir, basePrefix, allowHidden, 50);
        }
        // Also surface any matching allowlist roots or recent roots
        const needle = norm.toLowerCase();
        for (const r of recentRoots) {
          if (r.toLowerCase().includes(needle)) addCandidate(r, "recent");
        }
        for (const ws of workspaceRoots) {
          if (ws.toLowerCase().startsWith(needle)) addCandidate(ws, "workspace");
        }
      }
    } else {
      // Partial name search across allowlist workspaces + their immediate subdirs + recent graphs
      const needle = expanded.toLowerCase();
      for (const r of recentRoots) {
        if (r.toLowerCase().includes(needle)) addCandidate(r, "recent");
      }
      for (const ws of workspaceRoots) {
        if (ws.toLowerCase().includes(needle)) addCandidate(ws, "workspace");
        let entries = [];
        try { entries = fs.readdirSync(ws, { withFileTypes: true }); } catch {}
        for (const ent of entries) {
          if (!ent.isDirectory() || ent.name.startsWith(".") || IGNORED_DIRS.has(ent.name)) continue;
          const full = path.join(ws, ent.name);
          if (full.toLowerCase().includes(needle)) addCandidate(full, "dir");
        }
      }
    }

    const rank = { recent: 0, repo: 1, workspace: 2, dir: 3 };
    const suggestions = [...results.values()]
      .sort((a, b) => rank[a.kind] - rank[b.kind] || a.path.localeCompare(b.path))
      .slice(0, 24);
    return { suggestions };
  }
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
  if (dashboard && args.action === "network") {
    const validIds = new Set();
    const validNodes = [];
    for (const n of nodes) {
      if (valid(n)) {
        validIds.add(n.id);
        validNodes.push(n);
      }
    }
    const validEdges = [];
    const degMap = new Map();
    const adj = new Map();
    for (const [from, to] of edges) {
      if (!validIds.has(from) || !validIds.has(to) || from === to) continue;
      validEdges.push([from, to]);
      degMap.set(from, (degMap.get(from) || 0) + 1);
      degMap.set(to, (degMap.get(to) || 0) + 1);
      if (!adj.has(from)) adj.set(from, []);
      if (!adj.has(to)) adj.set(to, []);
      adj.get(from).push(to);
      adj.get(to).push(from);
    }
    const maxNodes = Math.max(100, Math.min(1800, Number(args.limit) || 900));
    let selected = validNodes;
    if (validNodes.length > maxNodes) {
      const picked = new Set();
      const focusId = Number.isInteger(args.id) && validIds.has(args.id) ? args.id : null;
      if (focusId !== null) {
        picked.add(focusId);
        const hop1 = adj.get(focusId) || [];
        for (const nb of hop1) {
          if (picked.size >= maxNodes) break;
          picked.add(nb);
        }
        for (const nb of hop1) {
          for (const nb2 of adj.get(nb) || []) {
            if (picked.size >= maxNodes) break;
            picked.add(nb2);
          }
        }
      }
      const ranked = [...validNodes].sort((a, b) => (degMap.get(b.id) || 0) - (degMap.get(a.id) || 0));
      for (const n of ranked) {
        if (picked.size >= maxNodes) break;
        picked.add(n.id);
      }
      selected = validNodes.filter(n => picked.has(n.id));
    }
    const groupLabel = (file) => {
      const parts = String(file || "").split("/").filter(Boolean);
      if (parts.length <= 1) return parts[0] || "root";
      if (parts[0] === "packages" && parts.length >= 2) return parts[1];
      if ((parts[0] === "src" || parts[0] === "app" || parts[0] === "lib" || parts[0] === "client" || parts[0] === "server") && parts.length >= 3) {
        return parts[0] + "/" + parts[1];
      }
      return parts.slice(0, Math.min(2, parts.length - 1)).join("/");
    };
    const groupIndex = new Map();
    const groups = [];
    const idxById = new Map();
    const netNodes = selected.map((n, idx) => {
      idxById.set(n.id, idx);
      const gl = groupLabel(n.file);
      let g = groupIndex.get(gl);
      if (g === undefined) {
        g = groups.length;
        groupIndex.set(gl, g);
        groups.push(gl);
      }
      return { id: n.id, name: n.name, file: n.file, line: n.line, g, deg: degMap.get(n.id) || 0 };
    });
    const netEdges = [];
    for (const [from, to] of validEdges) {
      const s = idxById.get(from);
      const t = idxById.get(to);
      if (s !== undefined && t !== undefined) netEdges.push([s, t]);
    }
    return {
      root,
      built,
      totalNodes: validNodes.length,
      totalEdges: validEdges.length,
      capped: selected.length < validNodes.length,
      groups,
      nodes: netNodes,
      edges: netEdges,
      ms: Math.round(performance.now() - start),
    };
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
