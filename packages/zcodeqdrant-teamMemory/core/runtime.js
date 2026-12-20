// Each host reports its own registered tools. A dashboard never loads a host plugin.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { getCacheDir } from "./config.js";

const folder = () => path.join(getCacheDir(), "runtimes");
function rootOf(entry) {
  return path.basename(entry) === "index.js" ? path.dirname(entry) : path.dirname(path.dirname(entry));
}
function fingerprint(entry) {
  const hash = createHash("sha256");
  const root = rootOf(entry);
  for (const file of [entry, ...["runtime","store","graph","telemetry"].map(name => path.join(root,"core",name+".js"))]) {
    hash.update(fs.readFileSync(file));
  }
  return hash.digest("hex");
}

export function registerRuntime(platform, url, definitions) {
  try {
    const entry = fileURLToPath(url);
    const manifest = {antigravity:"plugin.json",codex:".codex-plugin/plugin.json",zcode:".zcode-plugin/plugin.json"}[platform] || "package.json";
    const version = JSON.parse(fs.readFileSync(path.join(rootOf(entry),manifest),"utf8")).version;
    const tools = definitions.map(t => t.name);
    const record = { platform, tools, version, entry, hash: fingerprint(entry), pid: process.pid,
      started: Date.now() - Math.round(process.uptime()*1000) };
    fs.mkdirSync(folder(), {recursive:true, mode:0o700});
    const file = path.join(folder(), platform+"-"+process.pid+".json");
    fs.writeFileSync(file, JSON.stringify(record), {mode:0o600});
    process.once("exit", () => { try { fs.unlinkSync(file); } catch {} });
  } catch { /* Diagnostics must never prevent activation. */ }
}

export function runtimeStatus(platform) {
  const instances = [];
  let files;
  try { files = fs.readdirSync(folder()); } catch { return instances; }
  for (const file of files) {
    if (!file.startsWith(platform+"-") || !file.endsWith(".json")) continue;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(folder(),file),"utf8"));
      if (r.platform !== platform || file !== platform+"-"+r.pid+".json") continue;
      process.kill(r.pid,0);
      let restart = true;
      try { restart = fingerprint(r.entry) !== r.hash; } catch {}
      instances.push({version:r.version, tools:r.tools, started:r.started, restart,
        graph:r.tools.includes(platform === "dsh" ? "team_memory_explore_code" : "explore_code")});
    } catch { /* Exited or incomplete registration. */ }
  }
  return instances;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const platform = process.argv[2];
  const live = runtimeStatus(platform);
  console.log(platform+" installed. "+(!live.length ? "Activation unverified. Open or restart the harness and check Settings." :
    live.some(r=>r.restart || !r.graph) ? "Restart required. Check Settings after restarting." : "Running with graph tools registered."));
}
