import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { VIDEO_MP4 } from "./fixtures/media.js";

const BIN = fileURLToPath(new URL("../bin/flatkey.js", import.meta.url));

test("runs generation and utility commands in json mode", async (t) => {
  const requests = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      requests.push({ url: request.url, method: request.method, body });
      if (request.url.startsWith("/v1beta/models/")) {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ data: [{ url: "https://cdn.test/image.png" }] }));
      } else if (request.url === "/v1/videos") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ data: [{ url: `${baseUrl}/video.mp4` }] }));
      } else if (request.url === "/video.mp4") {
        response.setHeader("content-type", "video/mp4");
        response.end(VIDEO_MP4);
      } else if (request.url === "/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL") {
        response.setHeader("content-type", "audio/mpeg");
        response.end("audio-file");
      } else if (request.url === "/v1/chat/completions") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ choices: [{ message: { content: "headline" } }] }));
      } else if (request.url === "/v1/credits") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ remaining: 42, used: 8 }));
      } else if (request.url === "/v1/status") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ status: "ok", email: "test@example.com", name: "Test User" }));
      } else if (request.url === "/v1/available_models") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          success: true,
          object: "list",
          data: [{ id: "gemini-2.5-flash-image", type: "image" }, { id: "seedance2", type: "video" }],
        }));
      } else if (request.url === "/v1/voices") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ voices: [{ voice_id: "voice-123", name: "Rachel" }] }));
      } else {
        response.setHeader("content-type", "application/json");
        response.statusCode = 404;
        response.end(JSON.stringify({ error: { message: "not found" } }));
      }
    });
  });
  t.after(() => server.close());
  await listen(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cwd = await mkdtemp(join(tmpdir(), "flatkey-cwd-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const common = ["--base-url", baseUrl, "--api-key", "test-key", "--json"];
  const image = await runCli(["image", "generate", "--prompt", "poster", ...common], { cwd });
  const video = await runCli(["video", "generate", "--prompt", "clip", ...common], { cwd });
  const audio = await runCli(["audio", "generate", "--prompt", "voice", ...common], { cwd });
  const text = await runCli(["text", "generate", "--prompt", "headline", ...common], { cwd });
  const credits = await runCli(["credits", ...common], { cwd });
  const status = await runCli(["status", ...common], { cwd });
  const models = await runCli(["models", ...common], { cwd });
  const voices = await runCli(["audio", "voices", ...common], { cwd });

  assert.deepEqual(JSON.parse(image.stdout).artifacts, [{ url: "https://cdn.test/image.png" }]);
  const videoPath = join(cwd, JSON.parse(video.stdout).artifacts[0].path);
  assert.match(videoPath, /video-01\.mp4$/);
  assert.deepEqual(await readFile(videoPath), VIDEO_MP4);
  assert.equal(JSON.parse(audio.stdout).artifacts.length, 1);
  const audioPath = join(cwd, JSON.parse(audio.stdout).artifacts[0].path);
  assert.match(audioPath, /audio-01\.mp3$/);
  assert.equal(JSON.parse(text.stdout).text, "headline");
  assert.equal(JSON.parse(credits.stdout).remaining, 42);
  assert.equal(JSON.parse(status.stdout).status, "ok");
  assert.equal(JSON.parse(status.stdout).email, "test@example.com");
  assert.equal(JSON.parse(status.stdout).name, "Test User");
  assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(status.stdout), "user_id"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(status.stdout), "userId"), false);
  assert.deepEqual(JSON.parse(models.stdout).models, [
    { id: "gemini-2.5-flash-image", type: "image", source: "remote", cliSupported: true },
    { id: "seedance2", type: "video", source: "remote", cliSupported: true },
  ]);
  assert.deepEqual(JSON.parse(voices.stdout).voices, [{ voice_id: "voice-123", name: "Rachel" }]);
  assert.equal(image.stderr, "");
  assert.ok(requests.some((request) => request.url.startsWith("/v1beta/models/")));
  assert.ok(requests.some((request) => request.url === "/v1/videos"));
  assert.ok(requests.some((request) => request.url === "/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL"));
  assert.ok(requests.some((request) => request.url === "/v1/chat/completions"));
});

test("formats command output as human text by default", async (t) => {
  const server = createServer((request, response) => {
    request.on("data", () => {});
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      if (request.url === "/v1/available_models") {
        response.end(JSON.stringify({ data: [{ id: "remote-image", type: "image" }] }));
      } else if (request.url === "/v1/credits") {
        response.end(JSON.stringify({ remaining: 8, used: 92 }));
      } else if (request.url === "/v1/status") {
        response.end(JSON.stringify({ status: "ok", remaining: 42, email: "test@example.com", name: "Test User" }));
      } else if (request.url === "/v1/videos") {
        response.end(JSON.stringify({ data: [{ url: `${baseUrl}/video.mp4` }] }));
      } else if (request.url === "/video.mp4") {
        response.setHeader("content-type", "video/mp4");
        response.end(VIDEO_MP4);
      } else {
        response.statusCode = 404;
        response.end(JSON.stringify({ error: { message: "not found" } }));
      }
    });
  });
  t.after(() => server.close());
  await listen(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cwd = await mkdtemp(join(tmpdir(), "flatkey-cwd-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const common = ["--base-url", baseUrl, "--api-key", "test-key"];

  const models = await runCli(["models", ...common], { cwd });
  const credits = await runCli(["credits", ...common], { cwd });
  const status = await runCli(["status", ...common], { cwd });
  const video = await runCli(["video", "generate", "--model", "seedance2", "--prompt", "clip", ...common], { cwd });

  assert.match(models.stdout, /Available models \(1\):/);
  assert.match(models.stdout, /Model\s+Type\s+Source/);
  assert.match(models.stdout, /remote-image\s+image\s+remote/);
  assert.doesNotMatch(models.stdout, /^\{/);
  assert.match(credits.stdout, /Remaining: 8/);
  assert.match(credits.stdout, /Low credit warning: remaining credits are 8\. Top up soon\./);
  assert.doesNotMatch(credits.stdout, /^\{/);
  assert.match(status.stdout, /Email: test@example.com/);
  assert.match(status.stdout, /Name: Test User/);
  assert.doesNotMatch(status.stdout, /Status: ok/);
  assert.doesNotMatch(status.stdout, /Remaining: 42/);
  assert.doesNotMatch(status.stdout, /user_id/);
  assert.doesNotMatch(status.stdout, /userId/);
  assert.doesNotMatch(status.stdout, /Low credit warning/);
  assert.doesNotMatch(status.stdout, /^\{/);
  assert.match(video.stdout, /Video generated:/);
  assert.match(video.stdout, /Saved: .*video-01\.mp4/);
  assert.doesNotMatch(video.stdout, /^\{/);
});

test("video generation increments default output filenames across runs", async (t) => {
  const server = createServer((request, response) => {
    request.on("data", () => {});
    request.on("end", () => {
      if (request.url === "/v1/videos") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ data: [{ url: `${baseUrl}/video.mp4` }] }));
      } else if (request.url === "/video.mp4") {
        response.setHeader("content-type", "video/mp4");
        response.end(VIDEO_MP4);
      } else {
        response.setHeader("content-type", "application/json");
        response.statusCode = 404;
        response.end(JSON.stringify({ error: { message: "not found" } }));
      }
    });
  });
  t.after(() => server.close());
  await listen(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cwd = await mkdtemp(join(tmpdir(), "flatkey-cwd-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const common = ["--base-url", baseUrl, "--api-key", "test-key", "--json"];

  const first = await runCli(["video", "generate", "--model", "seedance2", "--prompt", "clip", ...common], { cwd });
  const second = await runCli(["video", "generate", "--model", "seedance2", "--prompt", "clip", ...common], { cwd });
  const firstPath = join(cwd, JSON.parse(first.stdout).artifacts[0].path);
  const secondPath = join(cwd, JSON.parse(second.stdout).artifacts[0].path);

  assert.match(firstPath, /video-01\.mp4$/);
  assert.match(secondPath, /video-02\.mp4$/);
  assert.deepEqual(await readFile(firstPath), VIDEO_MP4);
  assert.deepEqual(await readFile(secondPath), VIDEO_MP4);
});

test("credits and status normalize missing token API errors", async (t) => {
  const server = createServer((request, response) => {
    request.on("data", () => {});
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      response.statusCode = 401;
      response.end(JSON.stringify({ message: "Token not provided" }));
    });
  });
  t.after(() => server.close());
  await listen(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const common = ["--base-url", baseUrl, "--api-key", "test-key"];
  const credits = await runCliAllowFailure(["credits", ...common]);
  const status = await runCliAllowFailure(["status", ...common]);

  assert.equal(credits.code, 1);
  assert.equal(status.code, 1);
  assert.match(credits.stderr, /Missing or invalid Flatkey API key/);
  assert.match(status.stderr, /Missing or invalid Flatkey API key/);
  assert.doesNotMatch(credits.stderr, /Token not provided/);
  assert.doesNotMatch(status.stderr, /Token not provided/);
});

test("dry-run returns planned request without calling network", async () => {
  const result = await runCli([
    "video",
    "generate",
    "--model", "seedance-2.0",
    "--prompt", "clip",
    "--ratio", "21:9",
    "--resolution", "1080p",
    "--dry-run",
    "--json",
  ]);

  const payload = JSON.parse(result.stdout);
  assert.equal(payload.dryRun, true);
  assert.equal(payload.kind, "video");
  assert.equal(payload.request.url, "https://router.flatkey.ai/v1/videos");
  assert.equal(payload.request.body.ratio, "21:9");
  assert.equal(payload.request.body.aspect, undefined);
  assert.equal(payload.request.body.resolution, "1080p");
  assert.equal(payload.request.body.quality, undefined);
  assert.equal(result.stderr, "");
});

test("audio dry-run supports tts, sfx, and music routes", async () => {
  const tts = await runCli([
    "audio",
    "generate",
    "--prompt",
    "hello",
    "--voice-id",
    "voice-123",
    "--dry-run",
    "--json",
  ]);
  const sfx = await runCli([
    "audio",
    "sfx",
    "--prompt",
    "glass shattering",
    "--duration",
    "3",
    "--dry-run",
    "--json",
  ]);
  const music = await runCli([
    "audio",
    "music",
    "--prompt",
    "calm ambient piano",
    "--music-length-ms",
    "10000",
    "--dry-run",
    "--json",
  ]);

  assert.equal(JSON.parse(tts.stdout).request.url, "https://router.flatkey.ai/v1/text-to-speech/voice-123");
  assert.equal(JSON.parse(sfx.stdout).request.url, "https://router.flatkey.ai/v1/sound-generation");
  assert.equal(JSON.parse(sfx.stdout).request.body.duration_seconds, 3);
  assert.equal(JSON.parse(music.stdout).request.url, "https://router.flatkey.ai/v1/music");
  assert.equal(JSON.parse(music.stdout).request.body.music_length_ms, 10000);
});

test("per-command help prints usage without api key", async () => {
  const video = await runCli(["video", "generate", "--help"]);
  const status = await runCli(["status", "--help"]);
  const helpTopic = await runCli(["help", "models"]);

  assert.match(video.stdout, /Usage: flatkey video generate/);
  assert.match(video.stdout, /--resolution/);
  assert.match(status.stdout, /Usage: flatkey status/);
  assert.match(helpTopic.stdout, /Usage: flatkey models/);
  assert.equal(video.stderr, "");
  assert.equal(status.stderr, "");
  assert.equal(helpTopic.stderr, "");
});

test("generation commands write explicit output files", async (t) => {
  const server = createServer((request, response) => {
    request.on("data", () => {});
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      if (request.url === "/v1/images/generations") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          data: [{ b64_json: Buffer.from("image-file").toString("base64") }],
        }));
      } else if (request.url === "/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL") {
        response.setHeader("content-type", "audio/mpeg");
        response.end("audio-file");
      } else if (request.url === "/v1/chat/completions") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ choices: [{ message: { content: "text-file" } }] }));
      } else if (request.url === "/v1/videos") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ id: "task_123", object: "video", status: "queued" }));
      } else if (request.url === "/v1/videos/task_123") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({
          id: "task_123",
          object: "video",
          status: "completed",
          content: [{ type: "video_url", video_url: { url: `${baseUrl}/video.mp4` } }],
        }));
      } else if (request.url === "/video.mp4") {
        response.setHeader("content-type", "video/mp4");
        response.end(VIDEO_MP4);
      } else {
        response.setHeader("content-type", "application/json");
        response.statusCode = 404;
        response.end(JSON.stringify({ error: { message: "not found" } }));
      }
    });
  });
  t.after(() => server.close());
  await listen(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(join(tmpdir(), "flatkey-output-"));
  const imageOutput = join(dir, "poster.png");
  const videoOutput = join(dir, "clip.mp4");
  const audioOutput = join(dir, "speech.mp3");
  const textOutput = join(dir, "headline.txt");

  const common = ["--base-url", baseUrl, "--api-key", "test-key", "--json"];
  const image = await runCli([
    "image",
    "generate",
    "--model",
    "gpt-image-2",
    "--prompt",
    "poster",
    "--output",
    imageOutput,
    ...common,
  ]);
  const text = await runCli([
    "text",
    "generate",
    "--prompt",
    "headline",
    "-o",
    textOutput,
    ...common,
  ]);
  const audio = await runCli([
    "audio",
    "generate",
    "--prompt",
    "hello",
    "-o",
    audioOutput,
    ...common,
  ]);
  const video = await runCli([
    "video",
    "generate",
    "--model",
    "seedance2",
    "--prompt",
    "clip",
    "--output",
    videoOutput,
    ...common,
  ]);

  assert.deepEqual(JSON.parse(image.stdout).artifacts, [{ path: imageOutput }]);
  assert.equal(await readFile(imageOutput, "utf8"), "image-file");
  assert.equal(JSON.parse(image.stdout).response.data[0].b64_json, "<artifact omitted>");
  assert.doesNotMatch(image.stdout, /aW1hZ2UtZmlsZQ==/);
  assert.deepEqual(JSON.parse(video.stdout).artifacts, [{ path: videoOutput }]);
  assert.deepEqual(await readFile(videoOutput), VIDEO_MP4);
  assert.deepEqual(JSON.parse(audio.stdout).artifacts, [{ path: audioOutput }]);
  assert.equal(await readFile(audioOutput, "utf8"), "audio-file");
  assert.equal(JSON.parse(text.stdout).output, textOutput);
  assert.equal(await readFile(textOutput, "utf8"), "text-file");
});

test("prints json errors to stderr in json mode", async () => {
  const result = await runCliAllowFailure(["credits", "--json"]);

  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.deepEqual(JSON.parse(result.stderr), {
    error: {
      message: "Missing or invalid Flatkey API key. Run `flatkey login`, or create a key at https://console.flatkey.ai/keys and run `flatkey onboard --api-key <key>`.",
    },
  });
});

test("the executable preserves gateway diagnostics in stderr JSON", async (t) => {
  let calls = 0;
  const server = createServer((request, response) => {
    calls++;
    response.writeHead(429, {
      "content-type": "application/json", "retry-after": "90", "x-oneapi-request-id": "req-fixture",
    });
    response.end(JSON.stringify({ error: { code: "rate_limit", message: "try later" } }));
  });
  t.after(() => server.close());
  await listen(server);
  const result = await runCliAllowFailure([
    "image", "generate", "--model", "gpt-image-2", "--prompt", "sample",
    "--api-key", "test-key", "--base-url", `http://127.0.0.1:${server.address().port}`, "--json", "-o", "unused.png",
  ]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.deepEqual(JSON.parse(result.stderr).error, {
    message: "try later", status: 429, code: "rate_limit", requestId: "req-fixture", retryAfterMs: 90000,
  });
  assert.equal(calls, 1);
});

test("a semantic image rejection retains the successful HTTP response's request ID", async (t) => {
  const server = createServer((request, response) => {
    response.writeHead(200, { "content-type": "application/json", "x-oneapi-request-id": "req-safety" });
    response.end(JSON.stringify({ candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] }));
  });
  t.after(() => server.close());
  await listen(server);
  const result = await runCliAllowFailure([
    "image", "generate", "--model", "gemini-2.5-flash-image", "--prompt", "fixture", "--json",
    "--api-key", "test-key", "--base-url", `http://127.0.0.1:${server.address().port}`,
  ]);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  const error = JSON.parse(result.stderr).error;
  assert.equal(error.status, 200);
  assert.equal(error.code, "image_generation_blocked");
  assert.equal(error.finishReason, "SAFETY");
  assert.equal(error.requestId, "req-safety");
});

test("new PLG routes return usable files and task IDs from the installed CLI interface", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "flatkey-plg-"));
  const calls = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    calls.push({ url: request.url, headers: request.headers, raw });
    const json = value => response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    switch (request.url) {
      case "/v1/messages":
        return json({ content: [{ type: "thinking", thinking: "internal" }, { type: "text", text: "headline" }] });
      case "/v1beta/models/gemini-3.8-flash:generateContent":
        return json({ candidates: [{ content: { parts: [{ thought: true, text: "omit" }, { text: "answer" }] } }] });
      case "/v1beta/models/gemini-nano-banana-3:generateContent":
        return json({ candidates: [{ content: { parts: [{ inlineData: {
          mimeType: "image/png", data: Buffer.from("picture").toString("base64"),
        } }] } }] });
      case "/v1/video-to-music":
        return json({ task_id: "task_score", status: "processing" });
      case "/v1/video-to-music/task_score":
        return json({ task_id: "task_score", status: "completed", audio: [
          { content_type: "audio/wav" }, { content_type: "audio/wav" },
        ] });
      case "/v1/video-to-music/task_score/content?variant=1":
        return response.writeHead(200, { "Content-Type": "audio/wav" }).end("RIFF-fixture");
      default:
        return response.writeHead(404).end("{}");
    }
  });
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(cwd, { recursive: true, force: true });
  });
  await listen(server);
  const base = "http://127.0.0.1:" + server.address().port;
  const run = async (...args) => JSON.parse((await runCli([...args,
    "--base-url", base, "--api-key", "fixture", "--json"], { cwd })).stdout);
  const glm = await run("text", "generate", "--model", "glm-5.4", "--prompt", "write", "--max-tokens", "88");
  assert.equal(glm.text, "headline");
  assert.equal(JSON.parse(calls.at(-1).raw).max_tokens, 88);
  assert.equal(calls.at(-1).headers["anthropic-version"], "2023-06-01");
  const gemini = await run("text", "generate", "--model", "gemini-3.8-flash", "--prompt", "write", "-o", "report.txt");
  assert.equal(gemini.text, "answer");
  assert.equal(await readFile(join(cwd, "report.txt"), "utf8"), "answer");
  assert.equal(calls.at(-1).headers["x-goog-api-key"], "fixture");
  const image = await run("image", "generate", "--model", "gemini-nano-banana-3", "--prompt", "draw", "-o", "hero.png");
  assert.equal(await readFile(join(cwd, image.artifacts[0].path), "utf8"), "picture");
  assert.deepEqual(JSON.parse(calls.at(-1).raw).generationConfig.responseModalities, ["TEXT","IMAGE"]);
  const receipt = await run("audio", "music", "--model", "sonilo-video-to-music",
    "--duration", "12.5", "--variants", "2", "--video-url", "https://example.org/clip.mp4",
    "--output-format", "wav", "--no-wait");
  assert.equal(receipt.taskId, "task_score");
  assert.match(calls.at(-1).headers["content-type"], /^multipart\/form-data; boundary=/);
  assert.match(calls.at(-1).raw, /name="duration_seconds"\r\n\r\n12\.5/);
  assert.equal((await run("audio", "status", receipt.taskId)).status, "succeeded");
  const file = await run(...receipt.downloadArgs, "--variant", "1");
  assert.equal(file.artifacts.length, 1);
  assert.match(file.artifacts[0].path, /\.wav$/);
  assert.equal(await readFile(join(cwd, file.artifacts[0].path), "utf8"), "RIFF-fixture");
  assert.equal(calls.filter(call => call.url === "/v1/video-to-music").length, 1);
  assert.ok(calls.every(call => !call.url.includes("fixture")));
});

test("onboard without api key points user to key creation", async () => {
  const result = await runCliAllowFailure(["onboard", "--api-key"]);

  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Missing --api-key value/);
  assert.match(result.stderr, /https:\/\/console\.flatkey\.ai\/keys/);
});

function listen(server) {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

async function runCli(args, options = {}) {
  const home = await mkdtemp(join(tmpdir(), "flatkey-home-"));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: cleanCliEnv(home),
      cwd: options.cwd,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`CLI exited ${code}\nstdout:${stdout}\nstderr:${stderr}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function runCliAllowFailure(args, options = {}) {
  const home = await mkdtemp(join(tmpdir(), "flatkey-home-"));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: cleanCliEnv(home),
      cwd: options.cwd,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

function cleanCliEnv(home) {
  return {
    ...process.env,
    CONSOLE_ORIGIN: "",
    FLATKEY_API_KEY: "",
    HOME: home,
    ROUTER_ORIGIN: "",
    USERPROFILE: home,
  };
}
