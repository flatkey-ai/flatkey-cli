import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { CLIP, KEY, PICTURE, answer, startStandIn, tempFolder } from "./stand-in.js";

// The server as an MCP client starts it on a person's computer: a process over stdio.

const BIN = fileURLToPath(new URL("../bin/flatkey-mcp.js", import.meta.url));
let api;
let home;
let client;

async function connect(env = {}) {
  const connected = new Client({ name: "test", version: "1.0.0" });
  await connected.connect(new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    env: {
      PATH: process.env.PATH ?? "",
      HOME: home,
      USERPROFILE: home,
      FLATKEY_API_KEY: KEY,
      FLATKEY_BASE_URL: api.url,
      FLATKEY_VIDEO_POLL_INTERVAL_MS: "10",
      ...env,
    },
    stderr: "ignore",
  }));
  return connected;
}

const call = (name, args = {}) => client.callTool({ name, arguments: args });

before(async () => {
  api = await startStandIn();
  home = await tempFolder();
  client = await connect();
});
beforeEach(() => { api.requests.length = 0; });
after(async () => {
  await client.close();
  api.close();
});

test("offers five tools and says which ones spend credits", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name), ["generate_image", "generate_video", "get_video", "list_models", "get_credits"]);
  for (const tool of tools.slice(0, 2)) assert.match(tool.description, /Spends Flatkey credits/);
});

test("lists models and the balance without spending credits", async () => {
  const { count, models } = answer(await call("list_models", { type: "video" }));
  assert.equal(count, 4);
  assert.ok(models.every((model) => model.type === "video"));
  assert.deepEqual(answer(await call("get_credits")), { remaining: 9.5, used: 0.5 });
  assert.equal(api.paid().length, 0);
});

test("makes a picture on a model the key can use and saves it where asked", async () => {
  const target = join(home, "bottle.png");
  const result = answer(await call("generate_image", { prompt: "a water bottle on wet stone", save_to: target }));
  // The first two defaults are not in this key's list, so the third one runs.
  assert.equal(result.model, "seedream-5-0-pro");
  assert.equal(result.images[0].path, target);
  assert.deepEqual(await readFile(target), PICTURE);
  const [request] = api.paid();
  assert.equal(request.path, "/v1/images/generations");
  assert.deepEqual(request.body, {
    model: "seedream-5-0-pro",
    prompt: "a water bottle on wet stone",
    response_format: "url",
    watermark: false,
  });
});

test("never sends the key to the host that stores the pictures", async () => {
  await call("generate_image", { prompt: "a boat", model: "seedream-5-0", save_to: home });
  const [download] = api.requests.filter((request) => request.host === "storage");
  assert.equal(download.headers.authorization, undefined);
});

test("uploads a local file and uses it as the first frame", async () => {
  const picture = join(home, "start.png");
  await writeFile(picture, PICTURE);
  const result = answer(await call("generate_video", { prompt: "a slow push-in", first_frame: picture, wait_seconds: 5 }));
  assert.equal(result.status, "completed");
  assert.equal(result.model, "seedance-2.0-mini");

  const upload = api.requests.find((request) => request.path === "/v1/temp-media/images");
  assert.ok(upload.raw.includes(PICTURE));
  const [request] = api.paid();
  assert.deepEqual(request.body.content, [
    { type: "text", text: "a slow push-in" },
    { type: "image_url", image_url: { url: `${api.storageUrl}/uploaded.png` }, role: "first_frame" },
  ]);
  assert.equal(request.body.duration, 5);
  assert.equal(request.body.resolution, "720p");
});

test("keeps every finished video on disk", async () => {
  const result = answer(await call("generate_video", { prompt: "waves", model: "kling-4.0", wait_seconds: 5 }));
  assert.deepEqual(await readFile(result.videos[0].path), CLIP);
  assert.equal(result.videos[0].path.startsWith(join(home, "flatkey-output")), true);
  assert.ok((await readdir(join(home, "flatkey-output"))).length > 0);
});

test("returns a task number when a video is not ready, and get_video brings the result", async () => {
  const started = answer(await call("generate_video", { prompt: "waves", model: "seedance-2.0", wait_seconds: 0 }));
  assert.equal(started.status, "processing");
  assert.match(started.next, /get_video/);
  const done = answer(await call("get_video", { task_id: started.task_id, wait_seconds: 5 }));
  assert.equal(done.status, "completed");
  assert.equal(api.paid().length, 1);
});

test("refuses an option the model does not take before anything is spent", async () => {
  for (const [name, args, message] of [
    ["generate_video", { model: "seedance-2.0-mini", resolution: "1080p" }, /Invalid resolution/],
    ["generate_video", { model: "seedance-2.0", duration: 20 }, /4 to 15 seconds/],
    ["generate_video", { model: "kling-4.0", ratio: "9:16" }, /does not accept ratio/],
    ["generate_video", { model: "kling-4.0", reference_images: ["https://example.com/a.png"] }, /does not accept reference images/],
    ["generate_image", { model: "gemini-3.1-flash-image", size: "1024x1024" }, /size is not supported/],
  ]) {
    const result = await call(name, { prompt: "waves", ...args });
    assert.equal(result.isError, true, JSON.stringify(args));
    assert.match(result.content[0].text, message);
  }
  assert.equal(api.paid().length, 0);
});

test("explains what to do when the key is missing or wrong", async () => {
  for (const key of ["", "sk-wrong"]) {
    const other = await connect({ FLATKEY_API_KEY: key });
    const result = await other.callTool({ name: "get_credits", arguments: {} });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /console\.flatkey\.ai\/keys/);
    await other.close();
  }
});
