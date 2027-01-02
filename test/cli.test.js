import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { main, parseArgv, runCommand } from "../src/cli.js";
import { writeAuthConfig, writeConfig } from "../src/config.js";
import { VIDEO_MP4 } from "./fixtures/media.js";

function videoResponse(bytes = VIDEO_MP4) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "video/mp4" }),
    async arrayBuffer() { return bytes; },
  };
}

test("parses image generation with prompt and json mode", () => {
  const command = parseArgv(["image", "generate", "--prompt", "city at dawn", "--json"]);

  assert.deepEqual(command, {
    group: "image",
    action: "generate",
    options: {
      prompt: "city at dawn",
      json: true,
    },
  });
});

test("Sonilo aliases share a single video input and task IDs cannot be ambiguous", async () => {
  for (const action of ["video-to-music", "generate", "music"]) {
    const command = parseArgv(["audio", action, "--model", "sonilo-video-to-music", "--file", "shot.mp4",
      "--duration", "5.5", "--preserve-speech", "--ducking", "false", "-o", "score.wav", "--dry-run"]);
    assert.equal(command.action, "video-to-music");
    const { request } = await runCommand(command, { env: {}, fetch: () => assert.fail("preview used the network") });
    assert.equal(request.body.duration_seconds, 5.5);
    assert.equal(request.body.preserve_speech, true);
    assert.equal(request.body.ducking, false);
    assert.equal(request.body.output_format, "wav");
  }
  for (const flags of [["--file", "b.mp4"], ["--video-url", "https://example.org/b.mp4"]]) {
    assert.throws(() => parseArgv(["audio", "video-to-music", "--file", "a.mp4", ...flags]), /exactly one/);
  }
  assert.throws(() => parseArgv(["audio", "download", "first", "--task-id", "second"]), /once/);
  assert.throws(() => parseArgv(["audio", "status", "--task-id", "first", "--task-id=second"]), /once/);
  assert.throws(() => parseArgv(["audio", "download", "task", "--variant"]), /Missing value/);
  assert.throws(() => parseArgv(["text", "generate", "--protocol"]), /Missing value/);
});

test("parses gpt image animation options", () => {
  const command = parseArgv([
    "image",
    "generate",
    "--prompt",
    "folding paper crane",
    "--model",
    "gpt-image-2.6",
    "--output-format",
    "gif",
    "--frame-count",
    "9",
    "--frame-duration-ms",
    "200",
    "--quality",
    "high",
    "--complexity",
    "low",
  ]);

  assert.deepEqual(command, {
    group: "image",
    action: "generate",
    options: {
      prompt: "folding paper crane",
      model: "gpt-image-2.6",
      output_format: "gif",
      frame_count: "9",
      frame_duration_ms: "200",
      quality: "high",
      complexity: "low",
    },
  });
});

test("parses credits with json mode", () => {
  const command = parseArgv(["credits", "--json"]);

  assert.deepEqual(command, {
    group: "credits",
    action: undefined,
    options: {
      json: true,
    },
  });
});

test("parses text generation with dry-run", () => {
  const command = parseArgv([
    "text",
    "generate",
    "--prompt",
    "write lead",
    "--model",
    "gpt-5.5",
    "--dry-run",
    "--json",
  ]);

  assert.deepEqual(command, {
    group: "text",
    action: "generate",
    options: {
      prompt: "write lead",
      model: "gpt-5.5",
      dry_run: true,
      json: true,
    },
  });
});

test("parses output aliases", () => {
  assert.equal(
    parseArgv(["image", "generate", "--prompt", "x", "--output", "out.png"]).options.output,
    "out.png",
  );
  assert.equal(
    parseArgv(["video", "generate", "--prompt", "x", "-o", "clip.mp4"]).options.output,
    "clip.mp4",
  );
});

test("parses video copy options", () => {
  const command = parseArgv([
    "video",
    "copy",
    "--source",
    "input.mp4",
    "--frame-ratio",
    "80",
    "--depth-resolution",
    "320p",
    "--depth-location",
    "/tmp/flatkey-depth",
    "--keep-depth",
    "--duration",
    "8",
    "-o",
    "result.mp4",
    "--json",
  ]);

  assert.deepEqual(command, {
    group: "video",
    action: "copy",
    options: {
      source: "input.mp4",
      frame_ratio: "80",
      depth_resolution: "320p",
      depth_location: "/tmp/flatkey-depth",
      keep_depth: true,
      duration: "8",
      output: "result.mp4",
      json: true,
    },
  });
});

test("parses repeatable file and media url inputs", () => {
  const image = parseArgv([
    "image",
    "generate",
    "--prompt",
    "x",
    "--file",
    "./a.png",
    "--file",
    "./b.webp",
    "--image-url",
    "https://example.com/c.png",
  ]);
  assert.deepEqual(image.options.file, ["./a.png", "./b.webp"]);
  assert.deepEqual(image.options.image_url, ["https://example.com/c.png"]);

  const video = parseArgv([
    "video",
    "generate",
    "--prompt",
    "x",
    "--file",
    "./a.png",
    "--image-url",
    "https://example.com/b.png",
    "--video-url",
    "https://example.com/c.mp4",
  ]);
  assert.deepEqual(video.options.file, ["./a.png"]);
  assert.deepEqual(video.options.image_url, ["https://example.com/b.png"]);
  assert.deepEqual(video.options.video_url, ["https://example.com/c.mp4"]);
});

test("parses --flag=value options", () => {
  const command = parseArgv([
    "image",
    "generate",
    "--model=gpt-image-2.6-flare",
    "--prompt=anime girl dancing",
    "--output-format=gif",
    "--frame-count=12",
    "--frame-duration-ms=120",
  ]);

  assert.deepEqual(command, {
    group: "image",
    action: "generate",
    options: {
      model: "gpt-image-2.6-flare",
      prompt: "anime girl dancing",
      output_format: "gif",
      frame_count: "12",
      frame_duration_ms: "120",
    },
  });

  const repeatable = parseArgv([
    "image",
    "generate",
    "--prompt=x",
    "--file=./a.png",
    "--file",
    "./b.webp",
    "--image-url=https://example.com/c-d.png",
  ]);
  assert.deepEqual(repeatable.options.file, ["./a.png", "./b.webp"]);
  assert.deepEqual(repeatable.options.image_url, ["https://example.com/c-d.png"]);

  assert.throws(
    () => parseArgv(["image", "generate", "--prompt="]),
    /Missing value for --prompt/,
  );
});

test("parses image upload command", () => {
  assert.deepEqual(parseArgv(["image", "upload", "--file", "./cat.png", "--json"]), {
    group: "image",
    action: "upload",
    options: {
      file: "./cat.png",
      json: true,
    },
  });
});

test("rejects unknown options with command help hint", () => {
  assert.throws(
    () => parseArgv(["image", "generate", "--prompt", "x", "--ouput", "out.png"]),
    /Unknown option --ouput.*flatkey image generate --help/,
  );
  assert.throws(
    () => parseArgv(["credits", "--prompt", "x"]),
    /Unknown option --prompt.*flatkey credits --help/,
  );
});

test("parses video ratio and resolution controls", () => {
  const command = parseArgv([
    "video",
    "generate",
    "--prompt",
    "clip",
    "--ratio",
    "9:16",
    "--resolution",
    "1080p",
  ]);

  assert.deepEqual(command.options, {
    prompt: "clip",
    ratio: "9:16",
    resolution: "1080p",
  });
});

test("parses video generate-audio control", () => {
  assert.equal(parseArgv([
    "video",
    "generate",
    "--prompt",
    "silent clip",
    "--generate-audio",
    "false",
  ]).options.generate_audio, "false");
});

test("parses repeatable video reference controls", () => {
  const command = parseArgv([
    "video",
    "generate",
    "--prompt",
    "clip",
    "--image-url",
    "https://example.com/a.png",
    "--image-url",
    "https://example.com/b.png",
    "--video-url",
    "https://example.com/ref.mp4",
    "--first-frame-url",
    "https://example.com/first.png",
    "--last-frame-url",
    "https://example.com/last.png",
  ]);

  assert.deepEqual(command.options, {
    prompt: "clip",
    image_url: ["https://example.com/a.png", "https://example.com/b.png"],
    video_url: ["https://example.com/ref.mp4"],
    first_frame_url: "https://example.com/first.png",
    last_frame_url: "https://example.com/last.png",
  });
});

test("parses video local image controls", () => {
  const command = parseArgv([
    "video",
    "generate",
    "--prompt",
    "clip",
    "--image",
    "./a.png",
    "--image",
    "./b.png",
    "--first-frame",
    "./first.png",
    "--last-frame",
    "./last.png",
  ]);

  assert.deepEqual(command.options, {
    prompt: "clip",
    image: ["./a.png", "./b.png"],
    first_frame: "./first.png",
    last_frame: "./last.png",
  });
});

test("parses audio voice generation controls", () => {
  const command = parseArgv([
    "audio",
    "generate",
    "--prompt",
    "hello",
    "--voice-id",
    "voice-123",
    "--stability",
    "0.5",
    "--similarity-boost",
    "0.75",
    "--style",
    "0",
    "-o",
    "speech.mp3",
  ]);

  assert.deepEqual(command, {
    group: "audio",
    action: "generate",
    options: {
      prompt: "hello",
      voice_id: "voice-123",
      stability: "0.5",
      similarity_boost: "0.75",
      style: "0",
      output: "speech.mp3",
    },
  });
});

test("parses audio sfx, music, and voices actions", () => {
  assert.equal(parseArgv(["audio", "sfx", "--prompt", "glass", "--duration", "3"]).action, "sfx");
  assert.equal(parseArgv(["audio", "music", "--prompt", "piano", "--music-length-ms", "10000"]).action, "music");
  assert.equal(parseArgv(["audio", "voices", "--json"]).action, "voices");
});

test("parses ai help", () => {
  const command = parseArgv(["help", "--ai"]);

  assert.deepEqual(command, {
    group: "help",
    action: undefined,
    options: {
      ai: true,
    },
  });
});

test("parses browser login commands", () => {
  assert.deepEqual(parseArgv(["login", "--no-open", "--console-url", "https://console.test"]), {
    group: "login",
    action: undefined,
    options: {
      no_open: true,
      console_url: "https://console.test",
    },
  });
  assert.deepEqual(parseArgv(["auth", "status", "--json"]), {
    group: "auth",
    action: "status",
    options: {
      json: true,
    },
  });
  assert.deepEqual(parseArgv(["logout"]), {
    group: "logout",
    action: undefined,
    options: {},
  });
});

test("browser login prints approval URL and saves returned API key", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-config-"));
  const fetchCalls = [];
  let stdout = "";
  const result = await runCommand({
    group: "login",
    action: undefined,
    options: {
      no_open: true,
      console_url: "https://console.test",
    },
  }, {
    configDir,
    stdout: {
      write(chunk) {
        stdout += chunk;
      },
    },
    sleep: async () => {},
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      if (url === "https://console.test/api/cli/device_authorizations") {
        return jsonResponse({
          device_code: "device-code",
          verification_uri_complete: "https://console.test/cli/authorize?user_code=ABCD-EFGH",
          expires_in: 600,
          interval: 5,
        });
      }
      return jsonResponse({
        status: "approved",
        api_key: "sk-login",
        token_id: 9,
        user_id: 7,
        email: "user@example.com",
      });
    },
  });

  assert.match(stdout, /https:\/\/console\.test\/cli\/authorize\?user_code=ABCD-EFGH/);
  assert.match(result, /Flatkey CLI authorized/);
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0].url, "https://console.test/api/cli/device_authorizations");
  assert.equal(fetchCalls[1].url, "https://console.test/api/cli/device_authorizations/token");

  const saved = JSON.parse(await readFile(join(configDir, "config.json"), "utf8"));
  assert.equal(saved.apiKey, "sk-login");
  assert.equal(saved.auth.type, "device");
  assert.equal(saved.auth.userId, 7);
  assert.equal(saved.auth.tokenId, 9);
  assert.deepEqual(saved.auth.account, { email: "user@example.com", userId: 7 });
  assert.equal(typeof saved.auth.deviceId, "string");
});

test("browser login survives a missing browser opener", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-config-"));
  const emptyPath = await mkdtemp(join(tmpdir(), "flatkey-empty-path-"));
  const originalPath = process.env.PATH;
  process.env.PATH = emptyPath;
  try {
    const result = await runCommand({
      group: "login",
      action: undefined,
      options: { console_url: "https://console.test" },
    }, {
      configDir,
      platform: "linux",
      stdout: { write() {} },
      sleep: async () => {},
      fetch: async (url) => {
        if (url === "https://console.test/api/cli/device_authorizations") {
          return jsonResponse({
            device_code: "device-code",
            verification_uri_complete: "https://console.test/cli/authorize?user_code=ABCD-EFGH",
            expires_in: 600,
            interval: 5,
          });
        }
        return jsonResponse({ status: "approved", api_key: "sk-login", token_id: 9, user_id: 7 });
      },
    });
    // spawn() reports a missing xdg-open as an async 'error' event; unhandled, it kills the process.
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.match(result, /Flatkey CLI authorized/);
  } finally {
    process.env.PATH = originalPath;
  }
});

test("browser login stops when approved authorization has no API key", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-config-"));
  let pollCount = 0;

  await assert.rejects(
    () => runCommand({
      group: "login",
      action: undefined,
      options: {
        no_open: true,
        console_url: "https://console.test",
      },
    }, {
      configDir,
      sleep: async () => {},
      fetch: async (url) => {
        if (url.endsWith("/token")) {
          pollCount += 1;
          return jsonResponse({ status: "approved" });
        }
        return jsonResponse({
          device_code: "device-code",
          verification_uri_complete: "https://console.test/cli/authorize?user_code=ABCD-EFGH",
          expires_in: 600,
          interval: 5,
        });
      },
    }),
    /authorization may have already been consumed.*flatkey login/,
  );
  assert.equal(pollCount, 1);
});

test("browser login reuses saved config when approved authorization is already consumed", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-config-"));
  await writeConfig({ apiKey: "sk-saved", configDir });

  const result = await runCommand({
    group: "login",
    action: undefined,
    options: {
      json: true,
      no_open: true,
      console_url: "https://console.test",
    },
  }, {
    configDir,
    sleep: async () => {},
    fetch: async (url) => url.endsWith("/token")
      ? jsonResponse({
        status: "approved",
        token_id: 9,
        user_id: 7,
        account: { email: "user@example.com" },
      })
      : jsonResponse({
        device_code: "device-code",
        verification_uri_complete: "https://console.test/cli/authorize?user_code=ABCD-EFGH",
        expires_in: 600,
        interval: 5,
      }),
  });

  assert.equal(result.success, true);
  assert.equal(result.reusedConfig, true);
  assert.deepEqual(result.account, { email: "user@example.com" });
  assert.equal(Object.prototype.hasOwnProperty.call(result, "tokenId"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result, "userId"), false);

  const saved = JSON.parse(await readFile(join(configDir, "config.json"), "utf8"));
  assert.equal(saved.apiKey, "sk-saved");
  assert.equal(saved.auth.type, "device");
  assert.equal(saved.auth.tokenId, 9);
  assert.equal(saved.auth.userId, 7);
  assert.deepEqual(saved.auth.account, { email: "user@example.com", userId: 7 });
});

test("origin env vars switch router and console APIs", async () => {
  const video = await runCommand({
    group: "video",
    action: "generate",
    options: {
      model: "seedance-2.0",
      prompt: "clip",
      dry_run: true,
      json: true,
    },
  }, {
    env: {
      ROUTER_ORIGIN: "https://staging-router.test",
      CONSOLE_ORIGIN: "https://staging-console.test",
    },
  });
  assert.equal(video.request.url, "https://staging-router.test/v1/videos");
});

test("credits, status and models use the router, or the console when only that is overridden", async (t) => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-origins-"));
  t.after(() => rm(configDir, { recursive: true, force: true }));
  const ROUTER_ORIGIN = "https://staging-router.test";
  const CONSOLE_ORIGIN = "https://staging-console.test";
  for (const [env, origin] of [
    [{}, "https://router.flatkey.ai"],
    [{ ROUTER_ORIGIN, CONSOLE_ORIGIN }, ROUTER_ORIGIN],
    [{ CONSOLE_ORIGIN }, CONSOLE_ORIGIN],
  ]) {
    for (const [group, path] of [["credits", "/v1/credits"], ["status", "/v1/status"], ["models", "/v1/available_models"]]) {
      const calls = [];
      await runCommand({ group, options: { api_key: "key" } }, {
        configDir,
        env,
        fetch: async (url) => {
          calls.push(url);
          return jsonResponse({ data: [] });
        },
      });
      assert.deepEqual(calls, [`${origin}${path}`]);
    }
  }
});

test("status includes effective saved account", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-config-"));
  await writeAuthConfig({
    apiKey: "sk-saved",
    auth: { userId: 7, tokenId: 9, account: { email: "user@example.com", name: "Test User", userId: 7 } },
    configDir,
  });

  const status = await runCommand({
    group: "status",
    action: undefined,
    options: { json: true },
  }, {
    configDir,
    env: {},
    fetch: async () => jsonResponse({ status: "ok" }),
  });

  assert.deepEqual(status, {
    status: "ok",
    account: { email: "user@example.com", name: "Test User" },
  });
});

test("status does not attach stale saved account for option api key", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-config-"));
  await writeAuthConfig({
    apiKey: "sk-saved",
    auth: { userId: 7 },
    configDir,
  });

  const status = await runCommand({
    group: "status",
    action: undefined,
    options: { json: true, api_key: "sk-option" },
  }, {
    configDir,
    env: {},
    fetch: async () => jsonResponse({ status: "ok" }),
  });

  assert.deepEqual(status, { status: "ok" });
});

// Simulated device approvals write credentials. Keep them out of the real CLI profile.
async function temporaryLoginConfig(t) {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-login-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("empty origin env vars fall back to default origins", async (t) => {
  const configDir = await temporaryLoginConfig(t);
  const image = await runCommand({
    group: "image",
    action: "generate",
    options: {
      prompt: "poster",
      model: "gpt-image-2",
      dry_run: true,
    },
  }, {
    configDir, env: { ROUTER_ORIGIN: "", CONSOLE_ORIGIN: "" },
  });
  assert.equal(image.request.url, "https://router.flatkey.ai/v1/images/generations");

  const fetchCalls = [];
  await runCommand({
    group: "login",
    action: undefined,
    options: { json: true, no_open: true },
  }, {
    configDir, env: { CONSOLE_ORIGIN: "" },
    sleep: async () => {},
    fetch: async (url) => {
      fetchCalls.push(url);
      return url.endsWith("/token")
        ? jsonResponse({ status: "approved", api_key: "sk-login", token_id: 9, user_id: 7 })
        : jsonResponse({
          device_code: "device-code",
          verification_uri_complete: "https://console.flatkey.ai/cli/authorize",
          expires_in: 600,
          interval: 5,
        });
    },
  });
  assert.equal(fetchCalls[0], "https://console.flatkey.ai/api/cli/device_authorizations");
});

test("login falls back to production console when console env is absent", async (t) => {
  const fetchCalls = [];
  await runCommand({
    group: "login",
    action: undefined,
    options: { json: true, no_open: true },
  }, {
    configDir: await temporaryLoginConfig(t),
    env: {},
    sleep: async () => {},
    fetch: async (url) => {
      fetchCalls.push(url);
      return url.endsWith("/token")
        ? jsonResponse({ status: "approved", api_key: "sk-login", token_id: 9, user_id: 7 })
        : jsonResponse({
            device_code: "device-code",
            verification_uri_complete: "https://console.flatkey.ai/cli/authorize",
            expires_in: 600,
            interval: 5,
          });
    },
  });
  assert.equal(fetchCalls[0], "https://console.flatkey.ai/api/cli/device_authorizations");
});

test("login respects console origin env for test environments", async (t) => {
  const fetchCalls = [];
  await runCommand({
    group: "login",
    action: undefined,
    options: { json: true, no_open: true },
  }, {
    configDir: await temporaryLoginConfig(t),
    env: { CONSOLE_ORIGIN: "https://staging-console.test" },
    sleep: async () => {},
    fetch: async (url) => {
      fetchCalls.push(url);
      return url.endsWith("/token")
        ? jsonResponse({ status: "approved", api_key: "sk-login", token_id: 9, user_id: 7 })
        : jsonResponse({
            device_code: "device-code",
            verification_uri_complete: "https://staging-console.test/cli/authorize",
            expires_in: 600,
            interval: 5,
          });
    },
  });
  assert.equal(fetchCalls[0], "https://staging-console.test/api/cli/device_authorizations");
});

test("command origins override origin env vars", async () => {
  const image = await runCommand({
    group: "image",
    action: "generate",
    options: {
      prompt: "poster",
      model: "gpt-image-2",
      base_url: "https://router.flag",
      dry_run: true,
    },
  }, {
    env: { ROUTER_ORIGIN: "https://router.env" },
  });

  assert.equal(image.request.url, "https://router.flag/v1/images/generations");
});

test("image upload posts local file to temp media endpoint", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-upload-"));
  const file = join(dir, "cat.jpg");
  await writeFile(file, "image-bytes");
  const calls = [];

  const result = await runCommand({
    group: "image",
    action: "upload",
    options: {
      file,
      api_key: "key",
      json: true,
    },
  }, {
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({
        success: true,
        data: {
          signed_url: "https://storage.test/cat.png",
          object_key: "temp-media/1/cat.png",
          expires_in: 43200,
        },
      });
    },
  });

  assert.equal(calls[0].url, "https://console.flatkey.ai/v1/temp-media/images");
  assert.equal(calls[0].init.body instanceof FormData, true);
  assert.equal(calls[0].init.body.get("file").type, "image/jpeg");
  assert.equal(result.url, "https://storage.test/cat.png");
  assert.equal(result.objectKey, "temp-media/1/cat.png");
});

test("image upload accepts url field aliases", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-upload-url-"));
  const file = join(dir, "cat.png");
  await writeFile(file, "image-bytes");

  const result = await runCommand({
    group: "image",
    action: "upload",
    options: {
      file,
      api_key: "key",
      json: true,
    },
  }, {
    fetch: async () => jsonResponse({
      success: true,
      data: {
        url: "https://storage.test/cat.png",
      },
    }),
  });

  assert.equal(result.url, "https://storage.test/cat.png");
});

test("gif image generation sends animation params and saves a .gif artifact", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-image-gif-"));
  const calls = [];

  const result = await runCommand({
    group: "image",
    action: "generate",
    options: {
      prompt: "folding paper crane",
      model: "gpt-image-2.6",
      output_format: "gif",
      frame_count: "9",
      frame_duration_ms: "200",
      quality: "high",
      complexity: "low",
      api_key: "key",
      base_url: "https://router.test",
      out: dir,
      json: true,
    },
  }, {
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({
        data: [{ b64_json: Buffer.from("gif-bytes").toString("base64") }],
      });
    },
  });

  assert.equal(calls[0].url, "https://router.test/v1/images/generations");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: "gpt-image-2.6",
    prompt: "folding paper crane",
    quality: "high",
    output_format: "gif",
    frame_count: 9,
    frame_duration_ms: 200,
    complexity: "low",
    response_format: "url",
    temp_url: true,
  });
  assert.match(result.artifacts[0].path, /image-01\.gif$/);
  assert.equal(await readFile(result.artifacts[0].path, "utf8"), "gif-bytes");
});

test("video generation uploads local image references before request", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-video-upload-"));
  const image = join(dir, "ref.png");
  await writeFile(image, "image-bytes");
  const calls = [];

  const result = await runCommand({
    group: "video",
    action: "generate",
    options: {
      prompt: "clip",
      image: [image],
      model: "seedance2",
      api_key: "key",
      base_url: "https://router.test",
      out: dir,
      json: true,
    },
  }, {
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith("/v1/temp-media/images")) {
        return jsonResponse({ success: true, data: { signed_url: "https://storage.test/ref.png" } });
      }
      if (url === "https://cdn.test/video.mp4") {
        return videoResponse();
      }
      return jsonResponse({ data: [{ url: "https://cdn.test/video.mp4" }] });
    },
  });

  const videoCall = calls.find((call) => call.url.endsWith("/v1/videos"));
  const uploadCall = calls.find((call) => call.url.endsWith("/v1/temp-media/images"));
  assert.equal(uploadCall?.url, "https://console.flatkey.ai/v1/temp-media/images");
  assert.equal(uploadCall?.init.body.get("file").type, "image/png");
  assert.equal(videoCall?.url, "https://router.test/v1/videos");
  assert.ok(videoCall);
  assert.deepEqual(JSON.parse(videoCall.init.body).content, [
    { type: "text", text: "clip" },
    { type: "image_url", image_url: { url: "https://storage.test/ref.png" }, role: "reference_image" },
  ]);
  assert.match(result.artifacts[0].path, /video-01\.mp4$/);
  assert.deepEqual(await readFile(result.artifacts[0].path), VIDEO_MP4);
});

test("video copy uploads the generated depth video as the primary reference", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-video-copy-"));
  const depth = join(dir, "depth.mp4");
  await writeFile(depth, "depth-video-bytes");
  const calls = [];
  let cleaned = false;

  const result = await runCommand({
    group: "video",
    action: "copy",
    options: {
      source: join(dir, "input.mp4"),
      frame_ratio: "80",
      model: "seedance2",
      depth_resolution: "480p",
      api_key: "key",
      base_url: "https://router.test",
      out: dir,
      json: true,
    },
  }, {
    prepareVideoCopy: async () => ({
      source: join(dir, "input.mp4"),
      depthPath: depth,
      referencePaths: [],
      duration: 8.25,
      sourceInfo: { duration: 8.25, width: 1280, height: 720 },
      helper: { output: depth },
      cleanup: async () => { cleaned = true; },
    }),
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith("/v1/temp-media/videos")) {
        return jsonResponse({ success: true, data: { signed_url: "https://storage.test/depth.mp4" } });
      }
      if (url === "https://cdn.test/result.mp4") {
        return videoResponse();
      }
      return jsonResponse({ data: [{ url: "https://cdn.test/result.mp4" }] });
    },
  });

  const uploadCall = calls.find((call) => call.url.endsWith("/v1/temp-media/videos"));
  const videoCall = calls.find((call) => call.url.endsWith("/v1/videos"));
  assert.equal(uploadCall?.init.body.get("file").type, "video/mp4");
  assert.deepEqual(JSON.parse(videoCall.init.body).content, [
    {
      type: "text",
      text: "Recreate the reference video as faithfully as possible while following the supplied depth motion.",
    },
    { type: "video_url", video_url: { url: "https://storage.test/depth.mp4" }, role: "reference_video" },
  ]);
  assert.equal(JSON.parse(videoCall.init.body).duration, 8);
  assert.equal(cleaned, true);
  assert.deepEqual(await readFile(result.artifacts[0].path), VIDEO_MP4);
});

test("video copy falls back to depth keyframes only for video-fetch failures", async () => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-video-copy-fallback-"));
  const depth = join(dir, "depth.mp4");
  const frames = [
    join(dir, "depth-frame-01.png"),
    join(dir, "depth-frame-02.png"),
    join(dir, "depth-frame-03.png"),
  ];
  await writeFile(depth, "depth-video-bytes");
  for (const frame of frames) await writeFile(frame, "depth-frame-bytes");
  const calls = [];
  let generationCount = 0;

  const result = await runCommand({
    group: "video",
    action: "copy",
    options: {
      source: join(dir, "input.mp4"),
      api_key: "key",
      model: "seedance2",
      base_url: "https://router.test",
      out: dir,
      json: true,
    },
  }, {
    prepareVideoCopy: async () => ({
      source: join(dir, "input.mp4"),
      depthPath: depth,
      referencePaths: frames,
      duration: 8,
      sourceInfo: { duration: 8 },
      helper: { inference: "depth-anything-v2-small-onnx" },
      cleanup: async () => {},
    }),
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith("/v1/temp-media/videos")) {
        return jsonResponse({ data: { signed_url: "https://storage.test/depth.mp4" } });
      }
      if (url.endsWith("/v1/temp-media/images")) {
        return jsonResponse({ data: { signed_url: `https://storage.test/depth-${calls.length}.png` } });
      }
      if (url === "https://cdn.test/result.mp4") {
        return videoResponse();
      }
      if (url.endsWith("/v1/videos")) {
        generationCount += 1;
        const body = JSON.parse(init.body);
        if (body.content.some((item) => item.type === "video_url")) {
          return jsonResponse({ code: "fail_to_fetch_task", message: "task failed at upstream provider" }, 400);
        }
        return jsonResponse({ data: [{ url: "https://cdn.test/result.mp4" }] });
      }
      return jsonResponse({ error: { message: "unexpected request" } }, 404);
    },
    prepareMediaInputs: undefined,
    sleep: async () => {},
  });

  assert.equal(generationCount, 2);
  assert.equal(result.copyReferenceMode, "depth-keyframes-fallback");
  assert.equal(calls.filter((call) => call.url.endsWith("/v1/temp-media/images")).length, 3);
});

test("video dry-run preserves mixed media input order", async () => {
  const result = await runCommand(parseArgv([
    "video",
    "generate",
    "--model",
    "seedance-2-5-pro",
    "--prompt",
    "clip",
    "--file",
    "a.png",
    "--image-url",
    "https://example.com/b.png",
    "--file",
    "c.mp4",
    "--video-url",
    "https://example.com/d.mp4",
    "--dry-run",
    "--json",
  ]), {
    fetch: () => assert.fail("dry-run issued a network request"),
  });

  assert.equal(result.dryRun, true);
  assert.deepEqual(result.request.body.content, [
    { type: "text", text: "clip" },
    { type: "image_url", image_url: { url: "<upload: a.png>" }, role: "reference_image" },
    { type: "image_url", image_url: { url: "https://example.com/b.png" }, role: "reference_image" },
    { type: "video_url", video_url: { url: "<upload: c.mp4>" }, role: "reference_video" },
    { type: "video_url", video_url: { url: "https://example.com/d.mp4" }, role: "reference_video" },
  ]);
});

test("rejects more than five reference images in image generate", async () => {
  await assert.rejects(
    () => runCommand(parseArgv([
      "image",
      "generate",
      "--prompt",
      "cover",
      "--file",
      "1.png",
      "--file",
      "2.png",
      "--file",
      "3.png",
      "--file",
      "4.png",
      "--file",
      "5.png",
      "--file",
      "6.png",
      "--dry-run",
    ]), {
      api_key: "key",
      fetch: async () => jsonResponse({}),
    }),
    /maximum 5/,
  );
});

test("video generation accepts expanded Seedance 2.5 reference inputs", async () => {
  const images = Array.from({ length: 6 }, (_, index) => `https://example.com/${index}.png`);
  const result = await runCommand(parseArgv([
    "video",
    "generate",
    "--model",
    "seedance-2-5-pro",
    "--prompt",
    "clip",
    ...images.flatMap((url) => ["--image-url", url]),
    "--ratio",
    "adaptive",
    "--dry-run",
    "--json",
  ]), {
    fetch: () => assert.fail("dry-run issued a network request"),
  });

  assert.equal(result.request.body.model, "seedance-2-5-pro");
  assert.equal(result.request.body.ratio, "adaptive");
  assert.equal(result.request.body.content.length, 7);
});

test("video generation accepts Seedance 2.5 mov references", async () => {
  const result = await runCommand(parseArgv([
    "video",
    "generate",
    "--model",
    "seedance-2-5-pro",
    "--prompt",
    "clip",
    "--file",
    "reference.mov",
    "--dry-run",
    "--json",
  ]), {
    fetch: () => assert.fail("dry-run issued a network request"),
  });

  assert.deepEqual(result.request.body.content, [
    { type: "text", text: "clip" },
    { type: "video_url", video_url: { url: "<upload: reference.mov>" }, role: "reference_video" },
  ]);
});

test("video generation saves remote result to default output directory", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-video-default-"));

  const result = await runCommand({
    group: "video",
    action: "generate",
    options: {
      prompt: "clip",
      model: "grok-imagine-video",
      api_key: "key",
      base_url: "https://router.test",
      out: outDir,
      json: true,
    },
  }, {
    fetch: async (url) => url.endsWith("/v1/videos")
      ? jsonResponse({ id: "task_grok", status: "queued" })
      : url === "https://router.test/v1/videos/task_grok"
        ? jsonResponse({
          id: "task_grok",
          status: "completed",
          metadata: { url: "https://cdn.test/grok-video.mp4" },
        })
        : videoResponse(),
  });

  assert.equal(result.artifacts.length, 1);
  assert.match(result.artifacts[0].path, /video-01\.mp4$/);
  assert.deepEqual(await readFile(result.artifacts[0].path), VIDEO_MP4);
});

test("video generation falls back to task content endpoint when result omits url", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-video-content-"));

  const result = await runCommand({
    group: "video",
    action: "generate",
    options: {
      prompt: "小鸟飞过",
      model: "veo-3.1-fast-generate-preview",
      api_key: "key",
      out: outDir,
      json: true,
    },
  }, {
    fetch: async (url) => url.endsWith("/v1/video/generations")
      ? jsonResponse({ id: "task_veo", status: "queued" })
      : url === "https://router.flatkey.ai/v1/videos/task_veo"
        ? jsonResponse({ id: "task_veo", status: "completed", progress: 100 })
        : videoResponse(),
  });

  assert.equal(result.artifacts.length, 1);
  assert.deepEqual(await readFile(result.artifacts[0].path), VIDEO_MP4);
});

test("auth status masks saved key and logout removes only key", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-config-"));
  await runCommand({
    group: "login",
    action: undefined,
    options: {
      json: true,
      no_open: true,
      console_url: "https://console.test",
    },
  }, {
    configDir,
    sleep: async () => {},
    fetch: async (url) => url.endsWith("/token")
      ? jsonResponse({ status: "approved", api_key: "sk-login-secret", token_id: 9, user_id: 7 })
      : jsonResponse({
        device_code: "device-code",
        verification_uri_complete: "https://console.test/cli/authorize?user_code=ABCD-EFGH",
        expires_in: 600,
        interval: 5,
      }),
  });

  const status = await runCommand({
    group: "auth",
    action: "status",
    options: { json: true },
  }, {
    configDir,
    env: {},
  });
  assert.equal(status.authenticated, true);
  assert.equal(status.source, "config");
  assert.equal(status.key, "sk-log...cret");

  const statusWithEnv = await runCommand({
    group: "auth",
    action: "status",
    options: { json: true },
  }, {
    configDir,
    env: { FLATKEY_API_KEY: "sk-env-secret" },
  });
  assert.equal(statusWithEnv.source, "config");
  assert.equal(statusWithEnv.key, "sk-log...cret");

  await runCommand({ group: "logout", action: undefined, options: {} }, { configDir });
  const afterLogout = await runCommand({
    group: "auth",
    action: "status",
    options: { json: true },
  }, {
    configDir,
    env: {},
  });
  assert.equal(afterLogout.authenticated, false);
  assert.equal(afterLogout.auth?.deviceId, status.auth.deviceId);
});

test("parses per-command help forms", () => {
  assert.deepEqual(parseArgv(["video", "--help"]), {
    group: "video",
    action: undefined,
    options: { help: true },
  });
  assert.deepEqual(parseArgv(["video", "generate", "--help"]), {
    group: "video",
    action: "generate",
    options: { help: true },
  });
  assert.deepEqual(parseArgv(["audio", "sfx", "help"]), {
    group: "audio",
    action: "sfx",
    options: { help: true },
  });
  assert.deepEqual(parseArgv(["help", "image"]), {
    group: "help",
    action: undefined,
    options: { command: "image" },
  });
});

test("prompt value help is not parsed as command help", () => {
  assert.deepEqual(parseArgv(["text", "generate", "--prompt", "help"]).options, {
    prompt: "help",
  });
});

test("per-command help returns without api key lookup", async () => {
  assert.match(await runCommand({ group: "video", action: "generate", options: { help: true } }), /--ratio/);
  assert.match(await runCommand({ group: "models", action: undefined, options: { help: true } }), /--type/);
});

test("parses global version aliases", () => {
  assert.deepEqual(parseArgv(["--version"]), {
    group: "version",
    action: undefined,
    options: {},
  });
  assert.deepEqual(parseArgv(["-v"]), {
    group: "version",
    action: undefined,
    options: {},
  });
});

test("rejects unknown commands", () => {
  assert.throws(
    () => parseArgv(["wat"]),
    /Unknown command: wat/,
  );
});

test("version command matches package version", async () => {
  const pkg = JSON.parse(await (await import("node:fs/promises")).readFile("package.json", "utf8"));

  assert.equal(await runCommand({ group: "version", options: {} }), pkg.version);
  assert.deepEqual(await runCommand({ group: "version", options: { json: true } }), {
    version: pkg.version,
  });
});

test("main warns on stderr when a newer npm version is available", async () => {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  let stdout = "";
  let stderr = "";
  const calls = [];

  await main(["auth", "status", "--api-key", "test-key"], {
    configDir: join(tmpdir(), "flatkey-no-config-for-update-test"),
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ version: "99.0.0" });
    },
  });

  assert.match(stdout, /Authenticated via option/);
  assert.equal(calls[0].url, "https://registry.npmjs.org/@flatkey-ai%2fcli/latest");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.match(stderr, new RegExp(`Flatkey CLI update available: ${pkg.version.replaceAll(".", "\\.")} -> 99\\.0\\.0`));
  assert.match(stderr, /npm install -g @flatkey-ai\/cli/);
});

test("main skips update warning for json output", async () => {
  let stdout = "";
  let stderr = "";

  await main(["image", "generate", "--prompt", "poster", "--dry-run", "--json"], {
    stdout: { write: (chunk) => { stdout += chunk; } },
    stderr: { write: (chunk) => { stderr += chunk; } },
    fetch: async () => jsonResponse({ version: "99.0.0" }),
  });

  assert.doesNotThrow(() => JSON.parse(stdout));
  assert.equal(stderr, "");
});

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}
