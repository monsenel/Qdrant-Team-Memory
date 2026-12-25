#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
T3CODE_HOME="${T3CODE_HOME:-$HOME/.t3}"
USERDATA_DIR="$T3CODE_HOME/userdata"
TARGET_DIR="$T3CODE_HOME/qdrant-team-memory"
SKILLS_DIR="$T3CODE_HOME/skills"
AGY_PLUGIN_DIR="${ANTIGRAVITY_PLUGINS_DIR:-$HOME/.gemini/config/plugins}/agyqdrant-teamMemory"
CONFIG_DIR="${QDRANT_TEAM_MEMORY_CONFIG_DIR:-$HOME/.config/qdrant-team-memory}"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (>= 20) is required but 'node' was not found on PATH." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "parseInt(process.versions.node.split('.')[0], 10)")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js >= 20 is required (found $(node -v))." >&2
  exit 1
fi

mkdir -p "$T3CODE_HOME" "$USERDATA_DIR" "$SKILLS_DIR"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cp -a "$SRC_DIR"/. "$TARGET_DIR"/
chmod +x "$TARGET_DIR"/bin/*.mjs "$TARGET_DIR"/bin/*.sh "$TARGET_DIR/install.sh" "$TARGET_DIR/uninstall.sh"

# 1. Install skills to $T3CODE_HOME/skills/
rm -rf "$SKILLS_DIR/qdrant-team-memory-handoff" "$SKILLS_DIR/qdrant-team-memory-configure" "$SKILLS_DIR/qdrant-team-memory-explore"
cp -a "$TARGET_DIR/skills/handoff" "$SKILLS_DIR/qdrant-team-memory-handoff"
cp -a "$TARGET_DIR/skills/configure" "$SKILLS_DIR/qdrant-team-memory-configure"
cp -a "$TARGET_DIR/skills/explore" "$SKILLS_DIR/qdrant-team-memory-explore"

# 2. Back up userdata/settings.json and register environment-level MCP server (exact T3 Code schema)
# 3. Also link & enable agyqdrant-teamMemory in any T3 Code Antigravity provider profiles when installed
node -e '
const fs = require("fs");
const path = require("path");

const userdataDir = process.argv[1];
const targetDir = process.argv[2];
const agyPluginDir = process.argv[3];

const settingsPath = path.join(userdataDir, "settings.json");
const settingsBak = path.join(userdataDir, "settings.json.bak-qdrant-tm");
let settings = {};
if (fs.existsSync(settingsPath)) {
  const raw = fs.readFileSync(settingsPath, "utf8");
  if (!fs.existsSync(settingsBak)) {
    fs.writeFileSync(settingsBak, raw, { encoding: "utf8", mode: 0o600 });
  }
  settings = JSON.parse(raw);
}
if (!settings.mcpServers || typeof settings.mcpServers !== "object" || Array.isArray(settings.mcpServers)) {
  settings.mcpServers = {};
}
settings.mcpServers["t3codeqdrant-teammemory"] = {
  enabled: true,
  transport: {
    type: "stdio",
    command: path.join(targetDir, "bin", "mcp-server.sh"),
    args: [],
    env: [],
  },
};
fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });

const agyProfilesRoot = path.join(userdataDir, "providers", "antigravity");
let linkedProfiles = 0;
if (fs.existsSync(agyPluginDir) && fs.existsSync(agyProfilesRoot)) {
  for (const ent of fs.readdirSync(agyProfilesRoot, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const cfgDir = path.join(agyProfilesRoot, ent.name, "config");
    if (!fs.existsSync(cfgDir) || !fs.statSync(cfgDir).isDirectory()) continue;

    const pluginsDir = path.join(cfgDir, "plugins");
    fs.mkdirSync(pluginsDir, { recursive: true });
    const linkPath = path.join(pluginsDir, "agyqdrant-teamMemory");
    try {
      const lst = fs.lstatSync(linkPath);
      if (lst.isSymbolicLink()) fs.unlinkSync(linkPath);
      else fs.rmSync(linkPath, { recursive: true, force: true });
    } catch {
      // absent
    }
    fs.symlinkSync(agyPluginDir, linkPath, "dir");

    const profCfgPath = path.join(cfgDir, "config.json");
    const profBak = path.join(cfgDir, "config.json.bak-qdrant-tm");
    let profCfg = {};
    if (fs.existsSync(profCfgPath)) {
      const raw = fs.readFileSync(profCfgPath, "utf8");
      if (!fs.existsSync(profBak)) {
        fs.writeFileSync(profBak, raw, { encoding: "utf8", mode: 0o600 });
      }
      try {
        profCfg = JSON.parse(raw);
      } catch {
        profCfg = {};
      }
    }
    if (!profCfg.plugins || typeof profCfg.plugins !== "object") profCfg.plugins = {};
    profCfg.plugins["agyqdrant-teamMemory"] = { enabled: true };
    fs.writeFileSync(profCfgPath, JSON.stringify(profCfg, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    linkedProfiles++;
  }
}
if (linkedProfiles > 0) {
  console.log(`Linked agyqdrant-teamMemory plugin into ${linkedProfiles} T3 Code Antigravity profile(s).`);
}
' "$USERDATA_DIR" "$TARGET_DIR" "$AGY_PLUGIN_DIR"

# 4. Create default shared config.json if absent
mkdir -p "$CONFIG_DIR"
if [ ! -f "$CONFIG_DIR/config.json" ]; then
  cat > "$CONFIG_DIR/config.json" <<'JSON'
{
  "qdrantUrl": "http://127.0.0.1:6333",
  "qdrantApiKey": "",
  "codeCollection": "code_chunks",
  "memoryCollection": "team_memories",
  "embedProvider": "auto",
  "ollamaUrl": "http://127.0.0.1:11434",
  "ollamaModel": "bge-m3",
  "openaiBaseUrl": "",
  "openaiApiKey": "",
  "openaiModel": "text-embedding-3-small",
  "embedDim": 1024,
  "configUiPort": 8769,
  "handoffNudgeSteps": 120,
  "hooks": {
    "sessionBrief": true,
    "codeHints": true,
    "readGuard": true,
    "bashReadGuard": true,
    "rtkRewrite": true,
    "postEditIndex": true,
    "handoffNudge": true
  }
}
JSON
fi

if [ -f "${QDRANT_TEAM_MEMORY_CACHE_DIR:-$HOME/.cache/qdrant-team-memory}/config-ui.pid" ]; then
  node "$TARGET_DIR/bin/config-ui.mjs" restart >/dev/null 2>&1 || true
fi

echo ""
echo "Installed t3codeqdrant-teamMemory to: $TARGET_DIR"
echo "Updated: $USERDATA_DIR/settings.json, $SKILLS_DIR/"
echo "Shared config: $CONFIG_DIR/config.json"
echo ""
echo "Next steps:"
echo "  1. Restart T3 Code Desktop / Server so it loads t3codeqdrant-teammemory (check Settings -> MCP servers)."
echo "  2. Open the Live Dashboard at http://127.0.0.1:8769 to manage Qdrant & allowlist folders."
echo ""

node "$TARGET_DIR/core/runtime.js" t3code
