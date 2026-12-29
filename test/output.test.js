import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { main, parseArgv, runCommand } from "../src/cli.js";
import { VIDEO_MP4 } from "./fixtures/media.js";

const png = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAI0lEQVR4nGNkYPjHQApgIUk1w6gG4gALkergYFQDMYDkUAIAaRMBPMpWW/QAAAAASUVORK5CYII=";
const fixture = async (t, fetch) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-output-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const deps = { configDir: dir, env: { FLATKEY_API_KEY: "fixture" }, fetch };
  const run = (...args) => runCommand(parseArgv([...args, "--json"]), deps);
  return { dir, deps, run };
};

function check(result, kind, model, format) {
  assert.equal(result.kind, kind);
  assert.equal(result.model, model);
  assert.equal(result.state, "completed");
  assert.equal(typeof result.status, "string");
  assert.equal(result.output, result.artifacts[0]?.path ?? null);
  assert.equal(result.outputFormat, format);
}

test("one file and JSON contract covers text, image, video, speech and decisions", async (t) => {
  const { dir, run } = await fixture(t, async (url, init) => {
    const body = JSON.parse(init.body);
    if (url.endsWith("chat/completions")) return Response.json({ choices: [{ message: { content: "first\nsecond" } }] });
    if (url.endsWith("images/generations")) return Response.json({ data: [{ b64_json: png }, { b64_json: png }] });
    if (url.endsWith("/videos")) return Response.json({ data: [{ b64_json: VIDEO_MP4.toString("base64") }] });
    if (url.includes("/text-to-speech/")) return new Response("voice", { headers: { "Content-Type": "audio/mpeg" } });
    if (url.endsWith("/decisions")) return Response.json({ model: body.model, answers: { answer: { type: "noul", noul: 0 } } });
    assert.fail(url);
  });
  const common = ["--prompt", "test", "--out", dir];
  for (const [args, kind, model, format] of [
    [["text", "generate"], "text", "gpt-5.5", "txt"],
    [["text", "decide", "--state", "abc"], "decision", "typesafe/jev-1.13", "json"],
    [["image", "generate", "--model", "gpt-image-2", "--n", "2"], "image", "gpt-image-2", "png"],
    [["video", "generate", "--model", "wan3.0-video"], "video", "wan3.0-video", "mp4"],
    [["audio", "generate"], "audio", "eleven_multilingual_v2", "mp3"],
  ]) {
    const r = await run(...args, ...common);
    check(r, kind, model, format);
    assert.equal(r.output, join(dir, kind + "-01." + format));
    assert.ok((await readFile(r.output)).length);
    if (kind === "text") assert.equal(await readFile(r.output, "utf8"), r.text);
    if (kind === "decision") assert.deepEqual(JSON.parse(await readFile(r.output, "utf8")), r.answers);
    if (kind === "image") {
      assert.equal(r.artifacts[1].path, join(dir, "image-02.png"));
      assert.ok(!JSON.stringify(r).includes(png));
    }
  }
});

test("text files share automatic numbering, preserve Unicode, and select JSON from the suffix", async (t) => {
  const text = "山海\nnext";
  const { dir, run } = await fixture(t, async () => Response.json({ choices: [{ message: { content: text } }] }));
  const args = ["text", "generate", "--prompt", "你好"];
  const normal = await run(...args);
  check(normal, "text", "gpt-5.5", "txt");
  assert.deepEqual(normal.artifacts, []);
  assert.deepEqual(await readdir(dir), []);
  const named = await run(...args, "-o", join(dir, "sub", "answer.json"));
  check(named, "text", "gpt-5.5", "json");
  assert.deepEqual(JSON.parse(await readFile(named.output, "utf8")), { text });
  const md = await run(...args, "--out", dir, "--output-format", "md");
  assert.equal(md.output, join(dir, "text-01.md"));
  const concurrent = await Promise.all([run(...args, "--out", dir), run(...args, "--out", dir)]);
  assert.deepEqual(concurrent.map(r => r.output).sort(), ["text-02.txt", "text-03.txt"].map(f => join(dir, f)));
  for (const file of [md.output, ...concurrent.map(r => r.output)]) assert.equal(await readFile(file, "utf8"), text);
});

test("extensionless names keep their exact path and leave neighboring files untouched", async (t) => {
  const { dir, run } = await fixture(t, url => url.includes("/images/")
    ? Response.json({ data: [{ b64_json: png }] })
    : Response.json({ choices: [{ message: { content: "saved" } }] }));
  for (const [kind, suffix] of [["text", "txt"], ["image", "png"]]) {
    const name = join(dir, kind);
    const neighbor = name + "." + suffix;
    await writeFile(neighbor, "original");
    const r = await run(kind, "generate", "--model", kind === "image" ? "gpt-image-2" : "gpt-5.5", "--prompt", "x", "-o", name);
    assert.equal(r.output, name);
    assert.equal(r.outputFormat, suffix);
    assert.equal(await readFile(neighbor, "utf8"), "original");
  }
});

test("automatic image selection validates the requested size before choosing a family", async (t) => {
  const { run } = await fixture(t, () => assert.fail("Unexpected request"));
  const preview = (...args) => run("image", "generate", "--prompt", "x", "--dry-run", ...args);
  assert.equal((await preview("--size", "16:9")).request.body.generationConfig.imageConfig.aspectRatio, "16:9");
  assert.equal((await preview("--size", "1k")).request.body.size, "1K");
  assert.equal((await preview("--size", "4K")).request.body.generationConfig.imageConfig.imageSize, "4K");
  assert.equal((await preview("--size", "1024×1024")).request.body.size, "1024x1024");
  await assert.rejects(preview("--model", "gpt-image-2", "--size", "1K"), /--size/);
  await assert.rejects(preview("--model", "seedream-5-0-pro", "--size", "4K"), /--size/);
});

test("input files preserve multiline prompts and media order without submitting dry runs", async (t) => {
  const { dir, run } = await fixture(t, () => assert.fail("Unexpected request"));
  const input = join(dir, "prompt file.txt");
  await writeFile(input, "\uFEFFline 1\n第二行");
  const common = ["--prompt-file", input, "--dry-run", "--out", join(dir, "unwritten")];
  const text = await run("text", "generate", "--system", "brief", "--temperature", "0", "--seed", "0",
    "--stop", "one", "--stop=two", "--max-completion-tokens", "32", "--reasoning-effort", "low", ...common);
  assert.deepEqual(text.request.body, {
    model: "gpt-5.5", messages: [{ role: "system", content: "brief" }, { role: "user", content: "line 1\n第二行" }],
    temperature: 0, seed: 0, stop: ["one", "two"], max_completion_tokens: 32, reasoning_effort: "low",
  });
  const image = await run("image", "generate", "--model", "gemini-nano-banana-3", "--ratio", "16:9",
    "--size", "1K", "--file", "a.jpg", "--image-url", "https://cdn.test/b.jpg", "--output-format", "webp", ...common);
  assert.equal(image.outputFormat, "webp");
  assert.deepEqual(image.request.body.generationConfig.imageConfig, { aspectRatio: "16:9", imageSize: "1K" });
  const parts = image.request.body.contents[0].parts;
  assert.equal(parts[0].text, "line 1\n第二行");
  assert.deepEqual(parts.slice(1).map(p => p.fileData.fileUri), ["<upload: a.jpg>", "https://cdn.test/b.jpg"]);
  const clip = await run("video", "generate", "--model", "wan3.0-video", "--seed", "0", "--generate-audio", "false", ...common);
  assert.equal(clip.request.body.prompt, parts[0].text);
  assert.equal(clip.request.body.seed, 0);
  assert.equal(clip.request.body.generate_audio, false);
  assert.deepEqual(await readdir(dir), ["prompt file.txt"]);
});

test("invalid paths, output formats and waiting options fail before any paid request", async (t) => {
  let calls = 0;
  const { dir, run } = await fixture(t, () => { ++calls; throw new Error("Unexpected request"); });
  const file = join(dir, "empty.txt");
  await writeFile(file, "  ");
  for (const args of [
    ["text", "generate", "--prompt", "x", "--prompt-file", file],
    ["text", "generate", "--prompt-file", file],
    ["text", "generate", "--prompt", "x", "--output-format", "md", "-o", "a.json"],
    ["text", "generate", "--prompt", "x", "--out", file],
    ["image", "generate", "--prompt", "x", "-o", dir],
    ["image", "generate", "--prompt", "x", "-o", "a.png", "--output-format", "jpg"],
    ["image", "generate", "--prompt", "x", "-o", "a.gif", "--model", "gpt-image-2"],
    ["image", "generate", "--prompt", "x", "-o", "x.png", "--output", "y.png"],
    ["video", "generate", "--prompt", "x", "--out"],
    ["video", "generate", "--prompt", "x", "--out", dir, "-o", "result.mp4"],
    ["video", "generate", "--prompt", "x", "--wait-timeout", "0"],
    ["video", "generate", "--prompt", "x", "--poll-interval", "1", "--no-wait"],
    ["video", "status", "task", "-o", "unused.mp4"],
    ["video", "download", "task", "--last-frame", "-o", "unused.gif"],
    ["audio", "video-to-music", "--wait-timeout", "999999999"],
    ["audio", "video-to-music", "--poll-interval", "2.5"],
  ]) await assert.rejects(async () => run(...args), /prompt|output|--out|directory|GIF|--poll|--wait|--no-wait|write files/i, args.join(" "));
  assert.equal(calls, 0);
});

test("image output reports encoded dimensions and a mismatch without cropping the original", async (t) => {
  const { dir, run } = await fixture(t, () => Response.json({ data: [{ b64_json: png }] }));
  const result = await run("image", "generate", "--model", "gpt-image-2", "--prompt", "test", "--size", "1024x1024", "--out", dir);
  assert.deepEqual(result.artifacts, [{ path: join(dir, "image-01.png"), width: 16, height: 16 }]);
  assert.match(result.warnings[0], /1024x1024.*16x16/);
  assert.deepEqual(await readFile(result.output), Buffer.from(png, "base64"));
});

test("an unavailable image converter retains the original without replacing the named target", async (t) => {
  const { dir, run, deps } = await fixture(t, () => Response.json({ data: [{ b64_json: png }] }));
  deps.ffmpegPath = "flatkey-unavailable-ffmpeg";
  const name = join(dir, "result.jpg");
  await writeFile(name, "old");
  await assert.rejects(run("image", "generate", "--model", "gemini-3-pro-image", "--prompt", "x", "-o", name), (e) => {
    assert.equal(e.code, "image_conversion_unavailable");
    assert.equal(e.originalPath, join(dir, "image-01.png"));
    return true;
  });
  assert.equal(await readFile(name, "utf8"), "old");
  assert.deepEqual(await readFile(join(dir, "image-01.png")), Buffer.from(png, "base64"));
});

test("video and soundtrack waits use the selected polling interval and never send it upstream", async (t) => {
  for (const group of ["video", "audio"]) {
    const delays = [];
    let polls = 0;
    const { dir, run, deps } = await fixture(t, async (url, init) => {
      if (init.method === "POST") {
        const body = init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(init.body);
        assert.equal(body.wait_timeout, undefined);
        assert.equal(body.poll_interval, undefined);
        return Response.json({ id: "test", status: "queued" });
      }
      if (url.includes("/content")) return new Response(group === "video" ? VIDEO_MP4 : "audio");
      if (++polls === 1) return Response.json({ id: "test", status: "processing" });
      return Response.json({ id: "test", status: "completed", audio: [{}], artifacts: [{ path: "server-only.mp4" }] });
    });
    deps.sleep = async ms => { delays.push(ms); };
    const args = group === "video" ? ["generate", "--model", "wan3.0-video", "--prompt", "test"]
      : ["video-to-music", "--video-url", "https://cdn.test/one.mp4", "--duration", "10"];
    const result = await run(group, ...args, "--wait-timeout", "60", "--poll-interval", "3", "--out", dir);
    assert.deepEqual(delays, [3000]);
    assert.equal(result.state, "completed");
    assert.equal(result.taskId, "test");
    assert.equal(result.output, result.artifacts[0].path);
    assert.equal(result.outputFormat, group === "video" ? "mp4" : "mp3");
  }
});

test("video and frame exports infer formats from the name or accept an explicit image format", async (t) => {
  const { run } = await fixture(t, () => assert.fail("Unexpected request"));
  for (const args of [["generate", "--model", "happywan", "--prompt", "x"], ["download", "job"]]) {
    assert.equal((await run("video", ...args, "-o", "clip.mov", "--dry-run")).outputFormat, "mov");
  }
  const frame = await run("video", "download", "job", "--last-frame", "--output-format", "png", "--dry-run");
  assert.equal(frame.outputFormat, "png");
  assert.match(frame.request.url, /\/last-frame$/);
});

test("failed task states stop immediately and a frame conversion error keeps its original path", async (t) => {
  for (const status of ["expired", "rejected", "error"]) {
    const { run } = await fixture(t, () => Response.json({ id: "job", status }));
    assert.equal((await run("video", "status", "job")).state, "failed");
    assert.equal((await run("audio", "status", "job")).state, "failed");
    await assert.rejects(run("video", "download", "job"), { code: "video_task_failed", taskStatus: status });
    await assert.rejects(run("video", "generate", "--model", "happywan", "--prompt", "x", "--no-wait"),
      { code: "video_task_failed", taskStatus: status });
  }
  const { dir, run, deps } = await fixture(t, url => url.endsWith("/last-frame")
    ? new Response(Buffer.from(png, "base64"))
    : Response.json({ id: "job", status: "completed" }));
  deps.ffmpegPath = "flatkey-missing-ffmpeg";
  await assert.rejects(run("video", "download", "job", "--last-frame", "-o", join(dir, "frame.jpg")), {
    code: "image_conversion_unavailable", taskId: "job", originalPath: join(dir, "image-01.png"),
  });
});

test("human text remains pipeable and JSON output consists of one document", async (t) => {
  const { deps } = await fixture(t, async url => url.includes("npmjs.org")
    ? Response.json({ version: "0.0.0" })
    : Response.json({ choices: [{ message: { content: "A\nB" } }] }));
  const execute = async (...args) => {
    let output = "";
    await main(["text", "generate", "--prompt", "one", ...args], {
      ...deps, stdout: { write: value => { output += value; } }, stderr: { write() {} },
    });
    return output;
  };
  assert.equal(await execute(), "A\nB\n");
  const json = await execute("--json");
  assert.equal(json.trimEnd().split("\n").length, 1);
  assert.equal(JSON.parse(json).text, "A\nB");
});

test("unavailable ElevenLabs voices retain the router error and explain the required model", async (t) => {
  const { run } = await fixture(t, () => Response.json({ error: { message: "No channel", code: "model_not_found" } }, { status: 404 }));
  await assert.rejects(run("audio", "voices"), { code: "model_not_found", status: 404, message: /eleven_multilingual_v2/ });
});

test("models can describe controls for every group or filter by type", async (t) => {
  const data = [["gpt-5.5", "text"], ["typesafe/jev-1.13", "text"], ["glm-5.4", "text"],
    ["gemini-nano-banana-3", "image"], ["gpt-image-2.6-flare", "image"], ["wan3.0-video", "video"],
    ["sonilo-video-to-music", "audio"]].map(([id, type]) => ({ id, type }));
  const { run } = await fixture(t, () => Response.json({ data }));
  const { models } = await run("models", "--capabilities");
  assert.equal(models.length, data.length);
  const features = id => models.find(m => m.id === id).capabilities;
  for (const { id } of models) {
    assert.ok(features(id).command);
    assert.ok(features(id).outputFormats.length);
    assert.ok(features(id).options.includes("--out"));
  }
  assert.ok(features("gpt-5.5").options.includes("--reasoning-effort"));
  assert.ok(!features("glm-5.4").options.includes("--seed"));
  assert.ok(!features("typesafe/jev-1.13").options.includes("--temperature"));
  assert.ok(features("gemini-nano-banana-3").options.includes("--ratio"));
  assert.ok(features("gpt-image-2.6-flare").outputFormats.includes("gif"));
  assert.equal((await run("models", "--type", "image", "--capabilities")).models.length, 2);
});
