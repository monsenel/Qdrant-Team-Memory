#!/usr/bin/env bash
set -euo pipefail

ZCODE_HOME="${ZCODE_HOME:-$HOME/.zcode}"
TARGET_DIR="$ZCODE_HOME/qdrant-team-memory"
SKILLS_DIR="$ZCODE_HOME/skills"

rm -rf "$TARGET_DIR" \
  "$SKILLS_DIR/qdrant-team-memory-handoff" \
  "$SKILLS_DIR/qdrant-team-memory-configure" \
  "$SKILLS_DIR/qdrant-team-memory-explore"

node -e '
const fs = require("fs");
const path = require("path");
const zcodeHome = process.argv[1];

const cfgPath = path.join(zcodeHome, "cli", "config.json");
if (fs.existsSync(cfgPath)) {
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (cfg?.mcp?.servers && "zcodeqdrant-teammemory" in cfg.mcp.servers) {
      delete cfg.mcp.servers["zcodeqdrant-teammemory"];
      if (Object.keys(cfg.mcp.servers).length === 0) delete cfg.mcp.servers;
      if (Object.keys(cfg.mcp).length === 0) delete cfg.mcp;
    }
    if (cfg?.hooks?.events && typeof cfg.hooks.events === "object") {
      const isOurs = (g) =>
        Array.isArray(g?.hooks) &&
        g.hooks.some(
          (h) =>
            (typeof h?.command === "string" && h.command.includes("qdrant-team-memory")) ||
            (Array.isArray(h?.args) && h.args.some((a) => typeof a === "string" && a.includes("qdrant-team-memory")))
        );
      for (const ev of Object.keys(cfg.hooks.events)) {
        if (Array.isArray(cfg.hooks.events[ev])) {
          cfg.hooks.events[ev] = cfg.hooks.events[ev].filter((g) => !isOurs(g));
          if (cfg.hooks.events[ev].length === 0) delete cfg.hooks.events[ev];
        }
      }
      if (Object.keys(cfg.hooks.events).length === 0) delete cfg.hooks;
    }
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  } catch {
    // ignore malformed json
  }
}

const agentsPath = path.join(zcodeHome, "AGENTS.md");
if (fs.existsSync(agentsPath)) {
  const beginMd = "<!-- BEGIN zcodeqdrant-teamMemory -->";
  const endMd = "<!-- END zcodeqdrant-teamMemory -->";
  let md = fs.readFileSync(agentsPath, "utf8");
  md = md.replace(new RegExp(`\\n?${beginMd}[\\s\\S]*?${endMd}\\n?`, "g"), "\n").trimEnd();
  fs.writeFileSync(agentsPath, md ? md + "\n" : "", "utf8");
}
' "$ZCODE_HOME"

echo "Uninstalled zcodeqdrant-teamMemory from $ZCODE_HOME."
