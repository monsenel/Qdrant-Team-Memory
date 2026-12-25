import { createHash } from "node:crypto";
import path from "node:path";
import { areRulesEnabled, isPathAllowed, shouldRunHook } from "./config.js";
import { embedBatch } from "./embedder.js";
import {
  buildCompactBrief,
  computeCheckoutId,
  computeRepoId,
  isLowSignalPrompt,
  normalizePromptForRetrieval,
  resolveRepoRoot,
  searchCode,
  searchMemory,
} from "./store.js";
import { recordEvent } from "./telemetry.js";

// Extract a plain identifier, never an entire shell command or an arbitrary regex.
export function explorationQuery(tool, args = {}, directory = process.cwd()) {
  if (!/^(grep|glob|shell|bash)$/i.test(tool)) return "";
  const cwd = path.resolve(directory, String(args.workdir || args.cwd || "."));
  if (cwd !== directory && (!isPathAllowed(cwd).allowed || resolveRepoRoot(cwd) !== resolveRepoRoot(directory))) return "";
  let pattern;
  if (/^(grep|glob)$/i.test(tool)) {
    if (args.path && !isPathAllowed(path.resolve(cwd, String(args.path))).allowed) return "";
    pattern = args.pattern;
  } else if (/^(shell|bash)$/i.test(tool)) {
    const cmd = String(args.command || args.cmd || "").trim();
    if (/[\n`$;|<>]|RTK_BYPASS=1/.test(cmd)) return "";
    const cd = cmd.match(/^cd\s+(?:"([^"]+)"|'([^']+)'|([^\s&]+))\s*&&\s*/);
    const base = cd ? path.resolve(cwd, cd[1] || cd[2] || cd[3]) : cwd;
    if (cd && (!isPathAllowed(base).allowed || resolveRepoRoot(base) !== resolveRepoRoot(directory))) return "";
    const search = cmd.slice(cd?.[0].length || 0);
    if (search.includes("&") || /(?:^|\s)["']?(?:\/|~|\.\.\/)/.test(search)) return "";
    const match = search.match(/^(?:rg|grep)\s+(?:-[rinwslHIREF]+\s+|--(?:hidden|no-heading|line-number)\s+)*["']?([\w.-]+)["']?(?:\s|$)/);
    const find = search.match(/^find\s+\S+\s+-i?name\s+["']?\*?([\w.-]+)\*?["']?(?:\s|$)/);
    if (!match && !find) return "";
    const paths = match ? search.slice(match[0].length).trim().split(/\s+/) : [search.split(/\s+/)[1]];
    if (paths.some((part) => !/^[\w./-]*$/.test(part) || !isPathAllowed(path.resolve(base, part)).allowed)) return "";
    pattern = match?.[1] || find?.[1];
  }
  const id = String(pattern || "").replace(/^\*\*\//, "").replace(/^\*|\*$/g, "");
  if (/^(?:sk-|gh[pousr]_|github_pat_|AKIA|eyJ)/.test(id)) return "";
  return /^[a-zA-Z_][\w.-]{3,63}$/.test(id) ? id : "";
}

export function retrievalState() {
  return { briefSent: false, seen: new Set(), pending: new Map(), recent: new Map() };
}

function remember(set, key) {
  set.add(key);
  if (set.size > 128) set.delete(set.values().next().value);
}

const clean = (s) => String(s || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();

// The caller commits only the blocks it actually delivers. A failed command or
// discarded prefetch must not suppress a later hint or inflate context costs.
export async function retrieveContext(directory, prompt, state, cfg, meta, source = "prompt") {
  if (!areRulesEnabled(cfg)) return [];
  const opt = cfg.opencodeRetrieval;
  const raw = String(prompt || "").trim();
  const promptMode = source === "prompt";
  if (promptMode && raw.startsWith("/")) return [];
  const query = (promptMode ? normalizePromptForRetrieval(raw) : raw).slice(0, 500);
  const brief = promptMode && shouldRunHook(cfg, "sessionBrief") && !state.briefSent;
  const relevant = promptMode ? !isLowSignalPrompt(raw) && !isLowSignalPrompt(query) : !!query;
  const code = relevant && shouldRunHook(cfg, "codeHints") && (promptMode || opt.searches);
  const memory = relevant && promptMode && opt.memories && shouldRunHook(cfg, "sessionBrief");
  if ((!brief && !code && !memory) || !isPathAllowed(directory).allowed) return [];
  const root = resolveRepoRoot(directory);
  if (!isPathAllowed(root).allowed) return [];
  const repoId = computeRepoId(root);
  const checkoutId = computeCheckoutId(root, repoId);
  const start = Date.now();
  const fingerprint = createHash("sha256").update(JSON.stringify([checkoutId, query, memory, code, source])).digest("hex");
  if (promptMode && !brief && start - (state.recent.get(fingerprint) || 0) < 60000) return [];
  const scoped = { ...meta, repoId };
  const controller = new AbortController();
  const settings = { ...cfg, retrievalSignal: controller.signal };
  const jobs = {};
  if (brief) jobs.brief = buildCompactBrief(root, settings, { skipEvent: true, autoIndex: false });
  if (code || memory) {
    const vector = embedBatch([query], settings).then(([queryVector]) => ({ queryVector, skipEvent: true }));
    if (code) jobs.code = vector.then((opts) => searchCode(root, query, 5, settings, opts));
    if (memory) jobs.memory = vector.then((opts) => searchMemory({ repoPath: root, query, topK: 4 }, settings, opts));
  }
  const done = {};
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => { controller.abort(); resolve(); }, opt.timeoutMs);
  });
  try {
    await Promise.race([deadline, Promise.all(Object.entries(jobs).map(async ([name, job]) => {
      try { done[name] = await job; } catch { done[name] = null; }
    }))]);
  } finally {
    clearTimeout(timer);
  }
  const latencyMs = Date.now() - start;
  const blocks = [];
  function block(event, text, keys, detail, memoryIds) {
    if (!text) return;
    blocks.push({ text, keys, commit(delivered = text) {
      for (const key of keys) remember(state.seen, key);
      if (event === "session_start") state.briefSent = true;
      recordEvent({ ...scoped, event, detail, memoryIds, latencyMs, contextBytes: Buffer.byteLength(delivered), tokensSavedEst: 0, ok: true });
    } });
  }
  if (promptMode && relevant && (!code || (done.code && !done.code.unavailable)) &&
      (!memory || (done.memory && !done.memory.unavailable))) {
    state.recent.set(fingerprint, start);
    if (state.recent.size > 64) state.recent.delete(state.recent.keys().next().value);
  }
  const intro = done.brief?.text?.slice(0, opt.briefChars);
  if (intro && !state.briefSent) {
    const keys = Array.from(intro.matchAll(/^- \[\w+\] \(([^)]+)\) (?=\S)/gm), (m) => "memory:" + m[1]);
    const briefText = intro.replace(/\nActive memories: none recorded yet[.]?$/, "").replace(/[<>]/g, "");
    block("session_start", briefText, keys, keys.length + " memories",
      done.brief.memoryIds?.slice(0,keys.length));
  }
  for (const type of ["memory", "code"]) {
    if (!jobs[type]) continue;
    const isCode = type === "code";
    const cap = isCode ? opt.hintChars : opt.memoryChars;
    const hits = done[type]?.results || [];
    const ok = !!done[type] && !done[type].unavailable;
    let text = isCode ? "[team-memory code hints]" : "[team-memory recall · notes only]";
    const keys = [], memoryIds = [];
    for (const hit of hits) {
      if (!(hit.score >= (isCode ? 0.48 : 0.55))) continue;
      let key, line;
      if (isCode) {
        const rel = hit.file_path;
        if (!rel || !hit.symbol_name || path.isAbsolute(rel) || rel.split(/[\\/]/).includes("..") ||
            !isPathAllowed(path.resolve(root, rel)).allowed) continue;
        key = `code:${checkoutId}:${rel}:${hit.symbol_name}:${hit.start_line}`;
        line = `- ${clean(rel)}:L${hit.start_line}-${hit.end_line} (${clean(hit.symbol_name)})`;
      } else {
        if (!hit.id || !clean(hit.content)) continue;
        key = "memory:" + hit.id.slice(0, 8);
        line = ('- [' + clean(hit.kind) + '] ' + clean(hit.content)).slice(0, Math.max(0, cap - text.length - 1));
        if (line.length < 15) continue;
      }
      if (state.seen.has(key) || keys.includes(key) || blocks.some((b) => b.keys.includes(key))) continue;
      if (text.length + line.length + 1 > cap) continue;
      text += "\n" + line;
      keys.push(key);
      if (!isCode) memoryIds.push(hit.id);
      if (keys.length === 3) break;
    }
    recordEvent({ ...scoped, event: isCode ? "auto_search_code" : "auto_search_memory", ok, latencyMs,
      detail: source + " · " + (ok ? hits.length + " hits" : controller.signal.aborted ? "timeout" : "unavailable") });
    if (keys.length) block(isCode ? "code_hints" : "memory_hints", text, keys, source + " · " + keys.length + " results", isCode ? undefined : memoryIds);
  }
  return blocks;
}
