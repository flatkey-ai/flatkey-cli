import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { persistArtifacts } from "../src/artifacts.js";
import { parseArgv, runCommand } from "../src/cli.js";
import { VIDEO_MODELS } from "../src/video/catalog.js";
import { VIDEO_MP4, VIDEO_MOV } from "./fixtures/media.js";

const offline = { configDir: "test/no-user-config", env: {}, fetch: () => assert.fail("unexpected network activity") };
const clip = "https://media.example.test/shot";
const canConvert = ["ffmpeg", "ffprobe"].every((name) =>
  spawnSync(name, ["-version"], { windowsHide: true, stdio: "ignore" }).status === 0);
const conversion = { skip: canConvert ? false : "Requires FFmpeg and ffprobe" };
const toolsMissing = { ffmpegPath: "flatkey-missing-ffmpeg", ffprobePath: "flatkey-missing-ffprobe" };

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), "flatkey output-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function save(outDir, bytes, extra = {}) {
  return persistArtifacts({
    kind: "video", outDir, downloadRemote: true, response: { url: clip },
    fetch: async () => new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }),
    ...extra,
  });
}

function streams(path) {
  const result = JSON.parse(execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "format_tags=major_brand:stream=codec_name,codec_type", "-of", "json", path,
  ], { windowsHide: true }));
  return {
    container: result.format.tags.major_brand.trim() === "qt" ? "mov" : "mp4",
    codecs: result.streams.map(({ codec_name }) => codec_name),
  };
}

function packetHash(path, stream) {
  return execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", path, "-map", "0:" + stream,
    "-c", "copy", "-f", "hash", "-hash", "sha256", "-"], { encoding: "utf8", windowsHide: true }).trim();
}

test("all video models use MP4 by default, with file choices kept out of unsupported upstream APIs", async () => {
  for (const model of VIDEO_MODELS) {
    for (const format of [undefined, "original", "mp4", "mov"]) {
      const args = ["video", "generate", "--prompt", "clip", "--model", model, "--dry-run"];
      if (format) args.push("--output-format", format);
      const result = await runCommand(parseArgv(args), offline);
      assert.equal(result.outputFormat, format ?? "mp4");
      if (!model.startsWith("seedance-2.5") || format === "original") {
        assert.equal(result.request.body.output_format, undefined, model);
      }
    }
  }
  for (const args of [["copy", "--source", "clip.mp4"], ["download", "task_42"]]) {
    const preview = await runCommand(parseArgv(["video", ...args, "--dry-run"]), offline);
    assert.equal(preview.outputFormat, "mp4");
  }
});

test("a filename conflict is rejected before uploads, source processing or generation", async () => {
  for (const args of [
    ["generate", "--prompt", "clip", "--file", "photo.png", "--output-format", "mp4", "-o", "clip.mov"],
    ["generate", "--prompt", "clip", "--output-format", "mov", "-o", "clip.mp4"],
    ["copy", "--source", "clip.mp4", "-o", "clip.avi"],
    ["download", "job", "--output-format", "mp4", "-o", "clip.mov"],
    ["download", "job", "--last-frame", "--output-format", "mov"],
    ["download", "job", "--output-format", "zip"],
  ]) {
    await assert.rejects(async () => runCommand(parseArgv(["video", ...args, "--api-key", "test-key"]), offline),
      /output.format|extension/i);
  }
});

test("compatible videos preserve every byte without external tools for HTTP, base64 and data URLs", async (t) => {
  const outDir = await directory(t);
  const encoded = VIDEO_MP4.toString("base64");
  for (const response of [{ url: clip }, { data: [{ b64_json: encoded }] },
    { data: [{ url: "data:video/quicktime;base64," + encoded }] }]) {
    const [saved] = await save(outDir, VIDEO_MP4, {
      response, videoTools: toolsMissing,
      fetch: async () => new Response(VIDEO_MP4, { headers: { "Content-Type": "video/quicktime" } }),
    });
    assert.match(saved.path, /\.mp4$/);
    assert.deepEqual(await readFile(saved.path), VIDEO_MP4);
  }
  const [mov] = await save(outDir, VIDEO_MOV, { format: "original", videoTools: toolsMissing });
  assert.match(mov.path, /\.mov$/);
  assert.deepEqual(await readFile(mov.path), VIDEO_MOV);
  await assert.rejects(save(outDir, VIDEO_MOV, { format: "original", output: join(outDir, "wrong.mp4") }), /extension|does not match/i);
});

test("a failed conversion preserves the destination and the task ID for a fresh download", async (t) => {
  const outDir = await directory(t);
  const output = join(outDir, "existing.mp4");
  await writeFile(output, "keep me");
  const calls = [];
  const deps = {
    ...offline, ...toolsMissing, fetch: async (url, init) => {
      calls.push(init.method);
      if (init.method === "POST") return Response.json({ status: "completed", id: "task_42" });
      if (url.endsWith("/task_42")) return Response.json({ status: "completed", id: "task_42" });
      return new Response(VIDEO_MOV, { headers: { "Content-Type": "video/mp4" } });
    },
  };
  let retry;
  for (const args of [["generate", "--model", "kling-4.0", "--prompt", "clip"], ["download", "task_42"]]) {
    const result = runCommand(parseArgv(["video", ...args, "-o", output, "--api-key", "fixture"]), deps);
    await assert.rejects(result, (error) => {
      assert.equal(error.taskId, "task_42");
      assert.equal(error.code, "video_conversion_unavailable");
      assert.equal(error.taskStatus, "completed");
      assert.doesNotMatch(error.message, /fixture|existing\.mp4/);
      retry = /\x60flatkey ([^\x60]+)\x60/.exec(error.message)?.[1]?.split(" ");
      assert.deepEqual(retry, ["video", "download", "--task-id", "task_42", "--output-format", "original"]);
      return true;
    });
  }
  assert.deepEqual(calls, ["POST", "GET", "GET", "GET"]);
  await assert.rejects(save(outDir, Buffer.from("<html>bad response</html>"), { output }), /video|container/i);
  assert.equal(await readFile(output, "utf8"), "keep me");
  assert.deepEqual(await readdir(outDir), ["existing.mp4"]);
  const recovered = await runCommand(parseArgv([...retry, "--out", outDir, "--api-key", "fixture"]), deps);
  assert.match(recovered.artifacts[0].path, /\.mov$/);
  assert.deepEqual(await readFile(recovered.artifacts[0].path), VIDEO_MOV);
  assert.deepEqual(calls.slice(4), ["GET", "GET"]);
  await assert.rejects(runCommand(parseArgv([...retry, "-o", output, "--api-key", "fixture"]), deps), (error) => {
    assert.equal(error.code, "video_output_extension_mismatch");
    assert.match(error.message, /flatkey video download --task-id task_42 --output-format original\x60/);
    assert.doesNotMatch(error.message, /existing\.mp4/);
    return true;
  });
  assert.equal(await readFile(output, "utf8"), "keep me");
});

test("asynchronous download commands preserve the selected video format but frame downloads stay images", async () => {
  for (const format of ["mov", "original"]) {
    const receipt = await runCommand(parseArgv(["video", "generate", "--model", "happywan", "--prompt", "clip",
      "--no-wait", "--return-last-frame", "--output-format", format, "--api-key", "fixture"]), {
      ...offline, fetch: async () => Response.json({ status: "queued", id: "job" }),
    });
    assert.equal(parseArgv(receipt.downloadArgs).options.output_format, format);
    assert.equal(parseArgv(receipt.lastFrameArgs).options.output_format, undefined);
    assert.equal(parseArgv(receipt.lastFrameArgs).options.last_frame, true);
  }
  const draft = await runCommand(parseArgv(["video", "generate", "--model", "seedance-2.5", "--prompt", "clip",
    "--draft", "--no-wait", "--output-format", "mov", "--api-key", "fixture"]), {
    ...offline, fetch: async () => Response.json({ id: "draft", status: "queued" }),
  });
  const render = await runCommand(parseArgv([...draft.renderArgs, "--dry-run"]), offline);
  assert.equal(render.outputFormat, "mov");
  assert.equal(render.request.body.output_format, undefined);
});

test("default download and inline generation trust the actual container and prevent accidental format mixing", async (t) => {
  const outDir = await directory(t);
  for (const args of [["download", "job"], ["generate", "--model", "wan3.0-video", "--prompt", "clip"]]) {
    const result = await runCommand(parseArgv(["video", ...args, "--out", outDir, "--api-key", "fixture"]), {
      ...offline, ...toolsMissing, fetch: async (url, init) => {
        if (init.method === "POST") return Response.json({ data: [{ b64_json: VIDEO_MP4.toString("base64") }] });
        if (url.endsWith("/content")) return new Response(VIDEO_MP4, { headers: { "Content-Type": "video/quicktime" } });
        return Response.json({ id: "job", status: "completed" });
      },
    });
    assert.match(result.artifacts[0].path, /\.mp4$/);
    assert.deepEqual(await readFile(result.artifacts[0].path), VIDEO_MP4);
  }
});

test("QuickTime becomes MP4 with no re-encoding, even with a misleading MIME type or explicit path", conversion, async (t) => {
  const outDir = await directory(t);
  const source = join(outDir, "original.mov");
  await writeFile(source, VIDEO_MOV);
  const [result] = await save(outDir, VIDEO_MOV, { output: join(outDir, "requested.mp4"),
    fetch: async () => new Response(VIDEO_MOV, { headers: { "Content-Type": "video/mp4" } }) });
  assert.deepEqual(streams(result.path), { container: "mp4", codecs: ["h264", "aac"] });
  for (const track of ["v", "a"]) assert.equal(packetHash(result.path, track), packetHash(source, track));
  const [mov] = await save(outDir, VIDEO_MP4, { format: "mov" });
  assert.deepEqual(streams(mov.path), { container: "mov", codecs: ["h264", "aac"] });
});

test("transcode only the incompatible streams and never add a soundtrack to silent clips", conversion, async (t) => {
  const outDir = await directory(t);
  const silent = await readFile(new URL("./fixtures/video-mpeg4.mp4", import.meta.url));
  const [result] = await save(outDir, silent);
  assert.deepEqual(streams(result.path), { container: "mp4", codecs: ["h264"] });
  const source = join(outDir, "original.mp4");
  await writeFile(source, VIDEO_MP4);
  for (const [video, audio, unchanged] of [["copy", "pcm_s16le", "v"], ["mpeg4", "copy", "a"]]) {
    const path = join(outDir, unchanged + "-source.mov");
    execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", source, "-c:v", video, "-c:a", audio, path], { windowsHide: true });
    const [saved] = await save(outDir, await readFile(path));
    assert.deepEqual(streams(saved.path), { container: "mp4", codecs: ["h264", "aac"] });
    assert.equal(packetHash(saved.path, unchanged), packetHash(source, unchanged));
  }
});
