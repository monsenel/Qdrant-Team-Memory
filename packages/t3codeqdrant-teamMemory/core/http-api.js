import { runtimeStatus } from "./runtime.js";
import { graphQuery } from "./graph.js";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

import {
  HARNESS_PLATFORMS,
  addPolicyRule,
  clearSessionOverride,
  ensureDefaultConfigExists,
  getCacheDir,
  getConfigPath,
  getSessionOverride,
  isPathAllowed,
  listActiveSessions,
  listSessionOverrides,
  loadConfig,
  loadEffectiveConfig,
  loadPlatformConfig,
  parseSessionKey,
  readPolicyState,
  removePolicyRule,
  saveConfig,
  saveHarnessConfig,
  saveSessionOverride,
  writePolicyRaw,
} from "./config.js";
import { renderConfigUiHtml } from "./config-ui-html.js";
import { unloadOllama } from "./embedder.js";
import {
  deleteMemory,
  getHealth,
  indexRepo,
  listMemories,
  listRepos,
  pruneHandoffs,
  purgeRepo,
  saveMemory,
  searchMemory,
  testQdrantConnection,
} from "./store.js";
import { clearTelemetry, readTelemetry } from "./telemetry.js";

const MAX_BODY_BYTES = 1024 * 1024;
const MASKED_SECRET = "***";
const MUTATING_METHODS = new Set(["POST", "PUT", "DELETE", "PATCH"]);

function maskConfigForClient(cfg) {
  const out = {
    ...cfg,
    qdrantApiKey: cfg.qdrantApiKey ? MASKED_SECRET : "",
    openaiApiKey: cfg.openaiApiKey ? MASKED_SECRET : "",
    hasQdrantApiKey: Boolean(cfg.qdrantApiKey),
    hasOpenaiApiKey: Boolean(cfg.openaiApiKey),
  };
  delete out.platforms;
  return out;
}

function isLocalHostHeader(host) {
  if (!host) return true;
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(host).trim());
}

function isAllowedOrigin(origin, hostHeader) {
  if (!origin) return true;
  try {
    const o = new URL(origin);
    if (o.hostname === "localhost" || o.hostname === "127.0.0.1" || o.hostname === "::1" || o.hostname === "[::1]") {
      return true;
    }
    if (hostHeader) {
      const reqHost = String(hostHeader).trim().replace(/:\d+$/, "").toLowerCase();
      if (reqHost && o.hostname.toLowerCase() === reqHost) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function parsePositiveIntParam(raw, fallback, max) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.trunc(n), max);
}

function countOverrideFields(overrides = {}) {
  if (!overrides || typeof overrides !== "object") return 0;
  let count = 0;
  if (overrides.handoffNudgeSteps !== undefined) count += 1;
  for (const group of ["hooks", "rules", "opencodeRetrieval"]) {
    if (overrides[group] && typeof overrides[group] === "object") {
      count += Object.keys(overrides[group]).length;
    }
  }
  return count;
}

function buildKnownSessions(telemetrySessions = [], activeSessions = [], overridesMap = {}) {
  const byKey = new Map();
  const upsert = (entry) => {
    if (!entry?.key || !entry?.sessionId) return;
    const prev = byKey.get(entry.key) || {
      key: entry.key,
      platform: entry.platform || "unknown",
      sessionId: entry.sessionId,
      repoId: "",
      lastSeenAt: 0,
      active: false,
      isActiveSession: false,
      hasOverrides: false,
      overrideCount: 0,
      netTokensSavedEst: 0,
      tokensSavedEst: 0,
    };
    byKey.set(entry.key, {
      ...prev,
      ...entry,
      repoId: entry.repoId || prev.repoId || "",
      lastSeenAt: Math.max(Number(prev.lastSeenAt || 0), Number(entry.lastSeenAt || 0)),
      active: Boolean(prev.active || entry.active),
      isActiveSession: Boolean(prev.isActiveSession || entry.isActiveSession),
      hasOverrides: Boolean(prev.hasOverrides || entry.hasOverrides),
      overrideCount: Math.max(Number(prev.overrideCount || 0), Number(entry.overrideCount || 0)),
      netTokensSavedEst: entry.netTokensSavedEst ?? prev.netTokensSavedEst,
      tokensSavedEst: entry.tokensSavedEst ?? prev.tokensSavedEst,
    });
  };

  for (const s of telemetrySessions) {
    const ts = s.lastEventAt ? Date.parse(s.lastEventAt) || 0 : 0;
    upsert({
      key: s.key,
      platform: s.platform,
      sessionId: s.sessionId,
      repoId: s.repoId || "",
      lastSeenAt: ts,
      active: Boolean(s.active),
      netTokensSavedEst: Number(s.netTokensSavedEst || 0),
      tokensSavedEst: Number(s.tokensSavedEst || 0),
    });
  }

  const now = Date.now();
  for (const a of activeSessions) {
    upsert({
      key: a.key,
      platform: a.platform,
      sessionId: a.sessionId,
      repoId: a.repoId || "",
      lastSeenAt: Number(a.lastSeenAt || 0),
      active: now - Number(a.lastSeenAt || 0) < 30 * 60 * 1000,
      isActiveSession: true,
    });
  }

  for (const ov of Object.values(overridesMap || {})) {
    const count = countOverrideFields(ov.overrides);
    upsert({
      key: ov.key,
      platform: ov.platform,
      sessionId: ov.sessionId,
      lastSeenAt: Number(ov.updatedAt || 0),
      hasOverrides: count > 0,
      overrideCount: count,
    });
  }

  return [...byKey.values()]
    .filter((entry) => entry.hasOverrides || entry.isActiveSession || (entry.platform !== "unknown" && entry.sessionId !== "mcp"))
    .sort((a, b) => Number(b.lastSeenAt || 0) - Number(a.lastSeenAt || 0));
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request body too large"), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export function createApiHandler(options = {}) {
  const {
    apiPrefix = "/api",
    uiTitle = "agyqdrant-teamMemory",
    serveHtmlAtRoot = false,
    serveHtmlAtUi = false,
    requireLocalHost = serveHtmlAtRoot,
    lockedPlatform = "",
    defaultPlatform = "",
    extraOverview = null,
    extraRoutes = null,
  } = options;
  const locked = String(lockedPlatform || "").trim().toLowerCase();
  const isForbiddenPlatform = (plat) => Boolean(locked && plat && plat !== locked);
  const filterOverridesMap = (map = {}) => {
    if (!locked) return map;
    return Object.fromEntries(Object.entries(map).filter(([, v]) => v?.platform === locked));
  };

  return async function apiHandler(req, res) {
    const parsed = new URL(req.url ?? "/", "http://localhost");
    const method = String(req.method ?? "GET").toUpperCase();
    const hostHeader = req.headers?.host || "";

    if (requireLocalHost && hostHeader && !isLocalHostHeader(hostHeader)) {
      return sendJson(res, 403, { error: "Forbidden host header" });
    }
    if (MUTATING_METHODS.has(method) && req.headers?.origin && !isAllowedOrigin(req.headers.origin, hostHeader)) {
      return sendJson(res, 403, { error: "Forbidden cross-origin request" });
    }

    if (serveHtmlAtRoot && (parsed.pathname === "/" || parsed.pathname === "/index.html") && method === "GET") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(renderConfigUiHtml(uiTitle, { apiBase: apiPrefix }));
      return;
    }

    const markerAt = parsed.pathname.indexOf(apiPrefix);
    const routePath =
      (markerAt >= 0 ? parsed.pathname.slice(markerAt + apiPrefix.length) : parsed.pathname).replace(
        /\/+$/,
        ""
      ) || "/";

    if (serveHtmlAtUi && (routePath === "/ui" || routePath === "/") && method === "GET") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(renderConfigUiHtml(uiTitle, { apiBase: apiPrefix }));
      return;
    }

    try {
      if (typeof extraRoutes === "function") {
        const handled = await extraRoutes(routePath, method, req, res, parsed, sendJson, readJsonBody);
        if (handled) return;
      }

      const cfg = loadConfig();

      if (routePath === "/overview" && method === "GET") {
        const [health, repos] = await Promise.all([
          getHealth(cfg),
          listRepos(cfg).catch(() => []),
        ]);
        const policy = readPolicyState();
        const telemetry = readTelemetry({ platform: locked || "", limit: 50 });
        if (locked) {
          delete telemetry.summary.memoryPlatformGroups;
          delete telemetry.summary.sharingPlatforms;
        }
        const telemetrySessions = locked
          ? (telemetry.sessions || []).filter((s) => s.platform === locked)
          : (telemetry.sessions || []);
        const allOverrides = listSessionOverrides();
        const sessionOverrides = filterOverridesMap(allOverrides);
        const activeSessions = listActiveSessions().filter((s) => !locked || s.platform === locked);
        const knownSessions = buildKnownSessions(telemetrySessions, activeSessions, sessionOverrides);
        const viewCfg = locked ? loadPlatformConfig(locked) : cfg;
        const platformConfigs = locked
          ? undefined
          : Object.fromEntries(HARNESS_PLATFORMS.map((p) => [p, maskConfigForClient(loadPlatformConfig(p))]));
        const extra = typeof extraOverview === "function" ? await extraOverview(viewCfg) : {};
        return sendJson(res, 200, {
          configPath: getConfigPath(),
          lockedPlatform: locked,
          defaultPlatform: locked || String(defaultPlatform || "antigravity").toLowerCase(),
          config: maskConfigForClient(viewCfg),
          ...(platformConfigs ? { platformConfigs } : {}),
          health,
          runtimes: Object.fromEntries((locked ? [locked] : HARNESS_PLATFORMS).map(p => [p,runtimeStatus(p)])),
          repos,
          policy,
          sessionOverrides,
          knownSessions,
          telemetrySummary: telemetry.summary,
          telemetrySessions,
          ...extra,
        });
      }

      if (routePath === "/session-overrides" && method === "GET") {
        const sessionOverrides = filterOverridesMap(listSessionOverrides());
        const telemetry = readTelemetry({ platform: locked || "", limit: 1 });
        const telemetrySessions = locked
          ? (telemetry.sessions || []).filter((s) => s.platform === locked)
          : (telemetry.sessions || []);
        const activeSessions = listActiveSessions().filter((s) => !locked || s.platform === locked);
        const knownSessions = buildKnownSessions(telemetrySessions, activeSessions, sessionOverrides);
        return sendJson(res, 200, { sessionOverrides, knownSessions });
      }

      if (routePath === "/session-overrides/effective" && method === "GET") {
        const sessionKey = parsed.searchParams.get("session_key") || "";
        const platform = parsed.searchParams.get("platform") || locked;
        const sessionId = parsed.searchParams.get("session_id") || "";
        const target = sessionKey
          ? parseSessionKey(sessionKey, platform || locked)
          : parseSessionKey(sessionId, platform || locked);
        if (!target.sessionId) {
          return sendJson(res, 400, { error: "session_key or session_id is required" });
        }
        if (isForbiddenPlatform(target.platform)) {
          return sendJson(res, 403, { error: "Cross-harness session access is forbidden" });
        }
        const record = getSessionOverride(target.platform, target.sessionId);
        const basePlatCfg = HARNESS_PLATFORMS.includes(target.platform)
          ? loadPlatformConfig(target.platform)
          : cfg;
        const effective = loadEffectiveConfig({ platform: target.platform, sessionId: target.sessionId });
        return sendJson(res, 200, {
          key: target.key,
          platform: target.platform,
          sessionId: target.sessionId,
          globalConfig: maskConfigForClient(basePlatCfg),
          overrides: record?.overrides || null,
          effectiveConfig: maskConfigForClient(effective),
        });
      }

      if (routePath === "/session-overrides" && method === "PUT") {
        const body = await readJsonBody(req);
        const target = body?.sessionKey
          ? parseSessionKey(body.sessionKey, body.platform || locked)
          : parseSessionKey(body?.sessionId || "", body?.platform || locked);
        if (!target.sessionId) {
          return sendJson(res, 400, { error: "sessionKey or sessionId is required" });
        }
        if (isForbiddenPlatform(target.platform)) {
          return sendJson(res, 403, { error: "Cross-harness session access is forbidden" });
        }
        const saved = saveSessionOverride(
          { platform: target.platform, sessionId: target.sessionId },
          body?.overrides || {},
          { replace: Boolean(body?.replace) }
        );
        return sendJson(res, 200, {
          key: saved.key,
          platform: saved.platform,
          sessionId: saved.sessionId,
          overrides: saved.overrides,
          effectiveConfig: maskConfigForClient(saved.effectiveConfig),
          sessionOverrides: filterOverridesMap(listSessionOverrides()),
        });
      }

      if ((routePath === "/session-overrides/reset" && method === "POST") || (routePath === "/session-overrides" && method === "DELETE")) {
        const body = method === "POST" ? await readJsonBody(req) : {};
        const sessionKey = body?.sessionKey || parsed.searchParams.get("session_key") || "";
        const platform = body?.platform || parsed.searchParams.get("platform") || locked;
        const sessionId = body?.sessionId || parsed.searchParams.get("session_id") || "";
        const target = sessionKey
          ? parseSessionKey(sessionKey, platform || locked)
          : parseSessionKey(sessionId, platform || locked);
        if (!target.sessionId) {
          return sendJson(res, 400, { error: "sessionKey or sessionId is required" });
        }
        if (isForbiddenPlatform(target.platform)) {
          return sendJson(res, 403, { error: "Cross-harness session access is forbidden" });
        }
        const resReset = clearSessionOverride({ platform: target.platform, sessionId: target.sessionId });
        return sendJson(res, 200, {
          ...resReset,
          sessionOverrides: filterOverridesMap(listSessionOverrides()),
        });
      }

      if (routePath === "/telemetry" && method === "GET") {
        const sid = parsed.searchParams.get("session_id") || "";
        const reqPlat = String(parsed.searchParams.get("platform") || "").trim().toLowerCase();
        if (isForbiddenPlatform(reqPlat)) {
          return sendJson(res, 403, { error: "Cross-harness telemetry access is forbidden" });
        }
        if (locked && sid.includes(":")) {
          const parsedSid = parseSessionKey(sid, locked);
          if (isForbiddenPlatform(parsedSid.platform)) {
            return sendJson(res, 403, { error: "Cross-harness telemetry access is forbidden" });
          }
        }
        const lim = parsePositiveIntParam(parsed.searchParams.get("limit"), 300, 500);
        const tel = readTelemetry({ sessionId: sid, platform: locked || reqPlat, limit: lim, latest: parsed.searchParams.get("latest") === "1" });
        if (locked) {
          delete tel.summary.memoryPlatformGroups;
          delete tel.summary.sharingPlatforms;
          tel.sessions = (tel.sessions || []).filter((s) => s.platform === locked);
          tel.platforms = (tel.platforms || []).filter((p) => p.platform === locked);
        }
        return sendJson(res, 200, tel);
      }

      if (routePath === "/telemetry/clear" && method === "POST") {
        return sendJson(res, 200, clearTelemetry());
      }

      if (routePath === "/config" && method === "GET") {
        const reqPlat = String(parsed.searchParams.get("platform") || "").trim().toLowerCase();
        if (isForbiddenPlatform(reqPlat)) {
          return sendJson(res, 403, { error: "Cross-harness configuration access is forbidden" });
        }
        const targetPlat = locked || (HARNESS_PLATFORMS.includes(reqPlat) ? reqPlat : "");
        const targetCfg = targetPlat ? loadPlatformConfig(targetPlat) : cfg;
        return sendJson(res, 200, {
          configPath: getConfigPath(),
          ...(targetPlat ? { platform: targetPlat } : {}),
          config: maskConfigForClient(targetCfg),
        });
      }

      if (routePath === "/config" && method === "PUT") {
        const body = await readJsonBody(req);
        const patch = { ...(body && typeof body === "object" ? body : {}) };
        if (patch.qdrantApiKey === MASKED_SECRET) delete patch.qdrantApiKey;
        if (patch.openaiApiKey === MASKED_SECRET) delete patch.openaiApiKey;
        delete patch.hasQdrantApiKey;
        delete patch.hasOpenaiApiKey;

        const reqPlat = String(patch.platform || parsed.searchParams.get("platform") || "").trim().toLowerCase();
        if (isForbiddenPlatform(reqPlat)) {
          return sendJson(res, 403, { error: "Cross-harness configuration is forbidden" });
        }
        delete patch.platform;
        delete patch.platforms;

        const targetPlat = locked || (HARNESS_PLATFORMS.includes(reqPlat) ? reqPlat : "");
        if (targetPlat) {
          const ruleKeys = new Set(["hooks", "rules", "handoffNudgeSteps", "opencodeRetrieval"]);
          const rulePatch = {};
          const infraPatch = {};
          for (const [k, v] of Object.entries(patch)) {
            if (ruleKeys.has(k)) rulePatch[k] = v;
            else infraPatch[k] = v;
          }
          if (Object.keys(infraPatch).length) saveConfig(infraPatch);
          const savedPlat = Object.keys(rulePatch).length
            ? saveHarnessConfig(targetPlat, rulePatch)
            : loadPlatformConfig(targetPlat);
          return sendJson(res, 200, {
            configPath: getConfigPath(),
            platform: targetPlat,
            config: maskConfigForClient(savedPlat),
          });
        }

        const saved = saveConfig(patch);
        return sendJson(res, 200, { configPath: getConfigPath(), config: maskConfigForClient(saved) });
      }

      if (routePath === "/test-qdrant" && method === "POST") {
        const body = await readJsonBody(req);
        const keyToTest = body.qdrantApiKey === MASKED_SECRET ? cfg.qdrantApiKey : body.qdrantApiKey;
        const result = await testQdrantConnection(body.qdrantUrl, keyToTest);
        return sendJson(res, 200, result);
      }

      if (routePath === "/policy" && method === "GET") {
        return sendJson(res, 200, readPolicyState());
      }

      if (routePath === "/policy" && method === "PUT") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, writePolicyRaw(body.raw ?? ""));
      }

      if (routePath === "/policy/rule" && method === "POST") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, addPolicyRule(body.path, Boolean(body.exclude)));
      }

      if (routePath === "/policy/remove" && method === "POST") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, removePolicyRule(body.entry));
      }

      if (routePath === "/policy/check" && method === "POST") {
        const body = await readJsonBody(req);
        const check = isPathAllowed(body.path);
        return sendJson(res, 200, { path: body.path, ...check });
      }

      if (routePath === "/graph" && method === "POST" && serveHtmlAtRoot) {
        const body = await readJsonBody(req);
        try { return sendJson(res, 200, await graphQuery(body, true)); }
        catch (e) { return sendJson(res, 400, { error: e.message }); }
      }

      if (routePath === "/repos/index" && method === "POST") {
        const body = await readJsonBody(req);
        if (!body.repo_path) return sendJson(res, 400, { error: "repo_path is required" });
        const resIdx = await indexRepo(body.repo_path, cfg);
        if (resIdx?.unavailable) {
          const code = resIdx.status >= 400 && resIdx.status < 500 ? resIdx.status : 503;
          return sendJson(res, code, { error: resIdx.detail || resIdx.message, ...resIdx });
        }
        return sendJson(res, 200, resIdx);
      }

      if (routePath === "/repos/purge" && method === "POST") {
        const body = await readJsonBody(req);
        return sendJson(
          res,
          200,
          await purgeRepo(
            {
              repoId: body.repo_id,
              repoPath: body.repo_path,
              keepMemories: Boolean(body.keep_memories),
            },
            cfg
          )
        );
      }

      if (routePath === "/memories" && method === "GET") {
        const rid = parsed.searchParams.get("repo_id") || "";
        const limit = parsePositiveIntParam(parsed.searchParams.get("limit"), 200, 2000);
        const items = await listMemories(rid, limit, cfg);
        return sendJson(res, 200, { memories: items });
      }

      if (routePath === "/memories" && method === "POST") {
        const body = await readJsonBody(req);
        const resSave = await saveMemory(
          {
            repoPath: body.repo_path,
            content: body.content,
            kind: body.kind,
            branch: body.branch,
            supersedesId: body.supersedes_id,
          },
          cfg
        );
        if (resSave?.unavailable) {
          const code = resSave.status >= 400 && resSave.status < 500 ? resSave.status : 503;
          return sendJson(res, code, { error: resSave.detail || resSave.message, ...resSave });
        }
        return sendJson(res, 200, resSave);
      }

      if (routePath === "/memories/search" && method === "POST") {
        const body = await readJsonBody(req);
        const resSearch = await searchMemory(
          {
            repoPath: body.repo_path,
            query: body.query,
            kind: body.kind,
            topK: body.top_k,
          },
          cfg
        );
        if (resSearch?.unavailable) {
          const code = resSearch.status >= 400 && resSearch.status < 500 ? resSearch.status : 503;
          return sendJson(res, code, { error: resSearch.detail || resSearch.message, ...resSearch });
        }
        return sendJson(res, 200, resSearch);
      }

      if (routePath === "/memories/prune-handoffs" && method === "POST") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await pruneHandoffs(body.repo_id, body.keep ?? 3, cfg));
      }

      if (method === "DELETE" && routePath.startsWith("/memories/")) {
        let id = "";
        try {
          id = decodeURIComponent(routePath.slice("/memories/".length));
        } catch {
          return sendJson(res, 400, { error: "Malformed memory ID encoding" });
        }
        const resDel = await deleteMemory(id, cfg);
        if (resDel.status === "not_found") return sendJson(res, 404, { error: "Memory not found" });
        if (resDel.status === "ambiguous") return sendJson(res, 409, { error: "Ambiguous ID prefix" });
        return sendJson(res, 200, { deleted: resDel.matches[0] });
      }

      if (routePath === "/ollama/unload" && method === "POST") {
        return sendJson(res, 200, await unloadOllama(cfg));
      }

      return sendJson(res, 404, { error: `Unknown route: ${method} ${routePath}` });
    } catch (err) {
      const code = err?.statusCode || (err instanceof SyntaxError ? 400 : 500);
      return sendJson(res, code, { error: String(err?.message || err || "Internal error") });
    }
  };
}

function getUiPidPath() {
  return path.join(getCacheDir(), "config-ui.pid");
}

function readUiPidFile() {
  try {
    return JSON.parse(fs.readFileSync(getUiPidPath(), "utf8"));
  } catch {
    return null;
  }
}

function writeUiPidFile(info) {
  try {
    const p = getUiPidPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(info), "utf8");
  } catch {
    // ignore
  }
}

function removeUiPidFile(expectedPid = null) {
  try {
    const p = getUiPidPath();
    if (expectedPid !== null) {
      const cur = readUiPidFile();
      if (cur && cur.pid !== expectedPid) return;
    }
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // ignore
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isUiPortListening(port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

async function stopConfigUi(port) {
  const info = readUiPidFile();
  if (!info || !isPidAlive(info.pid)) {
    removeUiPidFile();
    return { stopped: false, reason: "not_running" };
  }
  try {
    process.kill(info.pid, "SIGTERM");
  } catch {
    removeUiPidFile(info.pid);
    return { stopped: false, reason: "not_running" };
  }
  const deadline = Date.now() + 1500;
  while (Date.now() < deadline && (isPidAlive(info.pid) || (await isUiPortListening(port, 150)))) {
    await new Promise((r) => setTimeout(r, 75));
  }
  removeUiPidFile(info.pid);
  return { stopped: true, pid: info.pid };
}

export async function ensureDetachedConfigUi(scriptPath) {
  if (process.env.AGY_TM_NO_UI_SERVER === "1") return false;
  const cfg = ensureDefaultConfigExists();
  const port = Number(process.env.PORT || cfg.configUiPort || 8769);
  const info = readUiPidFile();
  if (info && isPidAlive(info.pid)) return false;
  if (await isUiPortListening(port, 250)) return false;
  try {
    const child = spawn(process.execPath, [scriptPath, "--daemon"], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env },
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export async function runConfigUiCli({ uiTitle = "qdrant-teamMemory", scriptPath, defaultPlatform = "" }) {
  const cfg = ensureDefaultConfigExists();
  const port = Number(process.env.PORT || cfg.configUiPort || 8769);
  const arg = String(process.argv[2] || "").trim().toLowerCase();

  if (arg === "status") {
    const info = readUiPidFile();
    const pidAlive = Boolean(info && isPidAlive(info.pid));
    const listening = await isUiPortListening(port, 300);
    console.log(
      JSON.stringify({
        running: listening,
        pid: pidAlive ? info.pid : null,
        port,
        url: `http://127.0.0.1:${port}`,
      })
    );
    return;
  }

  if (arg === "stop") {
    const res = await stopConfigUi(port);
    console.log(
      res.stopped
        ? `Stopped ${uiTitle} Config UI (PID ${res.pid}).`
        : `${uiTitle} Config UI is not running (no managed PID).`
    );
    return;
  }

  if (arg === "restart") {
    await stopConfigUi(port);
    const child = spawn(process.execPath, [scriptPath, "--daemon"], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env },
    });
    child.unref();
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && !(await isUiPortListening(port, 150))) {
      await new Promise((r) => setTimeout(r, 75));
    }
    console.log(`${uiTitle} Config UI running at: http://127.0.0.1:${port}`);
    return;
  }

  const handler = createApiHandler({
    apiPrefix: "/api",
    uiTitle,
    serveHtmlAtRoot: true,
    defaultPlatform,
  });
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  const cleanup = () => {
    removeUiPidFile(process.pid);
    try {
      server.close();
    } catch {
      // ignore
    }
  };
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });
  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });
  server.on("error", (err) => {
    removeUiPidFile(process.pid);
    if (arg !== "--daemon") {
      console.error(`Failed to start ${uiTitle} Config UI on 127.0.0.1:${port}: ${err?.message || err}`);
      process.exit(1);
    }
    process.exit(0);
  });
  server.listen(port, "127.0.0.1", () => {
    writeUiPidFile({ pid: process.pid, port, script: scriptPath, startedAt: new Date().toISOString() });
    if (arg !== "--daemon") {
      console.log(`${uiTitle} Config UI running at: http://127.0.0.1:${port}`);
    }
  });
}
