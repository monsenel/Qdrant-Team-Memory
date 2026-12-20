#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_DIR_NAME="agyqdrant-teamMemory"
TARGET_BASE="${ANTIGRAVITY_PLUGINS_DIR:-$HOME/.gemini/config/plugins}"
TARGET_DIR="$TARGET_BASE/$PLUGIN_DIR_NAME"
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

mkdir -p "$TARGET_BASE"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cp -a "$SRC_DIR"/. "$TARGET_DIR"/

chmod +x "$TARGET_DIR"/bin/*.mjs "$TARGET_DIR"/bin/*.sh "$TARGET_DIR"/scripts/*.mjs "$TARGET_DIR/install.sh"

# Resolve mcp_config.json command to an absolute path in the installed directory
node -e '
const fs = require("fs");
const path = require("path");
const targetDir = process.argv[1];
const mcpPath = path.join(targetDir, "mcp_config.json");
const cfg = JSON.parse(fs.readFileSync(mcpPath, "utf8"));
if (cfg.mcpServers && cfg.mcpServers["qdrant"]) {
  cfg.mcpServers["qdrant"].command = path.join(targetDir, "bin", "mcp-server.sh");
}
fs.writeFileSync(mcpPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
' "$TARGET_DIR"

# Create default config.json if absent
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
echo "Installed agyqdrant-teamMemory to: $TARGET_DIR"
echo "Config file: $CONFIG_DIR/config.json"
echo ""
echo "Next steps:"
echo "  1. Open/reload Antigravity (plugin appears under Customizations -> Plugins as agyqdrant-teamMemory)."
echo "  2. Open the local Config Web UI at http://127.0.0.1:8769 (starts automatically with MCP, or run:"
echo "       node \"$TARGET_DIR/bin/config-ui.mjs\""
echo "     ) to set your Qdrant URL and allowlisted workspace folders."
echo ""

node "$TARGET_DIR/core/runtime.js" antigravity
