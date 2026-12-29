import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseArgv, runCommand } from "../src/cli.js";
import { distinctVideo } from "./fixtures/media.js";

const ids = [
  "seedance-2.0", "seedance-2.0-fast", "seedance-2.0-mini", "seedance-2.5", "seedance-2.5-flash",
  "MiniMax-H3", "minimax-h3-uncensored", "minimax-h3-max-uncensored",
  "grok-imagine-video", "grok-imagine-video-1.5", "kling-4.0", "kling-4.0-flash", "kling-4.5-preview",
  "wan3.0-video", "wan3.0-video-prime", "happywan", "happywan-prime", "magi-2",
];
const prompt = "Steam rises from a cup";
const catalog = { data: ids.map((id) => ({ id, object: "model", supported_endpoint_types: ["openai-video"] })) };

test("the video catalog advertises only account models and their CLI capabilities", async () => {
  const result = await runCommand(parseArgv(["models", "--type", "video", "--capabilities", "--api-key", "fixture"]), {
    fetch: async () => Response.json({ data: [...catalog.data, { id: "new-provider", type: "video" }] }),
  });
  assert.deepEqual(result.models.filter(({ cliSupported }) => cliSupported).map(({ id }) => id), ids);
  const features = (id) => result.models.find((entry) => entry.id === id).capabilities;
  assert.deepEqual(features("kling-4.0").actions, ["generate"]);
  assert.deepEqual(features("kling-4.0").resolutions, ["720p", "1080p"]);
  assert.deepEqual(features("kling-4.0").durationSeconds, { min: 3, max: 30 });
  assert.deepEqual(features("kling-4.5-preview").resolutions, ["480p", "1080p"]);
  assert.deepEqual(features("kling-4.5-preview").durationSeconds, { min: 3, max: 45 });
  assert.ok(features("kling-4.5-preview").options.includes("--prompt-mode"));
  assert.deepEqual(features("minimax-h3-max-uncensored").durationSeconds.byResolution["1080p"], [5]);
  assert.ok(features("grok-imagine-video-1.5").routeDependent.includes("--last-frame"));
  assert.ok(features("grok-imagine-video").actions.includes("extend"));
  assert.ok(features("happywan").inputs.includes("reference_video"));
  assert.ok(features("seedance-2.5").options.includes("--draft-task-id"));
  assert.equal(features("new-provider"), null);
});

test("all catalog models submit once, return a receipt, poll and download through the video API", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-video-api-"));
  const tasks = new Map();
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push([req.method, req.url, req.headers.authorization]);
    res.setHeader("Content-Type", "application/json");
    if (req.headers.authorization !== "Bearer fixture") {
      res.writeHead(401).end("{}");
    } else if (req.method === "GET" && req.url === "/v1/available_models") {
      res.end(JSON.stringify(catalog));
    } else if (req.method === "POST" && req.url === "/v1/videos") {
      const id = "task_" + tasks.size;
      const body = JSON.parse(Buffer.concat(chunks));
      tasks.set(id, body);
      res.writeHead(202).end(JSON.stringify({ id, status: "queued", model: body.model }));
    } else if (req.method === "GET" && tasks.has(req.url.split("/")[3])) {
      const id = req.url.split("/")[3];
      if (req.url.endsWith("/content")) {
        res.writeHead(200, { "Content-Type": "video/mp4" }).end(distinctVideo(id));
      } else if (req.url.endsWith("/last-frame")) {
        res.writeHead(200, { "Content-Type": "image/jpeg" }).end("jpeg-" + id);
      } else {
        res.end(JSON.stringify({ id, status: "completed", progress: 100 }));
      }
    } else res.writeHead(404).end("{}");
  });
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const run = (...args) => runCommand(parseArgv(["video", ...args, "--api-key", "fixture", "--base-url", base, "--json"]),
    { configDir: dir, env: {}, sleep: async () => {} });
  for (const model of ids) {
    const flags = model === "happywan" ? ["--return-last-frame"] : [];
    const receipt = await run("generate", "--model", model, "--prompt", prompt, "--no-wait", ...flags);
    const body = tasks.get(receipt.taskId);
    assert.equal(body.model, model);
    assert.equal(body.prompt ?? body.content[0].text, prompt);
    assert.equal(receipt.status, "queued");
    if (model.startsWith("kling-")) assert.deepEqual(Object.keys(body).sort(), ["duration", "model", "prompt", "resolution"]);
    if (/^minimax/i.test(model)) assert.equal(body.content[0].type, "text");
    if (model === "magi-2") {
      assert.equal(body.resolution, "1080p");
      assert.equal(body.seed, -1);
      assert.equal(body.duration, 5);
    }
    assert.equal((await run("status", receipt.taskId)).status, "completed");
    const downloaded = await run("download", receipt.taskId, "--out", dir);
    assert.deepEqual(await readFile(downloaded.artifacts[0].path), distinctVideo(receipt.taskId));
    if (model === "happywan") {
      assert.ok(body.return_last_frame);
      const frame = await run("download", receipt.taskId, "--last-frame", "--out", dir);
      assert.match(frame.artifacts[0].path, /\.jpg$/);
      assert.equal(await readFile(frame.artifacts[0].path, "utf8"), "jpeg-" + receipt.taskId);
    }
  }
  assert.equal(tasks.size, ids.length);
  assert.equal(requests.filter(([method]) => method === "POST").length, ids.length);
  const automatic = await run("generate", "--prompt", prompt, "--no-wait");
  assert.equal(automatic.model, "MiniMax-H3");
  const draft = await run("generate", "--prompt", prompt, "--draft", "--no-wait");
  assert.equal(draft.model, "seedance-2.5");
  const render = await run("generate", "--model", draft.model, "--draft-task-id", draft.taskId, "--out", dir);
  assert.deepEqual(tasks.get(render.taskId).content, [{ type: "draft_task", draft_task: { id: draft.taskId } }]);
  assert.equal(render.artifacts.length, 1);
});

test("the chosen adapter receives probed and uploaded references in their original order", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-reference-upload-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const local = join(dir, "photo.jpg");
  await writeFile(local, "jpg");
  const sound = "https://media.test/test.mp3";
  const video = "https://media.test/test.mp4";
  const uploaded = "https://media.test/temporary/photo.jpg";
  let body;
  const calls = [];
  const result = await runCommand(parseArgv(["video", "generate", "--model", "minimax-h3-uncensored",
    "--prompt", prompt, "--file", local, "--audio-url", sound, "--video-url", video,
    "--generate-audio", "false", "--api-key", "fixture", "--no-wait", "--json"]), {
    env: {}, configDir: dir, fetch: async (url, init) => {
      calls.push(init.method);
      if (url === sound || url === video) {
        assert.equal(new Headers(init.headers).get("Authorization"), null);
        return new Response(null, { headers: { "content-type": url === sound ? "audio/mpeg" : "video/mp4" } });
      }
      if (url.endsWith("/v1/temp-media/images")) return Response.json({ data: { signed_url: uploaded } });
      assert.ok(url.endsWith("/v1/videos"));
      body = JSON.parse(init.body);
      return Response.json({ task_id: "task_media", status: "queued" });
    },
  });
  assert.equal(result.taskId, "task_media");
  assert.deepEqual(calls, ["POST", "HEAD", "HEAD", "POST"]);
  assert.deepEqual(body.content.slice(1).map((entry) => entry[entry.type].url), [uploaded, sound, video]);
  assert.equal(body.generate_audio, false);
});

test("GET-only audio links receive a bounded probe without the API key", async () => {
  const sound = "https://media.test/reference?signature=fixture";
  const opus = Buffer.concat([Buffer.from("OggS"), Buffer.alloc(24), Buffer.from("OpusHead")]);
  for (const sample of [opus, Buffer.from([0xff, 0xf1, 0x50, 0x80]), Buffer.from("ID3 audio")]) {
    const calls = [];
    const result = await runCommand(parseArgv(["video", "generate", "--model", "happywan", "--prompt", prompt,
      "--image-url", "https://media.test/scene.jpg", "--audio-url", sound, "--api-key", "fixture", "--no-wait"]), {
      configDir: "test/no-user-config", env: {}, fetch: async (url, init) => {
        calls.push(init.method);
        if (init.method === "POST") {
          assert.equal(JSON.parse(init.body).content.at(-1).audio_url.url, sound);
          return Response.json({ task_id: "task_sound", status: "queued" });
        }
        assert.equal(new Headers(init.headers).get("authorization"), null);
        if (url !== sound) return new Response(null, { headers: { "content-type": "image/jpeg" } });
        if (init.method === "HEAD") return new Response(null, { status: 403 });
        assert.equal(init.headers.Range, "bytes=0-65535");
        return new Response(sample);
      },
    });
    assert.equal(result.taskId, "task_sound");
    assert.deepEqual(calls, ["HEAD", "HEAD", "GET", "POST"]);
  }
});

test("asset references stay on the authenticated router and frame download previews are offline", async () => {
  const asset = "asset://ast_" + "a".repeat(32);
  const deps = {
    env: {}, configDir: "test/no-user-config", fetch: async (url, init) => {
      assert.equal(url, "https://router.flatkey.ai/v1/videos");
      assert.equal(JSON.parse(init.body).content[1].image_url.url, asset);
      return Response.json({ id: "task_asset", status: "queued" });
    },
  };
  const receipt = await runCommand(parseArgv(["video", "generate", "--model", "seedance-2.0", "--prompt", prompt,
    "--image-url", asset, "--api-key", "fixture", "--no-wait"]), deps);
  assert.equal(receipt.taskId, "task_asset");
  const plan = await runCommand(parseArgv(["video", "download", "task_asset", "--last-frame", "--dry-run"]), deps);
  assert.equal(plan.request.url, "https://router.flatkey.ai/v1/videos/task_asset/last-frame");
});
