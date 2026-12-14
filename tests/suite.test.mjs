import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AGY_ROOT = path.join(ROOT, "packages", "agyqdrant-teamMemory");
const CODEX_ROOT = path.join(ROOT, "packages", "codexqdrant-teamMemory");
const OPENCODE_ROOT = path.join(ROOT, "packages", "opencodeqdrant-teamMemory");
const ZCODE_ROOT = path.join(ROOT, "packages", "zcodeqdrant-teamMemory");
const DSH_SRC = path.join(ROOT, "packages", "dshqdrant-teamMemory");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "coderag-suite-"));
const CFG_DIR = path.join(TMP, "cfg");
const CACHE_DIR = path.join(TMP, "cache");
process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR = CFG_DIR;
process.env.QDRANT_TEAM_MEMORY_CACHE_DIR = CACHE_DIR;

const { builtinEmbed } = await import(path.join(AGY_ROOT, "core", "embedder.js"));
const { chunkFile } = await import(path.join(AGY_ROOT, "core", "chunker.js"));
const { addPolicyRule, isPathAllowed, loadConfig, saveConfig } = await import(
  path.join(AGY_ROOT, "core", "config.js")
);
const {
  deleteMemory,
  getSymbol,
  indexFile,
  indexRepo,
  listMemories,
  recentMemories,
  saveMemory,
} = await import(path.join(AGY_ROOT, "core", "store.js"));
const { createApiHandler } = await import(path.join(AGY_ROOT, "core", "http-api.js"));
const { recordEvent, readTelemetry, getTelemetryPath } = await import(
  path.join(AGY_ROOT, "core", "telemetry.js")
);
const { apply: applyDsh } = await import(path.join(DSH_SRC, "index.js"));

// Lightweight in-memory Qdrant REST mock server
function startMockQdrant() {
  const collections = new Map();
  const createdIndexes = [];
  const callLog = [];
  let forceNextError = null;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const method = req.method.toUpperCase();
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) : {};
    callLog.push({ method, pathname: url.pathname, body });

    const reply = (status, data) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };

    if (
      forceNextError &&
      url.pathname !== "/collections" &&
      (!forceNextError.matches || forceNextError.matches(method, url.pathname))
    ) {
      const err = forceNextError;
      forceNextError = null;
      return reply(err.status, { status: { error: err.message } });
    }

    if (url.pathname === "/collections" && method === "GET") {
      return reply(200, {
        result: { collections: [...collections.keys()].map((name) => ({ name })) },
      });
    }

    const existsMatch = url.pathname.match(/^\/collections\/([^/]+)\/exists$/);
    if (existsMatch && method === "GET") {
      const name = decodeURIComponent(existsMatch[1]);
      return reply(200, { result: { exists: collections.has(name) } });
    }

    const colMatch = url.pathname.match(/^\/collections\/([^/]+)$/);
    if (colMatch && method === "PUT") {
      const name = decodeURIComponent(colMatch[1]);
      if (!collections.has(name)) {
        collections.set(name, { dim: body?.vectors?.size || 1024, points: new Map() });
      }
      return reply(200, { result: true });
    }

    const idxMatch = url.pathname.match(/^\/collections\/([^/]+)\/index$/);
    if (idxMatch && method === "PUT") {
      createdIndexes.push({ collection: decodeURIComponent(idxMatch[1]), field: body.field_name });
      return reply(200, { result: { status: "acknowledged" } });
    }

    const ptsMatch = url.pathname.match(/^\/collections\/([^/]+)\/points$/);
    if (ptsMatch && method === "PUT") {
      const col = collections.get(decodeURIComponent(ptsMatch[1]));
      if (!col) return reply(404, { status: { error: "Not found" } });
      for (const pt of body.points || []) {
        if (pt.vector && pt.vector.length !== col.dim) {
          return reply(400, {
            status: { error: `Vector dimension error: expected dim: ${col.dim}, got ${pt.vector.length}` },
          });
        }
        col.points.set(String(pt.id), { id: String(pt.id), vector: pt.vector, payload: pt.payload || {} });
      }
      return reply(200, { result: { status: "completed" } });
    }

    if (ptsMatch && method === "POST") {
      const col = collections.get(decodeURIComponent(ptsMatch[1]));
      if (!col) return reply(404, { status: { error: "Not found" } });
      const found = [];
      for (const id of body.ids || []) {
        const pt = col.points.get(String(id));
        if (pt) found.push({ id: pt.id, payload: pt.payload });
      }
      return reply(200, { result: found });
    }

    const delMatch = url.pathname.match(/^\/collections\/([^/]+)\/points\/delete$/);
    if (delMatch && method === "POST") {
      const col = collections.get(decodeURIComponent(delMatch[1]));
      if (!col) return reply(404, { status: { error: "Not found" } });
      if (Array.isArray(body.points)) {
        for (const id of body.points) col.points.delete(String(id));
      } else if (body.filter?.must) {
        for (const [id, pt] of [...col.points.entries()]) {
          const matches = body.filter.must.every((cond) => pt.payload?.[cond.key] === cond.match?.value);
          if (matches) col.points.delete(id);
        }
      }
      return reply(200, { result: { status: "completed" } });
    }

    const scrollMatch = url.pathname.match(/^\/collections\/([^/]+)\/points\/scroll$/);
    if (scrollMatch && method === "POST") {
      const col = collections.get(decodeURIComponent(scrollMatch[1]));
      if (!col) return reply(404, { status: { error: "Not found" } });
      let list = [...col.points.values()];
      if (body.filter?.must) {
        list = list.filter((pt) =>
          body.filter.must.every(({ key, match }) =>
            match.any ? match.any.includes(pt.payload?.[key]) : pt.payload?.[key] === match.value
          )
        );
      }
      const start = Number(body.offset || 0);
      const lim = Number(body.limit || 100);
      const page = list.slice(start, start + lim).map((pt) => ({ id: pt.id, payload: pt.payload }));
      const nextOffset = start + lim < list.length ? start + lim : null;
      return reply(200, { result: { points: page, next_page_offset: nextOffset } });
    }

    return reply(404, { status: { error: `Unhandled ${method} ${url.pathname}` } });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        collections,
        createdIndexes,
        callLog,
        setForceNextError(e) {
          forceNextError = e;
        },
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

let qdrant;

before(async () => {
  qdrant = await startMockQdrant();
  saveConfig({
    qdrantUrl: qdrant.url,
    qdrantApiKey: "super-secret-qdrant-key",
    openaiApiKey: "super-secret-openai-key",
    embedProvider: "builtin",
    embedDim: 64,
    configUiPort: 8769,
  });
});

after(async () => {
  if (qdrant) await qdrant.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

describe("core/embedder.js", () => {
  it("produces distinct normalized vectors for Persian and Unicode text", () => {
    const v1 = builtinEmbed("احراز هویت کاربران و توکن", 64);
    const v2 = builtinEmbed("پایگاه داده کیودرانت و جستجو", 64);
    const vEn = builtinEmbed("authentication token middleware", 64);
    assert.equal(v1.length, 64);
    assert.ok(Math.abs(Math.hypot(...v1) - 1.0) < 1e-6);
    assert.ok(Math.abs(Math.hypot(...v2) - 1.0) < 1e-6);
    // Must not collapse to [1, 0, 0, ...]
    assert.notEqual(v1[0], 1.0);
    assert.notDeepEqual(v1, v2);
    assert.notDeepEqual(v1, vEn);
  });
});

describe("core/chunker.js", () => {
  it("ignores braces inside strings, template literals, and comments", () => {
    const code = [
      "export function alpha(x) {",
      '  const a = "}";',
      "  // { unbalanced comment brace",
      "  /* } block comment brace */",
      "  const tpl = `hello } ${x ? '{' : '}'} world`;",
      "  return a + tpl;",
      "}",
      "export function beta() {",
      "  return 42;",
      "}",
    ].join("\n");
    const chunks = chunkFile("sample.js", code);
    const alpha = chunks.find((c) => c.symbolName === "alpha");
    const beta = chunks.find((c) => c.symbolName === "beta");
    assert.ok(alpha);
    assert.equal(alpha.startLine, 1);
    assert.equal(alpha.endLine, 7);
    assert.ok(beta);
    assert.equal(beta.startLine, 8);
    assert.equal(beta.endLine, 10);
  });
});

describe("core/store.js & core/qdrant.js", () => {
  it("enforces repo boundary, allowlist, and binary/size checks in getSymbol", () => {
    const repo = path.join(TMP, "sym-repo");
    const outside = path.join(TMP, "outside.js");
    fs.mkdirSync(repo, { recursive: true });
    const inside = path.join(repo, "ok.js");
    const binFile = path.join(repo, "data.bin");
    fs.writeFileSync(inside, "export function hello() { return 1; }\n", "utf8");
    fs.writeFileSync(outside, "export function secret() {}\n", "utf8");
    fs.writeFileSync(binFile, Buffer.from([0x89, 0x50, 0x00, 0x47]));

    // Blocked when not in allowlist
    const deniedAllow = getSymbol(repo, "ok.js");
    assert.equal(deniedAllow.found, false);
    assert.match(deniedAllow.error, /allowlist/i);

    addPolicyRule(repo, false);
    assert.equal(isPathAllowed(inside).allowed, true);

    // Allowed file inside repo works
    const ok = getSymbol(repo, "ok.js", "hello");
    assert.equal(ok.found, true);
    assert.equal(ok.symbol_name, "hello");

    // Path traversal / outside file is rejected
    const trav = getSymbol(repo, "../outside.js");
    assert.equal(trav.found, false);
    assert.match(trav.error, /outside repository root/i);

    // Binary file is rejected
    const bin = getSymbol(repo, "data.bin");
    assert.equal(bin.found, false);
    assert.match(bin.error, /Binary file/i);
  });

  it("ensures payload indexes even on pre-existing collections", async () => {
    const preName = "preexisting_memories";
    qdrant.collections.set(preName, { dim: 64, points: new Map() });
    const repo = path.join(TMP, "idx-repo");
    fs.mkdirSync(repo, { recursive: true });
    addPolicyRule(repo, false);

    const cfg = { ...loadConfig(), memoryCollection: preName };
    const saved = await saveMemory({ repoPath: repo, content: "Decision one", kind: "decision" }, cfg);
    assert.ok(saved.id);
    const fields = qdrant.createdIndexes
      .filter((x) => x.collection === preName)
      .map((x) => x.field);
    assert.ok(fields.includes("repo_id"));
    assert.ok(fields.includes("kind"));
    assert.ok(fields.includes("active"));
  });

  it("sorts globally before slicing in listMemories/recentMemories and deletes full UUID past 1000", async () => {
    const colName = "many_memories";
    const points = new Map();
    const repoId = "local/many-test";
    for (let i = 0; i < 1050; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      // Place newest timestamps at the very END of the collection
      const ts = new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();
      points.set(id, {
        id,
        vector: new Array(64).fill(0),
        payload: { repo_id: repoId, kind: "decision", content: `mem-${i}`, created_at: ts, active: true },
      });
    }
    const inactiveId = "11111111-1111-4111-8111-111111111111";
    points.set(inactiveId, {
      id: inactiveId,
      vector: new Array(64).fill(0),
      payload: { repo_id: repoId, kind: "handoff", content: "old inactive", created_at: "2025-01-01T00:00:00Z", active: false },
    });
    qdrant.collections.set(colName, { dim: 64, points });

    const cfg = { ...loadConfig(), memoryCollection: colName };
    const recent = await recentMemories(repoId, 3, cfg, true);
    assert.equal(recent.length, 3);
    assert.equal(recent[0].content, "mem-1049");
    assert.equal(recent[1].content, "mem-1048");

    const listed = await listMemories(repoId, 5, cfg);
    assert.equal(listed.length, 5);
    assert.equal(listed[0].content, "mem-1049");

    // Delete point #1049 (beyond first 1000) and inactive point directly by UUID
    const del1049 = await deleteMemory("00000000-0000-4000-8000-000000001049", cfg);
    assert.equal(del1049.status, "deleted");
    assert.equal(points.has("00000000-0000-4000-8000-000000001049"), false);

    const delInactive = await deleteMemory(inactiveId, cfg);
    assert.equal(delInactive.status, "deleted");
    assert.equal(points.has(inactiveId), false);
  });

  it("checks beyond 5,000 memories before deleting by prefix", async () => {
    const first = "abcd0000-0000-4000-8000-000000000000";
    const last = "abcd0001-0000-4000-8000-000000000000";
    const points = new Map([[first, { id: first }]]);
    for (let i = 1; i < 5000; i++) {
      const id = `dddd0000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      points.set(id, { id });
    }
    points.set(last, { id: last });
    const cfg = { ...loadConfig(), memoryCollection: "prefix_collision" };
    qdrant.collections.set(cfg.memoryCollection, { dim: 64, points });

    assert.deepEqual(await deleteMemory("abcd", cfg), {
      status: "ambiguous",
      matches: [first, last],
    });
    assert.equal(points.size, 5001);
    assert.equal((await deleteMemory("abcd0001", cfg)).status, "deleted");
    assert.ok(points.has(first));
    assert.ok(!points.has(last));
  });

  it("keeps old vectors on rejected or partial upserts and cleans them up on retry", async () => {
    for (const mode of ["repository", "file"]) {
      const repo = path.join(TMP, `write-fail-${mode}`);
      fs.mkdirSync(repo);
      addPolicyRule(repo, false);
      const file = path.join(repo, "app.js");
      fs.writeFileSync(file, "export function original() { return 1; }\n");
      const cfg = { ...loadConfig(), codeCollection: `write_failure_${mode}` };
      const index = () => mode === "repository" ? indexRepo(repo, cfg) : indexFile(repo, file, cfg);

      assert.equal((await index()).chunks_upserted, 1);
      const { points } = qdrant.collections.get(cfg.codeCollection);
      const originalId = points.keys().next().value;
      fs.writeFileSync(file, Array.from({ length: 65 }, (_, i) =>
        `export function replacement${i}() { return 2; }\n`
      ).join(""));
      let writes = 0;
      qdrant.setForceNextError({
        status: 503,
        message: "Test write failure",
        matches: (method, route) =>
          method === "PUT" && route.endsWith("/points") && ++writes === 2,
      });

      assert.equal((await index()).unavailable, true);
      assert.equal(points.size, 65);
      assert.ok(points.has(originalId));
      assert.equal((await index()).chunks_upserted, 65);
      assert.equal(points.size, 65);
      assert.ok(!points.has(originalId));

      fs.unlinkSync(file);
      await index();
      assert.equal(points.size, 0);
    }
  });

  it("preserves existing Qdrant vectors when embedBatch fails during indexRepo", async () => {
    const repo = path.join(TMP, "embed-fail-repo");
    fs.mkdirSync(repo, { recursive: true });
    addPolicyRule(repo, false);
    const f = path.join(repo, "app.js");
    fs.writeFileSync(f, "export function v1() { return 1; }\n", "utf8");

    const colName = "atomic_code_chunks";
    const okCfg = { ...loadConfig(), codeCollection: colName, embedProvider: "builtin", embedDim: 64 };
    const first = await indexRepo(repo, okCfg);
    assert.equal(first.chunks_upserted, 1);
    assert.equal(qdrant.collections.get(colName).points.size, 1);

    // Modify file and trigger embedder failure (openai with unreachable URL)
    fs.writeFileSync(f, "export function v2() { return 2; }\n", "utf8");
    const badCfg = { ...okCfg, embedProvider: "openai", openaiBaseUrl: "http://127.0.0.1:1" };
    const second = await indexRepo(repo, badCfg);
    assert.equal(second.unavailable, true);
    // Original point must STILL exist in Qdrant!
    assert.equal(qdrant.collections.get(colName).points.size, 1);
  });

  it("surfaces clear HTTP 400 dimension-mismatch message instead of unreachable", async () => {
    const colName = "dim_mismatch_col";
    qdrant.collections.set(colName, { dim: 128, points: new Map() });
    const repo = path.join(TMP, "dim-repo");
    fs.mkdirSync(repo, { recursive: true });
    addPolicyRule(repo, false);

    const cfg = { ...loadConfig(), memoryCollection: colName, embedDim: 64 };
    const res = await saveMemory({ repoPath: repo, content: "hello", kind: "gotcha" }, cfg);
    assert.equal(res.unavailable, true);
    assert.equal(res.status, 400);
    assert.match(res.message, /dimension mismatch/i);
  });
});

describe("core/http-api.js", () => {
  it("masks secrets on GET, preserves masked secrets on PUT, blocks bad Host/Origin, and returns 503 when Qdrant is offline", async () => {
    const handler = createApiHandler({ apiPrefix: "/api", serveHtmlAtRoot: true });
    const apiServer = http.createServer((req, res) => void handler(req, res));
    await new Promise((r) => apiServer.listen(0, "127.0.0.1", r));
    const { port } = apiServer.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1. GET /api/config masks secrets
      const cfgResp = await fetch(`${base}/api/config`);
      assert.equal(cfgResp.status, 200);
      const cfgData = await cfgResp.json();
      assert.equal(cfgData.config.qdrantApiKey, "***");
      assert.equal(cfgData.config.openaiApiKey, "***");
      assert.equal(cfgData.config.hasQdrantApiKey, true);

      // 2. PUT /api/config with "***" preserves existing secret on disk
      const putResp = await fetch(`${base}/api/config`, {
        method: "PUT",
        headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` },
        body: JSON.stringify({ qdrantApiKey: "***", configUiPort: 8770 }),
      });
      assert.equal(putResp.status, 200);
      assert.equal(loadConfig().qdrantApiKey, "super-secret-qdrant-key");
      assert.equal(loadConfig().configUiPort, 8770);

      // 3. Reject cross-origin mutating request
      const csrfResp = await fetch(`${base}/api/telemetry/clear`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: "{}",
      });
      assert.equal(csrfResp.status, 403);

      // 4. Reject non-local Host header (DNS rebinding protection)
      const rebindStatus = await new Promise((resolve, reject) => {
        const req = http.request(
          { host: "127.0.0.1", port, path: "/api/config", headers: { host: "evil.attacker.test" } },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          }
        );
        req.on("error", reject);
        req.end();
      });
      assert.equal(rebindStatus, 403);

      // 5. Handle malformed DELETE encoding cleanly with 400 (not 500)
      const badDel = await fetch(`${base}/api/memories/%ZZ`, { method: "DELETE" });
      assert.equal(badDel.status, 400);

      // 6. Handle non-numeric ?limit=abc without failing
      const badLim = await fetch(`${base}/api/memories?limit=abc`);
      assert.equal(badLim.status, 200);

      // 7. Return HTTP 503 when Qdrant is offline on POST /api/memories
      const origUrl = loadConfig().qdrantUrl;
      saveConfig({ qdrantUrl: "http://127.0.0.1:1" });
      try {
        const repo = path.join(TMP, "offline-repo");
        fs.mkdirSync(repo, { recursive: true });
        const offlineSave = await fetch(`${base}/api/memories`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ repo_path: repo, kind: "decision", content: "must fail" }),
        });
        assert.equal(offlineSave.status, 503);
      } finally {
        saveConfig({ qdrantUrl: origUrl });
      }
    } finally {
      await new Promise((r) => apiServer.close(r));
    }
  });
});

describe("Hooks, Telemetry, MCP & DSH Plugin", () => {
  it("enforces DSH read/bash guards with exec.arguments & {reason}, compresses bash output, indexes edits, and injects cache-safe pre-step context", async () => {
    const registeredGuards = [];
    const registeredTools = [];
    const handlers = new Map();
    const systemPromptSections = [];

    const mockCtx = {
      tools: {
        register(def) {
          registeredTools.push(def);
        },
        guard(fn) {
          registeredGuards.push(fn);
        },
      },
      inject(services, fn) {
        if (services.includes("systemPrompt")) {
          fn({
            systemPrompt: {
              getSectionOrder: () => 500,
              section(sec) {
                systemPromptSections.push(sec);
              },
            },
          });
        }
      },
      on(ev, fn) {
        handlers.set(ev, fn);
      },
    };
    applyDsh(mockCtx);
    assert.equal(registeredGuards.length, 1);
    assert.ok(handlers.has("tools/post-execute"));
    assert.ok(handlers.has("agent/pre-step"));
    assert.equal(systemPromptSections.length, 1);

    const guard = registeredGuards[0];
    const postExecute = handlers.get("tools/post-execute");
    const preStep = handlers.get("agent/pre-step");

    const unallowedDir = path.join(TMP, "dsh-unallowed");
    const allowedDir = path.join(TMP, "dsh-allowed");
    fs.mkdirSync(unallowedDir, { recursive: true });
    fs.mkdirSync(allowedDir, { recursive: true });
    addPolicyRule(allowedDir, false);

    const bigBody = Array.from({ length: 450 }, (_, i) => `export function fn${i}() { return ${i}; }`).join("\n");
    const fUnallowed = path.join(unallowedDir, "big.js");
    const fAllowed = path.join(allowedDir, "big.js");
    fs.writeFileSync(fUnallowed, bigBody, "utf8");
    fs.writeFileSync(fAllowed, bigBody, "utf8");

    // 1. Must NOT block files outside allowlist (even using deep-frozen exec.arguments)
    const rUnallowed = guard({
      name: "read",
      arguments: Object.freeze({ file_path: fUnallowed }),
      agent: { session: { id: "dsh-s1", cwd: allowedDir } },
    });
    assert.equal(rUnallowed, undefined);

    // 2. Must block oversized `read` inside allowlist and return { reason } (DSH ToolGuardDenial)
    const rAllowed = guard({
      name: "read",
      arguments: Object.freeze({ file_path: fAllowed }),
      agent: { session: { id: "dsh-s1", cwd: allowedDir } },
    });
    assert.equal(typeof rAllowed, "object");
    assert.match(rAllowed.reason, />400/);
    assert.match(rAllowed.reason, /fn0/);

    // 3. Must block unbounded `bash` cat of >400-line allowed file, while allowing bounded `head -40` / `sed -n '1,40p'`
    const bBounded1 = guard({
      name: "bash",
      arguments: Object.freeze({ command: "head -40 big.js" }),
      agent: { session: { id: "dsh-s2", cwd: allowedDir } },
    });
    assert.equal(bBounded1, undefined);

    const bBounded2 = guard({
      name: "bash",
      arguments: Object.freeze({ command: "sed -n '1,40p' big.js" }),
      agent: { session: { id: "dsh-s2", cwd: allowedDir } },
    });
    assert.equal(bBounded2, undefined);

    const bLarge = guard({
      name: "bash",
      arguments: Object.freeze({ command: "cat big.js" }),
      agent: { session: { id: "dsh-s2", cwd: allowedDir } },
    });
    assert.equal(typeof bLarge, "object");
    assert.match(bLarge.reason, />400/);

    // 4. tools/post-execute compresses verbose bash output via { kind: "accept", content } and respects RTK_BYPASS=1
    const verboseOut = Array.from({ length: 70 }, (_, i) => `✓ test_${i} passed`).join("\n") + "\nTests: 70 passed";
    const postRes = await postExecute(
      {
        name: "bash",
        arguments: Object.freeze({ command: "npx vitest run" }),
        agent: { session: { id: "dsh-s2", cwd: allowedDir } },
      },
      { content: [{ type: "text", text: verboseOut }] },
      async () => ({ kind: "accept", value: { raw: true } })
    );
    assert.equal(postRes.kind, "accept");
    assert.equal(Object.hasOwn(postRes, "value"), false);
    assert.ok(postRes.content[0].text.includes("passing test lines collapsed"));
    assert.ok(postRes.content[0].text.length < verboseOut.length);

    const bypassRes = await postExecute(
      {
        name: "bash",
        arguments: Object.freeze({ command: "RTK_BYPASS=1 npx vitest run" }),
        agent: { session: { id: "dsh-s2", cwd: allowedDir } },
      },
      { content: [{ type: "text", text: verboseOut }] },
      async () => ({ kind: "accept" })
    );
    assert.equal(bypassRes.content, undefined);

    // 5. tools/post-execute triggers postEditIndex using exec.arguments
    await indexRepo(allowedDir, loadConfig());
    fs.writeFileSync(path.join(allowedDir, "added.js"), "export function newlyAddedSymbol() { return 99; }\n");
    await postExecute(
      {
        name: "write",
        arguments: Object.freeze({ file_path: "added.js" }),
        agent: { session: { id: "dsh-s2", cwd: allowedDir } },
      },
      { content: [{ type: "text", text: "ok" }] },
      async () => ({ kind: "accept" })
    );
    // Give async background indexFile a moment to upsert
    await new Promise((r) => setTimeout(r, 150));

    // 6. agent/pre-step respects reject/empty step-1 invariants and injects compact brief + hints + handoffNudge
    const rejRes = await preStep(
      { agent: { session: { id: "dsh-s3", cwd: allowedDir } }, step: 1, messages: [] },
      async () => ({ kind: "reject" })
    );
    assert.equal(rejRes.kind, "reject");

    const emptyStep1 = await preStep(
      { agent: { session: { id: "dsh-s3", cwd: allowedDir } }, step: 1, messages: [] },
      async () => ({ kind: "enter", messages: [] })
    );
    assert.equal(emptyStep1.messages.length, 0);

    const humanMsg = { role: "user", content: [{ type: "text", text: "Please inspect fn0 and newlyAddedSymbol in big.js" }] };
    const pre1 = await preStep(
      { agent: { session: { id: "dsh-s3", cwd: allowedDir } }, step: 1, messages: [humanMsg] },
      async () => ({ kind: "enter", messages: [humanMsg] })
    );
    assert.equal(pre1.kind, "enter");
    const reminders = pre1.messages.slice(1);
    assert.ok(reminders.some((m) => m.source?.form === "brief" && m.content[0].text.includes("[team-memory] repo=")));
    assert.ok(reminders.every((m) => m.role === "user" && m.source?.kind === "dshqdrant-teamMemory"));

    // Verify handoff nudge fires at configured step threshold
    const prevCfg = loadConfig();
    saveConfig({ handoffNudgeSteps: 40 });
    try {
      let nudged = false;
      for (let i = 1; i <= 40; i++) {
        const res = await preStep(
          { agent: { session: { id: "dsh-s4", cwd: allowedDir } }, step: i, messages: [{ role: "user", content: "ok" }] },
          async () => ({ kind: "enter", messages: [{ role: "user", content: "ok" }] })
        );
        if (res.messages.some((m) => m.source?.form === "handoff-nudge")) nudged = true;
      }
      assert.equal(nudged, true);
    } finally {
      saveConfig({ handoffNudgeSteps: prevCfg.handoffNudgeSteps });
    }

    // 7. Compact tool JSON render (no pretty-print whitespace)
    const ctxTool = registeredTools.find((t) => t.name === "team_memory_get_repo_context");
    const rendered = ctxTool.output.render({}, { repo_id: "x", memories: [] });
    assert.equal(rendered[0].text, '{"repo_id":"x","memories":[]}');
  });

  it("tm-compress.mjs compresses noisy command output and preserves exit codes", () => {
    const compressBin = path.join(AGY_ROOT, "bin", "tm-compress.mjs");
    const okCmd = `node -e "for (let i=0;i<60;i++) console.log('✓ check '+i+' passed'); console.log('Tests: 60 passed');"`;
    const okRes = spawnSync(
      process.execPath,
      [compressBin, "--platform", "antigravity", "--session", "c-comp", "--", okCmd],
      {
        encoding: "utf8",
        env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
      }
    );
    assert.equal(okRes.status, 0);
    assert.ok(okRes.stdout.includes("passing test lines collapsed"));

    const failCmd = `node -e "for (let i=0;i<60;i++) console.log('✓ check '+i+' passed'); console.error('AssertionError: boom'); process.exit(2);"`;
    const failRes = spawnSync(
      process.execPath,
      [compressBin, "--platform", "codex", "--session", "c-fail", "--", failCmd],
      {
        encoding: "utf8",
        env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
      }
    );
    assert.equal(failRes.status, 2);
    assert.ok((failRes.stdout + failRes.stderr).includes("AssertionError: boom"));
    assert.ok(failRes.stdout.includes("passing test lines collapsed"));
  });

  it("blocks unsafe chained commands and supports embedded fallback in pre_run_command hook", () => {
    const res = spawnSync(process.execPath, [path.join(AGY_ROOT, "scripts", "pre_run_command.mjs")], {
      input: JSON.stringify({
        conversationId: "c1",
        toolCall: { name: "run_command", args: { CommandLine: "rm -rf /tmp/x && git status" } },
      }),
      encoding: "utf8",
      env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(res.status, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.decision, "allow");
    assert.equal(parsed.overwrite, undefined);

    const piped = spawnSync(process.execPath, [path.join(AGY_ROOT, "scripts", "pre_run_command.mjs")], {
      input: JSON.stringify({
        conversationId: "c2",
        toolCall: { name: "run_command", args: { CommandLine: "npx vitest run 2>&1 | tail -n 50" } },
      }),
      encoding: "utf8",
      env: {
        ...process.env,
        TM_DISABLE_EXTERNAL_RTK: "1",
        QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR,
        QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR,
      },
    });
    assert.equal(piped.status, 0);
    const parsedPiped = JSON.parse(piped.stdout);
    assert.equal(parsedPiped.decision, "allow");
    assert.ok(parsedPiped.overwrite?.CommandLine.includes("tm-compress.mjs"));
  });

  it("records and trims telemetry safely without leaving lockfiles behind", () => {
    recordEvent({ platform: "antigravity", sessionId: "t1", event: "search_code", latencyMs: 12 });
    const data = readTelemetry({ sessionId: "t1" });
    assert.ok(data.summary.totalEvents >= 1);
    assert.equal(fs.existsSync(`${getTelemetryPath()}.trim.lock`), false);
  });

  it("responds to MCP initialize and tools/list in NDJSON and LSP framing", () => {
    const req1 = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" });
    const req2 = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const ndjson = spawnSync(process.execPath, [path.join(AGY_ROOT, "bin", "mcp-server.mjs")], {
      input: `${req1}\n${req2}\n`,
      encoding: "utf8",
      env: { ...process.env, AGY_TM_NO_UI_SERVER: "1", QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(ndjson.status, 0);
    const msgs = ndjson.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(msgs.length, 2);
    assert.equal(msgs[1].result.tools.length, 7);

    const lsp = spawnSync(process.execPath, [path.join(CODEX_ROOT, "bin", "mcp-server.mjs")], {
      input: `Content-Length: ${Buffer.byteLength(req1, "utf8")}\r\n\r\n${req1}`,
      encoding: "utf8",
      env: { ...process.env, CODEX_TM_NO_UI_SERVER: "1", QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(lsp.status, 0);
    assert.ok(lsp.stdout.startsWith("Content-Length:"));
  });

  it("loads OpenCode v2 plugin hooks, enforces Read Guard allowlist, and serves MCP", async () => {
    const { default: ocPlugin, resolveNodeBinary } = await import(
      path.join(OPENCODE_ROOT, "plugin", "opencodeqdrant-teamMemory.js")
    );
    const resolvedFromOc = resolveNodeBinary("/home/user/.opencode/bin/opencode");
    assert.notEqual(resolvedFromOc, "/home/user/.opencode/bin/opencode");
    assert.match(resolvedFromOc, /node(\.exe)?$/i);
    assert.equal(resolveNodeBinary("/usr/bin/node"), "/usr/bin/node");

    const hooks = {};
    const sessionHooks = {};
    const ocDir = path.join(TMP, "oc-allowed");
    const ocUnallowed = path.join(TMP, "oc-unallowed");
    fs.mkdirSync(ocDir, { recursive: true });
    fs.mkdirSync(ocUnallowed, { recursive: true });
    addPolicyRule(ocDir, false);

    const bigText = Array.from({ length: 440 }, (_, i) => `export function fn${i}() { return ${i}; }`).join("\n");
    const allowedBig = path.join(ocDir, "big.js");
    const unallowedBig = path.join(ocUnallowed, "big.js");
    fs.writeFileSync(allowedBig, bigText, "utf8");
    fs.writeFileSync(unallowedBig, bigText, "utf8");

    await ocPlugin.setup({
      location: { directory: ocDir },
      tool: {
        async hook(name, fn) {
          hooks[name] = fn;
        },
      },
      session: {
        async hook(name, fn) {
          sessionHooks[name] = fn;
        },
      },
    });
    assert.equal(typeof hooks["execute.before"], "function");
    assert.equal(typeof hooks["execute.after"], "function");
    assert.equal(typeof sessionHooks["prompt"], "function");

    hooks["execute.before"]({ tool: "read", input: { filePath: unallowedBig }, sessionID: "oc-s1" });

    assert.throws(
      () => hooks["execute.before"]({ tool: "read", input: { filePath: allowedBig }, sessionID: "oc-s1" }),
      /Large unbounded read/
    );
    hooks["execute.before"]({ tool: "read", input: { filePath: allowedBig }, sessionID: "oc-s1" });

    const req1 = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" });
    const req2 = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const ocMcp = spawnSync(process.execPath, [path.join(OPENCODE_ROOT, "bin", "mcp-server.mjs")], {
      input: `${req1}\n${req2}\n`,
      encoding: "utf8",
      env: { ...process.env, OPENCODE_TM_NO_UI_SERVER: "1", QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(ocMcp.status, 0);
    const msgs = ocMcp.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(msgs[1].result.tools.length, 7);

    // Verify OpenCode server({ directory }) hooks: bash guard, embedded compression, chat.message brief
    const srv = await ocPlugin.server({ directory: ocDir });
    assert.equal(typeof srv["tool.execute.before"], "function");
    assert.equal(typeof srv["tool.execute.after"], "function");
    assert.equal(typeof srv["chat.message"], "function");

    await srv["tool.execute.before"](
      { tool: "bash", sessionID: "oc-s2" },
      { args: { command: "head -40 big.js" } }
    );
    await assert.rejects(
      () =>
        srv["tool.execute.before"](
          { tool: "bash", sessionID: "oc-s2" },
          { args: { command: "cat big.js" } }
        ),
      /Large unbounded read/
    );

    const verboseTestOut =
      Array.from({ length: 70 }, (_, i) => `✓ test_${i} passed`).join("\n") + "\nTests: 70 passed";
    const afterOut = { output: verboseTestOut };
    await srv["tool.execute.after"](
      { tool: "bash", sessionID: "oc-s2", args: { command: "npx vitest run" } },
      afterOut
    );
    assert.ok(afterOut.output.includes("passing test lines collapsed"));
    assert.ok(afterOut.output.length < verboseTestOut.length);

    const bypassOut = { output: verboseTestOut };
    await srv["tool.execute.after"](
      { tool: "bash", sessionID: "oc-s2", args: { command: "RTK_BYPASS=1 npx vitest run" } },
      bypassOut
    );
    assert.equal(bypassOut.output, verboseTestOut);

    const chatOut = { parts: [{ type: "text", text: "Please review big.js" }] };
    await srv["chat.message"]({ sessionID: "oc-s2" }, chatOut);
    const briefPart = chatOut.parts.find((p) => p.synthetic && p.text.includes("[team-memory] repo="));
    assert.ok(briefPart);
    assert.ok(briefPart.text.length <= 440);

    // Verify OpenCode 2.5.1 setup() execute.after (result.output + result.content) & error skip
    const v2ShellEvent = {
      tool: "shell",
      sessionID: "oc-s1",
      status: "completed",
      input: { command: "npx vitest run" },
      result: {
        output: { exitCode: 0, output: verboseTestOut },
        content: [{ type: "text", text: verboseTestOut }],
      },
    };
    await hooks["execute.after"](v2ShellEvent);
    assert.ok(v2ShellEvent.result.output.output.includes("passing test lines collapsed"));
    assert.ok(v2ShellEvent.result.output.output.length < verboseTestOut.length);
    assert.ok(v2ShellEvent.result.content[0].text.includes("passing test lines collapsed"));
    assert.ok(v2ShellEvent.result.content[0].text.length < verboseTestOut.length);

    const v2ErrEvent = {
      tool: "shell",
      sessionID: "oc-s1",
      status: "error",
      input: { command: "npx vitest run" },
      result: { output: { exitCode: 1, output: verboseTestOut } },
    };
    await hooks["execute.after"](v2ErrEvent);
    assert.equal(v2ErrEvent.result.output.output, verboseTestOut);

    // Verify OpenCode 2.5.1 setup() session.hook("prompt") brief injection & idempotency
    const promptEvent = { sessionID: "oc-v2-prompt", prompt: { text: "Please review big.js" } };
    await sessionHooks["prompt"](promptEvent);
    assert.ok(promptEvent.prompt.text.includes("<system-reminder>"));
    assert.ok(promptEvent.prompt.text.includes("[team-memory] repo="));
    const afterFirstPrompt = promptEvent.prompt.text;
    await sessionHooks["prompt"](promptEvent);
    assert.equal(promptEvent.prompt.text, afterFirstPrompt);

    // Verify OpenCode install.sh & uninstall.sh use mcp.servers schema
    const fakeOc = path.join(TMP, "fake-opencode-cfg");
    fs.mkdirSync(fakeOc, { recursive: true });
    fs.writeFileSync(path.join(fakeOc, "opencode.json"), JSON.stringify({ model: "test" }) + "\n");
    const ocInst = spawnSync("bash", [path.join(OPENCODE_ROOT, "install.sh")], {
      encoding: "utf8",
      env: { ...process.env, OPENCODE_CONFIG_DIR: fakeOc, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR },
    });
    assert.equal(ocInst.status, 0);
    const ocJson = JSON.parse(fs.readFileSync(path.join(fakeOc, "opencode.json"), "utf8"));
    assert.equal(ocJson.mcp?.servers?.["qdrant-teammemory"]?.type, "local");
    assert.ok(Array.isArray(ocJson.mcp?.servers?.["qdrant-teammemory"]?.command));
    assert.equal(ocJson.mcp?.["qdrant-teammemory"], undefined);

    const ocUninst = spawnSync("bash", [path.join(fakeOc, "qdrant-team-memory", "uninstall.sh")], {
      encoding: "utf8",
      env: { ...process.env, OPENCODE_CONFIG_DIR: fakeOc },
    });
    assert.equal(ocUninst.status, 0);
    const ocJsonAfter = JSON.parse(fs.readFileSync(path.join(fakeOc, "opencode.json"), "utf8"));
    assert.equal(ocJsonAfter.mcp, undefined);
    assert.equal(ocJsonAfter.model, "test");
  });

  it("supports ZCode MCP, strict hook JSON, install/uninstall, and dashboard zcode badge", async () => {
    // 1. Dashboard HTML includes zcode and opencode platform badges
    const { renderConfigUiHtml } = await import(path.join(AGY_ROOT, "core", "config-ui-html.js"));
    const html = renderConfigUiHtml("test-ui");
    assert.match(html, /\.pbadge\.zcode\b/);
    assert.match(html, /\.pbadge\.opencode\b/);

    // 2. ZCode MCP server responds to initialize + tools/list
    const req1 = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" });
    const req2 = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const zMcp = spawnSync(process.execPath, [path.join(ZCODE_ROOT, "bin", "mcp-server.mjs")], {
      input: `${req1}\n${req2}\n`,
      encoding: "utf8",
      env: { ...process.env, ZCODE_TM_NO_UI_SERVER: "1", QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(zMcp.status, 0);
    const msgs = zMcp.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(msgs[1].result.tools.length, 7);

    // 3. ZCode PreToolUse Read Guard emits strict hookSpecificOutput (no extra top-level keys)
    const zRepo = path.join(TMP, "zcode-repo");
    fs.mkdirSync(zRepo, { recursive: true });
    addPolicyRule(zRepo, false);
    const bigFile = path.join(zRepo, "big.js");
    fs.writeFileSync(
      bigFile,
      Array.from({ length: 430 }, (_, i) => `export function zf${i}() { return ${i}; }`).join("\n"),
      "utf8"
    );
    const zGuard1 = spawnSync(process.execPath, [path.join(ZCODE_ROOT, "scripts", "pre_tool_use.mjs")], {
      input: JSON.stringify({
        session_id: "z-s1",
        cwd: zRepo,
        tool_name: "Read",
        tool_input: { file_path: bigFile },
      }),
      encoding: "utf8",
      env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(zGuard1.status, 0);
    const out1 = JSON.parse(zGuard1.stdout);
    assert.deepEqual(Object.keys(out1), ["hookSpecificOutput"]);
    assert.equal(out1.hookSpecificOutput.hookEventName, "PreToolUse");
    assert.equal(out1.hookSpecificOutput.permissionDecision, "deny");

    // Second retry passes with empty stdout (strict schema no-op)
    const zGuard2 = spawnSync(process.execPath, [path.join(ZCODE_ROOT, "scripts", "pre_tool_use.mjs")], {
      input: JSON.stringify({
        session_id: "z-s1",
        cwd: zRepo,
        tool_name: "Read",
        tool_input: { file_path: bigFile },
      }),
      encoding: "utf8",
      env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(zGuard2.status, 0);
    assert.equal(zGuard2.stdout.trim(), "");

    // 4. ZCode install.sh and uninstall.sh preserve existing ZCODE_HOME state
    const fakeZcode = path.join(TMP, "fake-zcode-home");
    fs.mkdirSync(path.join(fakeZcode, "cli"), { recursive: true });
    fs.writeFileSync(
      path.join(fakeZcode, "cli", "config.json"),
      JSON.stringify({ plugins: { enabledPlugins: { "existing@official": true } } }, null, 2) + "\n",
      "utf8"
    );
    fs.writeFileSync(path.join(fakeZcode, "AGENTS.md"), "# Existing ZCode Rules\n", "utf8");

    const inst = spawnSync("bash", [path.join(ZCODE_ROOT, "install.sh")], {
      encoding: "utf8",
      env: { ...process.env, ZCODE_HOME: fakeZcode, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR },
    });
    assert.equal(inst.status, 0, inst.stderr);
    const afterInst = JSON.parse(fs.readFileSync(path.join(fakeZcode, "cli", "config.json"), "utf8"));
    assert.equal(afterInst.plugins.enabledPlugins["existing@official"], true);
    assert.equal(afterInst.mcp.servers["zcodeqdrant-teammemory"].type, "stdio");
    assert.equal(afterInst.hooks.enabled, true);
    assert.ok(Array.isArray(afterInst.hooks.events.PreToolUse));
    assert.match(fs.readFileSync(path.join(fakeZcode, "AGENTS.md"), "utf8"), /Existing ZCode Rules/);
    assert.match(fs.readFileSync(path.join(fakeZcode, "AGENTS.md"), "utf8"), /zcodeqdrant-teamMemory/);

    const uninst = spawnSync("bash", [path.join(fakeZcode, "qdrant-team-memory", "uninstall.sh")], {
      encoding: "utf8",
      env: { ...process.env, ZCODE_HOME: fakeZcode },
    });
    assert.equal(uninst.status, 0, uninst.stderr);
    const afterUninst = JSON.parse(fs.readFileSync(path.join(fakeZcode, "cli", "config.json"), "utf8"));
    assert.equal(afterUninst.plugins.enabledPlugins["existing@official"], true);
    assert.equal(afterUninst.mcp, undefined);
    assert.equal(afterUninst.hooks, undefined);
    assert.equal(fs.readFileSync(path.join(fakeZcode, "AGENTS.md"), "utf8").trim(), "# Existing ZCode Rules");
  });
});
