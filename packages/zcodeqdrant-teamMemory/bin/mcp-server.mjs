#!/usr/bin/env node
import http from "node:http";

import { ensureDefaultConfigExists, getConfigPath, loadConfig, saveConfig } from "../core/config.js";
import { createApiHandler } from "../core/http-api.js";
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
      "Inspect or update Qdrant / embedding settings, or retrieve the local Web Config UI URL (http://127.0.0.1:<configUiPort>).",
    inputSchema: {
      type: "object",
      properties: {
        qdrant_url: { type: "string", description: "Optional new Qdrant URL (e.g. http://127.0.0.1:6333)." },
        qdrant_api_key: { type: "string", description: "Optional Qdrant API key." },
        embed_provider: { type: "string", description: "Optional: auto|ollama|openai|builtin." },
        ollama_url: { type: "string" },
        ollama_model: { type: "string" },
        test_only: { type: "boolean", description: "If true, test Qdrant connection without saving." },
      },
    },
  },
];

let framing = "ndjson";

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
  const meta = {
    platform: "zcode",
    sessionId: process.env.ZCODE_SESSION_ID || process.env.CLAUDE_SESSION_ID || "mcp",
  };
  switch (toolName) {
    case "get_repo_context":
      return await getRepoContext(args.repo_path, cfg, meta);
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
      const patch = {};
      if (args.qdrant_url !== undefined) patch.qdrantUrl = args.qdrant_url;
      if (args.qdrant_api_key !== undefined) patch.qdrantApiKey = args.qdrant_api_key;
      if (args.embed_provider !== undefined) patch.embedProvider = args.embed_provider;
      if (args.ollama_url !== undefined) patch.ollamaUrl = args.ollama_url;
      if (args.ollama_model !== undefined) patch.ollamaModel = args.ollama_model;
      const updated = Object.keys(patch).length ? saveConfig(patch) : cfg;
      const health = await getHealth(updated);
      return {
        configUiUrl: `http://127.0.0.1:${updated.configUiPort}`,
        configPath: getConfigPath(),
        config: {
          ...updated,
          qdrantApiKey: updated.qdrantApiKey ? "***" : "",
          openaiApiKey: updated.openaiApiKey ? "***" : "",
        },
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
          serverInfo: { name: "zcodeqdrant-teammemory", version: "0.1.0" },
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
      const args = params?.arguments || {};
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

function startOptionalConfigUiServer() {
  if (process.env.ZCODE_TM_NO_UI_SERVER === "1") return null;
  const cfg = ensureDefaultConfigExists();
  const handler = createApiHandler({
    apiPrefix: "/api",
    uiTitle: "zcodeqdrant-teamMemory",
    serveHtmlAtRoot: true,
  });
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  server.on("error", () => {
    // Another session or standalone config-ui already holds the port.
  });
  server.listen(cfg.configUiPort, "127.0.0.1");
  server.unref();
  return server;
}

const uiServer = startOptionalConfigUiServer();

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
  if (uiServer) uiServer.close();
});
