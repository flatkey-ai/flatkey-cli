import { createServer } from "node:http";

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { SERVER_NAME, SERVER_VERSION, createFlatkeyServer } from "./server.js";

const MAX_BODY_BYTES = 1024 * 1024;

// Hosted mode. Stateless Streamable HTTP: every request carries the caller's own
// Flatkey API key, and the server keeps nothing between requests.
export function createHttpServer(config = {}) {
  const path = config.path ?? "/mcp";
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
        return json(res, 200, { name: SERVER_NAME, version: SERVER_VERSION, mcp: path, status: "ok" });
      }
      if (url.pathname !== path) return json(res, 404, rpcError(-32601, "Not found"));
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return json(res, 405, rpcError(-32000, "Method not allowed. This server is stateless: use POST."));
      }
      const apiKey = keyFromRequest(req);
      if (!apiKey) {
        res.setHeader("WWW-Authenticate", 'Bearer realm="flatkey"');
        return json(res, 401, rpcError(-32001, "Send your Flatkey API key as `Authorization: Bearer <key>`. Create one at https://console.flatkey.ai/keys"));
      }
      const body = await readBody(req);
      const server = createFlatkeyServer({ ...config, apiKey, local: false, outputDir: undefined });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => {
        transport.close().catch(() => {});
        server.close().catch(() => {});
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (error) {
      if (res.headersSent) return res.end();
      const status = error?.status ?? 500;
      json(res, status, rpcError(-32603, status === 500 ? "Internal server error" : error.message));
    }
  });
}

function keyFromRequest(req) {
  const header = req.headers.authorization ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(Array.isArray(header) ? header[0] : header);
  const key = match?.[1] ?? req.headers["x-flatkey-api-key"];
  return typeof key === "string" && key.trim() ? key.trim() : undefined;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must be JSON"), { status: 400 });
  }
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function rpcError(code, message) {
  return { jsonrpc: "2.0", error: { code, message }, id: null };
}
