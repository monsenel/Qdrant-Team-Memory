#!/usr/bin/env node
import { fileURLToPath } from "node:url";

import { runConfigUiCli } from "../core/http-api.js";

void runConfigUiCli({
  uiTitle: "zcodeqdrant-teamMemory",
  scriptPath: fileURLToPath(import.meta.url),
});
