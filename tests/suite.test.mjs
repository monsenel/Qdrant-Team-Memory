import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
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
const T3CODE_ROOT = path.join(ROOT, "packages", "t3codeqdrant-teamMemory");
const DSH_SRC = path.join(ROOT, "packages", "dshqdrant-teamMemory");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "coderag-suite-"));
const CFG_DIR = path.join(TMP, "cfg");
const CACHE_DIR = path.join(TMP, "cache");
process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR = CFG_DIR;
process.env.QDRANT_TEAM_MEMORY_CACHE_DIR = CACHE_DIR;

const { builtinEmbed } = await import(path.join(AGY_ROOT, "core", "embedder.js"));
const { chunkFile } = await import(path.join(AGY_ROOT, "core", "chunker.js"));
const { addPolicyRule, clearSessionOverride, isPathAllowed, loadConfig, loadPlatformConfig, resetHarnessConfig, saveConfig, saveSessionOverride } = await import(
  path.join(AGY_ROOT, "core", "config.js")
);
const {
  buildDeduplicatedHints,
  deleteMemory,
  formatSessionBrief,
  getRepoContext,
  getSymbol,
  indexFile,
  indexRepo,
  isLowSignalPrompt,
  listMemories,
  normalizePromptForRetrieval,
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

    const payloadMatch = url.pathname.match(/^\/collections\/([^/]+)\/points\/payload$/);
    if (payloadMatch && method === "POST") {
      const col = collections.get(decodeURIComponent(payloadMatch[1]));
      if (!col) return reply(404, { status: { error: "Not found" } });
      const patch = body.payload || {};
      for (const id of body.points || []) {
        const pt = col.points.get(String(id));
        if (pt) pt.payload = { ...pt.payload, ...patch };
      }
      return reply(200, { result: { status: "completed" } });
    }

    if (url.pathname.endsWith("/points/query") && method === "POST") {
      const memory = url.pathname.includes("/team_memories/");
      if (memory && qdrant.delayMemory) await new Promise(resolve => setTimeout(resolve, 1100));
      const points = memory ? [
        { id: "abc12345", score: 0.92, payload: { kind: "decision", content: "UTC expiry " + "example ".repeat(40) } },
        { id: "abc22345", score: 0.08, payload: { kind: "decision", content: "discarded" } },
      ] : [
        { score: 0.99, payload: { file_path: "excluded/secret.js", symbol_name: "excluded" } },
        { score: 0.88, payload: { file_sha1: createHash("sha1").update("auth").digest("hex"), file_path: "auth.js", symbol_name: "expireSession", start_line: 12, end_line: 16 } },
        { score: 0.09, payload: { file_path: "weak.js", symbol_name: "weakMatch" } },
      ];
      return reply(200, { result: { points } });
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

  it("budgets compact session brief commits without starving handoff memory", () => {
    const handoffText =
      "Continuation of CoPartner remediation: aligned UI tests with workspace terminology, restored Chat optimistic send clear, fixed ModelPicker portal pointer events, and passed typecheck, arch, unit, delivery, and react gates.";
    const brief = formatSessionBrief(
      "local/bmad-manager-v2-b46c450d",
      {
        is_git: true,
        branch: "code-review",
        recent_commits: [
          "437b6ab2 docs(evidence): record accepted Phase 8 limitation and update references",
          "a929c7b8 feat(dashboard): supervise live executions across owned workspaces",
          "05955ec8 feat(workspaces): add canonical workspace overview and telemetry",
          "c2241edb docs(ui): finish workspace language and usability review for release",
        ],
      },
      [{ id: "e23ba62c-808c-4444-8888-000000000001", kind: "handoff", content: handoffText }],
      "",
      false,
      400
    );
    assert.ok(brief.length <= 400, `Expected <= 400 chars, got ${brief.length}`);
    assert.ok(brief.includes("Active memories:"));
    const memLine = brief.split("\n").find((l) => l.startsWith("- [handoff] (e23ba62c) ")) || "";
    const contentOnly = memLine.replace(/^- \[handoff\] \(e23ba62c\) /, "");
    assert.ok(contentOnly.length >= 100, `Handoff snippet too short (${contentOnly.length}): ${memLine}`);
  });

  it("auto-supersedes same-branch handoffs on saveMemory and keeps full handoff + timestamps in getRepoContext", async () => {
    const colName = "handoff_supersede_col";
    const repo = path.join(TMP, "handoff-repo");
    fs.mkdirSync(repo, { recursive: true });
    addPolicyRule(repo, false);
    const cfg = { ...loadConfig(), memoryCollection: colName, embedDim: 64 };

    const longBody1 = "First handoff state: " + "verified module A and updated tests. ".repeat(16);
    const longBody2 = "Second handoff state: " + "completed module B and passed full suite. ".repeat(15);

    const h1 = await saveMemory({ repoPath: repo, content: longBody1, kind: "handoff", branch: "feature-x" }, cfg);
    const d1 = await saveMemory({ repoPath: repo, content: "Keep SQLite WAL enabled", kind: "decision", branch: "feature-x" }, cfg);
    const hOther = await saveMemory({ repoPath: repo, content: "Other branch handoff", kind: "handoff", branch: "other-branch" }, cfg);
    const h2 = await saveMemory({ repoPath: repo, content: longBody2, kind: "handoff", branch: "feature-x" }, cfg);

    assert.equal(h2.superseded_handoffs, 1);
    const pts = qdrant.collections.get(colName).points;
    assert.equal(pts.get(h1.id).payload.active, false);
    assert.equal(pts.get(h2.id).payload.active, true);
    assert.equal(pts.get(d1.id).payload.active, true);
    assert.equal(pts.get(hOther.id).payload.active, true);

    const ctx = await getRepoContext(repo, cfg, { autoIndex: false });
    const returnedH2 = ctx.memories.find((m) => m.id === h2.id.slice(0, 12));
    assert.ok(returnedH2, "Expected newest handoff in getRepoContext");
    assert.ok(returnedH2.content.length > 500, `Expected full handoff >500 chars, got ${returnedH2.content.length}`);
    assert.ok(returnedH2.created_at && !Number.isNaN(Date.parse(returnedH2.created_at)));
    assert.ok(returnedH2.updated_at && !Number.isNaN(Date.parse(returnedH2.updated_at)));
  });

  it("normalizes goal_round/system-reminder wrappers and suppresses low-signal continuation prompts", async () => {
    const repo = path.join(TMP, "prompt-norm-repo");
    fs.mkdirSync(repo, { recursive: true });
    addPolicyRule(repo, false);
    const f = path.join(repo, "auth.js");
    fs.writeFileSync(f, "export function continueOldGoal() { return 1; }\n", "utf8");
    const cfg = { ...loadConfig(), codeCollection: "prompt_norm_code", embedDim: 64 };
    await indexRepo(repo, cfg);

    assert.equal(isLowSignalPrompt("continue the current goal"), true);
    const wrappedLow =
      '<goal_round>\nObjective: "continue the current goal\\n\\n<system-reminder>\\n[team-memory] repo=x\\n</system-reminder>"\nRound: 1/256\nContinue working toward the objective.\n</goal_round>';
    assert.equal(normalizePromptForRetrieval(wrappedLow), "continue the current goal");
    assert.equal(isLowSignalPrompt(wrappedLow), true);
    assert.equal(isLowSignalPrompt("/goal continue the current goal"), true);

    const wrappedReal =
      '<goal_round>\nObjective: "Fix token refresh race in auth.ts"\nRound: 1/10\n</goal_round>';
    assert.equal(normalizePromptForRetrieval(wrappedReal), "Fix token refresh race in auth.ts");
    assert.equal(isLowSignalPrompt(wrappedReal), false);

    const h1 = await buildDeduplicatedHints(repo, "continue the current goal", [], cfg);
    assert.equal(h1.text, "");
    const h2 = await buildDeduplicatedHints(repo, wrappedLow, [], cfg);
    assert.equal(h2.text, "");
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

    let projectedDirectory;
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
        if (services.includes("workingDirectory")) fn({workingDirectory:{get:()=>projectedDirectory}});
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
    const graphTool = registeredTools.find(t => t.name === "team_memory_explore_code");
    assert.ok(graphTool);
    assert.deepEqual(graphTool.parameters.required, ["repo_path", "query"]);
    const guidance = systemPromptSections[0].text();
    assert.match(guidance, /team_memory_explore_code.*before grep\/find\/read.*wiring\/usage/);
    assert.match(guidance, /refreshes automatically/);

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
    // Unexpanded slash commands do not trigger brief or code hints, leaving briefSent false
    const slashMsg = { role: "user", content: [{ type: "text", text: "/goal continue the current goal" }] };
    const preSlash = await preStep(
      { agent: { session: { id: "dsh-s3", cwd: allowedDir } }, step: 1, messages: [slashMsg] },
      async () => ({ kind: "enter", messages: [slashMsg] })
    );
    assert.equal(preSlash.messages.length, 1);

    const pre1 = await preStep(
      { agent: { session: { id: "dsh-s3", cwd: allowedDir } }, step: 1, messages: [humanMsg] },
      async () => ({ kind: "enter", messages: [humanMsg] })
    );
    assert.equal(pre1.kind, "enter");
    const reminders = pre1.messages.slice(1);
    assert.ok(reminders.some((m) => m.source?.form === "brief" && m.content[0].text.includes("[team-memory] repo=")));
    assert.ok(reminders.every((m) => m.role === "user" && m.source?.kind === "dshqdrant-teamMemory"));

    // <goal_round> continuation gets brief once on fresh session, without spurious code-hints
    const goalRoundMsg = {
      role: "user",
      content: [{
        type: "text",
        text: '<goal_round>\nObjective: "continue the current goal"\nRound: 1/256\nContinue working.\n</goal_round>',
      }],
    };
    const preGoal = await preStep(
      { agent: { session: { id: "dsh-goal-s1", cwd: allowedDir } }, step: 1, messages: [goalRoundMsg] },
      async () => ({ kind: "enter", messages: [goalRoundMsg] })
    );
    assert.ok(preGoal.messages.some((m) => m.source?.form === "brief"));
    assert.equal(preGoal.messages.some((m) => m.source?.form === "code-hints"), false);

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

    // One memory delivered via three hosts, including a projected DSH workspace.
    projectedDirectory = path.join(TMP,"three-hosts");
    fs.mkdirSync(projectedDirectory);
    addPolicyRule(projectedDirectory,false);
    const cfg = loadConfig();
    const repoPath = projectedDirectory;
    const sessionId = "sharing-fixture";
    await saveMemory({repoPath,content:"Keep the local graph optional",kind:"decision"},cfg,{platform:"codex",sessionId});
    for (const platform of ["codex","antigravity","codex"]) {
      await getRepoContext(repoPath,cfg,{platform,sessionId,autoIndex:false});
    }
    const entered = await preStep({agent:{session:{id:sessionId}},step:1},
      async () => ({kind:"enter", messages:[humanMsg]}));
    assert.ok(entered.messages.some(m => m.source?.form === "brief" && m.content[0].text.includes("local graph optional")));
    const report = readTelemetry({sessionId}).summary;
    assert.equal(report.trackableRecalls,4);
    assert.equal(report.untrackableRecalls,0);
    assert.deepEqual(report.sharingPlatforms,["codex","antigravity","dsh"]);
    assert.deepEqual(report.memoryPlatformGroups,[{platforms:report.sharingPlatforms,count:1}]);
    assert.equal(report.crossPlatformMemories,1);

    for (const [prompt, expected] of [
      ["Review the uncommitted change", true],
      ["Do we use graph search in this repo?", true],
      ["Where is exploreCode wired?", true],
      ["Review README", false],
    ]) {
      const msg = { role:"user", content:prompt };
      const step = await preStep({agent:{session:{id:sessionId}},step:1,messages:[msg]},
        async () => ({kind:"enter",messages:[msg]}));
      assert.equal(step.messages.some(m => m.source?.form === "graph-route"),expected);
    }

    // Once-per-session non-blocking graph-nudge after grep/read in an allowlisted checkout
    const markerDir = path.join(CACHE_DIR, "graph-runtime", "node_modules", "typescript", "lib");
    const markerFile = path.join(markerDir, "typescript.js");
    const hadMarker = fs.existsSync(markerFile);
    if (!hadMarker) {
      fs.mkdirSync(markerDir, { recursive: true });
      fs.writeFileSync(markerFile, "");
    }
    try {
      const nudgeSession = "graph-nudge-fixture";
      const plainMsg = { role: "user", content: "Check the implementation" };
      await postExecute(
        { name: "grep", arguments: { pattern: "target" }, agent: { session: { id: nudgeSession } } },
        { content: [] },
        async () => ({ kind: "accept", content: [] })
      );
      const nudged = await preStep(
        { agent: { session: { id: nudgeSession } }, step: 2, messages: [plainMsg] },
        async () => ({ kind: "enter", messages: [plainMsg] })
      );
      assert.equal(nudged.messages.filter(m => m.source?.form === "graph-nudge").length, 1);

      await postExecute(
        { name: "grep", arguments: { pattern: "other" }, agent: { session: { id: nudgeSession } } },
        { content: [] },
        async () => ({ kind: "accept", content: [] })
      );
      const second = await preStep(
        { agent: { session: { id: nudgeSession } }, step: 3, messages: [plainMsg] },
        async () => ({ kind: "enter", messages: [plainMsg] })
      );
      assert.equal(second.messages.some(m => m.source?.form === "graph-nudge"), false);

      // Suppressed when explore_code was already used in the session
      const usedSession = "graph-used-fixture";
      await postExecute(
        { name: "team_memory_explore_code", arguments: { repo_path: repoPath, query: "target" }, agent: { session: { id: usedSession } } },
        { content: [] },
        async () => ({ kind: "accept", content: [] })
      );
      await postExecute(
        { name: "grep", arguments: { pattern: "target" }, agent: { session: { id: usedSession } } },
        { content: [] },
        async () => ({ kind: "accept", content: [] })
      );
      const suppressed = await preStep(
        { agent: { session: { id: usedSession } }, step: 2, messages: [plainMsg] },
        async () => ({ kind: "enter", messages: [plainMsg] })
      );
      assert.equal(suppressed.messages.some(m => m.source?.form === "graph-nudge"), false);
    } finally {
      if (!hadMarker) fs.rmSync(path.join(CACHE_DIR, "graph-runtime"), { recursive: true, force: true });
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

  it("enforces bash_read_guard, compact session_start brief, and deduplicated pre_invocation hints in Antigravity hooks", async () => {
    const http = await import("node:http");
    const agyDir = path.join(TMP, "agy-hooks-repo");
    fs.mkdirSync(agyDir, { recursive: true });
    addPolicyRule(agyDir, false);
    const bigFile = path.join(agyDir, "big_agy.js");
    fs.writeFileSync(
      bigFile,
      Array.from({ length: 440 }, (_, i) => `export function agyFn${i}() { return ${i}; }`).join("\n"),
      "utf8"
    );
    const smallFile = path.join(agyDir, "small_agy.js");
    fs.writeFileSync(smallFile, "export const small = 1;\n", "utf8");

    const env = {
      ...process.env,
      QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR,
      QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR,
    };

    const uid = `${Date.now()}-${process.pid}`;
    const bashSess1 = `agy-bash1-${uid}`;
    const bashSess2 = `agy-bash2-${uid}`;
    const briefSess = `agy-brief-${uid}`;
    const invSess = `agy-inv-${uid}`;

    // 1. pre_run_command blocks large unbounded cat with AST skeleton + telemetry rawTokensEst/contextBytes
    const catLarge = spawnSync(process.execPath, [path.join(AGY_ROOT, "scripts", "pre_run_command.mjs")], {
      input: JSON.stringify({
        conversationId: bashSess1,
        cwd: agyDir,
        stepIdx: 1,
        toolCall: { name: "run_command", args: { CommandLine: "cat big_agy.js", Cwd: agyDir } },
      }),
      encoding: "utf8",
      env,
    });
    assert.equal(catLarge.status, 0);
    const catLargeOut = JSON.parse(catLarge.stdout);
    assert.equal(catLargeOut.decision, "deny");
    assert.match(catLargeOut.reason, /Large unbounded bash read/);
    assert.match(catLargeOut.reason, /agyFn0/);

    // Bounded sed slice is allowed
    const sedBounded = spawnSync(process.execPath, [path.join(AGY_ROOT, "scripts", "pre_run_command.mjs")], {
      input: JSON.stringify({
        conversationId: bashSess1,
        cwd: agyDir,
        stepIdx: 2,
        toolCall: { name: "run_command", args: { CommandLine: "sed -n '1,40p' big_agy.js", Cwd: agyDir } },
      }),
      encoding: "utf8",
      env,
    });
    assert.equal(sedBounded.status, 0);
    assert.equal(JSON.parse(sedBounded.stdout).decision, "allow");

    // Cross-hook duplicate detection: pre_read_guard read_file -> pre_run_command cat on same unchanged file
    const readSmall = spawnSync(process.execPath, [path.join(AGY_ROOT, "scripts", "pre_read_guard.mjs")], {
      input: JSON.stringify({
        conversationId: bashSess2,
        stepIdx: 3,
        toolCall: { name: "read_file", args: { Path: smallFile } },
      }),
      encoding: "utf8",
      env,
    });
    assert.equal(JSON.parse(readSmall.stdout).decision, "allow");

    // Disable rtkRewrite temporarily and verify bashReadGuard still blocks duplicate cat even 25 steps later (48-step window)
    const prevCfg = loadConfig();
    saveConfig({ hooks: { ...prevCfg.hooks, rtkRewrite: false } });
    try {
      const catDup = spawnSync(process.execPath, [path.join(AGY_ROOT, "scripts", "pre_run_command.mjs")], {
        input: JSON.stringify({
          conversationId: bashSess2,
          cwd: agyDir,
          stepIdx: 28,
          toolCall: { name: "run_command", args: { CommandLine: "cat small_agy.js", Cwd: agyDir } },
        }),
        encoding: "utf8",
        env,
      });
      assert.equal(catDup.status, 0);
      const catDupOut = JSON.parse(catDup.stdout);
      assert.equal(catDupOut.decision, "deny");
      assert.match(catDupOut.reason, /Duplicate unchanged bash read blocked/);
    } finally {
      saveConfig({ hooks: prevCfg.hooks });
    }

    const tel = readTelemetry({ sessionId: bashSess1 });
    const largeEv = tel.recentEvents.find((e) => e.event === "bash_read_guard_large");
    assert.ok(largeEv);
    assert.ok(Number(largeEv.rawTokensEst) > 0);
    assert.ok(Number(largeEv.contextBytes) > 0);

    // 2. session_start emits compact <= 400-char brief & pre_invocation deduplicates hints and resets on compaction
    const qdrantMock = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.setHeader("content-type", "application/json");
        const u = (req.url || "").split("?")[0];
        if (u.endsWith("/exists")) return res.end(JSON.stringify({ result: { exists: true } }));
        if (u === "/collections/code_chunks" || u === "/collections/team_memories") {
          return res.end(JSON.stringify({ result: { status: "green", config: { params: { vectors: { size: 1024 } } } } }));
        }
        if (u.endsWith("/index")) return res.end(JSON.stringify({ result: { status: "completed" } }));
        if (u === "/collections/team_memories/points/scroll") {
          return res.end(JSON.stringify({ result: { points: [], next_page_offset: null } }));
        }
        if (u === "/collections/code_chunks/points/query") {
          return res.end(
            JSON.stringify({
              result: {
                points: [
                  {
                    id: "h1",
                    score: 0.72,
                    payload: { file_sha1: createHash("sha1").update(fs.readFileSync(bigFile)).digest("hex"), file_path: "big_agy.js", symbol_name: "agyFn0", start_line: 1, end_line: 5 },
                  },
                ],
              },
            })
          );
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ status: { error: "unexpected" } }));
      });
    });
    await new Promise((resolve) => qdrantMock.listen(0, "127.0.0.1", resolve));
    const qPort = qdrantMock.address().port;
    const savedBeforeMock = loadConfig();
    saveConfig({
      qdrantUrl: `http://127.0.0.1:${qPort}`,
      embedProvider: "builtin",
      hooks: { ...savedBeforeMock.hooks, postEditIndex: false },
    });

    const runHookAsync = async (scriptPath, inputObj) => {
      const { spawn } = await import("node:child_process");
      return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [scriptPath], { env, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("error", reject);
        child.on("close", (status) => resolve({ status, stdout, stderr }));
        child.stdin.end(JSON.stringify(inputObj));
      });
    };

    try {
      const ssRes = await runHookAsync(path.join(AGY_ROOT, "scripts", "session_start.mjs"), {
        conversationId: briefSess,
        workspacePaths: [agyDir],
      });
      assert.equal(ssRes.status, 0);
      const ssOut = JSON.parse(ssRes.stdout);
      const briefText = ssOut.injectSteps?.[0]?.systemMessage?.systemMessage || "";
      assert.ok(briefText.includes("[team-memory] repo="));
      assert.ok(briefText.length <= 400);

      const transcriptPath = path.join(TMP, "agy-transcript.jsonl");
      fs.writeFileSync(transcriptPath, '{"type":"USER"}\n', "utf8");

      const inv1 = await runHookAsync(path.join(AGY_ROOT, "scripts", "pre_invocation.mjs"), {
        conversationId: invSess,
        workspacePaths: [agyDir],
        transcriptPath,
        lastUserInput: "Please inspect agyFn0 in big_agy.js",
      });
      const inv1Out = JSON.parse(inv1.stdout);
      const msg1 = inv1Out.injectSteps?.[0]?.systemMessage?.systemMessage || "";
      assert.ok(msg1.includes("[team-memory code hints]"));
      assert.ok(msg1.includes("agyFn0"));

      // Second turn with a different prompt hitting the same symbol is deduplicated
      const inv2 = await runHookAsync(path.join(AGY_ROOT, "scripts", "pre_invocation.mjs"), {
        conversationId: invSess,
        workspacePaths: [agyDir],
        transcriptPath,
        lastUserInput: "Now refactor agyFn0 implementation carefully",
      });
      assert.deepEqual(JSON.parse(inv2.stdout), {});

      // Compaction checkpoint resets recent_hint_turns so symbols can be suggested again
      fs.appendFileSync(transcriptPath, '{"type":"CHECKPOINT"}\n', "utf8");
      const inv3 = await runHookAsync(path.join(AGY_ROOT, "scripts", "pre_invocation.mjs"), {
        conversationId: invSess,
        workspacePaths: [agyDir],
        transcriptPath,
        lastUserInput: "Check agyFn0 after compaction",
      });
      const inv3Msg = JSON.parse(inv3.stdout).injectSteps?.[0]?.systemMessage?.systemMessage || "";
      assert.ok(inv3Msg.includes("agyFn0"));
    } finally {
      saveConfig(savedBeforeMock);
      qdrantMock.close();
    }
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
    assert.equal(msgs[1].result.tools.length, 8);
    assert.ok(msgs[1].result.tools.some(t => t.name === "explore_code"));

    const lsp = spawnSync(process.execPath, [path.join(CODEX_ROOT, "bin", "mcp-server.mjs")], {
      input: `Content-Length: ${Buffer.byteLength(req1, "utf8")}\r\n\r\n${req1}`,
      encoding: "utf8",
      env: { ...process.env, CODEX_TM_NO_UI_SERVER: "1", QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    const rules = fs.readFileSync(path.join(AGY_ROOT, "rules/AGENTS.md"), "utf8");
    assert.match(rules, /explore_code.*before.*grep.*wiring\/usage/);
    const config = JSON.parse(fs.readFileSync(path.join(AGY_ROOT, "mcp_config.json"), "utf8"));
    assert.equal(config.mcpServers.qdrant.tools.explore_code.eager, true);
    assert.equal(lsp.status, 0);
    assert.ok(lsp.stdout.startsWith("Content-Length:"));
  });

  it("retrieves relevant OpenCode context without counting MCP calls or repeating context", async () => {
    const { default: plugin } = await import(path.join(OPENCODE_ROOT, "plugin/opencodeqdrant-teamMemory.js"));
    const { explorationQuery } = await import(path.join(OPENCODE_ROOT, "core/retrieval.js"));
    const dir = path.join(TMP, "oc-context");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "auth.js"), "auth");
    addPolicyRule(dir);
    addPolicyRule(path.join(dir, "excluded"), true);
    const cfg = loadConfig();
    const api = await plugin.server({ directory: dir });
    const prompt = async (id, text) => {
      const output = { parts: [{ type: "text", text }] };
      await api["chat.message"]({ sessionID: id }, output);
      return output.parts.slice(1).map(p => p.text).join("\n");
    };
    const query = "Find the handler that expires a session";
    try {
      saveConfig({ hooks: { postEditIndex: false, codeHints: true, sessionBrief: true },
        opencodeRetrieval: { briefChars: 140, hintChars: 110, memoryChars: 160 } });
      assert.equal(explorationQuery("shell", { command: "cd . && rg -n expireSession" }, dir), "expireSession");
      assert.equal(explorationQuery("shell", { command: "find . -name '*expireSession*'" }, dir), "expireSession");
      for (const command of ["cd excluded && rg expireSession", "grep -r expireSession excluded", "cat token.txt", "rg name | sort",
        "RTK_BYPASS=1 grep -rn expireSession .", "rg 'abc.*xyz'", "grep private /tmp/file"]) {
        assert.equal(explorationQuery("shell", { command }, dir), "");
      }
      const id = "oc-auto";
      assert.equal(await prompt("oc-slash", "/goal continue the current goal"), "");
      const text = await prompt(id, query);
      assert.match(text, /auth.js:L12-16 \(expireSession\)/);
      assert.match(text, /UTC expiry/);
      assert.doesNotMatch(text, /excluded|weakMatch|discarded|none recorded/);
      const blocks = [...text.matchAll(/<system-reminder>\n([\s\S]*?)\n<\/system-reminder>/g)];
      assert.equal(blocks.length, 3);
      assert.ok(blocks[0][1].length <= 140 && blocks[1][1].length <= 160 && blocks[2][1].length <= 110);
      assert.equal(await prompt(id, query), "");
      assert.equal(await prompt(id, "continue"), "");
      const { summary, recentEvents } = readTelemetry({ sessionId: id });
      assert.equal(summary.autoMemorySearches, 1);
      assert.equal(summary.autoCodeSearches, 1);
      assert.equal(summary.memoryHints, 1);
      assert.equal(summary.hintsInjected, 1);
      assert.equal(summary.searches, 0);
      assert.equal(summary.tokensSavedEst, 0);
      assert.equal(summary.contextBytes, blocks.reduce((n, b) => n + Buffer.byteLength(b[0]), 0));
      assert.ok(!recentEvents.some(e => e.event === "search_memory" || e.detail.includes(query)));
      await api.event({ event: { type: "session.compacted", properties: { sessionID: id } } });
      assert.match(await prompt(id, query), /UTC expiry/);

      const input = { tool: "bash", sessionID: "oc-prefetch", args: { command: "rg expireSession" } };
      const run = async () => {
        const out = { output: "original matches" };
        await api["tool.execute.before"](input, { args: input.args });
        await api["tool.execute.after"](input, out);
        return out.output;
      };
      assert.match(await run(), /^original matches\s+\[team-memory code hints\]/);
      assert.equal(await run(), "original matches");
      assert.equal(readTelemetry({ sessionId: input.sessionID }).summary.autoCodeSearches, 1);
      assert.equal(input.args.command, "rg expireSession");

      const count = qdrant.callLog.length;
      const denied = await plugin.server({ directory: path.join(dir, "excluded") });
      const out = { parts: [{ type: "text", text: query }] };
      await denied["chat.message"]({ sessionID: "denied" }, out);
      assert.equal(out.parts.length, 1);
      assert.equal(qdrant.callLog.length, count);

      saveConfig({ opencodeRetrieval: { memories: false, searches: false } });
      assert.doesNotMatch(await prompt("oc-off", query), /UTC expiry/);
      input.sessionID = "oc-prefetch-off";
      assert.equal(await run(), "original matches");

      saveConfig({ opencodeRetrieval: { memories: true, searches: true, timeoutMs: 65 } });
      qdrant.delayMemory = true;
      const start = Date.now();
      const partial = await prompt("oc-timeout", query);
      assert.match(partial, /expireSession/);
      assert.doesNotMatch(partial, /UTC expiry/);
      assert.ok(Date.now() - start < 900);
      assert.ok(readTelemetry({ sessionId: "oc-timeout" }).recentEvents.some(e =>
        e.event === "auto_search_memory" && !e.ok && e.detail.includes("timeout")));
    } finally {
      qdrant.delayMemory = false;
      saveConfig(cfg);
    }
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
    assert.equal(typeof sessionHooks["context"], "function");
    assert.equal(typeof sessionHooks["compaction"], "function");

    // Verify OpenCode 2.x session.hook("context") injects reminders deterministically and resets on compaction
    const ctxSid = "oc-ctx-s1";
    const slashEvt = {
      sessionID: ctxSid,
      messages: [{ role: "user", id: "m-slash", content: [{ type: "text", text: "/help" }] }],
    };
    await sessionHooks["context"](slashEvt);
    assert.equal(slashEvt.messages[0].content.length, 1);

    const turn1Msg = () => ({
      role: "user",
      id: "m-1",
      content: [{ type: "text", text: "Please review big.js functions" }],
    });
    const ctxEvt1 = { sessionID: ctxSid, messages: [turn1Msg()] };
    await sessionHooks["context"](ctxEvt1);
    const firstInjected = ctxEvt1.messages[0].content.slice(1).map((p) => p.text);
    assert.ok(firstInjected.some((t) => t.includes("[team-memory] repo=")));

    // Reconstructed history on subsequent LLM step replays cached reminders without re-triggering session_start
    const beforeReplayEvents = readTelemetry({ sessionId: ctxSid }).summary.totalEvents;
    const ctxEvtReplay = {
      sessionID: ctxSid,
      messages: [turn1Msg(), { role: "assistant", content: "Checking..." }],
    };
    await sessionHooks["context"](ctxEvtReplay);
    assert.deepEqual(
      ctxEvtReplay.messages[0].content.slice(1).map((p) => p.text),
      firstInjected
    );
    assert.equal(readTelemetry({ sessionId: ctxSid }).summary.totalEvents, beforeReplayEvents);

    // String content and parts-array message formats are also supported
    const ctxEvtStr = {
      sessionID: "oc-ctx-str",
      messages: [{ role: "user", id: "m-str", content: "Inspect big.js symbols" }],
    };
    await sessionHooks["context"](ctxEvtStr);
    assert.match(ctxEvtStr.messages[0].content, /\[team-memory\] repo=/);

    const ctxEvtParts = {
      sessionID: "oc-ctx-parts",
      messages: [{ info: { role: "user", id: "m-parts" }, parts: [{ type: "text", text: "Inspect big.js parts" }] }],
    };
    await sessionHooks["context"](ctxEvtParts);
    assert.ok(ctxEvtParts.messages[0].parts.some((p) => p.synthetic && p.text.includes("[team-memory] repo=")));

    // Compaction clears cached promptReminders and retrieval state so brief re-injects
    sessionHooks["compaction"]({ sessionID: ctxSid });
    const ctxEvtPostCompact = { sessionID: ctxSid, messages: [turn1Msg()] };
    await sessionHooks["context"](ctxEvtPostCompact);
    assert.ok(ctxEvtPostCompact.messages[0].content.some((p) => p.text.includes("[team-memory] repo=")));
    assert.ok(readTelemetry({ sessionId: ctxSid }).summary.totalEvents > beforeReplayEvents);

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
    assert.equal(msgs[1].result.tools.length, 8);
    assert.ok(msgs[1].result.tools.some(t => t.name === "explore_code"));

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

    fs.writeFileSync(path.join(ocDir, "small.js"), "const x = 1;");
    const chain = () => srv["tool.execute.before"](
      { tool: "bash", sessionID: "oc-chain" }, { args: { command: "cat small.js && cat big.js" } }
    );
    await assert.rejects(chain, /Large unbounded read.*big.js/);
    await chain(); // The failed command never read small.js.
    await assert.rejects(chain, /duplicate unchanged read of small.js/);

    const toolArgs = { repo_path: ocDir, file_path: "big.js" };
    const call = { tool: "qdrant-teammemory_get_symbol", sessionID: "oc-mcp-1", input: toolArgs };
    await hooks["execute.before"](call);
    const second = { args: toolArgs };
    await srv["tool.execute.before"]({ tool: "qdrant_teammemory_get_symbol", sessionID: "oc-mcp-2" }, second);
    const requests = [call.input, second.args].map((args, i) => JSON.stringify({
      jsonrpc: "2.0", id: i + 1, method: "tools/call", params: { name: "get_symbol", arguments: args },
    }));
    const calls = spawnSync(process.execPath, [path.join(OPENCODE_ROOT, "bin", "mcp-server.mjs")], {
      input: requests.join("\n") + "\n", encoding: "utf8",
      env: { ...process.env, OPENCODE_TM_NO_UI_SERVER: "1", QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(calls.status, 0, calls.stderr);
    for (const sessionId of ["oc-mcp-1", "oc-mcp-2"]) {
      assert.equal(readTelemetry({ sessionId }).summary.symbolSlices, 1);
    }

    // Verify OpenCode server event hook captures assistant message token usage once per message ID
    assert.equal(typeof srv.event, "function");
    const msgEv = {
      event: {
        type: "message.updated",
        properties: {
          info: {
            id: "msg_oc_1",
            sessionID: "oc-s2",
            role: "assistant",
            time: { created: 1000, completed: 2000 },
            tokens: { input: 12000, output: 300, reasoning: 0, cache: { read: 45000, write: 0 } },
          },
        },
      },
    };
    await srv.event(msgEv);
    await srv.event(msgEv);
    const ocUsageTel = readTelemetry({ sessionId: "oc-s2" });
    assert.equal(ocUsageTel.summary.inputTokens, 12000);
    assert.equal(ocUsageTel.summary.cachedTokens, 45000);
    assert.equal(ocUsageTel.summary.baselineSource, "actual");

    // Verify OpenCode session.compacted event clears read-guard state for that session
    await srv["tool.execute.before"](
      { tool: "read", sessionID: "oc-s2" },
      { args: { filePath: allowedBig } }
    );
    await srv.event({ event: { type: "session.compacted", properties: { sessionID: "oc-s2" } } });
    await assert.rejects(
      () =>
        srv["tool.execute.before"](
          { tool: "read", sessionID: "oc-s2" },
          { args: { filePath: allowedBig } }
        ),
      /Large unbounded read/
    );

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

    // Verify OpenCode 2.x setup() session.hook("context") idempotency when messages already contain reminders
    const ctxIdemEvent = {
      sessionID: "oc-v2-context-idem",
      messages: [{ role: "user", id: "m-idem", content: [{ type: "text", text: "Please review big.js" }] }],
    };
    await sessionHooks["context"](ctxIdemEvent);
    const firstIdemTexts = ctxIdemEvent.messages[0].content.map((p) => p.text);
    assert.ok(firstIdemTexts.some((t) => t.includes("<system-reminder>") && t.includes("[team-memory] repo=")));
    await sessionHooks["context"](ctxIdemEvent);
    assert.deepEqual(
      ctxIdemEvent.messages[0].content.map((p) => p.text),
      firstIdemTexts
    );

    // Verify OpenCode install.sh & uninstall.sh use flat mcp["qdrant-teammemory"] schema & migrate legacy mcp.servers
    const fakeOc = path.join(TMP, "fake-opencode-cfg");
    fs.mkdirSync(fakeOc, { recursive: true });
    fs.writeFileSync(
      path.join(fakeOc, "opencode.json"),
      JSON.stringify({
        model: "test",
        mcp: { servers: { "qdrant-teammemory": { type: "local", command: ["/old/path"] } } },
      }) + "\n"
    );
    const ocInst = spawnSync("bash", [path.join(OPENCODE_ROOT, "install.sh")], {
      encoding: "utf8",
      env: { ...process.env, OPENCODE_CONFIG_DIR: fakeOc, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(ocInst.status, 0);
    assert.ok(fs.existsSync(path.join(fakeOc, "skills", "qdrant-team-memory-explore", "SKILL.md")));
    const ocJson = JSON.parse(fs.readFileSync(path.join(fakeOc, "opencode.json"), "utf8"));
    assert.equal(ocJson.mcp?.["qdrant-teammemory"]?.type, "local");
    assert.ok(Array.isArray(ocJson.mcp?.["qdrant-teammemory"]?.command));
    assert.equal(ocJson.mcp?.servers, undefined);

    const ocUninst = spawnSync("bash", [path.join(fakeOc, "qdrant-team-memory", "uninstall.sh")], {
      encoding: "utf8",
      env: { ...process.env, OPENCODE_CONFIG_DIR: fakeOc },
    });
    assert.equal(ocUninst.status, 0);
    assert.equal(fs.existsSync(path.join(fakeOc, "skills", "qdrant-team-memory-explore")), false);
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
    assert.equal(msgs[1].result.tools.length, 8);
    assert.ok(msgs[1].result.tools.some(t => t.name === "explore_code"));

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

    // 3b. ZCode PreToolUse Bash read guard blocks unbounded cat of large file and rewrites safe commands with tm-compress fallback
    const zBashGuard = spawnSync(process.execPath, [path.join(ZCODE_ROOT, "scripts", "pre_tool_use.mjs")], {
      input: JSON.stringify({
        session_id: "z-s2",
        cwd: zRepo,
        tool_name: "Bash",
        tool_input: { command: `cat ${bigFile}` },
      }),
      encoding: "utf8",
      env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(zBashGuard.status, 0);
    const zBashOut = JSON.parse(zBashGuard.stdout);
    assert.deepEqual(Object.keys(zBashOut), ["hookSpecificOutput"]);
    assert.equal(zBashOut.hookSpecificOutput.permissionDecision, "deny");
    assert.match(zBashOut.hookSpecificOutput.permissionDecisionReason, /Large unbounded bash read/i);

    const zCompress = spawnSync(process.execPath, [path.join(ZCODE_ROOT, "scripts", "pre_tool_use.mjs")], {
      input: JSON.stringify({
        session_id: "z-s2",
        cwd: zRepo,
        tool_name: "Bash",
        tool_input: { command: "git status" },
      }),
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: path.dirname(process.execPath),
        HOME: TMP,
        QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR,
        QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR,
      },
    });
    assert.equal(zCompress.status, 0);
    const zCompOut = JSON.parse(zCompress.stdout);
    assert.deepEqual(Object.keys(zCompOut), ["hookSpecificOutput"]);
    assert.equal(zCompOut.hookSpecificOutput.permissionDecision, "allow");
    assert.match(zCompOut.hookSpecificOutput.updatedInput.command, /tm-compress\.mjs/);

    // 3c. ZCode SessionStart advertises Graph readiness when local graph-runtime exists
    const zGraphCache = path.join(TMP, "zcode-graph-cache");
    const fakeTs = path.join(zGraphCache, "graph-runtime", "node_modules", "typescript", "lib", "typescript.js");
    fs.mkdirSync(path.dirname(fakeTs), { recursive: true });
    fs.writeFileSync(fakeTs, "module.exports = {};\n", "utf8");
    const zStart = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(ZCODE_ROOT, "scripts", "session_start.mjs")], {
        env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: zGraphCache },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, stdout, stderr }));
      child.stdin.end(JSON.stringify({ session_id: "z-s3", cwd: zRepo }));
    });
    assert.equal(zStart.status, 0, zStart.stderr);
    const zStartOut = JSON.parse(zStart.stdout);
    assert.deepEqual(Object.keys(zStartOut), ["hookSpecificOutput"]);
    assert.equal(zStartOut.hookSpecificOutput.hookEventName, "SessionStart");
    assert.match(zStartOut.hookSpecificOutput.additionalContext, /Graph: ready \(JS\/TS\)/);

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
      env: { ...process.env, ZCODE_HOME: fakeZcode, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(inst.status, 0, inst.stderr);
    assert.ok(fs.existsSync(path.join(fakeZcode, "skills", "qdrant-team-memory-explore", "SKILL.md")));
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
    assert.equal(fs.existsSync(path.join(fakeZcode, "skills", "qdrant-team-memory-explore")), false);
    const afterUninst = JSON.parse(fs.readFileSync(path.join(fakeZcode, "cli", "config.json"), "utf8"));
    assert.equal(afterUninst.plugins.enabledPlugins["existing@official"], true);
    assert.equal(afterUninst.mcp, undefined);
    assert.equal(afterUninst.hooks, undefined);
    assert.equal(fs.readFileSync(path.join(fakeZcode, "AGENTS.md"), "utf8").trim(), "# Existing ZCode Rules");
  });

  it("supports T3 Code MCP, install/uninstall, Antigravity profile hook link, and dashboard t3code badge", async () => {
    const { renderConfigUiHtml } = await import(path.join(AGY_ROOT, "core", "config-ui-html.js"));
    const html = renderConfigUiHtml("test-ui");
    assert.match(html, /\.pbadge\.t3code\b/);
    assert.match(html, /T3 Code/);

    // 1. T3 Code MCP server responds to initialize + tools/list (8 tools including explore_code)
    const req1 = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" });
    const req2 = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const t3Mcp = spawnSync(process.execPath, [path.join(T3CODE_ROOT, "bin", "mcp-server.mjs")], {
      input: `${req1}\n${req2}\n`,
      encoding: "utf8",
      env: { ...process.env, T3CODE_TM_NO_UI_SERVER: "1", QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
    });
    assert.equal(t3Mcp.status, 0, t3Mcp.stderr);
    const msgs = t3Mcp.stdout.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(msgs[0].result.serverInfo.name, "t3codeqdrant-teammemory");
    assert.equal(msgs[1].result.tools.length, 8);
    assert.ok(msgs[1].result.tools.some((t) => t.name === "explore_code"));

    // 2. T3 Code install.sh & uninstall.sh preserve existing settings.json, use exact T3 transport schema,
    //    install/clean skills, and link/unlink agyqdrant-teamMemory in T3 Antigravity profiles
    const fakeT3 = path.join(TMP, "fake-t3-home");
    const fakeUserdata = path.join(fakeT3, "userdata");
    const fakeAgyProfileCfg = path.join(fakeUserdata, "providers", "antigravity", "hash123", "config");
    const fakeAgyPlugins = path.join(TMP, "fake-agy-plugins");
    fs.mkdirSync(fakeAgyProfileCfg, { recursive: true });
    fs.mkdirSync(path.join(fakeAgyPlugins, "agyqdrant-teamMemory"), { recursive: true });
    fs.writeFileSync(
      path.join(fakeUserdata, "settings.json"),
      JSON.stringify({
        idleCompaction: "onReturn",
        providerInstances: { antigravity: { driver: "antigravity", enabled: true } },
        mcpServers: { existing: { enabled: true, transport: { type: "stdio", command: "echo", args: [], env: [] } } },
      }, null, 2) + "\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(fakeAgyProfileCfg, "config.json"),
      JSON.stringify({ plugins: { swarm: { enabled: true } } }, null, 2) + "\n",
      "utf8"
    );

    const inst = spawnSync("bash", [path.join(T3CODE_ROOT, "install.sh")], {
      encoding: "utf8",
      env: {
        ...process.env,
        T3CODE_HOME: fakeT3,
        ANTIGRAVITY_PLUGINS_DIR: fakeAgyPlugins,
        QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR,
        QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR,
      },
    });
    assert.equal(inst.status, 0, inst.stderr);
    assert.ok(fs.existsSync(path.join(fakeT3, "skills", "qdrant-team-memory-explore", "SKILL.md")));
    const afterInst = JSON.parse(fs.readFileSync(path.join(fakeUserdata, "settings.json"), "utf8"));
    assert.equal(afterInst.idleCompaction, "onReturn");
    assert.equal(afterInst.providerInstances.antigravity.enabled, true);
    assert.equal(afterInst.mcpServers.existing.enabled, true);
    assert.equal(afterInst.mcpServers["t3codeqdrant-teammemory"].enabled, true);
    assert.equal(afterInst.mcpServers["t3codeqdrant-teammemory"].transport.type, "stdio");
    assert.match(afterInst.mcpServers["t3codeqdrant-teammemory"].transport.command, /mcp-server\.sh$/);
    assert.deepEqual(afterInst.mcpServers["t3codeqdrant-teammemory"].transport.args, []);
    assert.deepEqual(afterInst.mcpServers["t3codeqdrant-teammemory"].transport.env, []);

    const agyLink = path.join(fakeAgyProfileCfg, "plugins", "agyqdrant-teamMemory");
    assert.ok(fs.lstatSync(agyLink).isSymbolicLink());
    const profAfterInst = JSON.parse(fs.readFileSync(path.join(fakeAgyProfileCfg, "config.json"), "utf8"));
    assert.equal(profAfterInst.plugins.swarm.enabled, true);
    assert.equal(profAfterInst.plugins["agyqdrant-teamMemory"].enabled, true);

    const uninst = spawnSync("bash", [path.join(fakeT3, "qdrant-team-memory", "uninstall.sh")], {
      encoding: "utf8",
      env: { ...process.env, T3CODE_HOME: fakeT3 },
    });
    assert.equal(uninst.status, 0, uninst.stderr);
    assert.equal(fs.existsSync(path.join(fakeT3, "skills", "qdrant-team-memory-explore")), false);
    const afterUninst = JSON.parse(fs.readFileSync(path.join(fakeUserdata, "settings.json"), "utf8"));
    assert.equal(afterUninst.idleCompaction, "onReturn");
    assert.equal(afterUninst.mcpServers.existing.enabled, true);
    assert.equal(afterUninst.mcpServers["t3codeqdrant-teammemory"], undefined);
    assert.equal(fs.existsSync(agyLink), false);
    const profAfterUninst = JSON.parse(fs.readFileSync(path.join(fakeAgyProfileCfg, "config.json"), "utf8"));
    assert.equal(profAfterUninst.plugins.swarm.enabled, true);
    assert.equal(profAfterUninst.plugins["agyqdrant-teamMemory"], undefined);
  });

  it("enforces per-session configurable rules and RTK toggles in OpenCode, DSH, and ZCode", async () => {
    const prevCfg = loadConfig();
    const { default: ocPlugin } = await import(
      path.join(OPENCODE_ROOT, "plugin", "opencodeqdrant-teamMemory.js")
    );
    const dir = path.join(TMP, "multi-host-rules");
    fs.mkdirSync(dir, { recursive: true });
    addPolicyRule(dir, false);
    const mediumFile = path.join(dir, "med650.js");
    const hugeFile = path.join(dir, "huge4200.js");
    fs.writeFileSync(mediumFile, Array.from({ length: 650 }, (_, i) => `export const m${i} = ${i};`).join("\n"), "utf8");
    fs.writeFileSync(hugeFile, Array.from({ length: 4200 }, (_, i) => `export const h${i} = ${i};`).join("\n"), "utf8");

    try {
      saveConfig({
        hooks: { ...prevCfg.hooks, readGuard: true, bashReadGuard: true, rtkRewrite: true, postEditIndex: false },
        rules: { enabled: true, largeFileBlock: true, largeFileMaxLines: 400, duplicateReadBlock: true, duplicateWindowSteps: 48 },
      });

      // 1. OpenCode v2 hooks + _teamMemorySessionId injection on configure_team_memory
      const ocHooks = {};
      await ocPlugin.setup({
        location: { directory: dir },
        tool: { async hook(name, fn) { ocHooks[name] = fn; } },
      });
      const modCfgCall = { tool: "qdrant-teammemory_configure_team_memory", input: { scope: "session" }, sessionID: "oc-rule-a" };
      await ocHooks["execute.before"](modCfgCall);
      assert.equal(modCfgCall.input._teamMemorySessionId, "oc-rule-a");

      saveSessionOverride({ platform: "opencode", sessionId: "oc-rule-a" }, { rules: { largeFileMaxLines: 4000 }, hooks: { rtkRewrite: false } });
      await ocHooks["execute.before"]({ tool: "read", input: { filePath: mediumFile }, sessionID: "oc-rule-a" });
      assert.throws(
        () => ocHooks["execute.before"]({ tool: "read", input: { filePath: hugeFile }, sessionID: "oc-rule-a" }),
        /4200 lines > 4000/
      );
      assert.throws(
        () => ocHooks["execute.before"]({ tool: "read", input: { filePath: mediumFile }, sessionID: "oc-rule-b" }),
        /650 lines > 400/
      );
      const verboseOut = Array.from({ length: 60 }, (_, i) => `✓ test_${i} passed`).join("\n") + "\nTests: 60 passed";
      const evA = { tool: "bash", input: { command: "npx vitest run" }, sessionID: "oc-rule-a", status: "completed", result: { output: verboseOut } };
      await ocHooks["execute.after"](evA);
      assert.equal(evA.result.output, verboseOut);
      const evB = { tool: "bash", input: { command: "npx vitest run" }, sessionID: "oc-rule-b", status: "completed", result: { output: verboseOut } };
      await ocHooks["execute.after"](evB);
      assert.notEqual(evB.result.output, verboseOut);

      // 2. DSH team_memory_configure tool + per-session guard & RTK overrides
      const tools = new Map();
      const handlers = new Map();
      let guardFn = null;
      await applyDsh({
        tools: {
          register(t) { tools.set(t.name, t); },
          guard(fn) { guardFn = fn; },
        },
        inject() {},
        on(ev, fn) { handlers.set(ev, fn); },
      });
      const dshConfigTool = tools.get("team_memory_configure");
      assert.ok(dshConfigTool, "team_memory_configure should be registered");
      const cfgRes = await dshConfigTool.execute(
        { scope: "session", large_file_max_lines: 4000, rtk_enabled: false },
        { sessionId: "dsh-rule-a" }
      );
      assert.equal(cfgRes.effectiveConfig.rules.largeFileMaxLines, 4000);
      assert.equal(cfgRes.effectiveConfig.hooks.rtkRewrite, false);

      assert.equal(guardFn({ name: "read", arguments: { file_path: mediumFile }, agent: { session: { id: "dsh-rule-a", cwd: dir } } }), undefined);
      const dshBlockA = guardFn({ name: "read", arguments: { file_path: hugeFile }, agent: { session: { id: "dsh-rule-a", cwd: dir } } });
      assert.match(dshBlockA.reason, />4000/);
      const dshBlockB = guardFn({ name: "read", arguments: { file_path: mediumFile }, agent: { session: { id: "dsh-rule-b", cwd: dir } } });
      assert.match(dshBlockB.reason, />400/);

      const postExec = handlers.get("tools/post-execute");
      const dshPostA = await postExec(
        { name: "bash", arguments: { command: "npx vitest run" }, agent: { session: { id: "dsh-rule-a", cwd: dir } } },
        { content: [{ type: "text", text: verboseOut }] },
        async () => ({ kind: "accept" })
      );
      assert.equal(dshPostA.content, undefined);

      // DSH tool blocks cross-harness session overrides and keeps other harnesses isolated on global scope
      const crossRes = await dshConfigTool.execute(
        { scope: "session", session_id: "antigravity:other-chat", rules_enabled: false },
        { sessionId: "dsh-rule-a" }
      );
      assert.match(crossRes.error, /Cross-harness/);
      const dshGlob = await dshConfigTool.execute(
        { scope: "global", large_file_max_lines: 900 },
        { sessionId: "dsh-rule-a" }
      );
      assert.equal(dshGlob.effectiveConfig.rules.largeFileMaxLines, 900);
      assert.equal(loadPlatformConfig("antigravity").rules.largeFileMaxLines, 400);

      // 3. ZCode pre_tool_use respects per-session largeFileMaxLines
      saveSessionOverride({ platform: "zcode", sessionId: "z-rule-a" }, { rules: { largeFileMaxLines: 4000 } });
      const zA = spawnSync(process.execPath, [path.join(ZCODE_ROOT, "scripts", "pre_tool_use.mjs")], {
        input: JSON.stringify({ session_id: "z-rule-a", cwd: dir, tool_name: "Read", tool_input: { file_path: mediumFile } }),
        encoding: "utf8",
        env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
      });
      assert.equal(zA.status, 0);
      assert.equal(zA.stdout.trim(), "");

      const zB = spawnSync(process.execPath, [path.join(ZCODE_ROOT, "scripts", "pre_tool_use.mjs")], {
        input: JSON.stringify({ session_id: "z-rule-b", cwd: dir, tool_name: "Read", tool_input: { file_path: mediumFile } }),
        encoding: "utf8",
        env: { ...process.env, QDRANT_TEAM_MEMORY_CONFIG_DIR: CFG_DIR, QDRANT_TEAM_MEMORY_CACHE_DIR: CACHE_DIR },
      });
      assert.equal(zB.status, 0);
      assert.match(JSON.parse(zB.stdout).hookSpecificOutput.permissionDecisionReason, /650 lines > 400/);
    } finally {
      clearSessionOverride({ platform: "opencode", sessionId: "oc-rule-a" });
      clearSessionOverride({ platform: "dsh", sessionId: "dsh-rule-a" });
      clearSessionOverride({ platform: "zcode", sessionId: "z-rule-a" });
      resetHarnessConfig("dsh");
      saveConfig(prevCfg);
    }
  });
});
