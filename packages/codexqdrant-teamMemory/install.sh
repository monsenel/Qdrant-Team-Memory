#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_NAME="codexqdrant-teammemory"
PLUGIN_DIR_NAME="codexqdrant-teamMemory"
MARKETPLACE_NAME="local-qdrant-plugins"
CODEX_HOME="${CODEX_HOME:-$HOME/.codex}"
TARGET_DIR="$CODEX_HOME/plugins/$PLUGIN_DIR_NAME"
MARKETPLACE_DIR="$CODEX_HOME/marketplaces/$MARKETPLACE_NAME"
MARKETPLACE_PLUGIN_DIR="$MARKETPLACE_DIR/plugins/$PLUGIN_NAME"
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

# 1. Install stable hook/script mirror at $CODEX_HOME/plugins/codexqdrant-teamMemory
mkdir -p "$CODEX_HOME/plugins" "$CODEX_HOME/skills" "$CODEX_HOME/marketplaces"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cp -a "$SRC_DIR"/. "$TARGET_DIR"/
chmod +x "$TARGET_DIR"/bin/*.mjs "$TARGET_DIR"/bin/*.sh "$TARGET_DIR"/scripts/*.mjs "$TARGET_DIR/install.sh" "$TARGET_DIR/uninstall.sh"

# 2. Populate local Codex marketplace layout at $CODEX_HOME/marketplaces/local-qdrant-plugins
rm -rf "$MARKETPLACE_DIR"
mkdir -p "$MARKETPLACE_DIR/.agents/plugins" "$MARKETPLACE_PLUGIN_DIR"
cp -a "$SRC_DIR"/. "$MARKETPLACE_PLUGIN_DIR"/
chmod +x "$MARKETPLACE_PLUGIN_DIR"/bin/*.mjs "$MARKETPLACE_PLUGIN_DIR"/bin/*.sh "$MARKETPLACE_PLUGIN_DIR"/scripts/*.mjs "$MARKETPLACE_PLUGIN_DIR/install.sh" "$MARKETPLACE_PLUGIN_DIR/uninstall.sh"

# Resolve relative hook commands inside the marketplace plugin manifest so native Codex plugin hooks
# always invoke the stable absolute scripts even when Codex launches hooks with workspace cwd.
node -e '
const fs = require("fs");
const path = require("path");
const targetDir = process.argv[1];
const pluginHooksPath = process.argv[2];
const cfg = JSON.parse(fs.readFileSync(pluginHooksPath, "utf8"));
for (const groups of Object.values(cfg.hooks || {})) {
  if (!Array.isArray(groups)) continue;
  for (const g of groups) {
    if (!Array.isArray(g.hooks)) continue;
    for (const h of g.hooks) {
      if (typeof h.command === "string" && h.command.startsWith("./")) {
        h.command = path.join(targetDir, h.command.slice(2));
      }
    }
  }
}
fs.writeFileSync(pluginHooksPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
' "$TARGET_DIR" "$MARKETPLACE_PLUGIN_DIR/hooks/hooks.json"

cat > "$MARKETPLACE_DIR/.agents/plugins/marketplace.json" <<'JSON'
{
  "name": "local-qdrant-plugins",
  "interface": {
    "displayName": "Local Qdrant Plugins"
  },
  "plugins": [
    {
      "name": "codexqdrant-teammemory",
      "source": {
        "source": "local",
        "path": "./plugins/codexqdrant-teammemory"
      },
      "policy": {
        "installation": "AVAILABLE",
        "authentication": "ON_USE"
      },
      "category": "Developer Tools"
    }
  ]
}
JSON

# 3. Back up config.toml and strip any legacy fallback [mcp_servers.codexqdrant_teammemory] block
node -e '
const fs = require("fs");
const path = require("path");
const codexHome = process.argv[1];
const tomlPath = path.join(codexHome, "config.toml");
const tomlBak = path.join(codexHome, "config.toml.bak-codexqdrant");
let toml = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, "utf8") : "";
if (fs.existsSync(tomlPath) && !fs.existsSync(tomlBak)) {
  fs.writeFileSync(tomlBak, toml, "utf8");
}
const beginToml = "# BEGIN codexqdrant-teamMemory";
const endToml = "# END codexqdrant-teamMemory";
const tomlRe = new RegExp(`\\n?${beginToml}[\\s\\S]*?${endToml}\\n?`, "g");
const cleaned = toml.replace(tomlRe, "\n").trimEnd();
fs.writeFileSync(tomlPath, cleaned ? cleaned + "\n" : "", "utf8");
' "$CODEX_HOME"

# 4. Try native Codex Marketplace plugin registration (Codex >= 0.169)
NATIVE_PLUGIN_INSTALLED=0
if [ "${CODEX_SKIP_PLUGIN_CLI:-0}" != "1" ] && command -v codex >/dev/null 2>&1; then
  CODEX_HOME="$CODEX_HOME" codex plugin remove "${PLUGIN_NAME}@${MARKETPLACE_NAME}" >/dev/null 2>&1 || true
  CODEX_HOME="$CODEX_HOME" codex plugin marketplace remove "$MARKETPLACE_NAME" >/dev/null 2>&1 || true
  if CODEX_HOME="$CODEX_HOME" codex plugin marketplace add "$MARKETPLACE_DIR" >/dev/null 2>&1 && \
     CODEX_HOME="$CODEX_HOME" codex plugin add "${PLUGIN_NAME}@${MARKETPLACE_NAME}" >/dev/null 2>&1; then
    NATIVE_PLUGIN_INSTALLED=1
    rm -rf "$CODEX_HOME/skills/qdrant-team-memory-handoff" "$CODEX_HOME/skills/qdrant-team-memory-configure" "$CODEX_HOME/skills/qdrant-team-memory-explore"
  fi
fi

# 5. Fallback if codex CLI was absent or plugin subcommand unsupported
if [ "$NATIVE_PLUGIN_INSTALLED" -eq 0 ]; then
  rm -rf "$CODEX_HOME/skills/qdrant-team-memory-handoff" "$CODEX_HOME/skills/qdrant-team-memory-configure" "$CODEX_HOME/skills/qdrant-team-memory-explore"
  cp -a "$TARGET_DIR/skills/handoff" "$CODEX_HOME/skills/qdrant-team-memory-handoff"
  cp -a "$TARGET_DIR/skills/configure" "$CODEX_HOME/skills/qdrant-team-memory-configure"
  cp -a "$TARGET_DIR/skills/explore" "$CODEX_HOME/skills/qdrant-team-memory-explore"

  node -e '
  const fs = require("fs");
  const path = require("path");
  const targetDir = process.argv[1];
  const codexHome = process.argv[2];

  const mcpJsonPath = path.join(targetDir, ".mcp.json");
  const mcpObj = JSON.parse(fs.readFileSync(mcpJsonPath, "utf8"));
  if (mcpObj.mcpServers && mcpObj.mcpServers.codexqdrant_teammemory) {
    mcpObj.mcpServers.codexqdrant_teammemory.command = path.join(targetDir, "bin", "mcp-server.sh");
  }
  fs.writeFileSync(mcpJsonPath, JSON.stringify(mcpObj, null, 2) + "\n", "utf8");

  const tomlPath = path.join(codexHome, "config.toml");
  let toml = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, "utf8").trimEnd() : "";
  const beginToml = "# BEGIN codexqdrant-teamMemory";
  const endToml = "# END codexqdrant-teamMemory";
  const escapedCmd = path.join(targetDir, "bin", "mcp-server.sh").replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
  const tomlBlock = [
    beginToml,
    "[mcp_servers.codexqdrant_teammemory]",
    `command = "${escapedCmd}"`,
    "args = []",
    "startup_timeout_sec = 15",
    endToml,
  ].join("\n");
  toml = toml ? `${toml}\n\n${tomlBlock}\n` : `${tomlBlock}\n`;
  fs.writeFileSync(tomlPath, toml, "utf8");
  ' "$TARGET_DIR" "$CODEX_HOME"
fi

# 6. Merge hooks.json and AGENTS.md rules cleanly
node -e '
const fs = require("fs");
const path = require("path");

const targetDir = process.argv[1];
const codexHome = process.argv[2];

const hooksPath = path.join(codexHome, "hooks.json");
const tplHooks = JSON.parse(fs.readFileSync(path.join(targetDir, "hooks", "hooks.json"), "utf8"));
let existingHooks = { hooks: {} };
if (fs.existsSync(hooksPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(hooksPath, "utf8"));
    if (parsed && typeof parsed === "object") {
      existingHooks = parsed;
      if (!existingHooks.hooks || typeof existingHooks.hooks !== "object") existingHooks.hooks = {};
    }
  } catch {
    existingHooks = { hooks: {} };
  }
}
const isOurs = (group) =>
  Array.isArray(group?.hooks) &&
  group.hooks.some((h) => typeof h?.command === "string" && h.command.includes("codexqdrant-teamMemory"));

for (const [ev, groups] of Object.entries(tplHooks.hooks || {})) {
  const prev = Array.isArray(existingHooks.hooks[ev]) ? existingHooks.hooks[ev].filter((g) => !isOurs(g)) : [];
  const nextGroups = groups.map((g) => ({
    ...g,
    hooks: (g.hooks || []).map((h) => ({
      ...h,
      command:
        typeof h.command === "string" && h.command.startsWith("./")
          ? path.join(targetDir, h.command.slice(2))
          : h.command,
    })),
  }));
  existingHooks.hooks[ev] = [...prev, ...nextGroups];
}
fs.writeFileSync(hooksPath, JSON.stringify(existingHooks, null, 2) + "\n", "utf8");

const agentsPath = path.join(codexHome, "AGENTS.md");
const rulesBody = fs.readFileSync(path.join(targetDir, "rules", "AGENTS.md"), "utf8").trim();
const beginMd = "<!-- BEGIN codexqdrant-teamMemory -->";
const endMd = "<!-- END codexqdrant-teamMemory -->";
const mdBlock = `${beginMd}\n${rulesBody}\n${endMd}`;
let agents = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath, "utf8") : "";
const mdRe = new RegExp(`\\n?${beginMd}[\\s\\S]*?${endMd}\\n?`, "g");
agents = agents.replace(mdRe, "\n").trimEnd();
agents = agents ? `${agents}\n\n${mdBlock}\n` : `${mdBlock}\n`;
fs.writeFileSync(agentsPath, agents, "utf8");
' "$TARGET_DIR" "$CODEX_HOME"

# 7. Create default config.json if absent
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
    "rtkRewrite": true,
    "postEditIndex": true
  }
}
JSON
fi

echo ""
if [ "$NATIVE_PLUGIN_INSTALLED" -eq 1 ]; then
  echo "Installed codexqdrant-teamMemory natively via Codex Marketplace ($MARKETPLACE_NAME)!"
  echo "Plugin cache & scripts: $CODEX_HOME/plugins/cache/$MARKETPLACE_NAME/$PLUGIN_NAME/ & $TARGET_DIR"
else
  echo "Installed codexqdrant-teamMemory (fallback MCP + skills mode) to: $TARGET_DIR"
fi
echo "Updated: $CODEX_HOME/config.toml, $CODEX_HOME/hooks.json, $CODEX_HOME/AGENTS.md"
echo "Config file: $CONFIG_DIR/config.json"
echo ""
echo "Next steps:"
echo "  1. Quit and reopen Codex Desktop / Codex CLI (codexqdrant-teamMemory will appear under Customize -> Plugins)."
echo "  2. Open the local Live Telemetry & Config Web UI at http://127.0.0.1:8769 (auto-starts with MCP, or run:"
echo "       node \"$TARGET_DIR/bin/config-ui.mjs\""
echo "     ) to set your Qdrant URL and allowlisted workspace folders."
echo ""

node "$TARGET_DIR/core/runtime.js" codex
