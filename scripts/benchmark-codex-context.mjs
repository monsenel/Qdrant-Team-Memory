#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { addPolicyRule, saveConfig } from "../packages/shared-core/config.js";
import { deleteCollection } from "../packages/shared-core/qdrant.js";
import { indexRepo, saveMemory } from "../packages/shared-core/store.js";

const run = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));
const plugin = "packages/codexqdrant-teamMemory";
const [baseline = "ccedd22ad0cac9c634efaf461c453010965d17c7", model = "gpt-6.2-sol", effort = "medium"] = process.argv.slice(2);
const auth = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "auth.json");
assert.ok(fs.existsSync(auth), "The benchmark needs existing file-backed Codex auth.");

const cases = {
  recall: [["What fixture header does the team require for order requests? Reply concisely.", /X-Fixture-Order/i]],
  navigation: [["Locate buildOrder in the repo. Reply with its relative file path and the exact field it returns.", /src\/orders\.ts[\s\S]*orderReference|orderReference[\s\S]*src\/orders\.ts/i]],
  followups: [
    ["buildOrder buildOrder buildOrder — identify the source file and reply with its path.", /src\/orders\.ts/i],
    ["buildOrder buildOrder buildOrder — what field does it return? Reply with just the field.", /orderReference/i],
    ["buildOrder buildOrder buildOrder — confirm the source path and field together.", /src\/orders\.ts[\s\S]*orderReference|orderReference[\s\S]*src\/orders\.ts/i],
  ],
};

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-context-bench-"));
const installationId = randomUUID();
const fixture = path.join(temp, "fixture");
const archive = path.join(temp, "baseline-source");
const env = {
  ...process.env,
  QDRANT_TEAM_MEMORY_CONFIG_DIR: path.join(temp, "config"),
  QDRANT_TEAM_MEMORY_CACHE_DIR: path.join(temp, "cache"),
  TEAM_MEMORY_ALLOW_FILE: path.join(temp, "allow.txt"),
  TMPDIR: temp,
  CODEX_TM_NO_UI_SERVER: "1",
};
for (const name of ["QDRANT_TEAM_MEMORY_CONFIG_DIR", "QDRANT_TEAM_MEMORY_CACHE_DIR", "TEAM_MEMORY_ALLOW_FILE"]) {
  process.env[name] = env[name];
}

function setupArm(name, pluginPath) {
  const home = path.join(temp, name);
  const cache = path.join(home, "team-memory-cache");
  const tmp = path.join(home, "tmp");
  fs.mkdirSync(home, { mode: 0o700 });
  fs.mkdirSync(tmp);
  fs.writeFileSync(path.join(home, "installation_id"), installationId);
  fs.copyFileSync(auth, path.join(home, "auth.json"));
  fs.chmodSync(path.join(home, "auth.json"), 0o600);
  const modelCache = path.join(path.dirname(auth), "models_cache.json");
  if (fs.existsSync(modelCache)) fs.copyFileSync(modelCache, path.join(home, "models_cache.json"));
  fs.cpSync(env.QDRANT_TEAM_MEMORY_CACHE_DIR, cache, { recursive: true });
  fs.copyFileSync(path.join(pluginPath, "rules", "AGENTS.md"), path.join(home, "AGENTS.md"));
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginPath, "hooks", "hooks.json"), "utf8"));
  for (const groups of Object.values(manifest.hooks)) {
    for (const group of groups) {
      for (const hook of group.hooks) hook.command = JSON.stringify(path.resolve(pluginPath, hook.command));
    }
  }
  fs.writeFileSync(path.join(home, "hooks.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(home, "config.toml"), [
    'sandbox_mode = "read-only"',
    'approval_policy = "never"',
    "[mcp_servers.codexqdrant_teammemory]",
    `command = ${JSON.stringify(path.join(pluginPath, "bin", "mcp-server.sh"))}`,
  ].join("\n"));
  return { ...env, CODEX_HOME: home, QDRANT_TEAM_MEMORY_CACHE_DIR: cache, TMPDIR: tmp };
}

function totals(rows) {
  return Object.fromEntries(["uncached", "cached", "output", "checks", "briefs", "hints"]
    .map((key) => [key, rows.reduce((sum, row) => sum + (row[key] || 0), 0)]));
}

async function trial(scenario, trialEnv) {
  const cli = ["--json", "--dangerously-bypass-hook-trust", "-m", model,
    ...["code_mode", "apps", "plugins", "remote_plugin", "recommended_plugins"].flatMap((feature) => ["--disable", feature]),
    "-c", `model_reasoning_effort=${JSON.stringify(effort)}`];
  let id;
  const rows = [];
  for (const [prompt, expected] of cases[scenario]) {
    const args = id ? ["exec", "resume", ...cli, id, prompt] : ["exec", "--trust", ...cli, prompt];
    const pending = run("codex", args, {
      cwd: fixture, env: trialEnv, timeout: 120_000, maxBuffer: 4 * 1024 * 1024,
    });
    pending.child.stdin.end();
    const { stdout } = await pending.catch((err) => {
      if (err.killed && err.stdout?.includes('"type":"turn.completed"')) return err;
      throw err;
    });
    const events = stdout.trim().split("\n").map(JSON.parse);
    id ||= events.find((event) => event.type === "thread.started")?.thread_id;
    const usage = events.find((event) => event.type === "turn.completed")?.usage;
    assert.ok(id && usage, `Missing Codex usage for ${scenario}`);
    const answer = events.findLast((event) => event.item?.type === "agent_message")?.item.text || "";
    rows.push({
      uncached: usage.input_tokens - usage.cached_input_tokens,
      cached: usage.cached_input_tokens,
      output: usage.output_tokens,
      checks: Number(expected.test(answer)),
    });
  }
  const telemetry = path.join(trialEnv.QDRANT_TEAM_MEMORY_CACHE_DIR, "telemetry.jsonl");
  const events = fs.existsSync(telemetry)
    ? fs.readFileSync(telemetry, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
    : [];
  const scoped = events.filter((event) => event.platform === "codex" && event.sessionId === id);
  const result = totals(rows);
  result.briefs = scoped.filter((event) => event.event === "session_start").length;
  result.hints = scoped.filter((event) => event.event === "code_hints").length;
  assert.ok(result.briefs, "SessionStart hook did not emit a brief in the populated fixture");
  return result;
}

let cfg;
try {
  fs.mkdirSync(path.join(fixture, "src"), { recursive: true });
  fs.mkdirSync(archive);
  const archived = execFileSync("git", ["archive", baseline, plugin], { cwd: root });
  execFileSync("tar", ["-x", "-C", archive], { input: archived });
  const git = (...args) => execFileSync("git", args, { cwd: fixture, stdio: "ignore" });
  git("init", "-q");
  fs.writeFileSync(path.join(fixture, "src", "orders.ts"),
    "export function buildOrder(buildOrderInputs: string) { return { orderReference: buildOrderInputs }; }\n");
  for (let i = 0; i < 12; i++) {
    fs.writeFileSync(path.join(fixture, "src", `fixture-service-${i}.ts`),
      `export function fixtureLongServiceName${i}() { return ${i}; }\n`);
  }
  git("add", ".");
  git("-c", "user.name=Benchmark", "-c", "user.email=benchmark@example.invalid",
    "commit", "-qm", "Add order fixture and supporting services");
  addPolicyRule(fixture, false);
  const suffix = path.basename(temp).replace(/[^a-zA-Z0-9]/g, "");
  cfg = saveConfig({
    qdrantUrl: "http://127.0.0.1:6333", embedProvider: "builtin", embedDim: 128,
    codeCollection: `${suffix}_code`, memoryCollection: `${suffix}_memory`,
    hooks: { postEditIndex: false, readGuard: false, rtkRewrite: false },
  });
  const indexed = await indexRepo(fixture, cfg);
  assert.ok(indexed.files_indexed > 0, `Index preparation failed: ${JSON.stringify(indexed)}`);
  for (const content of [
    "Synthetic fixture guidance: keep order input documentation near its implementation.",
    "Synthetic fixture guidance: capture order response examples for future navigation.",
    "Synthetic fixture guidance: leave the service adapters under the src tree.",
    "Synthetic fixture guidance: use separate examples for validation and submission.",
    "For order requests in this fixture, the team requires the X-Fixture-Order header.",
  ]) {
    const memory = await saveMemory({ repoPath: fixture, content, kind: "decision" }, cfg);
    assert.ok(memory.id, `Failed to seed memory: ${JSON.stringify(memory)}`);
  }
  const arms = { baseline: setupArm("baseline", path.join(archive, plugin)), revised: setupArm("revised", path.join(root, plugin)) };
  const results = [];
  for (let rep = 0; rep < 3; rep++) {
    const order = rep % 2 ? ["revised", "baseline"] : ["baseline", "revised"];
    const round = await Promise.allSettled(Object.keys(cases).map(async (scenario) => {
      const pair = { scenario, trial: rep + 1 };
      for (const arm of order) pair[arm] = await trial(scenario, arms[arm]);
      console.log(JSON.stringify(pair));
      return pair;
    }));
    for (const result of round) {
      if (result.status === "rejected") throw result.reason;
      results.push(result.value);
    }
  }
  const baselineTotals = totals(results.map((row) => row.baseline));
  const revisedTotals = totals(results.map((row) => row.revised));
  const checksPreserved = Object.keys(cases).every((scenario) => {
    const pairs = results.filter((row) => row.scenario === scenario);
    return totals(pairs.map((row) => row.revised)).checks >= totals(pairs.map((row) => row.baseline)).checks;
  });
  console.log(JSON.stringify({
    baseline: baselineTotals,
    revised: revisedTotals,
    rolloutCriteriaMet: checksPreserved && revisedTotals.uncached < baselineTotals.uncached,
  }));
} finally {
  if (cfg) await Promise.allSettled([cfg.codeCollection, cfg.memoryCollection].map((name) => deleteCollection(cfg, name)));
  fs.rmSync(temp, { recursive: true, force: true });
}
