import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildFileSkeleton, chunkFile, extractSymbolSlice } from "./chunker.js";
import {
  chooseCommandRewrite,
  compressCommandOutput,
  extractBashReadTarget,
  extractBashReadTargets,
  bashReadGuardPaths,
} from "./compressor.js";
import {
  SESSION_OVERRIDE_TTL_MS,
  addPolicyRule,
  areRulesEnabled,
  clearSessionOverride,
  getReadGuardPolicy,
  getSessionOverride,
  isPathAllowed,
  listActiveSessions,
  loadConfig,
  loadEffectiveConfig,
  loadPlatformConfig,
  normalizeConfig,
  readPolicyState,
  removePolicyRule,
  resetHarnessConfig,
  resolveLatestSessionId,
  saveConfig,
  saveHarnessConfig,
  saveSessionOverride,
  shouldRunHook,
  touchActiveSession,
} from "./config.js";
import { builtinEmbed } from "./embedder.js";
import { createApiHandler } from "./http-api.js";
import { deleteCollection, qdrantHealth, scrollPoints } from "./qdrant.js";
import {
  buildCompactBrief,
  buildDeduplicatedHints,
  deleteMemory,
  getRepoContext,
  indexRepo,
  listRepos,
  purgeRepo,
  saveMemory,
  searchCode,
  searchMemory,
} from "./store.js";
import { clearTelemetry, readTelemetry, recordEvent } from "./telemetry.js";
import { renderConfigUiHtml } from "./config-ui-html.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const AGY_DIR = path.join(REPO_ROOT, "packages/agyqdrant-teamMemory");
const CODEX_DIR = path.join(REPO_ROOT, "packages/codexqdrant-teamMemory");

function withTempEnv() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tm-pkg-test-"));
  const cfgDir = path.join(tmp, "config");
  const cacheDir = path.join(tmp, "cache");
  process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR = cfgDir;
  process.env.QDRANT_TEAM_MEMORY_CACHE_DIR = cacheDir;
  delete process.env.TEAM_MEMORY_ALLOW_FILE;
  return {
    tmp,
    cfgDir,
    cacheDir,
    cleanup() {
      fs.rmSync(tmp, { recursive: true, force: true });
      delete process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR;
      delete process.env.QDRANT_TEAM_MEMORY_CACHE_DIR;
    },
  };
}

test("config load/save and allowlist inheritance/exclusions", () => {
  const env = withTempEnv();
  try {
    const ws = path.join(env.tmp, "workspace");
    const app = path.join(ws, "my-app");
    const hermes = path.join(ws, "Hermes");
    const ai = path.join(ws, "AI");
    const tm = path.join(ai, "team-memory");
    const optOut = path.join(ws, "secret");
    for (const d of [app, hermes, tm, optOut]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(optOut, ".team-memory-ignore"), "");

    const saved = saveConfig({
      qdrantUrl: "http://10.0.0.5:6333/",
      embedProvider: "builtin",
      hooks: { readGuard: false },
    });
    assert.equal(saved.qdrantUrl, "http://10.0.0.5:6333");
    assert.equal(saved.embedProvider, "builtin");
    assert.equal(saved.hooks.readGuard, false);
    assert.equal(saved.hooks.sessionBrief, true);
    assert.equal(loadConfig().qdrantUrl, "http://10.0.0.5:6333");

    addPolicyRule(ws, false);
    addPolicyRule(hermes, true);
    addPolicyRule(ai, true);
    addPolicyRule(tm, false);

    assert.equal(readPolicyState().rules.length, 4);
    assert.equal(isPathAllowed(path.join(app, "src/index.ts")).allowed, true);
    assert.equal(isPathAllowed(hermes).allowed, false);
    assert.equal(isPathAllowed(path.join(ai, "models")).allowed, false);
    assert.equal(isPathAllowed(tm).allowed, true);
    assert.equal(isPathAllowed(path.join(optOut, "file.js")).allowed, false);

    removePolicyRule(`!${fs.realpathSync(hermes)}`);
    assert.equal(isPathAllowed(hermes).allowed, true);
  } finally {
    env.cleanup();
  }
});

test("chunker extracts TS, Python, and Go symbols cleanly", () => {
  const py = `class OrderService:\n    def submit_order(self, oid):\n        return oid\n`;
  const pyChunks = chunkFile("service.py", py);
  assert.ok(pyChunks.some((c) => c.symbolName === "OrderService.submit_order"));

  const ts = `export interface Item { id: string }\nexport function createItem(id: string) {\n  return { id };\n}\n`;
  const skel = buildFileSkeleton("item.ts", ts);
  assert.ok(skel.includes("createItem"));
  const slice = extractSymbolSlice("item.ts", ts, "createItem");
  assert.equal(slice.found, true);
  assert.ok(slice.content.includes("export function createItem"));

  const go = `package main\ntype Server struct {\n  Port int\n}\nfunc (s *Server) Start() error {\n  return nil\n}\n`;
  const goChunks = chunkFile("main.go", go);
  assert.ok(goChunks.some((c) => c.symbolName === "Server.Start"));
});

test("builtinEmbed produces deterministic unit vectors", () => {
  const a = builtinEmbed("submit_order OrderService", 1024);
  const b = builtinEmbed("submit_order OrderService", 1024);
  assert.equal(a.length, 1024);
  assert.deepEqual(a, b);
  const sq = a.reduce((acc, x) => acc + x * x, 0);
  assert.ok(Math.abs(sq - 1.0) < 1e-6);
});

test("live Qdrant end-to-end index, search, memory, and purge on temporary collections", async () => {
  const qCheck = await qdrantHealth(loadConfig());
  if (!qCheck.ok) {
    return;
  }
  const env = withTempEnv();
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const codeCol = `test_pkg_code_${suffix}`;
  const memCol = `test_pkg_mem_${suffix}`;
  const cfg = saveConfig({
    qdrantUrl: "http://127.0.0.1:6333",
    codeCollection: codeCol,
    memoryCollection: memCol,
    embedProvider: "builtin",
    embedDim: 128,
  });

  try {
    const repo = path.join(env.tmp, "demo_repo");
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(
      path.join(repo, "orders.ts"),
      "export function submitOrder(orderId: string) {\n  return `ok:${orderId}`;\n}\n"
    );
    addPolicyRule(env.tmp, false);

    const idx1 = await indexRepo(repo, cfg);
    assert.equal(idx1.files_indexed, 1);
    assert.ok(idx1.chunks_upserted >= 1);

    // Second run skips unchanged file
    const idx2 = await indexRepo(repo, cfg);
    assert.equal(idx2.files_indexed, 0);

    const hits = await searchCode(repo, "submitOrder", 3, cfg);
    assert.ok(hits.results.some((r) => r.symbol_name === "submitOrder"));

    const saved = await saveMemory(
      { repoPath: repo, content: "Always require idempotency keys on orders", kind: "decision" },
      cfg
    );
    assert.equal(saved.kind, "decision");

    const mHits = await searchMemory({ repoPath: repo, query: "idempotency key", topK: 3 }, cfg, { platform: "codex" });
    assert.ok(mHits.results.some((m) => m.id === saved.id));

    assert.equal(readTelemetry().summary.crossPlatformMemories, 0);
    const ctx = await getRepoContext(repo, cfg, {platform:"opencode"});
    assert.equal(readTelemetry().summary.crossPlatformMemories, 1);
    assert.ok(ctx.repo_map.includes("submitOrder"));
    assert.equal(ctx.memories.length, 1);

    const repos = await listRepos(cfg);
    assert.equal(repos.length, 1);
    assert.equal(repos[0].team_memories, 1);

    fs.writeFileSync(
      path.join(repo, "orders.ts"),
      "export function replaceOrder() { return 'updated'; }\n"
    );
    const failed = await indexRepo(repo, { ...cfg, embedDim: 64 });
    assert.equal(failed.unavailable, true);
    const beforeRetry = await scrollPoints(cfg, codeCol);
    assert.deepEqual(beforeRetry.points.map((point) => point.payload.symbol_name), ["submitOrder"]);

    const recovered = await indexRepo(repo, cfg);
    assert.equal(recovered.chunks_upserted, 1);
    const afterRetry = await scrollPoints(cfg, codeCol);
    assert.deepEqual(afterRetry.points.map((point) => point.payload.symbol_name), ["replaceOrder"]);

    const del = await deleteMemory(saved.id.slice(0, 8), cfg);
    assert.equal(del.status, "deleted");

    await purgeRepo({ repoId: idx1.repo_id }, cfg);
  } finally {
    await deleteCollection(cfg, codeCol).catch(() => {});
    await deleteCollection(cfg, memCol).catch(() => {});
    env.cleanup();
  }
});

test("agyqdrant-teamMemory stdio MCP server handles initialize, tools/list, get_symbol, configure", async () => {
  const env = withTempEnv();
  const repo = path.join(env.tmp, "mcp_repo");
  fs.mkdirSync(repo, { recursive: true });
  addPolicyRule(repo, false);
  fs.writeFileSync(path.join(repo, "app.py"), "def hello():\n    return 'world'\n");

  const proc = spawn(process.execPath, [path.join(AGY_DIR, "bin/mcp-server.mjs")], {
    env: { ...process.env, AGY_TM_NO_UI_SERVER: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const responses = [];
  let lineBuf = "";
  proc.stdout.on("data", (chunk) => {
    lineBuf += chunk.toString("utf8");
    const lines = lineBuf.split("\n");
    lineBuf = lines.pop() || "";
    for (const ln of lines) {
      if (ln.trim()) responses.push(JSON.parse(ln));
    }
  });

  async function waitForId(id) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const found = responses.find((r) => r.id === id);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`Timeout waiting for MCP response id=${id}`);
  }

  try {
    proc.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n"
    );
    const init = await waitForId(1);
    assert.equal(init.result.serverInfo.name, "qdrant");

    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n");
    const list = await waitForId(2);
    const names = list.result.tools.map((t) => t.name);
    assert.ok(names.includes("get_symbol"));
    assert.ok(names.includes("configure_team_memory"));

    proc.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_symbol", arguments: { repo_path: repo, file_path: "app.py" } },
      }) + "\n"
    );
    const sym = await waitForId(3);
    assert.equal(sym.result.isError, false);
    assert.ok(sym.result.structuredContent.content.includes("hello"));

    proc.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "configure_team_memory",
          arguments: { qdrant_url: "http://127.0.0.1:6339" },
        },
      }) + "\n"
    );
    const cfgRes = await waitForId(4);
    assert.equal(cfgRes.result.structuredContent.config.qdrantUrl, "http://127.0.0.1:6339");
  } finally {
    proc.stdin.end();
    proc.kill();
    env.cleanup();
  }
});

test("Antigravity read_guard, session_start, and run_command hooks behave cleanly", () => {
  const env = withTempEnv();
  try {
    const ws = path.join(env.tmp, "ws");
    fs.mkdirSync(ws, { recursive: true });
    addPolicyRule(ws, false);

    const bigFile = path.join(ws, "big.py");
    const bigLines = ["def big_fn():", "    pass"];
    for (let i = 0; i < 420; i++) bigLines.push(`x_${i} = ${i}`);
    fs.writeFileSync(bigFile, bigLines.join("\n"));

    const smallFile = path.join(ws, "small.py");
    fs.writeFileSync(smallFile, "def ok():\n    return 1\n");

    const runHook = (scriptRel, payload) => {
      const out = execFileSync(process.execPath, [path.join(AGY_DIR, scriptRel)], {
        input: JSON.stringify(payload),
        encoding: "utf8",
        env: { ...process.env },
      });
      return JSON.parse(out);
    };

    // 1. Large unbounded read blocked first time with skeleton, allowed on retry
    const rgScript = "scripts/pre_read_guard.mjs";
    const convId = `test_${Date.now()}`;
    const d1 = runHook(rgScript, {
      conversationId: convId,
      stepIdx: 1,
      workspacePaths: [ws],
      toolCall: { args: { Path: bigFile } },
    });
    assert.equal(d1.decision, "deny");
    assert.ok(d1.reason.includes("## Symbols"));

    const d2 = runHook(rgScript, {
      conversationId: convId,
      stepIdx: 2,
      workspacePaths: [ws],
      toolCall: { args: { Path: bigFile } },
    });
    assert.equal(d2.decision, "allow");

    // 2. Duplicate small read blocked within 12 steps
    const s1 = runHook(rgScript, {
      conversationId: convId,
      stepIdx: 3,
      workspacePaths: [ws],
      toolCall: { args: { Path: smallFile } },
    });
    assert.equal(s1.decision, "allow");
    const s2 = runHook(rgScript, {
      conversationId: convId,
      stepIdx: 5,
      workspacePaths: [ws],
      toolCall: { args: { Path: smallFile } },
    });
    assert.equal(s2.decision, "deny");

    // 3. SessionStart emits compact <= 400-char brief even if Qdrant is down
    saveConfig({ qdrantUrl: "http://127.0.0.1:19999", hooks: { postEditIndex: false } });
    const ss = runHook("scripts/session_start.mjs", { workspacePaths: [ws] });
    const ssMsg = ss.injectSteps?.[0]?.systemMessage?.systemMessage || "";
    assert.ok(ssMsg.includes("[team-memory]"));
    assert.ok(ssMsg.length <= 400, `Expected compact brief <= 400 chars, got ${ssMsg.length}`);

    // 4. run_command skips mutating git commit
    const rc = runHook("scripts/pre_run_command.mjs", {
      toolCall: { args: { CommandLine: "git commit -m test" } },
    });
    assert.equal(rc.decision, "allow");
    assert.equal(rc.overwrite, undefined);

    // 5. pre_run_command enforces bashReadGuard (even when rtkRewrite is false) & cross-hook dup
    saveConfig({ qdrantUrl: "http://127.0.0.1:19999", hooks: { readGuard: true, bashReadGuard: true, rtkRewrite: false } });
    const s3 = runHook(rgScript, {
      conversationId: convId,
      stepIdx: 6,
      workspacePaths: [ws],
      toolCall: { args: { Path: smallFile } },
    });
    assert.equal(s3.decision, "allow");
    const bashDup = runHook("scripts/pre_run_command.mjs", {
      conversationId: convId,
      stepIdx: 7,
      cwd: ws,
      workspacePaths: [ws],
      toolCall: { args: { CommandLine: "cat small.py" } },
    });
    assert.equal(bashDup.decision, "deny");
    assert.ok(bashDup.reason.includes("Duplicate unchanged bash read"));

    const big2 = path.join(ws, "big2.py");
    fs.writeFileSync(big2, bigLines.join("\n"));
    const bashLarge = runHook("scripts/pre_run_command.mjs", {
      conversationId: convId,
      stepIdx: 8,
      cwd: ws,
      workspacePaths: [ws],
      toolCall: { args: { CommandLine: "cat big2.py" } },
    });
    assert.equal(bashLarge.decision, "deny");
    assert.ok(bashLarge.reason.includes("## Symbols"));

    const bashBounded = runHook("scripts/pre_run_command.mjs", {
      conversationId: convId,
      stepIdx: 9,
      cwd: ws,
      workspacePaths: [ws],
      toolCall: { args: { CommandLine: "sed -n '1,40p' big2.py" } },
    });
    assert.equal(bashBounded.decision, "allow");
  } finally {
    env.cleanup();
  }
});

test("HTTP Config API serves overview, config CRUD, and allowlist rules", async () => {
  const env = withTempEnv();
  const handler = createApiHandler({
    apiPrefix: "/api",
    uiTitle: "TestUI",
    serveHtmlAtRoot: true,
  });
  const server = http.createServer((req, res) => void handler(req, res));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const html = await (await fetch(`${base}/`)).text();
    assert.ok(html.includes("TestUI"));

    const putCfg = await fetch(`${base}/api/config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ qdrantUrl: "http://192.168.1.50:6333", embedProvider: "builtin" }),
    });
    assert.equal(putCfg.status, 200);
    assert.equal((await putCfg.json()).config.qdrantUrl, "http://192.168.1.50:6333");

    const ws = path.join(env.tmp, "proj");
    fs.mkdirSync(ws, { recursive: true });
    const addR = await fetch(`${base}/api/policy/rule`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: ws, exclude: false }),
    });
    assert.equal(addR.status, 200);
    assert.equal((await addR.json()).rules.length, 1);

    const chk = await fetch(`${base}/api/policy/check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: path.join(ws, "sub/a.js") }),
    });
    assert.equal((await chk.json()).allowed, true);
  } finally {
    server.close();
    env.cleanup();
  }
});

test("codexqdrant-teamMemory stdio MCP server handles initialize, tools/list, get_symbol, configure", async () => {
  const env = withTempEnv();
  const repo = path.join(env.tmp, "codex_mcp_repo");
  fs.mkdirSync(repo, { recursive: true });
  addPolicyRule(repo, false);
  fs.writeFileSync(path.join(repo, "app.py"), "def greet():\n    return 'hi'\n");

  const proc = spawn(process.execPath, [path.join(CODEX_DIR, "bin/mcp-server.mjs")], {
    env: { ...process.env, CODEX_TM_NO_UI_SERVER: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const responses = [];
  let lineBuf = "";
  proc.stdout.on("data", (chunk) => {
    lineBuf += chunk.toString("utf8");
    const lines = lineBuf.split("\n");
    lineBuf = lines.pop() || "";
    for (const ln of lines) {
      if (ln.trim()) responses.push(JSON.parse(ln));
    }
  });

  async function waitForId(id) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const found = responses.find((r) => r.id === id);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`Timeout waiting for Codex MCP response id=${id}`);
  }

  try {
    proc.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n"
    );
    const init = await waitForId(1);
    assert.equal(init.result.serverInfo.name, "codexqdrant-teammemory");

    proc.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n"
    );
    const list = await waitForId(2);
    const names = list.result.tools.map((t) => t.name);
    assert.ok(names.includes("get_symbol"));
    assert.ok(names.includes("configure_team_memory"));

    proc.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_symbol", arguments: { repo_path: repo, file_path: "app.py" } },
      }) + "\n"
    );
    const sym = await waitForId(3);
    assert.equal(sym.result.isError, false);
    assert.ok(sym.result.structuredContent.content.includes("greet"));

    proc.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "configure_team_memory",
          arguments: { qdrant_url: "http://127.0.0.1:6344" },
        },
      }) + "\n"
    );
    const cfgRes = await waitForId(4);
    assert.equal(cfgRes.result.structuredContent.config.qdrantUrl, "http://127.0.0.1:6344");
  } finally {
    proc.stdin.end();
    proc.kill();
    env.cleanup();
  }
});

test("codexqdrant-teamMemory hooks emit valid Codex hookSpecificOutput JSON", () => {
  const env = withTempEnv();
  try {
    const ws = path.join(env.tmp, "codex_ws");
    fs.mkdirSync(ws, { recursive: true });
    addPolicyRule(ws, false);

    const bigFile = path.join(ws, "big.py");
    const bigLines = ["def big_fn():", "    pass"];
    for (let i = 0; i < 420; i++) bigLines.push(`x_${i} = ${i}`);
    fs.writeFileSync(bigFile, bigLines.join("\n"));

    const smallFile = path.join(ws, "small.py");
    fs.writeFileSync(smallFile, "def ok():\n    return 1\n");

    const runHook = (scriptRel, payload) => {
      const out = execFileSync(process.execPath, [path.join(CODEX_DIR, scriptRel)], {
        input: JSON.stringify(payload),
        encoding: "utf8",
        env: { ...process.env },
      });
      return JSON.parse(out);
    };

    saveConfig({ qdrantUrl: "http://127.0.0.1:19999", hooks: { postEditIndex: false } });

    const ss = runHook("scripts/session_start.mjs", { cwd: ws, session_id: "s1" });
    assert.equal(ss.continue, true);
    assert.equal(ss.hookSpecificOutput, undefined);

    const up = runHook("scripts/user_prompt_submit.mjs", {
      cwd: ws,
      session_id: "s1",
      prompt: "ok",
    });
    assert.equal(up.continue, true);

    const sessId = `codex_test_${Date.now()}`;
    const d1 = runHook("scripts/pre_tool_use.mjs", {
      session_id: sessId,
      cwd: ws,
      tool_name: "Read",
      tool_input: { file_path: bigFile },
    });
    assert.equal(d1.continue, true);
    assert.equal(d1.hookSpecificOutput.hookEventName, "PreToolUse");
    assert.equal(d1.hookSpecificOutput.permissionDecision, "deny");
    assert.ok(d1.hookSpecificOutput.permissionDecisionReason.includes("## Symbols"));

    const d2 = runHook("scripts/pre_tool_use.mjs", {
      session_id: sessId,
      cwd: ws,
      tool_name: "Read",
      tool_input: { file_path: bigFile },
    });
    assert.equal(d2.continue, true);
    assert.equal(d2.hookSpecificOutput, undefined);

    const sh = runHook("scripts/pre_tool_use.mjs", {
      session_id: sessId,
      cwd: ws,
      tool_name: "Bash",
      tool_input: { command: "git commit -m test" },
    });
    assert.equal(sh.continue, true);
    assert.equal(sh.hookSpecificOutput, undefined);

    const post = runHook("scripts/post_tool_use.mjs", {
      cwd: ws,
      tool_name: "Write",
      tool_input: { file_path: smallFile },
    });
    assert.equal(post.continue, true);
  } finally {
    env.cleanup();
  }
});

test("Codex logs emitted context bytes and limits briefs and repeated hints", async () => {
  const env = withTempEnv();
  const ws = path.join(env.tmp, "repo");
  fs.mkdirSync(ws);
  addPolicyRule(ws, false);
  let memories = [];
  fs.writeFileSync(path.join(ws, "orders.ts"), "orders");
  let startLine = 2;
  let unavailable = false;
  const server = http.createServer((req, res) => {
    req.resume();
    if (unavailable) res.statusCode = 503;
    let result = {};
    if (req.url.endsWith("/exists")) result = { exists: true };
    if (req.url.includes("/points/scroll")) result = { points: memories };
    if (req.url.includes("/points/query")) {
      result = {
        points: [
          { score: 0.99, payload: { file_path: "x".repeat(320), symbol_name: "skip" } },
          { score: 0.91, payload: { file_sha1: createHash("sha1").update("orders").digest("hex"), file_path: "orders.ts", symbol_name: "submit", start_line: startLine } },
          { score: 0.87, payload: { file_sha1: createHash("sha1").update("orders").digest("hex"), file_path: "orders.ts", symbol_name: "cancel" } },
          { score: 0.3, payload: { file_path: "other.ts", symbol_name: "unrelated" } },
        ],
      };
    }
    res.end(JSON.stringify({ result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const session = path.basename(env.tmp);
  const runHook = (name, extra = {}) => new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [path.join(CODEX_DIR, "scripts", `${name}.mjs`)], {
      env: { ...process.env, TMPDIR: env.tmp },
      stdio: ["pipe", "pipe", "inherit"],
    });
    let output = "";
    proc.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
    proc.on("error", reject);
    proc.on("close", (code) => {
      try {
        assert.equal(code, 0);
        resolve(JSON.parse(output).hookSpecificOutput?.additionalContext || "");
      } catch (err) {
        reject(err);
      }
    });
    proc.stdin.end(JSON.stringify({ cwd: ws, session_id: session, ...extra }));
  });

  try {
    const cfg = saveConfig({
      qdrantUrl: `http://127.0.0.1:${server.address().port}`,
      embedProvider: "builtin",
      embedDim: 128,
      hooks: { postEditIndex: false },
    });
    assert.equal(await runHook("session_start"), "");
    memories = ["First", "Second", "Third"].map((word, index) => ({
      id: index,
      payload: {
        kind: "decision",
        content: `${word} ${"🧠".repeat(200)}`,
        created_at: `2026-01-0${3 - index}`,
      },
    }));
    const brief = await runHook("session_start");
    assert.match(brief, /^\[team-memory\] repo=/);
    assert.match(brief, /First/);
    assert.match(brief, /Second/);
    assert.doesNotMatch(brief, /Third|Recent commits|repo map/);
    assert.ok(brief.length <= 400);

    const prompt = { prompt: "Find the code for submitting orders" };
    const hints = await runHook("user_prompt_submit", prompt);
    assert.match(hints, /orders\.ts:L2/);
    assert.match(hints, /cancel/);
    assert.doesNotMatch(hints, /skip|unrelated/);
    assert.ok(hints.length <= 320);
    assert.equal(await runHook("user_prompt_submit", prompt), "");
    assert.equal(await runHook("user_prompt_submit", { ...prompt, session_id: `${session}-other` }), hints);
    startLine = 10;
    const moved = await runHook("user_prompt_submit", prompt);
    assert.match(moved, /orders\.ts:L10/);
    assert.doesNotMatch(moved, /cancel/);
    for (let i = 0; i < 5; i++) await runHook("user_prompt_submit", { prompt: "ok" });
    assert.match(await runHook("user_prompt_submit", prompt), /cancel/);
    const legacySession = `${session}-legacy`;
    fs.writeFileSync(path.join(env.tmp, `codex-tm-prompt-${legacySession}.json`),
      JSON.stringify({ turns: 24, nudged: false }));
    const continuation = { prompt: "ok", session_id: legacySession };
    assert.match(await runHook("user_prompt_submit", continuation), /Session reached 25 turns/);
    assert.equal(await runHook("user_prompt_submit", continuation), "");
    await getRepoContext(ws, cfg, { platform: "codex" });
    await searchMemory({ repoPath: ws, query: "orders" }, cfg, { platform: "codex" });
    unavailable = true;
    assert.equal(await runHook("session_start"), "");
    assert.equal(await runHook("user_prompt_submit", prompt), "");

    const events = fs.readFileSync(path.join(env.cacheDir, "telemetry.jsonl"), "utf8")
      .trim().split("\n").map(JSON.parse);
    assert.equal(events.find((event) => event.event === "session_start").contextBytes, Buffer.byteLength(brief));
    assert.equal(events.find((event) => event.event === "code_hints").contextBytes, Buffer.byteLength(hints));
    assert.deepEqual(new Set(events.map((event) => event.event)),
      new Set(["session_start", "code_hints", "handoff_nudge", "get_repo_context", "search_memory"]));
    assert.ok(events.every((event) => event.tokensSavedEst === 0));
    assert.ok(events.every((event) => !event.detail.includes("🧠")));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    env.cleanup();
  }
});

test("codexqdrant-teamMemory install.sh and uninstall.sh preserve existing CODEX_HOME state", () => {
  const env = withTempEnv();
  const codexHome = path.join(env.tmp, "codex_home");
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(path.join(codexHome, "config.toml"), 'model = "gpt-5"\n');
  fs.writeFileSync(
    path.join(codexHome, "hooks.json"),
    JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "existing-hook" }] }],
      },
    })
  );
  fs.writeFileSync(path.join(codexHome, "AGENTS.md"), "# User Existing Rules\n");

  try {
    const installOut = execFileSync("bash", [path.join(CODEX_DIR, "install.sh")], {
      env: { ...process.env, CODEX_HOME: codexHome },
      encoding: "utf8",
    });

    const installedPlugin = path.join(codexHome, "plugins/codexqdrant-teamMemory");
    assert.ok(fs.existsSync(installedPlugin));
    assert.ok(fs.existsSync(path.join(codexHome, "config.toml.bak-codexqdrant")));

    const toml = fs.readFileSync(path.join(codexHome, "config.toml"), "utf8");
    assert.ok(toml.includes('model = "gpt-5"'));

    if (installOut.includes("natively via Codex Marketplace")) {
      assert.ok(toml.includes("[marketplaces.local-qdrant-plugins]"));
      assert.ok(toml.includes('codexqdrant-teammemory@local-qdrant-plugins'));
      assert.ok(fs.existsSync(path.join(codexHome, "plugins/cache/local-qdrant-plugins/codexqdrant-teammemory")));
      const mktHooks = JSON.parse(
        fs.readFileSync(
          path.join(codexHome, "marketplaces/local-qdrant-plugins/plugins/codexqdrant-teammemory/hooks/hooks.json"),
          "utf8"
        )
      );
      const preCmd = mktHooks.hooks.PreToolUse[0].hooks[0].command;
      assert.ok(path.isAbsolute(preCmd) && preCmd.endsWith("scripts/pre_tool_use.mjs"));
    } else {
      assert.ok(toml.includes("[mcp_servers.codexqdrant_teammemory]"));
      assert.ok(fs.existsSync(path.join(codexHome, "skills/qdrant-team-memory-handoff/SKILL.md")));
      assert.ok(fs.existsSync(path.join(codexHome, "skills/qdrant-team-memory-configure/SKILL.md")));
    }

    const hooks = JSON.parse(fs.readFileSync(path.join(codexHome, "hooks.json"), "utf8"));
    assert.equal(hooks.hooks.PreToolUse.length, 2);
    assert.equal(hooks.hooks.PreToolUse[0].hooks[0].command, "existing-hook");
    assert.ok(hooks.hooks.SessionStart[0].hooks[0].command.includes("codexqdrant-teamMemory"));

    const agents = fs.readFileSync(path.join(codexHome, "AGENTS.md"), "utf8");
    assert.ok(agents.includes("# User Existing Rules"));
    assert.ok(agents.includes("codexqdrant_teammemory"));

    // Uninstall cleanly restores pre-existing config
    execFileSync("bash", [path.join(installedPlugin, "uninstall.sh")], {
      env: { ...process.env, CODEX_HOME: codexHome },
      encoding: "utf8",
    });

    assert.ok(!fs.existsSync(installedPlugin));
    assert.ok(!fs.existsSync(path.join(codexHome, "marketplaces/local-qdrant-plugins")));
    const tomlAfter = fs.readFileSync(path.join(codexHome, "config.toml"), "utf8");
    assert.ok(!tomlAfter.includes("codexqdrant_teammemory"));
    assert.ok(!tomlAfter.includes("codexqdrant-teammemory"));
    assert.ok(tomlAfter.includes('model = "gpt-5"'));
    const hooksAfter = JSON.parse(fs.readFileSync(path.join(codexHome, "hooks.json"), "utf8"));
    assert.equal(hooksAfter.hooks.PreToolUse.length, 1);
    assert.equal(hooksAfter.hooks.SessionStart, undefined);
    const agentsAfter = fs.readFileSync(path.join(codexHome, "AGENTS.md"), "utf8");
    assert.equal(agentsAfter.trim(), "# User Existing Rules");

    // Also verify fallback mode explicitly (CODEX_SKIP_PLUGIN_CLI=1)
    execFileSync("bash", [path.join(CODEX_DIR, "install.sh")], {
      env: { ...process.env, CODEX_HOME: codexHome, CODEX_SKIP_PLUGIN_CLI: "1" },
      encoding: "utf8",
    });
    const fallbackToml = fs.readFileSync(path.join(codexHome, "config.toml"), "utf8");
    assert.ok(fallbackToml.includes("[mcp_servers.codexqdrant_teammemory]"));
    assert.ok(fs.existsSync(path.join(codexHome, "skills/qdrant-team-memory-handoff/SKILL.md")));
    execFileSync("bash", [path.join(installedPlugin, "uninstall.sh")], {
      env: { ...process.env, CODEX_HOME: codexHome, CODEX_SKIP_PLUGIN_CLI: "1" },
      encoding: "utf8",
    });
    assert.ok(!fs.readFileSync(path.join(codexHome, "config.toml"), "utf8").includes("codexqdrant_teammemory"));
  } finally {
    env.cleanup();
  }
});

test("telemetry engine aggregates sessions, savings, timeline, and HTTP /api/telemetry routes", async () => {
  const env = withTempEnv();
  const handler = createApiHandler({
    apiPrefix: "/api",
    uiTitle: "TelemetryUI",
    serveHtmlAtRoot: true,
  });
  const server = http.createServer((req, res) => void handler(req, res));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    recordEvent({
      platform: "dsh",
      sessionId: "sess-1",
      repoId: "local/app-1",
      event: "read_guard_large",
      tokensSavedEst: 1200,
      latencyMs: 2,
      detail: "app.ts (600 lines -> skeleton)",
    });
    recordEvent({
      platform: "dsh",
      sessionId: "sess-1",
      repoId: "local/app-1",
      event: "search_code",
      tokensSavedEst: 500,
      latencyMs: 24,
      detail: "3 hits",
    });
    recordEvent({
      platform: "antigravity",
      sessionId: "sess-3",
      repoId: "local/app-1",
      event: "search_memory",
      tokensSavedEst: 300,
      latencyMs: 12,
      detail: "2 memories",
    });
    recordEvent({
      platform: "codex",
      sessionId: "sess-2",
      repoId: "local/app-2",
      event: "rtk_rewrite",
      tokensSavedEst: 350,
      latencyMs: 5,
      detail: "git status -> rtk git status",
    });

    const html = await (await fetch(`${base}/`)).text();
    assert.ok(html.includes("Live Session"));
    assert.ok(html.includes("renderDonutSvg"));
    assert.ok(html.includes("renderTimelineSvg"));
    assert.ok(html.includes("renderStackedBar"));
    assert.ok(html.includes("Token Savings Spotlight"));

    const telAll = await (await fetch(`${base}/api/telemetry`)).json();
    assert.equal(telAll.sessions.length, 3);
    assert.equal(telAll.summary.tokensSavedEst, 2350);
    assert.equal(telAll.lifetime.tokensSavedEst, 2350);
    assert.equal(telAll.lifetime.sessionCount, 3);
    assert.equal(telAll.lifetime.byPlatform.dsh, 1700);
    assert.equal(telAll.lifetime.byPlatform.antigravity, 300);
    assert.equal(telAll.lifetime.byPlatform.codex, 350);
    assert.equal(
      telAll.savingsBreakdown.reduce((a, b) => a + b.tokens, 0),
      telAll.summary.tokensSavedEst
    );
    assert.ok(telAll.summary.equivFullReadsAvoided >= 1);
    assert.ok(telAll.summary.estCostSavedUsd.standard > 0);
    assert.equal(telAll.timeline.length, 12);
    assert.ok(telAll.savingsBreakdown.some((b) => b.key === "guard_large" && b.tokens === 1200));
    assert.ok(telAll.savingsBreakdown.some((b) => b.key === "symbol_slice" && b.tokens === 500));
    assert.ok(telAll.savingsBreakdown.some((b) => b.key === "hints" && b.tokens === 300));

    const platformReport = await (await fetch(base + "/api/telemetry?platform=codex")).json();
    assert.equal(platformReport.summary.tokensSavedEst, 350);
    assert.ok(platformReport.recentEvents.every(e => e.platform === "codex"));
    assert.equal(platformReport.timeline.reduce((n, b) => n + b.events, 0), 1);
    const telSess1 = await (await fetch(`${base}/api/telemetry?session_id=dsh:sess-1`)).json();
    assert.equal(telSess1.summary.tokensSavedEst, 1700);
    assert.equal(telSess1.lifetime.tokensSavedEst, 2350);
    assert.equal(telSess1.currentSession?.tokensSavedEst, 1700);
    assert.equal(telSess1.recentEvents.length, 2);

    // Triggering Antigravity read guard writes telemetry too
    const ws = path.join(env.tmp, "tel_ws");
    fs.mkdirSync(ws, { recursive: true });
    addPolicyRule(ws, false);
    const big = path.join(ws, "big.py");
    fs.writeFileSync(big, Array.from({ length: 420 }, (_, i) => `v_${i} = ${i}`).join("\n"));
    execFileSync(process.execPath, [path.join(AGY_DIR, "scripts/pre_read_guard.mjs")], {
      input: JSON.stringify({
        conversationId: "agy-tel-1",
        stepIdx: 1,
        workspacePaths: [ws],
        toolCall: { args: { Path: big } },
      }),
      encoding: "utf8",
    });
    const afterHook = readTelemetry({ sessionId: "agy-tel-1" });
    assert.equal(afterHook.summary.readBlocksLarge, 1);
    assert.ok(afterHook.summary.tokensSavedEst >= 250);

    const clr = await (await fetch(`${base}/api/telemetry/clear`, { method: "POST" })).json();
    assert.equal(clr.ok, true);
    assert.equal(readTelemetry().summary.totalEvents, 0);
    clearTelemetry();
  } finally {
    server.close();
    env.cleanup();
  }
});

test("compressor.js compacts noisy test/git/generic output, respects RTK_BYPASS=1, and parses bash reads", () => {
  // 1. Test runner output collapses passing lines while preserving failures & summary
  const passLines = Array.from({ length: 60 }, (_, i) => `\x1b[32m✓\x1b[0m test case ${i} passed in 2ms`);
  const testRaw = [
    ...passLines,
    "FAIL src/auth.test.ts > verifies token",
    "AssertionError: expected 401 to be 200",
    "    at Object.<anonymous> (src/auth.test.ts:14:9)",
    "",
    "Tests: 1 failed, 60 passed, 61 total",
  ].join("\n");
  const testRes = compressCommandOutput("npx vitest run", testRaw);
  assert.equal(testRes.compressed, true);
  assert.ok(testRes.tokensSavedEst > 100);
  assert.ok(testRes.text.includes("passing test lines collapsed"));
  assert.ok(testRes.text.includes("AssertionError: expected 401 to be 200"));
  assert.ok(testRes.text.includes("Tests: 1 failed, 60 passed"));
  assert.ok(!testRes.text.includes("\x1b[32m"));

  // 2. RTK_BYPASS=1 returns verbatim
  const bypassed = compressCommandOutput("RTK_BYPASS=1 npx vitest run", testRaw);
  assert.equal(bypassed.compressed, false);
  assert.equal(bypassed.text, testRaw);

  // 3. Git status strips hint clutter
  const gitStatusRaw = [
    "On branch main",
    "Changes not staged for commit:",
    '  (use "git add <file>..." to update what will be committed)',
    '  (use "git restore <file>..." to discard changes)',
    "\tmodified:   src/a.js",
    "\tmodified:   src/b.js",
    ...Array.from({ length: 20 }, (_, i) => `  (use "git add <file>..." to include in what will be committed) #${i}`).map((l) => l.replace(/ #\d+$/, "")),
  ].join("\n");
  const gitRes = compressCommandOutput("git status", gitStatusRaw);
  assert.equal(gitRes.compressed, true);
  assert.ok(gitRes.text.includes("modified:   src/a.js"));
  assert.ok(!gitRes.text.includes('use "git add'));

  // 4. Generic hard cap preserves head + tail
  const hugeLog = Array.from({ length: 400 }, (_, i) => `line-${i}: ${"x".repeat(40)}`).join("\n");
  const capped = compressCommandOutput("node script.js 2>&1 | tee out.log", hugeLog);
  assert.equal(capped.compressed, true);
  assert.ok(capped.text.length <= 8200);
  assert.ok(capped.text.includes("line-0:"));
  assert.ok(capped.text.includes("line-399:"));
  assert.ok(capped.text.includes("RTK_BYPASS=1"));

  // 5. extractBashReadTarget parses bounded vs unbounded safely
  const ws = "/tmp/demo-ws";
  assert.deepEqual(extractBashReadTarget("cat src/big.ts", ws), {
    filePath: "/tmp/demo-ws/src/big.ts",
    bounded: false,
    kind: "cat",
  });
  assert.deepEqual(extractBashReadTarget("cd sub && nl -ba app.py", ws), {
    filePath: "/tmp/demo-ws/sub/app.py",
    bounded: false,
    kind: "nl",
  });
  assert.equal(extractBashReadTarget("head -40 src/big.ts", ws)?.bounded, true);
  assert.equal(extractBashReadTarget("head -n 300 src/big.ts", ws)?.bounded, false);
  assert.equal(extractBashReadTarget("sed -n '1,80p' src/big.ts", ws)?.bounded, true);
  assert.equal(extractBashReadTarget("sed -n '1,300p' src/big.ts", ws)?.bounded, false);
  assert.equal(extractBashReadTarget("sed -i 's/a/b/' src/big.ts", ws), null);
  assert.equal(extractBashReadTarget("cat src/big.ts | grep foo", ws), null);
  assert.equal(extractBashReadTarget("cat src/big.ts > out.txt", ws), null);

  // 6. Chained multi-file bash reads
  assert.equal(
    extractBashReadTarget("cat docs/A.md && echo '---' && cat docs/B.md", ws)?.bounded,
    false
  );
  assert.equal(extractBashReadTarget("cat report2>/dev/null", ws), null);
  assert.equal(extractBashReadTarget("cat report2 2>/dev/null", ws).filePath, path.join(ws, "report2"));
  assert.equal(extractBashReadTarget("cat report 2 >/dev/null", ws), null);
  assert.deepEqual(bashReadGuardPaths("cat small; head -5 bounded; cat huge; cat small", ws),
    [path.join(ws, "small"), path.join(ws, "huge")]);
  const chainedTargets = extractBashReadTargets(
    "cd /repo && sed -n '1,360p' api.ts && echo '---' && cat keys.ts",
    ws
  );
  assert.equal(chainedTargets.length, 2);
  assert.equal(chainedTargets[0].filePath, "/repo/api.ts");
  assert.equal(chainedTargets[1].filePath, "/repo/keys.ts");
  assert.equal(
    extractBashReadTarget("cd /repo && sed -n '1,360p' api.ts && echo '---' && cat keys.ts", ws)?.bounded,
    false
  );
  assert.equal(
    extractBashReadTarget("sed -n '1,80p' a.ts; sed -n '1,80p' b.ts", ws)?.bounded,
    true
  );
  assert.equal(
    extractBashReadTarget("sed -n '1,150p' a.ts && sed -n '1,150p' b.ts && sed -n '1,150p' c.ts", ws)?.bounded,
    false
  );
  assert.equal(extractBashReadTarget("npm test && cat log.txt", ws), null);

  // 7. Intentional bounded single code slices are never mid-chopped
  const longCodeSlice = Array.from({ length: 120 }, (_, i) => `export const line_${i} = "${"x".repeat(80)}";`).join("\n");
  assert.ok(longCodeSlice.length > 9000);
  const sliceRes = compressCommandOutput("sed -n '1,120p' big.ts", longCodeSlice);
  assert.equal(sliceRes.compressed, false);
  assert.equal(sliceRes.text, longCodeSlice);

  // 8. Lossless grouped grep/rg compression preserves all match lines & caps minified blobs
  const grepLines = [];
  for (let i = 1; i <= 40; i++) {
    const f = `frontend/src/v2/features/workspace/components/PanelItem${(i % 3) + 1}.tsx`;
    const body = i === 1 ? "const minified = '" + "a".repeat(380) + "';" : `const val${i} = useWorkspaceHook(${i});`;
    grepLines.push(`${f}:${i}:${body}`);
  }
  const grepRes = compressCommandOutput("grep -rn 'useWorkspaceHook' frontend/src", grepLines.join("\n"));
  assert.equal(grepRes.compressed, true);
  assert.equal(grepRes.mode, "search");
  assert.ok(grepRes.text.includes("frontend/src/v2/features/workspace/components/PanelItem1.tsx:"));
  for (let i = 1; i <= 40; i++) {
    assert.ok(grepRes.text.includes(`L${i}:`), `missing L${i}`);
  }
  assert.ok(!grepRes.text.includes("a".repeat(200)));

  // 9. wc -l compaction keeps largest files + total line
  const wcLines = Array.from({ length: 80 }, (_, i) => `  ${(i + 1) * 10} src/mod_${i}.ts`);
  wcLines.push("  32400 total");
  const wcRes = compressCommandOutput("wc -l src/*.ts", wcLines.join("\n"));
  assert.equal(wcRes.compressed, true);
  assert.equal(wcRes.mode, "wc");
  assert.ok(wcRes.text.includes("800 src/mod_79.ts"));
  assert.ok(wcRes.text.includes("omitted 55 smaller files"));
  assert.ok(wcRes.text.includes("32400 total"));
  const wcRaw = [...wcLines, "wc: missing: No such file or directory"].join("\n");
  for (const [flag, unit] of [["-c", "bytes"], ["-w", "words"], ["--chars", "chars"], ["-l", "lines"]]) {
    const res = compressCommandOutput("wc " + flag + " src/*", wcRaw);
    assert.ok(res.text.includes("15400 " + unit));
    assert.ok(res.text.includes("wc: missing: No such file or directory"));
  }
  assert.equal(compressCommandOutput("wc -l -c src/*", wcRaw).text, wcRaw);
});

test("compact brief, deduplicated code hints, and new telemetry event mappings", async () => {
  const env = withTempEnv();
  try {
    const repo = path.join(env.tmp, "compact-repo");
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, "app.ts"), "export function alpha() { return 1; }\n", "utf8");
    addPolicyRule(repo, false);

    const cfg = saveConfig({ qdrantUrl: "http://127.0.0.1:1", embedProvider: "builtin", embedDim: 64 });
    assert.equal(cfg.hooks.bashReadGuard, true);
    assert.equal(cfg.hooks.handoffNudge, true);
    assert.equal(cfg.handoffNudgeSteps, 120);

    const brief = await buildCompactBrief(repo, cfg, { platform: "dsh", sessionId: "s-brief", autoIndex: false });
    assert.ok(brief.text.length > 0 && brief.text.length <= 400);
    assert.ok(brief.text.includes("[team-memory] repo="));

    const skipTrivial = await buildDeduplicatedHints(repo, "ok", [], cfg);
    assert.equal(skipTrivial.text, "");

    recordEvent({ platform: "dsh", sessionId: "s-new", event: "rtk_compress", tokensSavedEst: 500 });
    recordEvent({ platform: "dsh", sessionId: "s-new", event: "bash_read_guard_large", tokensSavedEst: 700 });
    recordEvent({ platform: "dsh", sessionId: "s-new", event: "bash_read_guard_dup", tokensSavedEst: 300 });
    const tel = readTelemetry({ sessionId: "dsh:s-new" });
    assert.equal(tel.summary.rtkRewrites, 1);
    assert.equal(tel.summary.readBlocksLarge, 1);
    assert.equal(tel.summary.readBlocksDup, 1);
    assert.equal(tel.summary.tokensSavedEst, 1500);
  } finally {
    env.cleanup();
  }
});

test("chooseCommandRewrite wraps safe semicolon-batched Codex commands and rejects unsafe ones", () => {
  const compressBin = path.join(CODEX_DIR, "bin/tm-compress.mjs");
  const opts = { platform: "codex", sessionId: "s-batch", compressBin };

  const prevDisable = process.env.TM_DISABLE_EXTERNAL_RTK;
  process.env.TM_DISABLE_EXTERNAL_RTK = "1";
  try {
    const c1 = chooseCommandRewrite("cd frontend/src/v2; rg -n 'scope|default' components/workspace", opts);
    assert.equal(c1?.mode, "tm_compress");
    assert.ok(c1.command.includes("tm-compress.mjs"));

    const c2 = chooseCommandRewrite(
      "sed -n '68,135p;219,233p' src/v2/workspaces/service.ts; cat src/v2/workspaces/migration.ts | tail -105",
      opts
    );
    assert.equal(c2?.mode, "tm_compress");

    const c3 = chooseCommandRewrite("git show 7429d7be | grep '^+'; rg -n '<Button' src 2>&1", opts);
    assert.equal(c3?.mode, "tm_compress");

    assert.equal(chooseCommandRewrite("rm -rf /tmp/x; git status", opts), null);
    assert.equal(chooseCommandRewrite("sed -i 's/a/b/' file.ts; git diff", opts), null);
    assert.equal(chooseCommandRewrite("cat a.txt > out.txt; git status", opts), null);
    assert.equal(chooseCommandRewrite("RTK_BYPASS=1 cd frontend; rg -n foo src", opts), null);
  } finally {
    if (prevDisable === undefined) delete process.env.TM_DISABLE_EXTERNAL_RTK;
    else process.env.TM_DISABLE_EXTERNAL_RTK = prevDisable;
  }
});

test("saveMemory resolves short supersedesId prefixes and ignores malformed IDs", async () => {
  const env = withTempEnv();
  const fullId = "1521aca0-1111-4222-8333-444455556666";
  const payloadCalls = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      res.setHeader("content-type", "application/json");
      const urlPath = (req.url || "").split("?")[0];
      if (urlPath === "/collections/team_memories/exists") {
        return res.end(JSON.stringify({ result: { exists: true } }));
      }
      if (urlPath === "/collections/team_memories" && req.method === "GET") {
        return res.end(
          JSON.stringify({ result: { status: "green", config: { params: { vectors: { size: 1024 } } } } })
        );
      }
      if (urlPath === "/collections/team_memories/index") {
        return res.end(JSON.stringify({ result: { status: "completed" } }));
      }
      if (urlPath === "/collections/team_memories/points/scroll") {
        return res.end(JSON.stringify({ result: { points: [{ id: fullId, payload: { active: true } }], next_page_offset: null } }));
      }
      if (urlPath === "/collections/team_memories/points/payload") {
        payloadCalls.push(body);
        return res.end(JSON.stringify({ result: { status: "completed" } }));
      }
      if (urlPath === "/collections/team_memories/points") {
        return res.end(JSON.stringify({ result: { status: "completed" } }));
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ status: { error: "unexpected" } }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const repo = path.join(env.tmp, "repo");
  fs.mkdirSync(repo, { recursive: true });
  const cfg = saveConfig({ qdrantUrl: `http://127.0.0.1:${port}`, embedProvider: "builtin" });

  try {
    const r1 = await saveMemory(
      { repoPath: repo, content: "New decision", kind: "decision", supersedesId: "1521aca0" },
      cfg
    );
    assert.ok(r1.id, JSON.stringify(r1));
    assert.equal(payloadCalls.length, 1);
    assert.deepEqual(payloadCalls[0].points, [fullId]);
    assert.deepEqual(payloadCalls[0].payload, { active: false });

    const r2 = await saveMemory(
      { repoPath: repo, content: "Another decision", kind: "decision", supersedesId: "},ServerName:" },
      cfg
    );
    assert.ok(r2.id);
    assert.equal(payloadCalls.length, 1);
  } finally {
    server.close();
    env.cleanup();
  }
});

test("searchCode applies capped lexical re-ranking above dense floor without exceeding 1.0", async () => {
  const env = withTempEnv();
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      const urlPath = (req.url || "").split("?")[0];
      if (urlPath === "/collections/code_chunks/exists") {
        return res.end(JSON.stringify({ result: { exists: true } }));
      }
      if (urlPath === "/collections/code_chunks" && req.method === "GET") {
        return res.end(
          JSON.stringify({ result: { status: "green", config: { params: { vectors: { size: 1024 } } } } })
        );
      }
      if (urlPath === "/collections/code_chunks/index") {
        return res.end(JSON.stringify({ result: { status: "completed" } }));
      }
      if (urlPath === "/collections/code_chunks/points/query") {
        return res.end(
          JSON.stringify({
            result: {
              points: [
                { id: "1", score: 0.55, payload: { file_sha1: createHash("sha1").update("a.js").digest("hex"), file_path: "src/a.js", symbol_name: "otherHelper", start_line: 1, end_line: 10 } },
                { id: "2", score: 0.45, payload: { file_sha1: createHash("sha1").update("compressor.js").digest("hex"), file_path: "src/compressor.js", symbol_name: "extractBashReadTarget", start_line: 10, end_line: 30 } },
                { id: "3", score: 0.25, payload: { file_sha1: createHash("sha1").update("legacy.js").digest("hex"), file_path: "src/legacy.js", symbol_name: "extractBashReadTarget", start_line: 1, end_line: 5 } },
                { id: "4", score: 0.95, payload: { file_sha1: createHash("sha1").update("extractBashReadTarget.js").digest("hex"), file_path: "src/extractBashReadTarget.js", symbol_name: "extractBashReadTarget", start_line: 1, end_line: 5 } },
              ],
            },
          })
        );
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ status: { error: "unexpected" } }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const repo = path.join(env.tmp, "repo");
  fs.mkdirSync(repo, { recursive: true });
  addPolicyRule(repo);
  fs.mkdirSync(path.join(repo, "src"));
  for (const file of ["a.js", "compressor.js", "legacy.js", "extractBashReadTarget.js"]) {
    fs.writeFileSync(path.join(repo, "src", file), file);
  }
  const cfg = saveConfig({ qdrantUrl: `http://127.0.0.1:${port}`, embedProvider: "builtin" });

  try {
    const res = await searchCode(repo, "extractBashReadTarget", 4, cfg, { skipEvent: true });
    assert.equal(res.results.length, 4);
    assert.equal(res.results[0].file_path, "src/extractBashReadTarget.js");
    assert.equal(res.results[0].score, 1);
    assert.equal(res.results[1].file_path, "src/compressor.js");
    assert.equal(res.results[1].score, 0.6);
    assert.equal(res.results[2].file_path, "src/a.js");
    assert.equal(res.results[3].file_path, "src/legacy.js");
    assert.equal(res.results[3].score, 0.25);
  } finally {
    server.close();
    env.cleanup();
  }
});

test("telemetry tracks emitted context overhead, inputTokens, cachedTokens, and netSavingsPct", async () => {
  const env = withTempEnv();
  try {
    clearTelemetry();
    recordEvent({
      platform: "antigravity",
      sessionId: "s-net",
      event: "session_start",
      tokensSavedEst: 0,
      contextBytes: 400,
      inputTokens: 8000,
      cachedTokens: 6000,
    });
    recordEvent({
      platform: "antigravity",
      sessionId: "s-net",
      event: "read_guard_dup",
      tokensSavedEst: 2100,
      inputTokens: 1000,
      cachedTokens: 500,
    });

    const tel = readTelemetry({ sessionId: "s-net" });
    assert.equal(tel.summary.contextBytes, 400);
    assert.equal(tel.summary.emittedContextTokensEst, 100);
    assert.equal(tel.summary.netTokensSavedEst, 2000);
    assert.equal(tel.summary.inputTokens, 9000);
    assert.equal(tel.summary.cachedTokens, 6500);
    // 2000 / (9000 + 2000) = 18.18% -> 18.2
    assert.equal(tel.summary.netSavingsPct, 18.2);
    assert.equal(tel.summary.savingsPct, 18.2);
    assert.equal(tel.summary.baselineSource, "actual");
    assert.equal(tel.summary.baselineTokensEst, 11000);
    assert.equal(tel.currentSession?.netSavingsPct, 18.2);
    assert.equal(tel.lifetime.netTokensSavedEst, 2000);

    // Without actual inputTokens, falls back to intercepted baseline
    clearTelemetry();
    recordEvent({
      platform: "antigravity",
      sessionId: "s-est",
      event: "get_symbol",
      tokensSavedEst: 750,
      rawTokensEst: 1000,
    });
    const estTel = readTelemetry({ sessionId: "s-est" });
    assert.equal(estTel.summary.baselineSource, "intercepted");
    assert.equal(estTel.summary.baselineTokensEst, 1000);
    assert.equal(estTel.summary.savingsPct, 75);
    assert.equal(estTel.summary.netSavingsPct, null);

    // Parses legacy rtk_compress detail "(raw -> out chars)" when rawTokensEst is absent
    clearTelemetry();
    recordEvent({
      platform: "opencode",
      sessionId: "s-rtk",
      event: "rtk_compress",
      tokensSavedEst: 500,
      detail: "search: rg foo (4000 -> 2000 chars)",
    });
    const rtkTel = readTelemetry({ sessionId: "s-rtk" });
    assert.equal(rtkTel.summary.baselineTokensEst, 1000);
    assert.equal(rtkTel.summary.savingsPct, 50);

    // Heuristic-only code_hints without rawTokensEst does not fabricate a baseline %
    clearTelemetry();
    recordEvent({
      platform: "antigravity",
      sessionId: "s-heur",
      event: "code_hints",
      tokensSavedEst: 750,
      contextBytes: 260,
    });
    const heurTel = readTelemetry({ sessionId: "s-heur" });
    assert.equal(heurTel.summary.baselineTokensEst, 0);
    assert.equal(heurTel.summary.savingsPct, null);

    clearTelemetry();
    for (const [id, saved] of [["old", 800], ["new", 1000]]) {
      recordEvent({ platform: "opencode", sessionId: id, event: "bash_read_guard_large",
        tokensSavedEst: saved, rawTokensEst: 1000, contextBytes: 800 });
      const { summary } = readTelemetry({ sessionId: id });
      assert.equal(summary.netTokensSavedEst, 800);
      assert.equal(summary.interceptedSavingsPct, 80);
    }
    // Legacy read_guard_large without rawTokensEst contributes (saved + 350) to intercepted baseline
    clearTelemetry();
    recordEvent({
      platform: "opencode",
      sessionId: "s-legacy-guard",
      event: "bash_read_guard_large",
      tokensSavedEst: 4650,
    });
    const legacyTel = readTelemetry({ sessionId: "s-legacy-guard" });
    assert.equal(legacyTel.summary.interceptedRawTokensEst, 5000);
    assert.equal(legacyTel.summary.interceptedSavingsPct, 93);
    assert.equal(legacyTel.summary.savingsPct, 93);

    // OpenCode SQLite session_v2 enrichment supplies actual inputTokens/cachedTokens when events lack them
    const { DatabaseSync } = await import("node:sqlite");
    const dbPath = path.join(env.tmp, "opencode-test.db");
    const db = new DatabaseSync(dbPath);
    db.exec(
      "CREATE TABLE session_v2 (id TEXT PRIMARY KEY, tokens_input INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, tokens_output INTEGER)"
    );
    db.prepare(
      "INSERT INTO session_v2 (id, tokens_input, tokens_cache_read, tokens_cache_write, tokens_output) VALUES (?, ?, ?, ?, ?)"
    ).run("ses_db_1", 100000, 2000000, 0, 15000);
    db.close();

    const prevOcDb = process.env.OPENCODE_DB_PATH;
    process.env.OPENCODE_DB_PATH = dbPath;
    try {
      clearTelemetry();
      recordEvent({
        platform: "opencode",
        sessionId: "ses_db_1",
        event: "rtk_compress",
        tokensSavedEst: 25000,
        rawTokensEst: 40000,
      });
      const dbTel = readTelemetry({ sessionId: "opencode:ses_db_1" });
      assert.equal(dbTel.summary.baselineSource, "actual");
      assert.equal(dbTel.summary.inputTokens, 100000);
      assert.equal(dbTel.summary.cachedTokens, 2000000);
      // 25000 / (100000 + 25000) = 20%
      assert.equal(dbTel.summary.savingsPct, 20);
      assert.equal(dbTel.summary.interceptedSavingsPct, 62.5);
      assert.equal(dbTel.lifetime.inputTokens, 100000);
      assert.equal(dbTel.lifetime.baselineSource, "actual");
    } finally {
      if (prevOcDb === undefined) delete process.env.OPENCODE_DB_PATH;
      else process.env.OPENCODE_DB_PATH = prevOcDb;
    }

    // Dashboard HTML renders dynamic hook count, honest Reads Blocked, and dual percentage labels
    const uiHtml = renderConfigUiHtml("test-ui");
    assert.ok(!uiHtml.includes("Hooks Active: ' + activeHooks + ' / 5"));
    assert.ok(uiHtml.includes("Object.keys(hk).length"));
    assert.ok(uiHtml.includes("Reads Blocked"));
    const script = uiHtml.split("<script>")[1].split("</script>")[0];
    const render = new Function("document", "tel", script.slice(0, script.lastIndexOf("toggleAuto();")) +
      "state.tab='live'; state.overview = {}; state.telemetry = tel; state.selectedSession = tel.currentSession?.key || ''; renderPanel();");
    function dashboard(tel) {
      const panel = {};
      render({ getElementById: () => panel }, tel);
      assert.match(panel.innerHTML, /Est. net tokens saved.*Est. input savings.*Intercepted output reduction/);
      return panel.innerHTML;
    }
    assert.match(dashboard(tel), /18[.]2%.*100[.]0%/);
    assert.match(dashboard(estTel), /Host input token count unavailable.*75[.]0%/);
    assert.match(dashboard(heurTel), /Host input token count unavailable.*No raw output sizes recorded/);
    clearTelemetry();
    recordEvent({ platform: "opencode", sessionId: "one", event: "rtk_compress",
      inputTokens: 900, rawTokensEst: 200, tokensSavedEst: 100 });
    recordEvent({ platform: "codex", sessionId: "two", event: "rtk_compress",
      rawTokensEst: 800, tokensSavedEst: 200 });
    const mixed = readTelemetry();
    assert.equal(mixed.summary.netSavingsPct, null);
    assert.equal(mixed.lifetime.netSavingsPct, null);
    assert.equal(mixed.summary.interceptedSavingsPct, 30);
    assert.match(dashboard(mixed), /1 of 2 sessions.*10[.]0%.*30[.]0%.*Host input missing for 1 session/);
    assert.equal(readTelemetry({sessionId: "opencode:one"}).summary.netSavingsPct, 10);
  } finally {
    env.cleanup();
  }
});

test("platform reports recover local usage, suppress empty groups and keep uncovered savings separate", () => {
  const env = withTempEnv();
  const previous = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME, QDRANT_TM_DISABLE_HOST_DB: process.env.QDRANT_TM_DISABLE_HOST_DB };
  try {
    process.env.HOME = env.tmp;
    process.env.CODEX_HOME = path.join(env.tmp, ".codex");
    delete process.env.QDRANT_TM_DISABLE_HOST_DB;
    const id = "12345678-1234-4123-8123-123456789abc";
    const codex = path.join(process.env.CODEX_HOME, "archived_sessions");
    const agy = path.join(env.tmp, ".gemini/antigravity/brain", id, ".system_generated/logs");
    for (const dir of [codex, agy]) fs.mkdirSync(dir, { recursive: true });
    const log = path.join(codex, "rollout-test-" + id + ".jsonl");
    const usage = (input_tokens, cached_input_tokens) => JSON.stringify({ type: "event_msg", payload: {
      type: "token_count", info: { total_token_usage: { input_tokens, cached_input_tokens } },
    } });
    fs.writeFileSync(log, [usage(20, 10), usage(1200, 300), '{"incomplete":'].join("\n"));
    const step = (step_index, input_tokens, cache_read_tokens) => JSON.stringify({ step_index, input_tokens, cache_read_tokens });
    fs.writeFileSync(path.join(agy, "transcript.jsonl"), [step(1, 100, 0), step(1, 200, 0), step(2, 200, 1500)].join("\n"));
    for (const platform of ["codex", "antigravity"]) {
      recordEvent({ platform, sessionId: id, event: "rtk_compress", rawTokensEst: 200, tokensSavedEst: 100 });
    }
    recordEvent({ platform: "codex", sessionId: "mcp", event: "search_code" });
    recordEvent({ platform: "unknown", sessionId: "default", event: "index_repo" });
    const cod = readTelemetry({ platform: "codex" });
    assert.equal(cod.summary.totalEvents, 2);
    assert.equal(cod.summary.inputTokens, 900);
    assert.equal(cod.summary.netSavingsPct, 10);
    assert.deepEqual(cod.platforms.map(p => p.platform), ["antigravity", "codex"]);
    assert.equal(cod.platforms[1].sessionCount, 1);
    const ant = readTelemetry({ platform: "antigravity", sessionId: id });
    assert.equal(ant.summary.inputTokens, 400);
    assert.equal(ant.summary.cachedTokens, 1500);
    assert.equal(ant.summary.netSavingsPct, 20);
    assert.equal(ant.currentSession.platform, "antigravity");
    assert.equal(readTelemetry({ platform: "codex", sessionId: "antigravity:" + id }).summary.totalEvents, 0);
    recordEvent({ platform: "codex", sessionId: "uncovered", event: "code_hints", contextBytes: 40 });
    const partial = readTelemetry({ platform: "codex" });
    assert.equal(partial.summary.netTokensSavedEst, 90);
    assert.equal(partial.summary.netSavingsPct, null);
    assert.equal(partial.summary.coveredNetSavingsPct, 10);
    assert.equal(partial.summary.missingUsageSessions, 1);
    assert.equal(partial.platforms[1].netTokensSavedEst, 90);
    const script = renderConfigUiHtml().split("<script>")[1].split("</script>")[0];
    const panel = {};
    new Function("document", "tel", script.slice(0, script.lastIndexOf("toggleAuto();")) +
      "state.tab='live';state.overview={};state.telemetry=tel;state.selectedPlatform='codex';renderPanel();")({ getElementById: () => panel }, partial);
    const nav = panel.innerHTML.split('class="metric-strip"')[0];
    assert.match(nav, /Platform total/);
    assert.match(nav, /Latest session/);
    assert.doesNotMatch(nav, /codex:uncovered/);
    assert.doesNotMatch(nav, /codex:mcp|unknown|antigravity:|>0 net/);
    assert.match(panel.innerHTML, /1 of 2 sessions.*10[.]0%/);
    process.env.QDRANT_TM_DISABLE_HOST_DB = "1";
    assert.equal(readTelemetry().summary.inputTokens, 0);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
    env.cleanup();
  }
});

test("config-ui.mjs supports detached start, status, restart, and stop", () => {
  const env = withTempEnv();
  const uiScript = path.join(AGY_DIR, "bin/config-ui.mjs");
  const port = 18769 + Math.floor(Math.random() * 1000);
  const runUi = (args) =>
    execFileSync(process.execPath, [uiScript, ...args], {
      encoding: "utf8",
      env: { ...process.env, PORT: String(port) },
    });

  try {
    const startOut = runUi(["restart"]);
    assert.ok(startOut.includes(`http://127.0.0.1:${port}`));

    const st1 = JSON.parse(runUi(["status"]));
    assert.equal(st1.running, true);
    assert.ok(Number.isInteger(st1.pid) && st1.pid > 0);

    const restartOut = runUi(["restart"]);
    assert.ok(restartOut.includes(`http://127.0.0.1:${port}`));
    const st2 = JSON.parse(runUi(["status"]));
    assert.equal(st2.running, true);
    assert.notEqual(st2.pid, st1.pid);

    const stopOut = runUi(["stop"]);
    assert.ok(stopOut.includes("Stopped"));
    const st3 = JSON.parse(runUi(["status"]));
    assert.equal(st3.running, false);
  } finally {
    try {
      runUi(["stop"]);
    } catch {
      // ignore
    }
    env.cleanup();
  }
});

test("global rules normalization, per-session overrides, TTL pruning, and active session tracking", () => {
  const env = withTempEnv();
  try {
    const def = loadConfig();
    assert.equal(def.rules.enabled, true);
    assert.equal(def.rules.largeFileBlock, true);
    assert.equal(def.rules.largeFileMaxLines, 400);
    assert.equal(def.rules.duplicateReadBlock, true);
    assert.equal(def.rules.duplicateWindowSteps, 48);

    // 0 threshold safeguards disable the rule rather than matching lineCount > 0
    const zeroSafe = normalizeConfig({ rules: { largeFileMaxLines: 0, duplicateWindowSteps: 0 } });
    assert.equal(zeroSafe.rules.largeFileBlock, false);
    assert.equal(zeroSafe.rules.largeFileMaxLines, 400);
    assert.equal(zeroSafe.rules.duplicateReadBlock, false);
    assert.equal(zeroSafe.rules.duplicateWindowSteps, 48);

    saveConfig({ rules: { largeFileMaxLines: 500 }, hooks: { rtkRewrite: true } });
    const now = Date.now();
    saveSessionOverride(
      { platform: "antigravity", sessionId: "conv/1:special" },
      { rules: { largeFileMaxLines: 4000 }, hooks: { rtkRewrite: false } },
      { now }
    );
    // Exact and sanitized lookup both work
    const effExact = loadEffectiveConfig({ platform: "antigravity", sessionId: "conv/1:special", now });
    const effSan = loadEffectiveConfig({ platform: "antigravity", sessionId: "conv_1_special", now });
    assert.equal(effExact.rules.largeFileMaxLines, 4000);
    assert.equal(effExact.hooks.rtkRewrite, false);
    assert.equal(effExact.rules.duplicateWindowSteps, 48);
    assert.equal(effSan.rules.largeFileMaxLines, 4000);

    // Global remains unaffected
    const effOther = loadEffectiveConfig({ platform: "antigravity", sessionId: "conv-other", now });
    assert.equal(effOther.rules.largeFileMaxLines, 500);
    assert.equal(effOther.hooks.rtkRewrite, true);

    // Null unsets a single field in session override
    const partial = saveSessionOverride(
      { platform: "antigravity", sessionId: "conv/1:special" },
      { rules: { largeFileMaxLines: null } },
      { now }
    );
    assert.equal(partial.effectiveConfig.rules.largeFileMaxLines, 500);
    assert.equal(partial.effectiveConfig.hooks.rtkRewrite, false);

    // Master kill-switch disables all hook/rule evaluation helpers
    saveSessionOverride(
      { platform: "antigravity", sessionId: "conv/1:special" },
      { rules: { enabled: false } },
      { now }
    );
    const paused = loadEffectiveConfig({ platform: "antigravity", sessionId: "conv/1:special", now });
    assert.equal(areRulesEnabled(paused), false);
    assert.equal(shouldRunHook(paused, "sessionBrief"), false);
    assert.equal(getReadGuardPolicy(paused).active, false);

    // 7-day TTL auto-prunes expired session overrides
    assert.equal(getSessionOverride("antigravity", "conv/1:special", { now: now + SESSION_OVERRIDE_TTL_MS + 1000 }), null);

    clearSessionOverride({ platform: "antigravity", sessionId: "conv/1:special" }, { now });
    assert.equal(getSessionOverride("antigravity", "conv/1:special", { now }), null);

    // Active session tracking & latest resolution
    touchActiveSession("antigravity", "s-older", { now: now - 5000 });
    touchActiveSession("antigravity", "s-newer", { now });
    assert.equal(resolveLatestSessionId("antigravity", { now }), "s-newer");
    assert.equal(listActiveSessions({ now }).length, 2);
  } finally {
    env.cleanup();
  }
});

test("HTTP API manages /api/session-overrides and exposes knownSessions in /api/overview", async () => {
  const env = withTempEnv();
  const handler = createApiHandler();
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    saveConfig({ qdrantUrl: "http://127.0.0.1:19999" });
    touchActiveSession("antigravity", "sess-http-1");

    let res = await fetch(`${baseUrl}/session-overrides`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sessionKey: "antigravity:sess-http-1",
        overrides: { rules: { largeFileMaxLines: 4000 }, hooks: { rtkRewrite: false } },
      }),
    });
    assert.equal(res.status, 200);
    const putData = await res.json();
    assert.equal(putData.effectiveConfig.rules.largeFileMaxLines, 4000);
    assert.equal(putData.effectiveConfig.hooks.rtkRewrite, false);

    res = await fetch(`${baseUrl}/session-overrides/effective?session_key=${encodeURIComponent("antigravity:sess-http-1")}`);
    assert.equal(res.status, 200);
    const effData = await res.json();
    assert.equal(effData.overrides.rules.largeFileMaxLines, 4000);

    res = await fetch(`${baseUrl}/overview`);
    assert.equal(res.status, 200);
    const ov = await res.json();
    assert.ok(ov.sessionOverrides["antigravity:sess-http-1"]);
    const known = ov.knownSessions.find((s) => s.key === "antigravity:sess-http-1");
    assert.ok(known);
    assert.equal(known.hasOverrides, true);

    res = await fetch(`${baseUrl}/session-overrides/reset`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionKey: "antigravity:sess-http-1" }),
    });
    assert.equal(res.status, 200);
    const resetData = await res.json();
    assert.equal(resetData.cleared, true);
    assert.equal(resetData.sessionOverrides["antigravity:sess-http-1"], undefined);
  } finally {
    await new Promise((r) => server.close(r));
    env.cleanup();
  }
});

test("Antigravity hooks enforce custom line threshold, per-session RTK disable, and rules kill-switch", () => {
  const env = withTempEnv();
  try {
    const ws = path.join(env.tmp, "ws-rules");
    fs.mkdirSync(ws, { recursive: true });
    addPolicyRule(ws, false);

    const file600 = path.join(ws, "medium.js");
    const file4100 = path.join(ws, "huge4100.js");
    fs.writeFileSync(file600, Array.from({ length: 600 }, (_, i) => `export const m${i} = ${i};`).join("\n"), "utf8");
    fs.writeFileSync(file4100, Array.from({ length: 4100 }, (_, i) => `export const h${i} = ${i};`).join("\n"), "utf8");

    saveConfig({ qdrantUrl: "http://127.0.0.1:19999", hooks: { readGuard: true, bashReadGuard: true, rtkRewrite: true } });

    const runRead = (convId, target) =>
      JSON.parse(
        execFileSync(process.execPath, [path.join(AGY_DIR, "scripts/pre_read_guard.mjs")], {
          input: JSON.stringify({ conversationId: convId, stepIdx: 1, toolCall: { args: { Path: target } } }),
          encoding: "utf8",
        })
      );

    const runCmd = (convId, cmd) =>
      JSON.parse(
        execFileSync(process.execPath, [path.join(AGY_DIR, "scripts/pre_run_command.mjs")], {
          input: JSON.stringify({ conversationId: convId, stepIdx: 1, toolCall: { args: { CommandLine: cmd, Cwd: ws } } }),
          encoding: "utf8",
        })
      );

    // Default 400-line threshold blocks 600-line file
    assert.equal(runRead("sess-default", file600).decision, "deny");

    // Session A sets largeFileMaxLines=4000 and disables rtkRewrite
    saveSessionOverride(
      { platform: "antigravity", sessionId: "sess-a" },
      { rules: { largeFileMaxLines: 4000 }, hooks: { rtkRewrite: false } }
    );
    assert.equal(runRead("sess-a", file600).decision, "allow");
    const blocked4100 = runRead("sess-a", file4100);
    assert.equal(blocked4100.decision, "deny");
    assert.match(blocked4100.reason, /4100 lines > 4000/);

    // Session A leaves command untouched; Session B still rewrites/wraps noisy command
    const cmdA = runCmd("sess-a", "npx vitest run");
    assert.equal(cmdA.decision, "allow");
    assert.equal(cmdA.overwrite, undefined);

    const cmdB = runCmd("sess-b", "npx vitest run");
    assert.equal(cmdB.decision, "allow");
    assert.ok(cmdB.overwrite?.CommandLine);

    // Session C disables all rules via master kill-switch
    saveSessionOverride({ platform: "antigravity", sessionId: "sess-c" }, { rules: { enabled: false } });
    assert.equal(runRead("sess-c", file4100).decision, "allow");
    assert.equal(runCmd("sess-c", "npx vitest run").overwrite, undefined);
  } finally {
    env.cleanup();
  }
});

test("configure_team_memory MCP tool updates global and per-session rules/RTK in agy and codex", async () => {
  const env = withTempEnv();
  try {
    saveConfig({ qdrantUrl: "http://127.0.0.1:19999" });
    touchActiveSession("antigravity", "agy-conv-42");

    const callMcp = (serverScript, toolArgs, extraEnv = {}) =>
      new Promise((resolve, reject) => {
        const proc = spawn(process.execPath, [serverScript], {
          stdio: ["pipe", "pipe", "pipe"],
          env: { ...process.env, ...extraEnv },
        });
        let out = "";
        let err = "";
        proc.stdout.on("data", (d) => (out += d.toString("utf8")));
        proc.stderr.on("data", (d) => (err += d.toString("utf8")));
        proc.on("close", (code) => {
          if (code !== 0) return reject(new Error(`exit ${code}: ${err}`));
          const lines = out.trim().split("\n").map((l) => JSON.parse(l));
          const callRes = lines.find((m) => m.id === 2);
          resolve(JSON.parse(callRes.result.content[0].text));
        });
        proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }) + "\n");
        proc.stdin.write(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: { name: "configure_team_memory", arguments: toolArgs },
          }) + "\n"
        );
        proc.stdin.end();
      });

    // Global change via agy MCP
    const agyGlobal = await callMcp(path.join(AGY_DIR, "bin/mcp-server.mjs"), {
      scope: "global",
      large_file_max_lines: 1500,
      rtk_enabled: false,
    });
    assert.equal(agyGlobal.scope, "global");
    assert.equal(agyGlobal.effectiveConfig.rules.largeFileMaxLines, 1500);
    assert.equal(agyGlobal.effectiveConfig.hooks.rtkRewrite, false);

    // Session override via agy MCP auto-resolving latest active session (when env var not set)
    const agySess = await callMcp(
      path.join(AGY_DIR, "bin/mcp-server.mjs"),
      {
        scope: "session",
        large_file_max_lines: 4000,
        rtk_enabled: true,
        rules_enabled: false,
      },
      { ANTIGRAVITY_CONVERSATION_ID: "" }
    );
    assert.equal(agySess.scope, "session");
    assert.equal(agySess.sessionId, "agy-conv-42");
    assert.equal(agySess.sessionIdSource, "latest_active");
    assert.equal(agySess.effectiveConfig.rules.largeFileMaxLines, 4000);
    assert.equal(agySess.effectiveConfig.hooks.rtkRewrite, true);
    assert.equal(agySess.effectiveConfig.rules.enabled, false);
    // Global stays untouched at 1500
    assert.equal(agySess.config.rules.largeFileMaxLines, 1500);

    // Reset session back to global
    const agyReset = await callMcp(path.join(AGY_DIR, "bin/mcp-server.mjs"), {
      scope: "session",
      session_id: "agy-conv-42",
      reset_session: true,
    });
    assert.equal(agyReset.reset, true);
    assert.equal(agyReset.sessionOverrides, null);
    assert.equal(agyReset.effectiveConfig.rules.largeFileMaxLines, 1500);

    // Codex MCP using CODEX_THREAD_ID env var — Codex inherits default 400 (unaffected by Antigravity's 1500)
    const codexSess = await callMcp(
      path.join(CODEX_DIR, "bin/mcp-server.mjs"),
      { scope: "session", large_file_max_lines: 0 },
      { CODEX_THREAD_ID: "codex-thread-9" }
    );
    assert.equal(codexSess.sessionId, "codex-thread-9");
    assert.equal(codexSess.sessionIdSource, "env");
    assert.equal(codexSess.effectiveConfig.rules.largeFileBlock, false);
    assert.equal(codexSess.effectiveConfig.rules.largeFileMaxLines, 400);
  } finally {
    env.cleanup();
  }
});

test("per-harness config and lockedPlatform HTTP API enforce strict harness isolation", async () => {
  const env = withTempEnv();
  const handler = createApiHandler({ lockedPlatform: "dsh" });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    saveConfig({ qdrantUrl: "http://127.0.0.1:19999" });
    saveHarnessConfig("antigravity", { rules: { largeFileMaxLines: 2500 }, hooks: { rtkRewrite: false } });
    saveSessionOverride({ platform: "antigravity", sessionId: "agy-s1" }, { rules: { enabled: false } });
    saveSessionOverride({ platform: "dsh", sessionId: "dsh-s1" }, { rules: { largeFileMaxLines: 4000 } });
    touchActiveSession("antigravity", "agy-s1");
    touchActiveSession("dsh", "dsh-s1");
    recordEvent({ platform: "antigravity", sessionId: "agy-s1", event: "read_guard_large", tokensSavedEst: 500 });
    recordEvent({ platform: "dsh", sessionId: "dsh-s1", event: "rtk_compress", tokensSavedEst: 250 });

    // Changing DSH does not mutate Antigravity or Codex
    let res = await fetch(`${baseUrl}/config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rules: { enabled: false, largeFileMaxLines: 800 }, hooks: { rtkRewrite: false } }),
    });
    assert.equal(res.status, 200);
    const putCfg = await res.json();
    assert.equal(putCfg.platform, "dsh");
    assert.equal(putCfg.config.rules.enabled, false);
    assert.equal(putCfg.config.rules.largeFileMaxLines, 800);
    assert.equal(loadPlatformConfig("antigravity").rules.largeFileMaxLines, 2500);
    assert.equal(loadPlatformConfig("antigravity").rules.enabled, true);
    assert.equal(loadPlatformConfig("codex").rules.largeFileMaxLines, 400);

    // Overview and telemetry on lockedPlatform=dsh only expose DSH
    res = await fetch(`${baseUrl}/overview`);
    assert.equal(res.status, 200);
    const ov = await res.json();
    assert.equal(ov.lockedPlatform, "dsh");
    assert.equal(ov.platformConfigs, undefined);
    assert.equal(ov.config.platforms, undefined);
    assert.deepEqual(Object.keys(ov.sessionOverrides), ["dsh:dsh-s1"]);
    assert.ok(ov.knownSessions.every((s) => s.platform === "dsh"));
    assert.ok(ov.telemetrySessions.every((s) => s.platform === "dsh"));

    // Cross-harness access is rejected with 403
    assert.equal((await fetch(`${baseUrl}/config?platform=antigravity`)).status, 403);
    assert.equal(
      (
        await fetch(`${baseUrl}/config`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ platform: "antigravity", rules: { enabled: false } }),
        })
      ).status,
      403
    );
    assert.equal((await fetch(`${baseUrl}/telemetry?platform=antigravity`)).status, 403);
    assert.equal(
      (await fetch(`${baseUrl}/session-overrides/effective?session_key=${encodeURIComponent("antigravity:agy-s1")}`)).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/session-overrides`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionKey: "antigravity:agy-s1", overrides: { rules: { enabled: false } } }),
        })
      ).status,
      403
    );

    resetHarnessConfig("dsh");
    assert.equal(loadPlatformConfig("dsh").rules.largeFileMaxLines, 400);
    assert.equal(loadPlatformConfig("antigravity").rules.largeFileMaxLines, 2500);
  } finally {
    await new Promise((r) => server.close(r));
    env.cleanup();
  }
});

test("two repos same origin: independent indexing, shared memory, canonicalPaths preference", async () => {
  const qCheck = await qdrantHealth(loadConfig());
  if (!qCheck.ok) return;

  const env = withTempEnv();
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  const codeCol = `test_two_repo_code_${suffix}`;
  const memCol = `test_two_repo_mem_${suffix}`;

  let cfg;
  try {
    cfg = saveConfig({
      qdrantUrl: "http://127.0.0.1:6333",
      codeCollection: codeCol,
      memoryCollection: memCol,
      embedProvider: "builtin",
      embedDim: 128,
    });

    const { execFileSync: exec } = await import("node:child_process");

    const repoA = path.join(env.tmp, "repoA");
    const repoB = path.join(env.tmp, "repoB");
    const sharedContent = [
      "export function alpha() { return 'alpha-original'; }",
      "",
      "export function beta() { return 'beta-original'; }",
      "",
    ].join("\n");

    for (const repo of [repoA, repoB]) {
      fs.mkdirSync(repo);
      exec("git", ["init", "-q"], { cwd: repo });
      exec("git", ["remote", "add", "origin", "https://example.org/team/shop.git"], { cwd: repo });
      fs.writeFileSync(path.join(repo, "shared.ts"), sharedContent);
    }
    addPolicyRule(env.tmp, false);

    // Index both repos
    const idxA = await indexRepo(repoA, cfg);
    assert.ok(idxA.files_indexed >= 1, "repoA should have indexed at least one file");

    const idxB = await indexRepo(repoB, cfg);
    assert.ok(idxB.files_indexed >= 1, "repoB should have indexed at least one file");

    // Edit repoA: replace alpha with gamma
    fs.writeFileSync(
      path.join(repoA, "shared.ts"),
      [
        "export function gamma() { return 'gamma-new'; }",
        "",
        "export function beta() { return 'beta-original'; }",
        "",
      ].join("\n")
    );

    assert.deepEqual((await searchCode(repoA, "alpha", 5, cfg)).results, []);
    const idxA2 = await indexRepo(repoA, cfg);
    assert.ok(idxA2.files_indexed >= 1, "repoA re-index should process changed file");
    const names = async repo => (await searchCode(repo, "alpha", 5, cfg)).results.map(r => r.symbol_name).sort();
    assert.deepEqual(await names(repoA), ["beta", "gamma"]);
    assert.deepEqual(await names(repoB), ["alpha", "beta"]);
    fs.unlinkSync(path.join(repoA, "shared.ts"));
    const { indexFile } = await import("./store.js");
    await indexFile(repoA, "shared.ts", cfg);
    assert.deepEqual(await names(repoB), ["alpha", "beta"]);

    // Shared memory: save from repoA, retrieve from repoB
    const mem = await saveMemory(
      { repoPath: repoA, content: "Shared architectural decision for cross-repo sync", kind: "decision" },
      cfg
    );
    assert.ok(mem.id, "memory should have an id");

    const memHitsFromB = await searchMemory({ repoPath: repoB, query: "cross-repo sync", topK: 5 }, cfg);
    assert.ok(
      Array.isArray(memHitsFromB.results) && memHitsFromB.results.some((m) => m.id === mem.id),
      "repoB should retrieve shared memory saved from repoA"
    );

    // Add duplicate copies of shared.ts in repoB under different paths
    const dupDir1 = path.join(repoB, "lib");
    fs.mkdirSync(dupDir1);
    fs.writeFileSync(path.join(dupDir1, "shared.ts"), sharedContent);
    // Re-index repoB with duplicates
    await indexRepo(repoB, cfg);

    // Test canonicalPaths preference: prefer the root-level file
    const cfgCanonical = { ...cfg, retrieval: { canonicalPaths: ["shared.ts"] } };
    const hitsCanonical = await searchCode(repoB, "alpha", 10, cfgCanonical);
    assert.deepEqual(hitsCanonical.results.map(r => r.file_path), ["shared.ts", "shared.ts"]);
    const explicit = await searchCode(repoB, "lib/shared.ts alpha", 10, cfgCanonical);
    assert.deepEqual(explicit.results.map(r => r.file_path), ["lib/shared.ts", "lib/shared.ts"]);
  } finally {
    // Cleanup: delete collections even on errors
    try { await deleteCollection(cfg, codeCol); } catch (_) {}
    try { await deleteCollection(cfg, memCol); } catch (_) {}
    env.cleanup();
  }
});

test("graph resolves imported, forward, recursive and callback calls without Qdrant", async t => {
  const { graphQuery, exploreCode } = await import("./graph.js");
  const { getCacheDir } = await import("./config.js");
  const runtime = path.join(getCacheDir(), "graph-runtime");
  if (!fs.existsSync(path.join(runtime, "node_modules/typescript/lib/typescript.js"))) {
    return t.skip("Optional local TypeScript graph runtime unavailable");
  }
  const env = withTempEnv();
  try {
    fs.mkdirSync(env.cacheDir, {recursive:true});
    fs.symlinkSync(runtime, path.join(env.cacheDir, "graph-runtime"), "dir");
    const repo = path.join(env.tmp, "fixture");
    fs.mkdirSync(repo);
    const args = {repo_path:repo, query:"target"};
    await assert.rejects(graphQuery(args), /allowlisted/);
    addPolicyRule(repo);
    fs.writeFileSync(path.join(repo, "a.ts"), 'import {target as t} from "./b";\nexport function run(){t();later();}\nfunction later(){[0].map(()=>t())}');
    const file = path.join(repo, "b.ts");
    fs.writeFileSync(file, "export function target(){target()}");
    const data = await graphQuery(args, true);
    assert.equal(data.focus.file,"b.ts");
    assert.deepEqual(data.callers.map(n=>n.name).sort(), ["later › callback","run","target"]);
    assert.equal(data.impact,2);
    assert.match(data.source,/function target/);
    const agent = await graphQuery({...args,query:"run"});
    assert.match(agent.source, /2: .*function run/);
    assert.deepEqual(agent.callees.map(n=>n.name).sort(),["later","target"]);
    const phrase = await graphQuery({...args,query:"do we use target"});
    assert.equal(phrase.focus.name,"target");
    assert.equal(phrase.focus.file,"b.ts");
    const panelFile = path.join(repo,"target-panel.ts");
    fs.writeFileSync(panelFile, "export function run(){}");
    const ranked = await graphQuery({...args,query:"target search"});
    assert.equal(ranked.focus.name,"target");
    assert.equal(ranked.focus.file,"b.ts");
    fs.unlinkSync(panelFile);
    const byFile = await graphQuery({...args,query:"b.ts"});
    assert.equal(byFile.focus.file,"b.ts");
    const longFile = path.join(repo,"long.ts");
    fs.writeFileSync(longFile, ["export function bigFn() {", ...Array.from({length:70},(_,i)=>`  const v${i} = ${i};`), "}"].join("\n"));
    const longRes = await graphQuery({...args,query:"bigFn"});
    assert.equal(longRes.sourceTruncated,true);
    assert.equal(longRes.source.split("\n").length,60);
    assert.match(longRes.source, /^1: export function bigFn/);
    fs.unlinkSync(longFile);
    const meta = {platform:"codex",sessionId:"fixture-session"};
    assert.equal(readTelemetry().summary.graphSearches,0);
    await exploreCode(args,meta);
    await exploreCode({...args,query:"run"},meta);
    await exploreCode({...args,query:"missing"},meta);
    const usage = readTelemetry({sessionId:"codex:fixture-session"});
    assert.equal(usage.summary.graphSearches,2);
    assert.equal(usage.summary.graphAttempts,3);
    assert.deepEqual(usage.summary.graphPlatforms,["codex"]);
    assert.equal(usage.summary.graphReadsSavedEst,2);
    assert.equal(usage.summary.tokensSavedEst,0);
    assert.equal(usage.platforms[0].platform,"codex");
    assert.ok(!JSON.stringify(usage.recentEvents).includes("a.ts"));
    fs.writeFileSync(path.join(repo,"a.ts"),"export function run(){}");
    const refreshed = await exploreCode(args,meta);
    assert.equal(readTelemetry().summary.graphSearches,3);
    assert.deepEqual(refreshed.callers.map(n=>n.name),["target"]);
    assert.equal(refreshed.impact,0);
    fs.utimesSync(file,1,1);
    assert.equal((await graphQuery(args)).focus.name,"target");
    const added = path.join(repo,"added.ts");
    fs.writeFileSync(added,'import {target} from "./b"; export function newlyAdded(){target()}');
    const [a,b] = await Promise.all([graphQuery(args),graphQuery(args)]);
    assert.equal(a.built,b.built);
    assert.ok(a.callers.some(n=>n.name==="newlyAdded"));
    assert.deepEqual(await graphQuery({...args,action:"watch",built:a.built},true),{unchanged:true});
    fs.unlinkSync(added);
    const after = await graphQuery({...args,id:a.focus.id,built:a.built,symbol:"target",sourceFile:"b.ts"},true);
    assert.equal(after.focus.name,"target");
    assert.deepEqual(after.callers.map(n=>n.name),["target"]);
    const net = await graphQuery({action:"network",repo_path:repo,id:after.focus.id},true);
    assert.ok(net.nodes.some(n => n.id === after.focus.id && n.name === "target"));
    assert.ok(Array.isArray(net.edges) && net.groups.length >= 1);
    assert.equal(net.totalNodes, net.nodes.length);
  } finally { env.cleanup(); }
});

test("graph suggest scopes path autocomplete to allowlisted workspaces and dashboard script compiles", async () => {
  const { graphQuery } = await import("./graph.js");
  const env = withTempEnv();
  try {
    const wsRaw = path.join(env.tmp, "ws");
    fs.mkdirSync(path.join(wsRaw, "alpha-app", ".git"), { recursive: true });
    fs.mkdirSync(path.join(wsRaw, "beta-lib"), { recursive: true });
    fs.mkdirSync(path.join(env.tmp, "secret-outside"), { recursive: true });
    const ws = fs.realpathSync(wsRaw);
    const appDir = path.join(ws, "alpha-app");
    const otherDir = path.join(ws, "beta-lib");
    const outsideDir = fs.realpathSync(path.join(env.tmp, "secret-outside"));
    addPolicyRule(ws, false);

    const all = await graphQuery({ action: "suggest", input: "" }, true);
    assert.ok(all.suggestions.some(s => s.path === ws && s.kind === "workspace"));
    assert.ok(all.suggestions.some(s => s.path === appDir && s.kind === "repo"));
    assert.ok(!all.suggestions.some(s => s.path === outsideDir));

    const pref = await graphQuery({ action: "suggest", input: path.join(ws, "al") }, true);
    assert.ok(pref.suggestions.some(s => s.path === appDir && s.kind === "repo"));
    assert.ok(!pref.suggestions.some(s => s.path === otherDir));

    const blocked = await graphQuery({ action: "suggest", input: outsideDir + path.sep }, true);
    assert.deepEqual(blocked.suggestions, []);

    const html = renderConfigUiHtml("test");
    assert.match(html, /\.graph-mode-switch\b/);
    assert.match(html, /\.graph-suggest-menu\b/);
    assert.match(html, /buildNetworkCanvas/);
    const script = html.split("<script>")[1].split("</script>")[0];
    assert.doesNotThrow(() => new Function(script));
  } finally { env.cleanup(); }
});

test("overview shows savings and context cost without session diagnostics", () => {
  const script = renderConfigUiHtml().split("<script>")[1].split("</script>")[0];
  const panel = {};
  const run = new Function("document","tel",script.slice(0,script.lastIndexOf("toggleAuto();")) +
    "state.overview={};state.telemetry=tel;renderPanel();");
  const view = tel => {
    run({getElementById:()=>panel},tel);
    assert.doesNotMatch(panel.innerHTML,/Latency|Reset Stats|Operation Breakdown|Reads Blocked/);
    return panel.innerHTML;
  };
  assert.match(view({summary:{netTokensSavedEst:85,tokensSavedEst:100,emittedContextTokensEst:15},
    savingsBreakdown:[{key:"rtk",tokens:100}]}),/85[\s\S]+100[\s\S]+15[\s\S]+Command compression[\s\S]+100.0%/);
  assert.match(view({summary:{netTokensSavedEst:-20,emittedContextTokensEst:20}}),/extra tokens used/);
  assert.match(view({}),/Savings will appear/);
});

test("overview counts successful memory deliveries and unique graph files in the selected scope", () => {
  const env = withTempEnv();
  try {
    const base = {platform:"codex",sessionId:"first",repoId:"shop"};
    for (const [event,detail] of [
      ["session_start","3 memories loaded"],["get_repo_context","1 memories"],
      ["search_memory",'4 hits for "preferences"'],["memory_hints","prompt · 2 results"],
      ["session_start","0 memories loaded"],["get_repo_context","0 memories"],
      ["search_memory",'0 hits for "7 hits"'],["save_memory","3 memories"],
      ["auto_search_memory","5 hits"],["memory_hints","prompt · 0 results"]
    ]) recordEvent({...base,event,detail});
    recordEvent({...base,event:"search_memory",detail:"2 hits",ok:false});
    const graph = {...base,event:"graph_search",graphFiles:["one","one","two"]};
    recordEvent(graph);
    recordEvent({...graph,repoId:"other"});
    recordEvent({...graph,sessionId:"second"});
    recordEvent({...graph,platform:"opencode"});
    recordEvent({...graph,graphFiles:["failed"],ok:false});
    assert.equal(readTelemetry().summary.sharedMemoryUses,4);
    assert.equal(readTelemetry().summary.graphReadsSavedEst,8);
    assert.equal(readTelemetry({platform:"codex"}).summary.graphReadsSavedEst,6);
    assert.equal(readTelemetry({sessionId:"codex:first"}).summary.graphReadsSavedEst,4);
    assert.equal(readTelemetry({platform:"opencode"}).summary.sharedMemoryUses,0);
  } finally {env.cleanup();}
});

test("memory reuse counts distinct delivered records across real platforms within a repository", () => {
  const env = withTempEnv();
  try {
    const base = {repoId:"shop",sessionId:"alpha",platform:"codex",event:"search_memory"};
    recordEvent({...base,detail:"1 hits for older telemetry"});
    assert.equal(readTelemetry().summary.crossPlatformMemories,null);
    const memoryIds = ["11111111-one","11111111-two"];
    recordEvent({...base,memoryIds});
    recordEvent({...base,memoryIds});
    recordEvent({...base,platform:"unknown",memoryIds});
    recordEvent({...base,platform:"dsh",memoryIds,ok:false});
    recordEvent({...base,platform:"opencode",repoId:"elsewhere",memoryIds});
    assert.equal(readTelemetry().summary.crossPlatformMemories,0);
    recordEvent({...base,platform:"opencode",memoryIds:[memoryIds[0]],event:"memory_hints"});
    recordEvent({...base,platform:"zcode",memoryIds:[memoryIds[0]],event:"session_start"});
    const report = readTelemetry({platform:"codex",sessionId:"codex:alpha"});
    assert.equal(report.summary.crossPlatformMemories,1);
    assert.equal(report.summary.sharedMemoryUses,3);
    assert.deepEqual(report.summary.memoryPlatformGroups, [
      {platforms:["codex","opencode","zcode"],count:1}
    ]);
    recordEvent({...base,platform:"antigravity",memoryIds:[memoryIds[1]]});
    const mixed = readTelemetry({platform:"codex"}).summary;
    assert.equal(mixed.crossPlatformMemories,2);
    assert.equal(mixed.memoryPlatformGroups.length,2);
    assert.deepEqual(readTelemetry({platform:"antigravity"}).summary.memoryPlatformGroups,
      [{platforms:["codex","antigravity"],count:1}]);
    assert.ok(!JSON.stringify(report).includes("memoryKeys"));
    assert.ok(!fs.readFileSync(path.join(env.cacheDir,"telemetry.jsonl"),"utf8").includes(memoryIds[0]));
  } finally {env.cleanup();}
});

test("session scope follows the latest real session and hides opaque IDs", async () => {
  const { sessionPicker } = await import("./savings-home.js");
  const env = withTempEnv();
  try {
    const platform = "codex";
    const event = { platform, event:"rtk_compress",tokensSavedEst:10 };
    recordEvent({...event,sessionId:"opaque-old"});
    await new Promise(resolve=>setTimeout(resolve,5));
    recordEvent({...event,sessionId:"opaque-new",tokensSavedEst:20});
    recordEvent({...event,sessionId:"mcp"});
    recordEvent({...event,sessionId:"default"});
    recordEvent({...event,sessionId:"unrelated",platform:"opencode"});
    const latest = readTelemetry({platform,latest:true});
    assert.equal(latest.currentSession.sessionId,"opaque-new");
    assert.equal(latest.summary.netTokensSavedEst,20);
    assert.equal(readTelemetry({platform}).summary.netTokensSavedEst,50);
    const all = sessionPicker(readTelemetry(),{},String);
    assert.match(all,/disabled/);
    assert.doesNotMatch(all,/Latest session|opaque/);
    const filtered = sessionPicker(latest,{selectedPlatform:platform,latest:true},String);
    assert.match(filtered,/selected>Latest session/);
    assert.doesNotMatch(filtered,/opaque|disabled/);
  } finally {env.cleanup();}
});

test("overview names the platforms that recalled the same memories", async () => {
  const {savingsHome} = await import("./savings-home.js");
  const view = (count, groups) => savingsHome({summary:{
    sharedMemoryUses:120, crossPlatformMemories:count, memoryPlatformGroups:groups
  }}, {}, String, n=>String(n||0));
  const pair = {platforms:["codex","antigravity"],count:2};
  assert.match(view(2,[pair]),/All platforms · All repositories[\s\S]*Codex and Antigravity/);
  assert.match(view(2,[pair]),/120 recalls/);
  assert.match(view(2,[pair]),/>2<\/b> memories reused across platforms/);
  const other = {platforms:["codex","opencode"],count:1};
  assert.match(view(3,[pair,other]),/3<\/b> memories reused across platforms[\s\S]*Codex and OpenCode/);
  assert.match(view(0,[]),/No memories recalled on multiple platforms/);
  assert.match(view(null,[]),/New recalls/);
});

test("runtime status detects a changed plugin and reports only the requested platform", async () => {
  const env = withTempEnv();
  try {
    const {registerRuntime,runtimeStatus} = await import("./runtime.js");
    const {pathToFileURL} = await import("node:url");
    const entry = path.join(env.tmp,"index.js");
    fs.mkdirSync(path.join(env.tmp,"core"));
    for (const name of ["runtime","store","graph","telemetry"]) {
      fs.writeFileSync(path.join(env.tmp,"core",name+".js"),"");
    }
    fs.writeFileSync(path.join(env.tmp,"package.json"),JSON.stringify({version:"1.2.3"}));
    fs.writeFileSync(entry,"// initial");
    registerRuntime("dsh",pathToFileURL(entry),[{name:"team_memory_explore_code"}]);
    assert.deepEqual(runtimeStatus("codex"),[]);
    const [live] = runtimeStatus("dsh");
    assert.equal(live.version,"1.2.3");
    assert.equal(live.graph,true);
    assert.equal(live.restart,false);
    fs.appendFileSync(entry," updated");
    assert.equal(runtimeStatus("dsh")[0].restart,true);
  } finally { env.cleanup(); }
});

test("historical recalls stay visible without inventing shared identities", async () => {
  const env = withTempEnv();
  try {
    const {savingsHome} = await import("./savings-home.js");
    recordEvent({platform:"dsh",sessionId:"x",event:"get_repo_context",detail:"2 memories"});
    const report = readTelemetry({platform:"dsh",latest:true});
    assert.equal(report.summary.untrackableRecalls,1);
    assert.equal(report.summary.trackableRecalls,0);
    assert.equal(report.summary.crossPlatformMemories,null);
    const view = savingsHome(report,{selectedPlatform:"dsh",latest:true},String,String);
    assert.match(view,/DeepSeek · Latest session · All repositories/);
    assert.match(view,/1 recall lacks tracking data/);
  } finally {env.cleanup();}
});

test("truncated briefs never credit another memory with the same display prefix", async () => {
  const {deliveredMemoryIds} = await import("./store.js");
  const memories = ["12345678-one","12345678-two"].map(id=>({id,kind:"decision"}));
  const brief = "repo\nActive memories:\n- [decision] (12345678) first\n- [decision] (12345678) ";
  assert.deepEqual(deliveredMemoryIds(brief, memories),[memories[0].id]);
});

test("serveHtmlAtUi serves the shared dashboard configured with a custom apiPrefix", async () => {
  const env = withTempEnv();
  const prefix = "/api/dshqdrant-teammemory";
  const handler = createApiHandler({
    apiPrefix: prefix,
    uiTitle: "dshqdrant-teamMemory",
    serveHtmlAtUi: true,
    lockedPlatform: "dsh",
  });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}${prefix}/ui?tab=live&session=dsh:s1`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/html/);
    const html = await res.text();
    assert.ok(html.includes(`const API_BASE = ${JSON.stringify(prefix)};`));
    assert.ok(html.includes("fetch(API_BASE + path, init)"));
    assert.doesNotMatch(html, /fetch\('\/api' \+ path/);
    assert.match(html, /Code Graph/);
    assert.match(html, /Running plugins/);
    assert.match(html, /function savingsHome\(/);
    assert.match(html, /function graphPanel\(/);
    assert.match(html, /pinnedSession/);
  } finally {
    await new Promise((r) => server.close(r));
    env.cleanup();
  }
});
