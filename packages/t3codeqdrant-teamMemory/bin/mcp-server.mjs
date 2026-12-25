#!/usr/bin/env node
import { exploreCode, graphTool } from "../core/graph.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CONFIGURE_TOOL_PROPERTIES,
  applyConfigureArgs,
  getConfigPath,
  loadConfig,
} from "../core/config.js";
import { ensureDetachedConfigUi } from "../core/http-api.js";
import { registerRuntime } from "../core/runtime.js";
import {
  getHealth,
  getRepoContext,
  getSymbol,
  indexRepo,
  saveMemory,
  searchCode,
  searchMemory,
  testQdrantConnection,
} from "../core/store.js";

const TOOLS = [
  {
    name: "get_repo_context",
    description: "Return compact repo map, git status, and up to 5 active memories for repo_path.",
    inputSchema: {
      type: "object",
      properties: { repo_path: { type: "string", description: "Absolute repository directory path." } },
      required: ["repo_path"],
    },
  },
  graphTool,
  {
    name: "search_code",
    description: "Semantic AST symbol search in Qdrant returning matching functions/classes and line ranges.",
    inputSchema: {
      type: "object",
      properties: {
        repo_path: { type: "string" },
        query: { type: "string" },
        top_k: { type: "integer", default: 5 },
      },
      required: ["repo_path", "query"],
    },
  },
  {
    name: "get_symbol",
    description: "Read a file's compact AST skeleton or a single symbol's numbered lines.",
    inputSchema: {
      type: "object",
      properties: {
        repo_path: { type: "string" },
        file_path: { type: "string" },
        symbol_name: { type: "string", default: "" },
      },
      required: ["repo_path", "file_path"],
    },
  },
  {
    name: "index_repo",
    description: "Incrementally index changed files (SHA-1 diff) into the Qdrant AST collection.",
    inputSchema: {
      type: "object",
      properties: { repo_path: { type: "string" } },
      required: ["repo_path"],
    },
  },
  {
    name: "search_memory",
    description: "Search persistent decisions, rejected approaches, gotchas, and handoffs in Qdrant.",
    inputSchema: {
      type: "object",
      properties: {
        repo_path: { type: "string" },
        query: { type: "string" },
        kind: { type: "string", default: "" },
        top_k: { type: "integer", default: 5 },
      },
      required: ["repo_path", "query"],
    },
  },
  {
    name: "save_memory",
    description: "Save a durable memory (decision|rejected_approach|gotcha|handoff|architecture).",
    inputSchema: {
      type: "object",
      properties: {
        repo_path: { type: "string" },
        content: { type: "string" },
        kind: { type: "string" },
        branch: { type: "string", default: "" },
        supersedes_id: { type: "string", default: "" },
      },
      required: ["repo_path", "content", "kind"],
    },
  },
  {
    name: "configure_team_memory",
    description:
      "Inspect or update Qdrant / embedding settings, hook toggles, rule thresholds (e.g. large_file_max_lines, rtk_enabled, rules_enabled) globally or per-session, or retrieve the local Web Config UI URL.",
    inputSchema: {
      type: "object",
      properties: CONFIGURE_TOOL_PROPERTIES,
    },
  },
];

let framing = "ndjson";

registerRuntime("t3code", import.meta.url, TOOLS);

function sendMsg(obj) {
  const json = JSON.stringify(obj);
  if (framing === "lsp") {
    const len = Buffer.byteLength(json, "utf8");
    process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function handleToolCall(toolName, args = {}) {
  const cfg = loadConfig();
  const sessionId =
    typeof args._teamMemorySessionId === "string" && args._teamMemorySessionId.length <= 256
      ? args._teamMemorySessionId.trim()
      : "";
  const envSid = process.env.T3CODE_THREAD_ID || process.env.T3CODE_SESSION_ID || "";
  const meta = { platform: "t3code", sessionId: sessionId || envSid || "mcp" };
  switch (toolName) {
    case "get_repo_context":
      return await getRepoContext(args.repo_path, cfg, meta);
    case "explore_code":
      return await exploreCode(args, meta);
    case "search_code":
      return await searchCode(args.repo_path, args.query, args.top_k ?? 5, cfg, meta);
    case "get_symbol":
      return getSymbol(args.repo_path, args.file_path, args.symbol_name || "", meta);
    case "index_repo":
      return await indexRepo(args.repo_path, cfg, meta);
    case "search_memory":
      return await searchMemory(
        { repoPath: args.repo_path, query: args.query, kind: args.kind || "", topK: args.top_k ?? 5 },
        cfg,
        meta
      );
    case "save_memory":
      return await saveMemory(
        {
          repoPath: args.repo_path,
          content: args.content,
          kind: args.kind,
          branch: args.branch || "",
          supersedesId: args.supersedes_id || "",
        },
        cfg,
        meta
      );
    case "configure_team_memory": {
      if (args.test_only) {
        const tested = await testQdrantConnection(args.qdrant_url || cfg.qdrantUrl, args.qdrant_api_key);
        return {
          configUiUrl: `http://127.0.0.1:${cfg.configUiPort}`,
          configPath: getConfigPath(),
          ...tested,
        };
      }
      const detectedSid = sessionId || envSid;
      const applied = applyConfigureArgs(args, {
        platform: "t3code",
        detectedSessionId: detectedSid,
        sessionIdSource: sessionId ? "injected" : envSid ? "env" : "",
      });
      if (applied.error) return applied;
      const updated = applied.globalConfig;
      const health = await getHealth(updated);
      const mask = (c) => ({
        ...c,
        qdrantApiKey: c.qdrantApiKey ? "***" : "",
        openaiApiKey: c.openaiApiKey ? "***" : "",
      });
      return {
        configUiUrl: `http://127.0.0.1:${updated.configUiPort}`,
        configPath: getConfigPath(),
        scope: applied.scope,
        ...(applied.sessionKey
          ? { sessionKey: applied.sessionKey, sessionId: applied.sessionId, sessionIdSource: applied.sessionIdSource }
          : {}),
        ...(applied.reset ? { reset: true } : {}),
        sessionOverrides: applied.sessionOverrides,
        config: mask(updated),
        effectiveConfig: mask(applied.effectiveConfig),
        health,
      };
    }
    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

async function handleRequest(msg) {
  if (!msg || typeof msg !== "object") return;
  const { id, method, params } = msg;
  if (id === undefined || id === null) return;

  try {
    if (method === "initialize") {
      return sendMsg({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion || "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "t3codeqdrant-teammemory", version: "0.3.0" },
        },
      });
    }
    if (method === "ping") {
      return sendMsg({ jsonrpc: "2.0", id, result: {} });
    }
    if (method === "tools/list") {
      return sendMsg({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    }
    if (method === "tools/call") {
      const toolName = params?.name;
      const args = { ...params?.arguments };
      const hostSession = params?._meta?.threadId || params?._meta?.sessionId;
      if (typeof hostSession === "string" && hostSession) args._teamMemorySessionId = hostSession;
      const data = await handleToolCall(toolName, args);
      return sendMsg({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data,
          isError: false,
        },
      });
    }
    return sendMsg({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    if (method === "tools/call") {
      return sendMsg({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: String(err?.message || err) }],
          isError: true,
        },
      });
    }
    return sendMsg({
      jsonrpc: "2.0",
      id,
      error: { code: -32000, message: String(err?.message || err) },
    });
  }
}

if (process.env.T3CODE_TM_NO_UI_SERVER !== "1") {
  void ensureDetachedConfigUi(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "config-ui.mjs"));
}

let buf = Buffer.alloc(0);
function pump() {
  while (buf.length > 0) {
    const strPreview = buf.subarray(0, Math.min(buf.length, 64)).toString("utf8");
    if (/^Content-Length:/i.test(strPreview)) {
      framing = "lsp";
      const sepIdx = buf.indexOf("\r\n\r\n");
      const sepLen = sepIdx !== -1 ? 4 : 2;
      const headerEnd = sepIdx !== -1 ? sepIdx : buf.indexOf("\n\n");
      if (headerEnd === -1) return;
      const header = buf.subarray(0, headerEnd).toString("utf8");
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        buf = buf.subarray(headerEnd + sepLen);
        continue;
      }
      const len = Number(m[1]);
      const bodyStart = headerEnd + sepLen;
      if (buf.length < bodyStart + len) return;
      const bodyStr = buf.subarray(bodyStart, bodyStart + len).toString("utf8");
      buf = buf.subarray(bodyStart + len);
      try {
        void handleRequest(JSON.parse(bodyStr));
      } catch {
        // ignore malformed frame
      }
    } else {
      const nlIdx = buf.indexOf("\n");
      if (nlIdx === -1) return;
      const line = buf.subarray(0, nlIdx).toString("utf8").trim();
      buf = buf.subarray(nlIdx + 1);
      if (!line) continue;
      framing = "ndjson";
      try {
        void handleRequest(JSON.parse(line));
      } catch {
        // ignore malformed line
      }
    }
  }
}

process.stdin.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  pump();
});

process.stdin.on("end", () => {
  // Detached Config Web UI remains running independently of MCP stdin.
});
