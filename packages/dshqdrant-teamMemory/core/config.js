import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const IGNORE_MARKER = ".team-memory-ignore";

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
  hooks: {
    sessionBrief: true,
    codeHints: true,
    readGuard: true,
    bashReadGuard: true,
    rtkRewrite: true,
    postEditIndex: true,
    handoffNudge: true,
  },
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
  const hooks = {
    ...DEFAULT_CONFIG.hooks,
    ...(raw.hooks && typeof raw.hooks === "object" ? raw.hooks : {}),
  };
  for (const key of Object.keys(DEFAULT_CONFIG.hooks)) {
    hooks[key] = Boolean(hooks[key]);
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
      Number.isFinite(handoffNudgeSteps) && handoffNudgeSteps >= 40 && handoffNudgeSteps <= 1000
        ? Math.trunc(handoffNudgeSteps)
        : DEFAULT_CONFIG.handoffNudgeSteps,
    opencodeRetrieval,
    hooks,
  };
}

export function saveConfig(partial = {}) {
  const current = loadConfig();
  const merged = {
    ...current,
    ...partial,
    opencodeRetrieval: { ...current.opencodeRetrieval, ...partial.opencodeRetrieval },
    hooks: {
      ...current.hooks,
      ...(partial.hooks && typeof partial.hooks === "object" ? partial.hooks : {}),
    },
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
