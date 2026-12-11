#!/usr/bin/env node
import http from "node:http";

import { ensureDefaultConfigExists } from "../core/config.js";
import { createApiHandler } from "../core/http-api.js";

const cfg = ensureDefaultConfigExists();
const port = Number(process.env.PORT || cfg.configUiPort || 8769);

const handler = createApiHandler({
  apiPrefix: "/api",
  uiTitle: "opencodeqdrant-teamMemory",
  serveHtmlAtRoot: true,
});

const server = http.createServer((req, res) => {
  void handler(req, res);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`opencodeqdrant-teamMemory Config UI running at: http://127.0.0.1:${port}`);
});
