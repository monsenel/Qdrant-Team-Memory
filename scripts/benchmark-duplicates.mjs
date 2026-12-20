import { mkdtemp, rm, mkdir, copyFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STORES = ["agy", "codex", "dsh", "opencode", "zcode"];
const COMMIT = "ccedd22ad0cac9c634efaf461c453010965d17c7";

import assert from "node:assert/strict";
import { deleteCollection } from "../packages/shared-core/qdrant.js";
import { saveConfig, addPolicyRule } from "../packages/shared-core/config.js";

const tmp = await mkdtemp(join(tmpdir(), "bench-dup-"));
const fixture = join(tmp, "fixture");
const collection = "bench_dup_" + randomUUID().replaceAll("-", "");
let cfg;
try {
  await mkdir(fixture);
  const copies = STORES.map(pkg => "packages/" + pkg + "qdrant-teamMemory/core/store.js");
  const archive = execFileSync("git", ["archive", COMMIT, "packages/shared-core", ...copies], { cwd: ROOT });
  execFileSync("tar", ["-xf", "-"], { cwd: tmp, input: archive });
  for (const file of ["packages/shared-core/store.js", ...copies]) {
    const dst = join(fixture, file);
    await mkdir(dirname(dst), { recursive: true });
    await copyFile(join(tmp, file), dst);
  }
  process.env.QDRANT_TEAM_MEMORY_CONFIG_DIR = join(tmp, "config");
  process.env.QDRANT_TEAM_MEMORY_CACHE_DIR = join(tmp, "cache");
  delete process.env.TEAM_MEMORY_ALLOW_FILE;
  cfg = saveConfig({
    embedProvider: "builtin", embedDim: 128, qdrantUrl: "http://127.0.0.1:6333",
    codeCollection: collection, memoryCollection: collection + "_memory",
    retrieval: { canonicalPaths: ["packages/shared-core"] },
  });
  addPolicyRule(fixture);
  const baselineMod = await import(
    pathToFileURL(join(tmp, "packages/shared-core/store.js")).href
  );
  const candidateMod = await import(
    pathToFileURL(join(ROOT, "packages/shared-core/store.js")).href
  );

  // --- index once with baseline ---
  assert.equal((await baselineMod.indexRepo(fixture, cfg)).files_indexed, 6);

  // --- search both against same collection ---
  const [baselineRes, candidateRes] = await Promise.all([
    baselineMod.searchCode(fixture, "indexRepo", 5, cfg, { skipEvent: true }),
    candidateMod.searchCode(fixture, "indexRepo", 5, cfg, { skipEvent: true }),
  ]);

  const summarize = ({ results }) => ({
    paths: results.map(r => r.file_path),
    symbols: results.map(r => r.symbol_name),
    bytes: Buffer.byteLength(JSON.stringify(results)),
    countIndexRepo: results.filter(r => r.symbol_name === "indexRepo").length,
  });
  const output = { baseline: summarize(baselineRes), candidate: summarize(candidateRes) };
  console.log(JSON.stringify(output, null, 2));
  assert.equal(output.candidate.countIndexRepo, 1);
  assert.equal(candidateRes.results.find(r => r.symbol_name === "indexRepo").file_path, "packages/shared-core/store.js");
} finally {
  try { if (cfg) await deleteCollection(cfg, collection); }
  finally { await rm(tmp, { recursive: true, force: true }); }
}
