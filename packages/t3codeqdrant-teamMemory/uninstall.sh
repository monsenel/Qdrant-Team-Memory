#!/usr/bin/env bash
set -euo pipefail

T3CODE_HOME="${T3CODE_HOME:-$HOME/.t3}"
USERDATA_DIR="$T3CODE_HOME/userdata"
TARGET_DIR="$T3CODE_HOME/qdrant-team-memory"
SKILLS_DIR="$T3CODE_HOME/skills"

rm -rf "$TARGET_DIR" \
  "$SKILLS_DIR/qdrant-team-memory-handoff" \
  "$SKILLS_DIR/qdrant-team-memory-configure" \
  "$SKILLS_DIR/qdrant-team-memory-explore"

node -e '
const fs = require("fs");
const path = require("path");
const userdataDir = process.argv[1];

const settingsPath = path.join(userdataDir, "settings.json");
if (fs.existsSync(settingsPath)) {
  try {
    const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    if (settings?.mcpServers && "t3codeqdrant-teammemory" in settings.mcpServers) {
      delete settings.mcpServers["t3codeqdrant-teammemory"];
      if (Object.keys(settings.mcpServers).length === 0) delete settings.mcpServers;
    }
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  } catch {
    // ignore malformed json
  }
}

const agyProfilesRoot = path.join(userdataDir, "providers", "antigravity");
if (fs.existsSync(agyProfilesRoot)) {
  for (const ent of fs.readdirSync(agyProfilesRoot, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const cfgDir = path.join(agyProfilesRoot, ent.name, "config");
    const linkPath = path.join(cfgDir, "plugins", "agyqdrant-teamMemory");
    try {
      const lst = fs.lstatSync(linkPath);
      if (lst.isSymbolicLink()) fs.unlinkSync(linkPath);
    } catch {
      // absent
    }
    const profCfgPath = path.join(cfgDir, "config.json");
    if (fs.existsSync(profCfgPath)) {
      try {
        const profCfg = JSON.parse(fs.readFileSync(profCfgPath, "utf8"));
        if (profCfg?.plugins && "agyqdrant-teamMemory" in profCfg.plugins) {
          delete profCfg.plugins["agyqdrant-teamMemory"];
          if (Object.keys(profCfg.plugins).length === 0) delete profCfg.plugins;
        }
        fs.writeFileSync(profCfgPath, JSON.stringify(profCfg, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
      } catch {
        // ignore malformed json
      }
    }
  }
}
' "$USERDATA_DIR"

echo "Uninstalled t3codeqdrant-teamMemory from $T3CODE_HOME."
