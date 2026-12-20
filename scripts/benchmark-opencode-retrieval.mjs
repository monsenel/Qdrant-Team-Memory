// Compare the two OpenCode prompt hooks using isolated local Qdrant collections.
// Optional Ollama model gets fixed fixture data only. No generated command is run.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addPolicyRule, saveConfig } from "../packages/shared-core/config.js";
import { deleteCollection } from "../packages/shared-core/qdrant.js";
import { indexRepo, saveMemory } from "../packages/shared-core/store.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const [baseline = "ccedd22ad0cac9c634efaf461c453010965d17c7", model] = process.argv.slice(2);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tm-oc-bench-"));
const repo = path.join(tmp, "shop");
const plugin = "packages/opencodeqdrant-teamMemory";
const id = "oc_bench_" + randomUUID().replaceAll("-", "");
process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR = path.join(tmp, "config");
process.env.QDRANT_TEAM_MEMORY_CACHE_DIR = path.join(tmp, "cache");
delete process.env.TEAM_MEMORY_ALLOW_FILE;
const cfg = saveConfig({
  qdrantUrl: "http://127.0.0.1:6333", embedProvider: "ollama", ollamaUrl: "http://127.0.0.1:11434",
  ollamaModel: "bge-m3", embedDim: 1024, memoryCollection: id + "_memory", codeCollection: id + "_code",
  hooks: { postEditIndex: false, handoffNudge: false },
});
const tasks = [
  ["Which header do we require for order requests? Answer with the header only.", /X-Fixture-Order/i],
  ["Which file defines buildOrder? Respond with only the file path.", /orders\.js/],
  ["Which header do we require for order requests? Answer with the header only.", /X-Fixture-Order/i],
  ["What is the session expiry grace period? Give the exact number of seconds.", /137/],
];
async function answer(messages, role) {
  let input = 0, searches = 0;
  for (let turn = 0; turn < 3; turn++) {
    const res = await fetch(cfg.ollamaUrl + "/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(90000),
      body: JSON.stringify({ model, messages, stream: false, think: false, keep_alive: "2m",
        options: { temperature: 0, seed: 31, num_predict: 128, num_ctx: 4096 },
        tools: turn === 2 ? [] : [{ type: "function", function: { name: "grep", description: "Search the project source files for a symbol.",
          parameters: { type: "object", properties: { symbol: { type: "string" } }, required: ["symbol"] } } }] }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || String(res.status));
    input += data.prompt_eval_count || 0;
    messages.push(data.message);
    if (!data.message.tool_calls?.length) return { input, searches, correct: role.test(data.message.content) };
    for (const call of data.message.tool_calls) {
      searches++;
      const symbol = call.function.arguments?.symbol;
      const content = symbol && "buildOrder".includes(symbol) ? "orders.js:1 export function buildOrder() {}" : "No matches";
      messages.push({ role: "tool", tool_name: "grep", content });
    }
  }
  return { input, searches, correct: false };
}
try {
  fs.mkdirSync(repo);
  addPolicyRule(repo);
  fs.writeFileSync(path.join(repo, "orders.js"), "export function buildOrder() {}\n");
  const archive = execFileSync("git", ["archive", "--format=tar", baseline, plugin], { cwd: root });
  execFileSync("tar", ["-xf", "-", "-C", tmp], { input: archive });
  const indexed = await indexRepo(repo, cfg);
  if (indexed.unavailable) throw new Error("Local Qdrant and Ollama bge-m3 are required");
  for (const content of [
    "The required HTTP header for order requests is X-Fixture-Order.",
    "The session expiry grace period is 137 seconds.",
    "UI icons use SVG.", "Footer links open in a new tab.", "Ship CSS in a single bundle.",
  ]) {
    const saved = await saveMemory({ repoPath: repo, kind: "decision", content }, cfg);
    if (saved.unavailable) throw new Error("Unable to seed benchmark");
  }
  const runs = [];
  for (const [variant, base] of [["baseline", tmp], ["candidate", root]]) {
    const { default: oc } = await import(pathToFileURL(path.join(base, plugin, "plugin", "opencodeqdrant-teamMemory.js")));
    for (const hook of ["chat.message", "session.context"]) {
      const sessionID = id + variant + hook;
      const hooks = hook === "chat.message" ? await oc.server({ directory: repo }) : null;
      const registeredHooks = {};
      const ctx = {
        location: { directory: repo },
        tool: { hook: async () => {} },
        session: { hook: async (name, fn) => { registeredHooks[name] = fn; } },
      };
      if (hook === "session.context") await oc.setup(ctx);
      if (hook === "session.context" && !registeredHooks.context) throw new Error("session.hook('context') was not registered");
      const messages = [{ role: "system", content: "Answer from project context. Use grep if needed. Say unknown if the answer is missing." }];
      for (const [prompt, expected] of tasks) {
        const output = { parts: [{ type: "text", text: prompt }] };
        const start = performance.now();
        if (hooks) await hooks["chat.message"]({ sessionID }, output);
        else await registeredHooks.context({ sessionID, messages: [{ role: "user", parts: output.parts }] });
        const ms = Math.round(performance.now() - start);
        const additions = output.parts.slice(1).map(p => p.text).join("\n");
        messages.push({ role: "user", content: prompt + "\n" + additions });
        const result = { variant, hook, ms, bytes: Buffer.byteLength(additions), available: messages.some(m => m.role === "user" && expected.test(m.content)) };
        if (model) Object.assign(result, await answer(messages, expected));
        runs.push(result);
        console.log(JSON.stringify(result));
      }
    }
  }
  if (!runs.filter(r => r.variant === "candidate").every(r => r.available)) process.exitCode = 1;
} finally {
  await Promise.allSettled([cfg.memoryCollection, cfg.codeCollection].map(name => deleteCollection(cfg, name)));
  fs.rmSync(tmp, { recursive: true, force: true });
}
