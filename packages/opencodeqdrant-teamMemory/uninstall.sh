#!/usr/bin/env bash
set -euo pipefail

OPENCODE_CONFIG_DIR="${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}"
TARGET_DIR="$OPENCODE_CONFIG_DIR/qdrant-team-memory"
PLUGINS_DIR="$OPENCODE_CONFIG_DIR/plugins"
SKILLS_DIR="$OPENCODE_CONFIG_DIR/skills"

rm -rf "$TARGET_DIR" \
  "$PLUGINS_DIR/opencodeqdrant-teamMemory.js" \
  "$SKILLS_DIR/qdrant-team-memory-handoff" \
  "$SKILLS_DIR/qdrant-team-memory-configure" \
  "$SKILLS_DIR/qdrant-team-memory-explore"

node -e '
const fs = require("fs");
const path = require("path");
const cfgDir = process.argv[1];

const jsonPath = path.join(cfgDir, "opencode.json");
if (fs.existsSync(jsonPath)) {
  try {
    const cfg = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    if (cfg?.mcp) {
      if ("qdrant-teammemory" in cfg.mcp) delete cfg.mcp["qdrant-teammemory"];
      if (cfg.mcp.servers && "qdrant-teammemory" in cfg.mcp.servers) {
        delete cfg.mcp.servers["qdrant-teammemory"];
        if (Object.keys(cfg.mcp.servers).length === 0) delete cfg.mcp.servers;
      }
      if (Object.keys(cfg.mcp).length === 0) delete cfg.mcp;
    }
    fs.writeFileSync(jsonPath, JSON.stringify(cfg, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  } catch {
    // ignore malformed json
  }
}

const agentsPath = path.join(cfgDir, "AGENTS.md");
if (fs.existsSync(agentsPath)) {
  const beginMd = "<!-- BEGIN opencodeqdrant-teamMemory -->";
  const endMd = "<!-- END opencodeqdrant-teamMemory -->";
  let md = fs.readFileSync(agentsPath, "utf8");
  md = md.replace(new RegExp(`\\n?${beginMd}[\\s\\S]*?${endMd}\\n?`, "g"), "\n").trimEnd();
  fs.writeFileSync(agentsPath, md ? md + "\n" : "", "utf8");
}
' "$OPENCODE_CONFIG_DIR"

echo "Uninstalled opencodeqdrant-teamMemory from $OPENCODE_CONFIG_DIR."
