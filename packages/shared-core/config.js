import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const IGNORE_MARKER = ".team-memory-ignore";
export const SESSION_OVERRIDE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const ACTIVE_SESSION_TOUCH_MS = 30 * 1000;
export const HARNESS_PLATFORMS = ["antigravity", "codex", "opencode", "zcode", "t3code", "dsh"];

export const DEFAULT_CONFIG = {
  qdrantUrl: "http://127.0.0.1:6333",
  qdrantApiKey: "",
  codeCollection: "code_chunks",
  memoryCollection: "team_memories",
  embedProvider: "auto",
  ollamaUrl: "http://127.0.0.1:11434",
  ollamaModel: "bge-m3",
  openaiBaseUrl: "",
  openaiApiKey: "",
  openaiModel: "text-embedding-3-small",
  embedDim: 1024,
  configUiPort: 8769,
  handoffNudgeSteps: 120,
  opencodeRetrieval: { memories: true, searches: true, briefChars: 400, memoryChars: 400, hintChars: 320, timeoutMs: 1500 },
  rules: {
    enabled: true,
    largeFileBlock: true,
    largeFileMaxLines: 400,
    duplicateReadBlock: true,
    duplicateWindowSteps: 48,
  },
  hooks: {
    sessionBrief: true,
    codeHints: true,
    readGuard: true,
    bashReadGuard: true,
    rtkRewrite: true,
    postEditIndex: true,
    handoffNudge: true,
  },
  platforms: {},
};

export function getConfigDir() {
  const override = process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR;
  if (override && override.trim()) {
    return path.resolve(expandUser(override.trim()));
  }
  return path.join(os.homedir(), ".config", "qdrant-team-memory");
}

export function getCacheDir() {
  const override = process.env.QDRANT_TEAM_MEMORY_CACHE_DIR;
  if (override && override.trim()) {
    return path.resolve(expandUser(override.trim()));
  }
  return path.join(os.homedir(), ".cache", "qdrant-team-memory");
}

export function getConfigPath() {
  return path.join(getConfigDir(), "config.json");
}

export function getAllowFilePath() {
  const envFile = process.env.TEAM_MEMORY_ALLOW_FILE;
  if (envFile && envFile.trim()) {
    return path.resolve(expandUser(envFile.trim()));
  }
  return path.join(getConfigDir(), "allow.txt");
}

function getLegacyAllowFilePath() {
  return path.join(os.homedir(), ".config", "team-memory", "allow.txt");
}

export function expandUser(p) {
  if (!p) return "";
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

function atomicWriteText(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`
  );
  fs.writeFileSync(tmpPath, text, "utf8");
  fs.renameSync(tmpPath, filePath);
}

function cleanUrl(val, fallback) {
  if (typeof val !== "string") return fallback;
  const trimmed = val.trim().replace(/\/+$/, "");
  return trimmed || fallback;
}

export function loadConfig() {
  const cfgPath = getConfigPath();
  let raw = {};
  if (fs.existsSync(cfgPath)) {
    try {
      raw = JSON.parse(fs.readFileSync(cfgPath, "utf8")) || {};
    } catch {
      raw = {};
    }
  }
  return normalizeConfig(raw);
}

export function normalizeConfig(raw = {}) {
  const rawHooks = raw.hooks && typeof raw.hooks === "object" ? raw.hooks : {};
  const hooks = { ...DEFAULT_CONFIG.hooks };
  for (const key of Object.keys(DEFAULT_CONFIG.hooks)) {
    if (rawHooks[key] !== undefined && rawHooks[key] !== null) {
      hooks[key] = Boolean(rawHooks[key]);
    }
  }

  const rawRules = raw.rules && typeof raw.rules === "object" ? raw.rules : {};
  const rules = { ...DEFAULT_CONFIG.rules };
  for (const bKey of ["enabled", "largeFileBlock", "duplicateReadBlock"]) {
    if (rawRules[bKey] !== undefined && rawRules[bKey] !== null) {
      rules[bKey] = Boolean(rawRules[bKey]);
    }
  }
  const rawMaxLines = Number(rawRules.largeFileMaxLines);
  if (rawRules.largeFileMaxLines !== undefined && rawRules.largeFileMaxLines !== null && Number.isFinite(rawMaxLines)) {
    const trunc = Math.trunc(rawMaxLines);
    if (trunc === 0 && rawRules.largeFileBlock === undefined) {
      rules.largeFileBlock = false;
    } else if (trunc >= 1 && trunc <= 100000) {
      rules.largeFileMaxLines = trunc;
    }
  }
  const rawDupWin = Number(rawRules.duplicateWindowSteps);
  if (rawRules.duplicateWindowSteps !== undefined && rawRules.duplicateWindowSteps !== null && Number.isFinite(rawDupWin)) {
    const trunc = Math.trunc(rawDupWin);
    if (trunc === 0 && rawRules.duplicateReadBlock === undefined) {
      rules.duplicateReadBlock = false;
    } else if (trunc >= 1 && trunc <= 1000) {
      rules.duplicateWindowSteps = trunc;
    }
  }

  const retrieval = raw.opencodeRetrieval || {};
  const opencodeRetrieval = { ...DEFAULT_CONFIG.opencodeRetrieval };
  for (const key of ["memories", "searches"]) {
    if (typeof retrieval[key] === "boolean") opencodeRetrieval[key] = retrieval[key];
  }
  for (const key of ["briefChars", "memoryChars", "hintChars", "timeoutMs"]) {
    const value = retrieval[key];
    if (Number.isInteger(value) && value >= 50 && value <= (key === "timeoutMs" ? 5000 : 2000)) {
      opencodeRetrieval[key] = value;
    }
  }
  const embedDim = Number(raw.embedDim);
  const configUiPort = Number(raw.configUiPort);
  const handoffNudgeSteps = Number(raw.handoffNudgeSteps);
  const provider = String(raw.embedProvider || DEFAULT_CONFIG.embedProvider).toLowerCase();
  const validProviders = new Set(["auto", "ollama", "openai", "builtin"]);

  const rawPlatforms = raw.platforms && typeof raw.platforms === "object" ? raw.platforms : {};
  const platforms = {};
  for (const p of HARNESS_PLATFORMS) {
    if (!rawPlatforms[p] || typeof rawPlatforms[p] !== "object") continue;
    const clean = mergeOverrides({}, sanitizeOverridePatch(rawPlatforms[p]), true);
    if (Object.keys(clean).length) platforms[p] = clean;
  }

  return {
    qdrantUrl: cleanUrl(raw.qdrantUrl, DEFAULT_CONFIG.qdrantUrl),
    qdrantApiKey: typeof raw.qdrantApiKey === "string" ? raw.qdrantApiKey.trim() : "",
    codeCollection:
      typeof raw.codeCollection === "string" && raw.codeCollection.trim()
        ? raw.codeCollection.trim()
        : DEFAULT_CONFIG.codeCollection,
    memoryCollection:
      typeof raw.memoryCollection === "string" && raw.memoryCollection.trim()
        ? raw.memoryCollection.trim()
        : DEFAULT_CONFIG.memoryCollection,
    embedProvider: validProviders.has(provider) ? provider : DEFAULT_CONFIG.embedProvider,
    ollamaUrl: cleanUrl(raw.ollamaUrl, DEFAULT_CONFIG.ollamaUrl),
    ollamaModel:
      typeof raw.ollamaModel === "string" && raw.ollamaModel.trim()
        ? raw.ollamaModel.trim()
        : DEFAULT_CONFIG.ollamaModel,
    openaiBaseUrl: typeof raw.openaiBaseUrl === "string" ? raw.openaiBaseUrl.trim().replace(/\/+$/, "") : "",
    openaiApiKey: typeof raw.openaiApiKey === "string" ? raw.openaiApiKey.trim() : "",
    openaiModel:
      typeof raw.openaiModel === "string" && raw.openaiModel.trim()
        ? raw.openaiModel.trim()
        : DEFAULT_CONFIG.openaiModel,
    embedDim: Number.isFinite(embedDim) && embedDim >= 64 && embedDim <= 4096 ? Math.trunc(embedDim) : DEFAULT_CONFIG.embedDim,
    configUiPort:
      Number.isFinite(configUiPort) && configUiPort >= 1024 && configUiPort <= 65535
        ? Math.trunc(configUiPort)
        : DEFAULT_CONFIG.configUiPort,
    handoffNudgeSteps:
      Number.isFinite(handoffNudgeSteps) && handoffNudgeSteps >= 10 && handoffNudgeSteps <= 5000
        ? Math.trunc(handoffNudgeSteps)
        : DEFAULT_CONFIG.handoffNudgeSteps,
    retrieval: {
      deduplicate: raw.retrieval?.deduplicate !== false,
      ...Object.fromEntries(["canonicalPaths", "generatedExclusions"].map(key => [
        key, Array.isArray(raw.retrieval?.[key]) ? raw.retrieval[key].filter(v => typeof v === "string" && v.trim()) : [],
      ])),
    },
    opencodeRetrieval,
    rules,
    hooks,
    platforms,
  };
}

export function saveConfig(partial = {}) {
  const current = loadConfig();
  const partialHooks = partial.hooks && typeof partial.hooks === "object" ? partial.hooks : {};
  const nextHooks = { ...current.hooks };
  for (const key of Object.keys(DEFAULT_CONFIG.hooks)) {
    if (key in partialHooks) {
      nextHooks[key] = partialHooks[key] === null ? DEFAULT_CONFIG.hooks[key] : Boolean(partialHooks[key]);
    }
  }

  const partialRules = partial.rules && typeof partial.rules === "object" ? partial.rules : {};
  const nextRules = { ...current.rules };
  for (const bKey of ["enabled", "largeFileBlock", "duplicateReadBlock"]) {
    if (bKey in partialRules) {
      nextRules[bKey] = partialRules[bKey] === null ? DEFAULT_CONFIG.rules[bKey] : Boolean(partialRules[bKey]);
    }
  }
  if ("largeFileMaxLines" in partialRules) {
    if (partialRules.largeFileMaxLines === null) {
      nextRules.largeFileMaxLines = DEFAULT_CONFIG.rules.largeFileMaxLines;
    } else {
      const n = Number(partialRules.largeFileMaxLines);
      if (Number.isFinite(n) && Math.trunc(n) === 0) {
        if (partialRules.largeFileBlock === undefined) nextRules.largeFileBlock = false;
      } else if (Number.isFinite(n)) {
        nextRules.largeFileMaxLines = n;
      }
    }
  }
  if ("duplicateWindowSteps" in partialRules) {
    if (partialRules.duplicateWindowSteps === null) {
      nextRules.duplicateWindowSteps = DEFAULT_CONFIG.rules.duplicateWindowSteps;
    } else {
      const n = Number(partialRules.duplicateWindowSteps);
      if (Number.isFinite(n) && Math.trunc(n) === 0) {
        if (partialRules.duplicateReadBlock === undefined) nextRules.duplicateReadBlock = false;
      } else if (Number.isFinite(n)) {
        nextRules.duplicateWindowSteps = n;
      }
    }
  }

  const merged = {
    ...current,
    ...partial,
    retrieval: { ...current.retrieval, ...partial.retrieval },
    opencodeRetrieval: { ...current.opencodeRetrieval, ...partial.opencodeRetrieval },
    rules: nextRules,
    hooks: nextHooks,
    platforms: partial.platforms && typeof partial.platforms === "object" ? partial.platforms : current.platforms,
  };
  const next = normalizeConfig(merged);
  atomicWriteText(getConfigPath(), JSON.stringify(next, null, 2) + "\n");
  return next;
}

export function ensureDefaultConfigExists() {
  const cfgPath = getConfigPath();
  if (!fs.existsSync(cfgPath)) {
    atomicWriteText(cfgPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
  }
  return loadConfig();
}

function resolveAllowReadPath() {
  const primary = getAllowFilePath();
  if (fs.existsSync(primary)) return primary;
  if (!process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR && !process.env.TEAM_MEMORY_ALLOW_FILE) {
    const legacy = getLegacyAllowFilePath();
    if (fs.existsSync(legacy)) return legacy;
  }
  return primary;
}

export function readPolicyState() {
  const writeTarget = getAllowFilePath();
  const readTarget = resolveAllowReadPath();
  const raw = fs.existsSync(readTarget) ? fs.readFileSync(readTarget, "utf8") : "";
  const rules = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    const isExcl = line.startsWith("!");
    const rulePath = isExcl ? line.slice(1).trim() : line;
    rules.push({
      line: i + 1,
      raw: line,
      kind: isExcl ? "exclude" : "allow",
      path: rulePath,
    });
  }
  return {
    allow_file: writeTarget,
    raw,
    rules,
  };
}

export function writePolicyRaw(rawText) {
  const target = getAllowFilePath();
  let content = String(rawText ?? "").replace(/\r\n/g, "\n");
  if (content && !content.endsWith("\n")) content += "\n";
  atomicWriteText(target, content);
  return readPolicyState();
}

export function addPolicyRule(rawPath, exclude = false) {
  const trimmed = String(rawPath ?? "").trim();
  if (!trimmed) throw new Error("path is required");
  const resolved = path.resolve(expandUser(trimmed));
  const entry = exclude ? `!${resolved}` : resolved;
  const state = readPolicyState();
  const lines = state.raw ? state.raw.split(/\r?\n/) : [];
  const existingSet = new Set(lines.map((l) => l.trim()).filter(Boolean));
  if (!existingSet.has(entry)) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    lines.push(entry);
    atomicWriteText(getAllowFilePath(), lines.join("\n") + "\n");
  }
  return readPolicyState();
}

export function removePolicyRule(rawEntry) {
  const targetEntry = String(rawEntry ?? "").trim();
  if (!targetEntry) throw new Error("entry is required");
  const state = readPolicyState();
  const lines = state.raw ? state.raw.split(/\r?\n/) : [];
  const kept = lines.filter((ln) => {
    const s = ln.trim();
    if (s && !s.startsWith("#") && s === targetEntry) return false;
    return true;
  });
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  const out = kept.length ? kept.join("\n") + "\n" : "";
  atomicWriteText(getAllowFilePath(), out);
  return readPolicyState();
}

function isSubPathOrEqual(target, parentDir) {
  if (target === parentDir) return true;
  const rel = path.relative(parentDir, target);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function safeRealpath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(expandUser(p));
  }
}

export function hasIgnoreMarker(targetPath) {
  const resolved = safeRealpath(targetPath);
  let cur = resolved;
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      cur = path.dirname(resolved);
    }
  } catch {
    cur = path.dirname(resolved);
  }
  while (true) {
    if (fs.existsSync(path.join(cur, IGNORE_MARKER))) {
      return true;
    }
    const parent = path.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}

export function isPathAllowed(inputPath) {
  if (!inputPath || !String(inputPath).trim()) {
    return { allowed: false, reason: "empty_path" };
  }
  const target = safeRealpath(String(inputPath).trim());
  if (hasIgnoreMarker(target)) {
    return { allowed: false, reason: `marker:${IGNORE_MARKER}` };
  }

  const state = readPolicyState();
  if (!state.rules.length) {
    return { allowed: false, reason: "not_in_allowlist" };
  }

  let bestLen = -1;
  let bestExcluded = false;
  let bestRule = "";

  for (const rule of state.rules) {
    if (!rule.path) continue;
    const ruleResolved = safeRealpath(rule.path);
    if (isSubPathOrEqual(target, ruleResolved)) {
      const rLen = ruleResolved.length;
      const isExcl = rule.kind === "exclude";
      if (rLen > bestLen || (rLen === bestLen && isExcl)) {
        bestLen = rLen;
        bestExcluded = isExcl;
        bestRule = ruleResolved;
      }
    }
  }

  if (bestLen < 0) return { allowed: false, reason: "not_in_allowlist" };
  if (bestExcluded) return { allowed: false, reason: `excluded:${bestRule}` };
  return { allowed: true, reason: `allowed:${bestRule}` };
}

export function areRulesEnabled(cfg) {
  return cfg?.rules?.enabled !== false;
}

export function shouldRunHook(cfg, hookName) {
  return areRulesEnabled(cfg) && Boolean(cfg?.hooks?.[hookName]);
}

export function getReadGuardPolicy(cfg, { isBash = false } = {}) {
  const master = areRulesEnabled(cfg) && Boolean(cfg?.hooks?.readGuard);
  const active = isBash ? master && Boolean(cfg?.hooks?.bashReadGuard) : master;
  return {
    active,
    largeFileBlock: active && cfg?.rules?.largeFileBlock !== false,
    largeFileMaxLines: Number(cfg?.rules?.largeFileMaxLines || DEFAULT_CONFIG.rules.largeFileMaxLines),
    duplicateReadBlock: active && cfg?.rules?.duplicateReadBlock !== false,
    duplicateWindowSteps: Number(cfg?.rules?.duplicateWindowSteps || DEFAULT_CONFIG.rules.duplicateWindowSteps),
  };
}

export function getSessionOverridesPath() {
  return path.join(getCacheDir(), "session-overrides.json");
}

export function getActiveSessionsPath() {
  return path.join(getCacheDir(), "active-sessions.json");
}

const KNOWN_PLATFORMS = new Set(["antigravity", "codex", "opencode", "zcode", "t3code", "dsh", "unknown"]);

export function sanitizeSessionId(sessionId) {
  return String(sessionId || "").replace(/[^a-zA-Z0-9._-]/g, "_");
}

export function parseSessionKey(rawKey, fallbackPlatform = "") {
  const raw = String(rawKey || "").trim();
  const fallback = String(fallbackPlatform || "").trim().toLowerCase();
  if (!raw) {
    return { key: "", platform: fallback || "unknown", sessionId: "" };
  }
  const colonIdx = raw.indexOf(":");
  if (colonIdx > 0) {
    const prefix = raw.slice(0, colonIdx).toLowerCase();
    const rest = raw.slice(colonIdx + 1).trim();
    if (KNOWN_PLATFORMS.has(prefix) || !fallback) {
      return {
        key: `${prefix}:${rest}`,
        platform: prefix,
        sessionId: rest,
      };
    }
  }
  const platform = fallback || "unknown";
  return {
    key: `${platform}:${raw}`,
    platform,
    sessionId: raw,
  };
}

function resolveSessionTarget({ platform = "", sessionId = "", sessionKey = "" } = {}) {
  if (sessionKey) return parseSessionKey(sessionKey, platform);
  const sid = String(sessionId || "").trim();
  if (!sid) return { key: "", platform: String(platform || "unknown").toLowerCase(), sessionId: "" };
  return parseSessionKey(sid, platform);
}

function readJsonFileSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function pruneOverrideStore(sessionsMap, now = Date.now()) {
  const next = {};
  for (const [k, entry] of Object.entries(sessionsMap || {})) {
    if (!entry || typeof entry !== "object") continue;
    const updatedAt = Number(entry.updatedAt || 0);
    if (updatedAt > 0 && now - updatedAt > SESSION_OVERRIDE_TTL_MS) continue;
    if (!entry.overrides || typeof entry.overrides !== "object" || !Object.keys(entry.overrides).length) continue;
    next[k] = entry;
  }
  return next;
}

function sanitizeOverridePatch(patch = {}) {
  const out = {};
  if (!patch || typeof patch !== "object") return out;

  if ("handoffNudgeSteps" in patch) {
    if (patch.handoffNudgeSteps === null) {
      out.handoffNudgeSteps = null;
    } else {
      const n = Number(patch.handoffNudgeSteps);
      if (Number.isFinite(n) && n >= 10 && n <= 5000) {
        out.handoffNudgeSteps = Math.trunc(n);
      }
    }
  }

  if (patch.hooks && typeof patch.hooks === "object") {
    const h = {};
    for (const key of Object.keys(DEFAULT_CONFIG.hooks)) {
      if (!(key in patch.hooks)) continue;
      h[key] = patch.hooks[key] === null ? null : Boolean(patch.hooks[key]);
    }
    if (Object.keys(h).length) out.hooks = h;
  }

  if (patch.rules && typeof patch.rules === "object") {
    const r = {};
    for (const bKey of ["enabled", "largeFileBlock", "duplicateReadBlock"]) {
      if (bKey in patch.rules) {
        r[bKey] = patch.rules[bKey] === null ? null : Boolean(patch.rules[bKey]);
      }
    }
    if ("largeFileMaxLines" in patch.rules) {
      if (patch.rules.largeFileMaxLines === null) {
        r.largeFileMaxLines = null;
      } else {
        const n = Number(patch.rules.largeFileMaxLines);
        if (Number.isFinite(n)) {
          const trunc = Math.trunc(n);
          if (trunc === 0) {
            if (patch.rules.largeFileBlock === undefined) r.largeFileBlock = false;
          } else if (trunc >= 1 && trunc <= 100000) {
            r.largeFileMaxLines = trunc;
          }
        }
      }
    }
    if ("duplicateWindowSteps" in patch.rules) {
      if (patch.rules.duplicateWindowSteps === null) {
        r.duplicateWindowSteps = null;
      } else {
        const n = Number(patch.rules.duplicateWindowSteps);
        if (Number.isFinite(n)) {
          const trunc = Math.trunc(n);
          if (trunc === 0) {
            if (patch.rules.duplicateReadBlock === undefined) r.duplicateReadBlock = false;
          } else if (trunc >= 1 && trunc <= 1000) {
            r.duplicateWindowSteps = trunc;
          }
        }
      }
    }
    if (Object.keys(r).length) out.rules = r;
  }

  if (patch.opencodeRetrieval && typeof patch.opencodeRetrieval === "object") {
    const oc = {};
    for (const bKey of ["memories", "searches"]) {
      if (bKey in patch.opencodeRetrieval) {
        oc[bKey] = patch.opencodeRetrieval[bKey] === null ? null : Boolean(patch.opencodeRetrieval[bKey]);
      }
    }
    for (const nKey of ["briefChars", "memoryChars", "hintChars", "timeoutMs"]) {
      if (!(nKey in patch.opencodeRetrieval)) continue;
      if (patch.opencodeRetrieval[nKey] === null) {
        oc[nKey] = null;
      } else {
        const n = Number(patch.opencodeRetrieval[nKey]);
        const max = nKey === "timeoutMs" ? 5000 : 2000;
        if (Number.isFinite(n) && n >= 50 && n <= max) {
          oc[nKey] = Math.trunc(n);
        }
      }
    }
    if (Object.keys(oc).length) out.opencodeRetrieval = oc;
  }

  return out;
}

function mergeOverrides(base = {}, patch = {}, replace = false) {
  const next = replace ? {} : JSON.parse(JSON.stringify(base || {}));

  if ("handoffNudgeSteps" in patch) {
    if (patch.handoffNudgeSteps === null) delete next.handoffNudgeSteps;
    else next.handoffNudgeSteps = patch.handoffNudgeSteps;
  }

  for (const group of ["hooks", "rules", "opencodeRetrieval"]) {
    if (!patch[group]) continue;
    const sub = { ...(next[group] || {}) };
    for (const [k, v] of Object.entries(patch[group])) {
      if (v === null) delete sub[k];
      else sub[k] = v;
    }
    if (Object.keys(sub).length) next[group] = sub;
    else delete next[group];
  }

  return next;
}

export function listSessionOverrides({ now = Date.now() } = {}) {
  const raw = readJsonFileSafe(getSessionOverridesPath(), {});
  return pruneOverrideStore(raw.sessions || {}, now);
}

export function getSessionOverride(platformOrOpts, sessionId, { now = Date.now() } = {}) {
  const target =
    typeof platformOrOpts === "object" && platformOrOpts !== null
      ? resolveSessionTarget(platformOrOpts)
      : resolveSessionTarget({ platform: platformOrOpts, sessionId });
  if (!target.key || !target.sessionId) return null;
  const sessions = listSessionOverrides({ now });
  if (sessions[target.key]) return sessions[target.key];
  const sanitizedSid = sanitizeSessionId(target.sessionId);
  if (sanitizedSid && sanitizedSid !== target.sessionId) {
    const altKey = `${target.platform}:${sanitizedSid}`;
    if (sessions[altKey]) return sessions[altKey];
  }
  const bySanitized = Object.values(sessions).find(
    (entry) => entry && entry.platform === target.platform && sanitizeSessionId(entry.sessionId) === sanitizedSid
  );
  return bySanitized || null;
}

export function mergeEffectiveConfig(globalCfg, overrides) {
  if (!overrides || typeof overrides !== "object") return globalCfg;
  return normalizeConfig({
    ...globalCfg,
    ...(overrides.handoffNudgeSteps !== undefined ? { handoffNudgeSteps: overrides.handoffNudgeSteps } : {}),
    hooks: { ...globalCfg.hooks, ...(overrides.hooks || {}) },
    rules: { ...globalCfg.rules, ...(overrides.rules || {}) },
    opencodeRetrieval: { ...globalCfg.opencodeRetrieval, ...(overrides.opencodeRetrieval || {}) },
    platforms: globalCfg.platforms || {},
  });
}

export function loadPlatformConfig(platform) {
  const plat = String(platform || "").trim().toLowerCase();
  const globalCfg = loadConfig();
  if (!HARNESS_PLATFORMS.includes(plat)) return globalCfg;
  const platOverrides = globalCfg.platforms?.[plat];
  if (!platOverrides) return globalCfg;
  return mergeEffectiveConfig(globalCfg, platOverrides);
}

export function saveHarnessConfig(platform, patch = {}, { replace = false } = {}) {
  const plat = String(platform || "").trim().toLowerCase();
  if (!HARNESS_PLATFORMS.includes(plat)) {
    throw new Error(`Unknown harness platform: ${platform}`);
  }
  const current = loadConfig();
  const cleanPatch = sanitizeOverridePatch(patch);
  const nextPlat = mergeOverrides(current.platforms?.[plat], cleanPatch, replace);
  const nextPlatforms = { ...(current.platforms || {}) };
  if (Object.keys(nextPlat).length === 0) {
    delete nextPlatforms[plat];
  } else {
    nextPlatforms[plat] = nextPlat;
  }
  saveConfig({ platforms: nextPlatforms });
  return loadPlatformConfig(plat);
}

export function resetHarnessConfig(platform) {
  return saveHarnessConfig(platform, {}, { replace: true });
}

export function loadEffectiveConfig({ platform = "", sessionId = "", sessionKey = "", now = Date.now() } = {}) {
  const target = resolveSessionTarget({ platform, sessionId, sessionKey });
  const baseCfg = HARNESS_PLATFORMS.includes(target.platform) ? loadPlatformConfig(target.platform) : loadConfig();
  if (!target.sessionId) return baseCfg;
  const record = getSessionOverride(target.platform, target.sessionId, { now });
  if (!record?.overrides) return baseCfg;
  return mergeEffectiveConfig(baseCfg, record.overrides);
}

export function saveSessionOverride(targetOpts = {}, patch = {}, { replace = false, now = Date.now() } = {}) {
  const target = resolveSessionTarget(targetOpts);
  if (!target.key || !target.sessionId) {
    throw new Error("sessionId or sessionKey is required");
  }
  const cleanPatch = sanitizeOverridePatch(patch);
  const storePath = getSessionOverridesPath();
  const raw = readJsonFileSafe(storePath, {});
  const sessions = pruneOverrideStore(raw.sessions || {}, now);
  const existing = sessions[target.key];
  const nextOverrides = mergeOverrides(existing?.overrides, cleanPatch, replace);

  if (Object.keys(nextOverrides).length === 0) {
    delete sessions[target.key];
  } else {
    sessions[target.key] = {
      key: target.key,
      platform: target.platform,
      sessionId: target.sessionId,
      updatedAt: now,
      overrides: nextOverrides,
    };
  }

  const capped = Object.fromEntries(
    Object.entries(sessions)
      .sort((a, b) => Number(b[1]?.updatedAt || 0) - Number(a[1]?.updatedAt || 0))
      .slice(0, 200)
  );
  atomicWriteText(storePath, JSON.stringify({ sessions: capped }, null, 2) + "\n");
  const baseCfg = HARNESS_PLATFORMS.includes(target.platform) ? loadPlatformConfig(target.platform) : loadConfig();
  const stored = capped[target.key] || null;
  return {
    key: target.key,
    platform: target.platform,
    sessionId: target.sessionId,
    overrides: stored?.overrides || null,
    effectiveConfig: mergeEffectiveConfig(baseCfg, stored?.overrides),
  };
}

export function clearSessionOverride(targetOpts = {}, { now = Date.now() } = {}) {
  const target = resolveSessionTarget(targetOpts);
  if (!target.key || !target.sessionId) return { cleared: false, key: target.key || "" };
  const storePath = getSessionOverridesPath();
  const raw = readJsonFileSafe(storePath, {});
  const sessions = pruneOverrideStore(raw.sessions || {}, now);
  let cleared = false;
  if (target.key in sessions) {
    delete sessions[target.key];
    cleared = true;
  }
  const sanitizedSid = sanitizeSessionId(target.sessionId);
  const altKey = `${target.platform}:${sanitizedSid}`;
  if (sanitizedSid && altKey in sessions) {
    delete sessions[altKey];
    cleared = true;
  }
  for (const [k, entry] of Object.entries(sessions)) {
    if (entry && entry.platform === target.platform && sanitizeSessionId(entry.sessionId) === sanitizedSid) {
      delete sessions[k];
      cleared = true;
    }
  }
  if (cleared || Object.keys(raw.sessions || {}).length !== Object.keys(sessions).length) {
    atomicWriteText(storePath, JSON.stringify({ sessions }, null, 2) + "\n");
  }
  return { cleared, key: target.key };
}

export function touchActiveSession(platform, sessionId, { repoId = "", now = Date.now() } = {}) {
  const sid = String(sessionId || "").trim();
  const plat = String(platform || "unknown").trim().toLowerCase() || "unknown";
  if (!sid || sid === "mcp") return;
  const key = `${plat}:${sid}`;
  const filePath = getActiveSessionsPath();
  const raw = readJsonFileSafe(filePath, {});
  const sessions = raw.sessions && typeof raw.sessions === "object" ? { ...raw.sessions } : {};
  const existing = sessions[key];
  if (existing && now - Number(existing.lastSeenAt || 0) < ACTIVE_SESSION_TOUCH_MS && (!repoId || existing.repoId === repoId)) {
    return;
  }
  sessions[key] = {
    key,
    platform: plat,
    sessionId: sid,
    repoId: repoId || existing?.repoId || "",
    lastSeenAt: now,
  };
  const valid = Object.entries(sessions)
    .filter(([, entry]) => entry && now - Number(entry.lastSeenAt || 0) <= SESSION_OVERRIDE_TTL_MS)
    .sort((a, b) => Number(b[1]?.lastSeenAt || 0) - Number(a[1]?.lastSeenAt || 0))
    .slice(0, 100);
  try {
    atomicWriteText(filePath, JSON.stringify({ sessions: Object.fromEntries(valid) }, null, 2) + "\n");
  } catch {
    // fail open
  }
}

export function listActiveSessions({ now = Date.now() } = {}) {
  const raw = readJsonFileSafe(getActiveSessionsPath(), {});
  const sessions = raw.sessions && typeof raw.sessions === "object" ? raw.sessions : {};
  return Object.values(sessions)
    .filter((entry) => entry && entry.sessionId && now - Number(entry.lastSeenAt || 0) <= SESSION_OVERRIDE_TTL_MS)
    .sort((a, b) => Number(b.lastSeenAt || 0) - Number(a.lastSeenAt || 0));
}

export function resolveLatestSessionId(platform, { now = Date.now(), maxAgeMs = 24 * 60 * 60 * 1000 } = {}) {
  const plat = String(platform || "").trim().toLowerCase();
  const list = listActiveSessions({ now });
  for (const entry of list) {
    if (plat && entry.platform !== plat) continue;
    if (now - Number(entry.lastSeenAt || 0) <= maxAgeMs) return entry.sessionId;
  }
  return "";
}

export const CONFIGURE_TOOL_PROPERTIES = {
  qdrant_url: { type: "string", description: "Optional new Qdrant URL (e.g. http://127.0.0.1:6333)." },
  qdrant_api_key: { type: "string", description: "Optional Qdrant API key." },
  embed_provider: { type: "string", description: "Optional: auto|ollama|openai|builtin." },
  ollama_url: { type: "string" },
  ollama_model: { type: "string" },
  scope: {
    type: "string",
    enum: ["global", "session"],
    description: "Apply rule/hook changes to 'global' (whole plugin, default) or 'session' (current or specified session).",
  },
  session_id: {
    type: "string",
    description: "Optional session / conversation ID when scope is 'session' (auto-detected if omitted).",
  },
  reset_session: {
    type: "boolean",
    description: "If true, clear per-session overrides for the target session and revert to global defaults.",
  },
  rules_enabled: {
    type: "boolean",
    description: "Master switch: false pauses all plugin rules and hooks; true re-enables them.",
  },
  rtk_enabled: {
    type: "boolean",
    description: "Enable or disable RTK command rewriting and embedded output compression.",
  },
  large_file_block: {
    type: "boolean",
    description: "Enable or disable blocking large unbounded file reads.",
  },
  large_file_max_lines: {
    type: "integer",
    description: "Line threshold for large-file read blocking (default 400, e.g. 4000; 0 disables large-file blocking).",
  },
  duplicate_read_block: {
    type: "boolean",
    description: "Enable or disable blocking duplicate unchanged file reads.",
  },
  duplicate_window_steps: {
    type: "integer",
    description: "Step/call window for duplicate read blocking (default 48; 0 disables duplicate blocking).",
  },
  handoff_nudge_steps: {
    type: "integer",
    description: "Step threshold for long-session handoff nudges (default 120).",
  },
  hooks: {
    type: "object",
    description:
      "Optional partial map of hook toggles: sessionBrief, codeHints, readGuard, bashReadGuard, rtkRewrite, postEditIndex, handoffNudge (null unsets in session scope).",
  },
  rules: {
    type: "object",
    description:
      "Optional partial map of rule settings: enabled, largeFileBlock, largeFileMaxLines, duplicateReadBlock, duplicateWindowSteps (null unsets in session scope).",
  },
  test_only: { type: "boolean", description: "If true, test Qdrant connection without saving." },
};

export function applyConfigureArgs(
  args = {},
  { platform = "", detectedSessionId = "", sessionIdSource = "" } = {}
) {
  const scope =
    String(args.scope || "").toLowerCase() === "session" || args.reset_session === true ? "session" : "global";

  const globalPatch = {};
  if (args.qdrant_url !== undefined) globalPatch.qdrantUrl = args.qdrant_url;
  if (args.qdrant_api_key !== undefined) globalPatch.qdrantApiKey = args.qdrant_api_key;
  if (args.embed_provider !== undefined) globalPatch.embedProvider = args.embed_provider;
  if (args.ollama_url !== undefined) globalPatch.ollamaUrl = args.ollama_url;
  if (args.ollama_model !== undefined) globalPatch.ollamaModel = args.ollama_model;

  const rulePatch = {};
  if (args.handoff_nudge_steps !== undefined) {
    rulePatch.handoffNudgeSteps = args.handoff_nudge_steps;
  }

  const hooksPatch = args.hooks && typeof args.hooks === "object" ? { ...args.hooks } : {};
  if (args.rtk_enabled !== undefined) {
    hooksPatch.rtkRewrite = args.rtk_enabled;
  }
  if (Object.keys(hooksPatch).length) rulePatch.hooks = hooksPatch;

  const rulesObj = args.rules && typeof args.rules === "object" ? { ...args.rules } : {};
  if (args.rules_enabled !== undefined) rulesObj.enabled = args.rules_enabled;
  if (args.large_file_block !== undefined) rulesObj.largeFileBlock = args.large_file_block;
  if (args.large_file_max_lines !== undefined) {
    if (args.large_file_max_lines === null) {
      rulesObj.largeFileMaxLines = null;
    } else {
      const n = Math.trunc(Number(args.large_file_max_lines));
      if (Number.isFinite(n) && n === 0) {
        if (args.large_file_block === undefined) rulesObj.largeFileBlock = false;
      } else if (Number.isFinite(n) && n > 0) {
        rulesObj.largeFileMaxLines = n;
        if (args.large_file_block === undefined) rulesObj.largeFileBlock = true;
      }
    }
  }
  if (args.duplicate_read_block !== undefined) rulesObj.duplicateReadBlock = args.duplicate_read_block;
  if (args.duplicate_window_steps !== undefined) {
    if (args.duplicate_window_steps === null) {
      rulesObj.duplicateWindowSteps = null;
    } else {
      const n = Math.trunc(Number(args.duplicate_window_steps));
      if (Number.isFinite(n) && n === 0) {
        if (args.duplicate_read_block === undefined) rulesObj.duplicateReadBlock = false;
      } else if (Number.isFinite(n) && n > 0) {
        rulesObj.duplicateWindowSteps = n;
        if (args.duplicate_read_block === undefined) rulesObj.duplicateReadBlock = true;
      }
    }
  }
  if (Object.keys(rulesObj).length) rulePatch.rules = rulesObj;

  const plat = String(platform || "").trim().toLowerCase();

  if (scope === "session") {
    let targetSessionId = "";
    let resolvedSource = "";
    if (typeof args.session_id === "string" && args.session_id.trim()) {
      const parsedArg = parseSessionKey(args.session_id.trim(), plat);
      if (plat && parsedArg.platform !== plat) {
        return {
          error: `Cross-harness session override is not allowed (${parsedArg.platform} vs ${plat}).`,
        };
      }
      targetSessionId = parsedArg.sessionId;
      resolvedSource = "arg";
    } else if (detectedSessionId && detectedSessionId !== "mcp") {
      targetSessionId = detectedSessionId;
      resolvedSource = sessionIdSource || "env";
    } else {
      const latest = resolveLatestSessionId(plat);
      if (latest) {
        targetSessionId = latest;
        resolvedSource = "latest_active";
      }
    }

    if (!targetSessionId) {
      return {
        error:
          "Could not determine active session_id. Pass session_id explicitly (e.g. your Conversation ID) or use the Session Rules tab inside a session.",
      };
    }

    if (Object.keys(globalPatch).length) saveConfig(globalPatch);
    const harnessBase = HARNESS_PLATFORMS.includes(plat) ? loadPlatformConfig(plat) : loadConfig();
    if (args.reset_session) {
      const res = clearSessionOverride({ platform: plat, sessionId: targetSessionId });
      return {
        scope: "session",
        platform: plat,
        sessionKey: res.key,
        sessionId: targetSessionId,
        sessionIdSource: resolvedSource,
        reset: true,
        globalConfig: harnessBase,
        sessionOverrides: null,
        effectiveConfig: harnessBase,
      };
    }

    if (Object.keys(rulePatch).length) {
      const res = saveSessionOverride({ platform: plat, sessionId: targetSessionId }, rulePatch);
      return {
        scope: "session",
        platform: plat,
        sessionKey: res.key,
        sessionId: targetSessionId,
        sessionIdSource: resolvedSource,
        globalConfig: harnessBase,
        sessionOverrides: res.overrides,
        effectiveConfig: res.effectiveConfig,
      };
    }

    const existing = getSessionOverride(plat, targetSessionId);
    return {
      scope: "session",
      platform: plat,
      sessionKey: parseSessionKey(targetSessionId, plat).key,
      sessionId: targetSessionId,
      sessionIdSource: resolvedSource,
      globalConfig: harnessBase,
      sessionOverrides: existing?.overrides || null,
      effectiveConfig: loadEffectiveConfig({ platform: plat, sessionId: targetSessionId }),
    };
  }

  if (HARNESS_PLATFORMS.includes(plat)) {
    if (Object.keys(globalPatch).length) saveConfig(globalPatch);
    const harnessConfig = Object.keys(rulePatch).length
      ? saveHarnessConfig(plat, rulePatch)
      : loadPlatformConfig(plat);
    return {
      scope: "global",
      platform: plat,
      globalConfig: harnessConfig,
      sessionOverrides: null,
      effectiveConfig: harnessConfig,
    };
  }

  const mergedGlobal = { ...globalPatch, ...rulePatch };
  const globalConfig = Object.keys(mergedGlobal).length ? saveConfig(mergedGlobal) : loadConfig();
  return {
    scope: "global",
    globalConfig,
    sessionOverrides: null,
    effectiveConfig: globalConfig,
  };
}
