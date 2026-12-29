#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createHttpServer } from "../src/http.js";
import { SERVER_VERSION, createFlatkeyServer } from "../src/server.js";

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};

if (args.includes("--version") || args.includes("-v")) {
  console.log(SERVER_VERSION);
  process.exit(0);
}

if (args.includes("--help") || args.includes("-h")) {
  console.log(`Flatkey MCP server ${SERVER_VERSION}

Usage:
  flatkey-mcp                 Run over stdio for a local MCP client (needs FLATKEY_API_KEY)
  flatkey-mcp --http          Run as a hosted HTTP server; each caller sends their own key
                              as "Authorization: Bearer <key>"

Options:
  --port <n>                  HTTP port (default: $PORT or 3000)
  --output-dir <path>         stdio: save every result in this folder

Environment:
  FLATKEY_API_KEY             Your key from https://console.flatkey.ai/keys (stdio)
  FLATKEY_OUTPUT_DIR          Same as --output-dir
  FLATKEY_BASE_URL            Router override, for testing`);
  process.exit(0);
}

const shared = {
  routerUrl: process.env.FLATKEY_BASE_URL,
  pollIntervalMs: Number(process.env.FLATKEY_VIDEO_POLL_INTERVAL_MS) || undefined,
};

if (args.includes("--http")) {
  const port = Number(flag("--port") ?? process.env.PORT ?? 3000);
  createHttpServer(shared).listen(port, () => {
    console.error(`Flatkey MCP server listening on :${port}/mcp`);
  });
} else {
  // stdout is the protocol channel in stdio mode, so anything human-readable goes to stderr.
  if (!process.env.FLATKEY_API_KEY) {
    console.error("FLATKEY_API_KEY is not set. Tools will return an error until it is. Create a key at https://console.flatkey.ai/keys");
  }
  const server = createFlatkeyServer({
    ...shared,
    apiKey: process.env.FLATKEY_API_KEY,
    local: true,
    outputDir: flag("--output-dir") ?? process.env.FLATKEY_OUTPUT_DIR,
  });
  await server.connect(new StdioServerTransport());
}
