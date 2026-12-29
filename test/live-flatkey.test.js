import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseArgv, runCommand } from "../src/cli.js";

const BIN = fileURLToPath(new URL("../bin/flatkey.js", import.meta.url));
const CATALOG_ONLY = process.env.FLATKEY_CATALOG_CHECK === "1";
const LIVE = !CATALOG_ONLY && process.env.FLATKEY_LIVE_TESTS === "1";

test("live flatkey models list and offline request coverage", { skip: !CATALOG_ONLY && !LIVE }, async (t) => {
  assert.ok(process.env.FLATKEY_API_KEY, "FLATKEY_API_KEY is required");
  const home = await mkdtemp(join(tmpdir(), "flatkey-catalog-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const { models } = JSON.parse((await runCli(["models", "--capabilities", "--json"], { HOME: home, USERPROFILE: home })).stdout);
  assert.ok(models?.length > 0);
  const gaps = [];
  for (const { id, type, cliSupported, command, capabilities } of models) {
    if (cliSupported !== true) {
      gaps.push(`${id}: no confirmed ${type} adapter`);
      continue;
    }
    const args = command === "text decide"
      ? ["text", "decide", "--state", "A blue mug", "--prompt", "Is the mug blue?"]
      : command === "audio video-to-music"
        ? ["audio", "video-to-music", "--file", "shot.mp4", "--duration", "5"]
        : [type, "generate", "--prompt", "A tree beside a lake"];
    try {
      assert.ok(capabilities?.options.includes("--out"));
      assert.ok(capabilities.outputFormats.length > 0);
      for (const format of [undefined, ...capabilities.outputFormats]) {
        const flags = format ? ["--output-format", format] : [];
        const result = await runCommand(parseArgv([...args, "--model", id, ...flags, "--out", home, "--dry-run", "--json"]), {
          configDir: home, env: {}, fetch: () => assert.fail("A preview sent a network request"),
        });
        assert.equal(result.dryRun, true);
        assert.equal(result.request.method, "POST");
        assert.ok(result.request.body.model === id || result.request.url.includes(`/${encodeURIComponent(id)}:generateContent`));
        if (format) assert.equal(result.outputFormat ?? result.request.body.output_format, format);
      }
    } catch (error) {
      gaps.push(`${id}: ${error.message}`);
    }
  }
  assert.deepEqual(gaps, [], `Model coverage gaps:\n${gaps.join("\n")}`);
});

const cases = [
  {
    name: "audio voices",
    args: ["audio", "voices", "--json"],
    paid: false,
    expect: (payload) => {
      assert.ok(Array.isArray(payload.voices));
      assert.ok(payload.voices.length > 0);
    },
  },
  {
    name: "audio tts",
    args: ["audio", "generate", "--prompt", "flatkey voice test", "--json"],
    paid: true,
    dryRun: true,
    expect: (payload) => assert.equal(payload.request.url, "https://router.flatkey.ai/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL"),
  },
  {
    name: "audio sfx",
    args: ["audio", "sfx", "--prompt", "glass shattering", "--duration", "3", "--json"],
    paid: true,
    dryRun: true,
    expect: (payload) => assert.equal(payload.request.url, "https://router.flatkey.ai/v1/sound-generation"),
  },
  {
    name: "audio music",
    args: ["audio", "music", "--prompt", "calm ambient piano", "--music-length-ms", "10000", "--json"],
    paid: true,
    dryRun: true,
    expect: (payload) => assert.equal(payload.request.url, "https://router.flatkey.ai/v1/music"),
  },
  {
    name: "image gpt",
    args: ["image", "generate", "--model", "gpt-image-2", "--prompt", "one tiny red square icon", "--json"],
    paid: true,
    dryRun: false,
    expect: (payload) => assert.equal(payload.kind, "image"),
  },
  {
    name: "image gemini",
    args: ["image", "generate", "--model", "gemini-3.1-flash-image", "--prompt", "one tiny blue square icon", "--json"],
    paid: true,
    dryRun: false,
    expect: (payload) => assert.equal(payload.kind, "image"),
  },
  {
    name: "video seedance-2.0",
    args: ["video", "generate", "--model", "seedance-2.0", "--prompt", "newsroom establishing shot", "--duration", "4", "--resolution", "480p", "--json"],
    paid: true,
    dryRun: false,
    expect: (payload) => assert.equal(payload.kind, "video"),
  },
  {
    name: "text gpt-5.5",
    args: ["text", "generate", "--model", "gpt-5.5", "--prompt", "Write a five word headline.", "--json"],
    paid: true,
    dryRun: false,
    expect: (payload) => {
      assert.equal(payload.kind, "text");
      assert.equal(typeof payload.text, "string");
    },
  },
];

for (const item of cases) {
  test(`live flatkey ${item.name}${item.dryRun ? " dry-run" : ""}`, { skip: !LIVE }, async (t) => {
    assert.ok(process.env.FLATKEY_API_KEY, "FLATKEY_API_KEY is required");
    const outDir = await mkdtemp(join(tmpdir(), "flatkey-live-"));
    t.after(() => rm(outDir, { recursive: true, force: true }));
    const args = item.paid ? [...item.args, "--out", outDir] : [...item.args];
    if (item.dryRun) args.push("--dry-run");
    const result = await runCli(args, { HOME: outDir, USERPROFILE: outDir });
    const payload = JSON.parse(result.stdout);
    item.expect(payload);
    if (item.paid && !item.dryRun) {
      assert.equal(payload.state, "completed");
      assert.equal(payload.output, payload.artifacts[0].path);
      assert.equal(dirname(payload.output), outDir);
      assert.ok((await stat(payload.output)).size > 0);
      if (payload.kind === "text") assert.equal(await readFile(payload.output, "utf8"), payload.text);
    }
  });
}

function runCli(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: {
        ...process.env,
        ...env,
      },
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
