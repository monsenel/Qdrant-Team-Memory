#!/usr/bin/env node
import { fileURLToPath } from "node:url";

import { runConfigUiCli } from "../core/http-api.js";

void runConfigUiCli({
  uiTitle: "Qdrant Team Memory",
  scriptPath: fileURLToPath(import.meta.url),
  defaultPlatform: "antigravity",
});
