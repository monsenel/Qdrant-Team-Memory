#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPENCODE_CONFIG_DIR="${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}"
TARGET_DIR="$OPENCODE_CONFIG_DIR/qdrant-team-memory"
PLUGINS_DIR="$OPENCODE_CONFIG_DIR/plugins"
SKILLS_DIR="$OPENCODE_CONFIG_DIR/skills"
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

mkdir -p "$OPENCODE_CONFIG_DIR" "$PLUGINS_DIR" "$SKILLS_DIR"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cp -a "$SRC_DIR"/. "$TARGET_DIR"/
chmod +x "$TARGET_DIR"/bin/*.mjs "$TARGET_DIR"/bin/*.sh "$TARGET_DIR/install.sh" "$TARGET_DIR/uninstall.sh"

# 1. Install OpenCode plugin entrypoint in ~/.config/opencode/plugins/
cat > "$PLUGINS_DIR/opencodeqdrant-teamMemory.js" <<EOF
// Managed by opencodeqdrant-teamMemory installer
export { default } from "${TARGET_DIR}/plugin/opencodeqdrant-teamMemory.js";
EOF

# 2. Install skills
rm -rf "$SKILLS_DIR/qdrant-team-memory-handoff" "$SKILLS_DIR/qdrant-team-memory-configure" "$SKILLS_DIR/qdrant-team-memory-explore"
cp -a "$TARGET_DIR/skills/handoff" "$SKILLS_DIR/qdrant-team-memory-handoff"
cp -a "$TARGET_DIR/skills/configure" "$SKILLS_DIR/qdrant-team-memory-configure"
cp -a "$TARGET_DIR/skills/explore" "$SKILLS_DIR/qdrant-team-memory-explore"

# 3. Back up opencode.json and register local MCP server (OpenCode flat mcp.<name> format)
node -e '
const fs = require("fs");
const path = require("path");

const cfgDir = process.argv[1];
const targetDir = process.argv[2];
const jsonPath = path.join(cfgDir, "opencode.json");
const bakPath = path.join(cfgDir, "opencode.json.bak-qdrant-tm");

let cfg = { "$schema": "https://opencode.ai/config.json" };
if (fs.existsSync(jsonPath)) {
  const raw = fs.readFileSync(jsonPath, "utf8");
  if (!fs.existsSync(bakPath)) fs.writeFileSync(bakPath, raw, { encoding: "utf8", mode: 0o600 });
  cfg = JSON.parse(raw);
}
if (!cfg.mcp || typeof cfg.mcp !== "object") cfg.mcp = {};
if (cfg.mcp.servers && typeof cfg.mcp.servers === "object" && "qdrant-teammemory" in cfg.mcp.servers) {
  delete cfg.mcp.servers["qdrant-teammemory"];
  if (Object.keys(cfg.mcp.servers).length === 0) delete cfg.mcp.servers;
}
cfg.mcp["qdrant-teammemory"] = {
  type: "local",
  command: [path.join(targetDir, "bin", "mcp-server.sh")],
};
fs.writeFileSync(jsonPath, JSON.stringify(cfg, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });

// 4. Merge AGENTS.md rules cleanly
const agentsPath = path.join(cfgDir, "AGENTS.md");
const rulesBody = fs.readFileSync(path.join(targetDir, "rules", "AGENTS.md"), "utf8").trim();
const beginMd = "<!-- BEGIN opencodeqdrant-teamMemory -->";
const endMd = "<!-- END opencodeqdrant-teamMemory -->";
const mdBlock = `${beginMd}\n${rulesBody}\n${endMd}`;
let agents = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath, "utf8") : "";
const mdRe = new RegExp(`\\n?${beginMd}[\\s\\S]*?${endMd}\\n?`, "g");
agents = agents.replace(mdRe, "\n").trimEnd();
agents = agents ? `${agents}\n\n${mdBlock}\n` : `${mdBlock}\n`;
fs.writeFileSync(agentsPath, agents, "utf8");
' "$OPENCODE_CONFIG_DIR" "$TARGET_DIR"

# 5. Create default shared config.json if absent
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
echo "Installed opencodeqdrant-teamMemory to: $TARGET_DIR"
echo "Plugin registered at: $PLUGINS_DIR/opencodeqdrant-teamMemory.js"
echo "Updated: $OPENCODE_CONFIG_DIR/opencode.json, $OPENCODE_CONFIG_DIR/AGENTS.md"
echo "Shared config: $CONFIG_DIR/config.json"
echo ""
echo "Next steps:"
echo "  1. Restart OpenCode Desktop / CLI so it loads the MCP server and plugin hooks."
echo "  2. Open the Live Dashboard at http://127.0.0.1:8769 to manage Qdrant & allowlist folders."
echo ""

node "$TARGET_DIR/core/runtime.js" opencode
