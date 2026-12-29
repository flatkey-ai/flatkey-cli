import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { createHttpServer } from "../src/http.js";
import { KEY, answer, startStandIn } from "./stand-in.js";

// The server as a hosted address: every caller sends their own key.

let api;
let server;
let url;
let client;

async function connect(key) {
  const connected = new Client({ name: "test", version: "1.0.0" });
  await connected.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
  }));
  return connected;
}

before(async () => {
  api = await startStandIn();
  server = createHttpServer({ routerUrl: api.url, pollIntervalMs: 10 });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${server.address().port}`;
  client = await connect(KEY);
});
beforeEach(() => { api.requests.length = 0; });
after(async () => {
  await client.close();
  server.closeAllConnections();
  server.close();
  api.close();
});

test("answers the health check without a key", async () => {
  const response = await fetch(`${url}/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
});

test("turns away a call without a key", async () => {
  const response = await fetch(`${url}/mcp`, { method: "POST", body: "{}" });
  assert.equal(response.status, 401);
  assert.match((await response.json()).error.message, /Authorization: Bearer/);
  assert.equal(api.requests.length, 0);
});

test("passes the caller's own key on and keeps callers apart", async () => {
  assert.equal(answer(await client.callTool({ name: "get_credits", arguments: {} })).remaining, 9.5);
  const stranger = await connect("sk-someone-else");
  const refused = await stranger.callTool({ name: "get_credits", arguments: {} });
  assert.equal(refused.isError, true);
  await stranger.close();
  assert.deepEqual(api.requests.map((request) => request.headers.authorization), [`Bearer ${KEY}`, "Bearer sk-someone-else"]);
});

test("returns addresses instead of files", async () => {
  const picture = answer(await client.callTool({ name: "generate_image", arguments: { prompt: "a boat", model: "seedream-5-0" } }));
  assert.deepEqual(picture.images, [{ url: `${api.storageUrl}/result.png` }]);
  const video = answer(await client.callTool({ name: "generate_video", arguments: { prompt: "a boat", wait_seconds: 5 } }));
  assert.equal(video.status, "completed");
  assert.deepEqual(Object.keys(video.videos[0]), ["url"]);
});

test("does not read files of the machine it runs on", async () => {
  const result = await client.callTool({ name: "generate_image", arguments: { prompt: "a boat", reference_images: ["/etc/hostname"] } });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /cannot read files from your computer/);
  assert.equal(api.paid().length, 0);
});

test("offers no save_to", async () => {
  const { tools } = await client.listTools();
  assert.ok(tools.every((tool) => !("save_to" in (tool.inputSchema.properties ?? {}))));
});
