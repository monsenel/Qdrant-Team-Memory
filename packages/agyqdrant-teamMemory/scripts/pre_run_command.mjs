#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chooseCommandRewrite } from "../core/compressor.js";
import { loadConfig } from "../core/config.js";
import { recordEvent } from "../core/telemetry.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPRESS_BIN = path.resolve(HERE, "../bin/tm-compress.mjs");

function allow(overwriteCmd = null) {
  const out = { decision: "allow" };
  if (overwriteCmd) out.overwrite = { CommandLine: overwriteCmd };
  process.stdout.write(JSON.stringify(out) + "\n");
  process.exit(0);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    allow();
  }

  const cfg = loadConfig();
  if (!cfg.hooks.rtkRewrite) allow();

  const args = payload?.toolCall?.args || {};
  const cmd = String(args.CommandLine || "").trim();
  const sessionId = String(payload.conversationId || "default");

  const chosen = chooseCommandRewrite(cmd, {
    platform: "antigravity",
    sessionId,
    compressBin: COMPRESS_BIN,
  });

  if (chosen) {
    if (chosen.mode === "rtk_rewrite") {
      recordEvent({
        platform: "antigravity",
        sessionId,
        event: "rtk_rewrite",
        tokensSavedEst: 350,
        detail: `${cmd.slice(0, 60)} -> ${chosen.command.slice(0, 60)}`,
        ok: true,
      });
    }
    allow(chosen.command);
  }
  allow();
}

main().catch(() => allow());
