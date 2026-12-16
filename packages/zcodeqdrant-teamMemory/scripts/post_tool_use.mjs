#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expandUser, isPathAllowed, loadEffectiveConfig, shouldRunHook } from "../core/config.js";

function done() {
  process.exit(0);
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

function findGitRoot(startDir) {
  let cur = path.resolve(expandUser(startDir));
  while (true) {
    if (fs.existsSync(path.join(cur, ".git"))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return "";
    cur = parent;
  }
}

function extractPatchFiles(patchText) {
  const files = [];
  const re = /^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s*(.+)$/gm;
  let m;
  while ((m = re.exec(String(patchText || ""))) !== null) {
    const p = m[1].trim();
    if (p) files.push(p);
  }
  return files;
}

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    payload = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    done();
  }

  const sessId = String(
    payload.session_id || payload.sessionId || process.env.CLAUDE_SESSION_ID || "default"
  );
  const cfg = loadEffectiveConfig({ platform: "zcode", sessionId: sessId });
  if (!shouldRunHook(cfg, "postEditIndex")) done();

  const toolName = String(payload.tool_name || payload.toolName || "");
  const input = payload.tool_input || payload.toolInput || {};
  const cwd = payload.cwd || process.env.ZCODE_PROJECT_DIR || process.env.CLAUDE_PROJECT_DIR || "";
  const bgScript = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../bin/bg-index.mjs"
  );
  const hookEnv = {
    ...process.env,
    QDRANT_TM_PLATFORM: "zcode",
    QDRANT_TM_SESSION_ID: sessId,
  };

  if (/^(ApplyPatch|apply_patch)$/i.test(toolName)) {
    const patchStr = typeof input === "string" ? input : String(input.patch || input.input || "");
    const files = extractPatchFiles(patchStr);
    const repoPath = cwd || process.cwd();
    if (!isPathAllowed(repoPath).allowed) done();
    if (files.length === 1) {
      const target = path.isAbsolute(files[0]) ? files[0] : path.resolve(repoPath, files[0]);
      const child = spawn(process.execPath, [bgScript, "file", repoPath, target], {
        detached: true,
        stdio: "ignore",
        env: hookEnv,
      });
      child.unref();
    } else {
      const child = spawn(process.execPath, [bgScript, "repo", repoPath], {
        detached: true,
        stdio: "ignore",
        env: hookEnv,
      });
      child.unref();
    }
    done();
  }

  const rawFile =
    input.file_path || input.filePath || input.path || input.Path || input.target_file || "";
  if (!rawFile || typeof rawFile !== "string") done();

  const absFile = path.isAbsolute(expandUser(rawFile))
    ? expandUser(rawFile)
    : path.resolve(cwd || process.cwd(), expandUser(rawFile));
  const repoPath = cwd || findGitRoot(path.dirname(absFile));
  if (!repoPath) done();
  if (!isPathAllowed(repoPath).allowed || !isPathAllowed(absFile).allowed) done();

  const child = spawn(process.execPath, [bgScript, "file", repoPath, absFile], {
    detached: true,
    stdio: "ignore",
    env: hookEnv,
  });
  child.unref();
  done();
}

main().catch(done);
