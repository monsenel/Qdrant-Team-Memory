#!/usr/bin/env bash
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ZCODE_HOME="${ZCODE_HOME:-$HOME/.zcode}"
CLI_DIR="$ZCODE_HOME/cli"
TARGET_DIR="$ZCODE_HOME/qdrant-team-memory"
SKILLS_DIR="$ZCODE_HOME/skills"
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

mkdir -p "$ZCODE_HOME" "$CLI_DIR" "$SKILLS_DIR"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cp -a "$SRC_DIR"/. "$TARGET_DIR"/
chmod +x "$TARGET_DIR"/bin/*.mjs "$TARGET_DIR"/bin/*.sh "$TARGET_DIR"/scripts/*.mjs "$TARGET_DIR/install.sh" "$TARGET_DIR/uninstall.sh"

# 1. Install skills to ~/.zcode/skills/
rm -rf "$SKILLS_DIR/qdrant-team-memory-handoff" "$SKILLS_DIR/qdrant-team-memory-configure" "$SKILLS_DIR/qdrant-team-memory-explore"
cp -a "$TARGET_DIR/skills/handoff" "$SKILLS_DIR/qdrant-team-memory-handoff"
cp -a "$TARGET_DIR/skills/configure" "$SKILLS_DIR/qdrant-team-memory-configure"
cp -a "$TARGET_DIR/skills/explore" "$SKILLS_DIR/qdrant-team-memory-explore"

# 2. Back up ~/.zcode/cli/config.json and merge MCP server + hooks (strict ZCode schema)
node -e '
const fs = require("fs");
const path = require("path");

const zcodeHome = process.argv[1];
const targetDir = process.argv[2];
const nodeBin = process.execPath;
const cfgPath = path.join(zcodeHome, "cli", "config.json");
const bakPath = path.join(zcodeHome, "cli", "config.json.bak-zcodeqdrant");

let cfg = {};
if (fs.existsSync(cfgPath)) {
  const raw = fs.readFileSync(cfgPath, "utf8");
  if (!fs.existsSync(bakPath)) fs.writeFileSync(bakPath, raw, { encoding: "utf8", mode: 0o600 });
  cfg = JSON.parse(raw);
}

if (!cfg.mcp || typeof cfg.mcp !== "object") cfg.mcp = {};
if (!cfg.mcp.servers || typeof cfg.mcp.servers !== "object") cfg.mcp.servers = {};
cfg.mcp.servers["zcodeqdrant-teammemory"] = {
  type: "stdio",
  command: nodeBin,
  args: [path.join(targetDir, "bin", "mcp-server.mjs")],
  enabled: true,
  timeoutMs: 30000,
};

if (!cfg.hooks || typeof cfg.hooks !== "object") cfg.hooks = {};
cfg.hooks.enabled = true;
if (!cfg.hooks.events || typeof cfg.hooks.events !== "object") cfg.hooks.events = {};

const isOurs = (group) =>
  Array.isArray(group?.hooks) &&
  group.hooks.some(
    (h) =>
      (typeof h?.command === "string" && h.command.includes("qdrant-team-memory")) ||
      (Array.isArray(h?.args) && h.args.some((a) => typeof a === "string" && a.includes("qdrant-team-memory")))
  );

const desiredEvents = {
  SessionStart: [
    {
      hooks: [
        {
          type: "process",
          command: nodeBin,
          args: [path.join(targetDir, "scripts", "session_start.mjs")],
          timeoutMs: 10000,
        },
      ],
    },
  ],
  UserPromptSubmit: [
    {
      hooks: [
        {
          type: "process",
          command: nodeBin,
          args: [path.join(targetDir, "scripts", "user_prompt_submit.mjs")],
          timeoutMs: 5000,
        },
      ],
    },
  ],
  PreToolUse: [
    {
      matcher: "Bash|Read",
      hooks: [
        {
          type: "process",
          command: nodeBin,
          args: [path.join(targetDir, "scripts", "pre_tool_use.mjs")],
          timeoutMs: 5000,
        },
      ],
    },
  ],
  PostToolUse: [
    {
      matcher: "Write|Edit|ApplyPatch",
      hooks: [
        {
          type: "process",
          command: nodeBin,
          args: [path.join(targetDir, "scripts", "post_tool_use.mjs")],
          timeoutMs: 5000,
        },
      ],
    },
  ],
};

for (const [ev, groups] of Object.entries(desiredEvents)) {
  const prev = Array.isArray(cfg.hooks.events[ev])
    ? cfg.hooks.events[ev].filter((g) => !isOurs(g))
    : [];
  cfg.hooks.events[ev] = [...prev, ...groups];
}

fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });

// 3. Merge AGENTS.md rules cleanly
const agentsPath = path.join(zcodeHome, "AGENTS.md");
const rulesBody = fs.readFileSync(path.join(targetDir, "rules", "AGENTS.md"), "utf8").trim();
const beginMd = "<!-- BEGIN zcodeqdrant-teamMemory -->";
const endMd = "<!-- END zcodeqdrant-teamMemory -->";
const mdBlock = `${beginMd}\n${rulesBody}\n${endMd}`;
let agents = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath, "utf8") : "";
const mdRe = new RegExp(`\\n?${beginMd}[\\s\\S]*?${endMd}\\n?`, "g");
agents = agents.replace(mdRe, "\n").trimEnd();
agents = agents ? `${agents}\n\n${mdBlock}\n` : `${mdBlock}\n`;
fs.writeFileSync(agentsPath, agents, "utf8");
' "$ZCODE_HOME" "$TARGET_DIR"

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
echo "Installed zcodeqdrant-teamMemory to: $TARGET_DIR"
echo "Updated: $CLI_DIR/config.json, $ZCODE_HOME/AGENTS.md, $SKILLS_DIR/"
echo "Shared config: $CONFIG_DIR/config.json"
echo ""
echo "Next steps:"
echo "  1. Restart ZCode Desktop so it connects zcodeqdrant-teammemory (check Settings -> MCP)."
echo "  2. Open the Live Dashboard at http://127.0.0.1:8769 to manage Qdrant & allowlist folders."
echo ""

node "$TARGET_DIR/core/runtime.js" zcode
