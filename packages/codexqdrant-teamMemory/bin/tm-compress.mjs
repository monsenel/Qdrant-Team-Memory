#!/usr/bin/env node
import { spawnSync } from "node:child_process";

import { compressCommandOutput } from "../core/compressor.js";
import { computeRepoId, resolveRepoRoot } from "../core/store.js";
import { recordEvent } from "../core/telemetry.js";

function parseArgs(argv) {
  let platform = "unknown";
  let sessionId = "default";
  let idx = 0;
  while (idx < argv.length) {
    const a = argv[idx];
    if (a === "--platform" && idx + 1 < argv.length) {
      platform = argv[++idx];
      idx++;
    } else if (a === "--session" && idx + 1 < argv.length) {
      sessionId = argv[++idx];
      idx++;
    } else if (a === "--") {
      idx++;
      break;
    } else {
      break;
    }
  }
  const rest = argv.slice(idx);
  const cmd = rest.length === 1 ? rest[0] : rest.join(" ");
  return { platform, sessionId, cmd };
}

function main() {
  const { platform, sessionId, cmd } = parseArgs(process.argv.slice(2));
  if (!cmd.trim()) {
    process.exit(0);
  }

  const res = spawnSync("/bin/sh", ["-c", cmd], {
    encoding: "utf8",
    maxBuffer: 25 * 1024 * 1024,
  });

  const stdout = res.stdout || "";
  const stderr = res.stderr || "";
  const combined = stdout && stderr ? `${stdout.trimEnd()}\n${stderr}` : stdout || stderr;

  const comp = compressCommandOutput(cmd, combined);
  if (comp.compressed) {
    try {
      const repoId = computeRepoId(resolveRepoRoot(process.cwd()));
      recordEvent({
        platform,
        sessionId,
        repoId,
        event: "rtk_compress",
        tokensSavedEst: comp.tokensSavedEst,
        rawTokensEst: Math.round(comp.rawChars / 4),
        detail: `${comp.mode}: ${cmd.slice(0, 48)} (${comp.rawChars} -> ${comp.outChars} chars)`,
        ok: (res.status ?? 0) === 0,
      });
    } catch {
      // ignore telemetry failures
    }
    const out = comp.text.endsWith("\n") ? comp.text : comp.text + "\n";
    process.stdout.write(out);
  } else {
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
  }

  if (typeof res.status === "number") {
    process.exit(res.status);
  }
  if (res.signal) {
    process.exit(1);
  }
  process.exit(res.error ? 1 : 0);
}

main();
