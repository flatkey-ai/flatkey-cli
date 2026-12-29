import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { persistArtifacts } from "../src/artifacts.js";
import { parseArgv, runCommand } from "../src/cli.js";
import { distinctVideo, VIDEO_MP4 } from "./fixtures/media.js";

test("saves OpenAI base64 image artifacts", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));

  const artifacts = await persistArtifacts({
    kind: "image",
    response: { data: [{ b64_json: Buffer.from("png-bytes").toString("base64") }] },
    outDir,
  });

  assert.equal(artifacts.length, 1);
  assert.match(artifacts[0].path, /image-01\.png$/);
  assert.equal(await readFile(artifacts[0].path, "utf8"), "png-bytes");
});

test("names base64 image artifacts with the requested output format", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));
  await writeFile(join(outDir, "image-01.gif"), "existing-gif");

  const artifacts = await persistArtifacts({
    kind: "image",
    response: { data: [{ b64_json: Buffer.from("gif-bytes").toString("base64") }] },
    outDir,
    format: "gif",
  });

  assert.match(artifacts[0].path, /image-02\.gif$/);
  assert.equal(await readFile(artifacts[0].path, "utf8"), "gif-bytes");
});

test("downloads remote gif artifact to explicit output path", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));
  const output = join(outDir, "loop.gif");

  const artifacts = await persistArtifacts({
    kind: "image",
    response: { data: [{ url: "https://cdn.test/loop.gif" }] },
    output,
    format: "gif",
    fetch: async () => ({
      ok: true,
      status: 200,
      async arrayBuffer() {
        return Buffer.from("gif-bytes");
      },
    }),
  });

  assert.deepEqual(artifacts, [{ path: output }]);
  assert.equal(await readFile(output, "utf8"), "gif-bytes");
});

test("a failed signed artifact download exposes HTTP details without printing the signed URL", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifact-expired-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  await assert.rejects(persistArtifacts({
    kind: "image",
    response: { data: [{ url: "https://cdn.test/result.png?signature=private-test-value" }] },
    output: join(outDir, "result.png"),
    fetch: async () => new Response(null, { status: 403, headers: { "x-request-id": "cdn-request" } }),
  }), (error) => {
    assert.equal(error.status, 403);
    assert.equal(error.code, "artifact_download_failed");
    assert.equal(error.requestId, "cdn-request");
    assert.doesNotMatch(error.message, /private-test-value/);
    return true;
  });
});

test("a successful HTTP error page or empty image never replaces an existing file", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-invalid-image-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  const output = join(outDir, "cover.png");
  await writeFile(output, "previous image");
  const fileUri = "https://cdn.test/cover?signature=private-test-value";
  const response = { candidates: [{ content: { parts: [{ fileData: { fileUri, mimeType: "image/png" } }] } }] };
  for (const [mime, body] of [
    ["image/png", null],
    ["text/html; charset=utf-8", "Access denied"],
    ["application/problem+json", "null"],
    ["image/png", "\uFEFF  <!doctype html><html>private error</html>"],
    ["application/octet-stream", '  {"error":"private error"}'],
  ]) {
    await assert.rejects(persistArtifacts({
      kind: "image", response, output,
      fetch: async () => new Response(body, { headers: { "content-type": mime, "x-request-id": "cdn-request" } }),
    }), (error) => {
      assert.equal(error.code, "artifact_download_failed");
      assert.equal(error.requestId, "cdn-request");
      assert.doesNotMatch(error.message, /private/);
      return true;
    });
    assert.equal(await readFile(output, "utf8"), "previous image");
  }
});

test("failed last-frame downloads keep the task ID and leave automatic numbering intact", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-last-frame-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  const args = ["video", "download", "task_frame", "--last-frame", "--out", outDir, "--api-key", "fixture"];
  const download = (body) => runCommand(parseArgv(args), {
    env: {}, configDir: outDir, fetch: async (url) => url.endsWith("/last-frame")
      ? new Response(body, { headers: { "content-type": "image/jpeg" } })
      : Response.json({ id: "task_frame", status: "completed" }),
  });
  for (const body of [null, "<html>Expired</html>", '{"error":"expired"}']) {
    await assert.rejects(download(body), { code: "artifact_download_failed", taskId: "task_frame", taskStatus: "completed" });
  }
  const result = await download("jpeg-bytes");
  assert.deepEqual(result.artifacts, [{ path: join(outDir, "image-01.jpg") }]);
  assert.equal(await readFile(result.artifacts[0].path, "utf8"), "jpeg-bytes");
});

test("empty video result arrays fall back to the next populated group or metadata URL", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-video-metadata-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  const url = "https://cdn.test/clip.mp4";
  const empty = { data: [], artifacts: [], content: [], candidates: [{ content: { parts: [] } }] };
  for (const response of [
    { ...empty, metadata: { url } },
    { ...empty, artifacts: [{ url }], metadata: { url: "https://cdn.test/other.mp4" } },
  ]) {
    const [artifact] = await persistArtifacts({
      kind: "video", outDir, response, downloadRemote: true,
      fetch: async (requested) => {
        assert.equal(requested, url);
        return new Response(VIDEO_MP4);
      },
    });
    assert.deepEqual(await readFile(artifact.path), VIDEO_MP4);
  }
});

test("a download that never connects says that the file was generated", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifact-offline-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  await assert.rejects(persistArtifacts({
    kind: "image",
    response: { data: [{ url: "https://cdn.test/result.png?signature=private-test-value" }] },
    output: join(outDir, "result.png"),
    fetch: async () => {
      throw Object.assign(new Error("fetch failed"), { code: "network_error" });
    },
  }), (error) => {
    assert.equal(error.code, "artifact_download_failed");
    assert.match(error.message, /was generated/);
    assert.doesNotMatch(error.message, /private-test-value/);
    return true;
  });
});

test("saves data url gif artifacts with mime extension", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));

  const artifacts = await persistArtifacts({
    kind: "image",
    response: {
      data: [{ url: `data:image/gif;base64,${Buffer.from("gif-bytes").toString("base64")}` }],
    },
    outDir,
  });

  assert.match(artifacts[0].path, /image-01\.gif$/);
  assert.equal(await readFile(artifacts[0].path, "utf8"), "gif-bytes");
});

test("saves data url video artifacts with mime extension", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));

  const artifacts = await persistArtifacts({
    kind: "video",
    response: {
      data: [{ url: `data:video/mp4;base64,${VIDEO_MP4.toString("base64")}` }],
    },
    outDir,
  });

  assert.match(artifacts[0].path, /video-01\.mp4$/);
  assert.deepEqual(await readFile(artifacts[0].path), VIDEO_MP4);
});

test("continues default video numbering when files already exist", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));
  await writeFile(join(outDir, "video-01.mp4"), "existing-1");
  await writeFile(join(outDir, "video-02.mp4"), "existing-2");

  const artifacts = await persistArtifacts({
    kind: "video",
    response: {
      data: [{ url: `data:video/mp4;base64,${VIDEO_MP4.toString("base64")}` }],
    },
    outDir,
  });

  assert.match(artifacts[0].path, /video-03\.mp4$/);
  assert.deepEqual(await readFile(artifacts[0].path), VIDEO_MP4);
});

test("preserves remote url artifacts without downloading", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));

  const artifacts = await persistArtifacts({
    kind: "audio",
    response: { data: [{ url: "https://cdn.test/audio.mp3" }] },
    outDir,
  });

  assert.deepEqual(artifacts, [{ url: "https://cdn.test/audio.mp3" }]);
});

test("concurrent auto-named downloads keep both artifacts and download each URL once", async (t) => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifact-download-"));
  t.after(() => rm(outDir, { recursive: true, force: true }));
  const calls = [];
  const urls = ["https://cdn.test/first.mp4", "https://cdn.test/second.mp4"];
  const expected = new Map(urls.map((url) => [url, distinctVideo(url)]));
  const results = await Promise.all(urls.map((url) => persistArtifacts({
    kind: "video", outDir, response: { url }, downloadRemote: true,
    fetch: async (requested) => {
      calls.push(requested);
      return new Response(expected.get(requested), { headers: { "content-type": "video/mp4" } });
    },
  })));
  const paths = results.map(([item]) => item.path);
  assert.deepEqual([...paths].sort(), [join(outDir, "video-01.mp4"), join(outDir, "video-02.mp4")]);
  assert.deepEqual(await Promise.all(paths.map((path) => readFile(path))), urls.map((url) => expected.get(url)));
  assert.deepEqual(calls.sort(), urls);
});

test("preserves temp_url artifacts without downloading", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));

  const artifacts = await persistArtifacts({
    kind: "audio",
    response: { data: [{ temp_url: "https://cdn.test/audio-temp.mp3" }] },
    outDir,
  });

  assert.deepEqual(artifacts, [{ url: "https://cdn.test/audio-temp.mp3" }]);
});

test("saves first artifact to explicit output path", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));
  const output = join(outDir, "custom.png");

  const artifacts = await persistArtifacts({
    kind: "image",
    response: { data: [{ b64_json: Buffer.from("custom-bytes").toString("base64") }] },
    output,
  });

  assert.deepEqual(artifacts, [{ path: output }]);
  assert.equal(await readFile(output, "utf8"), "custom-bytes");
});

test("expands tilde in explicit output path", async (t) => {
  const output = `~/flatkey-artifact-${Date.now()}.png`;
  const expected = join(homedir(), output.slice(2));
  t.after(() => rm(expected, { force: true }));

  const artifacts = await persistArtifacts({
    kind: "image",
    response: { data: [{ b64_json: Buffer.from("home-bytes").toString("base64") }] },
    output,
  });

  assert.deepEqual(artifacts, [{ path: expected }]);
  assert.equal(await readFile(expected, "utf8"), "home-bytes");
});

test("adds numeric suffix for multiple artifacts with explicit output path", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));
  const output = join(outDir, "custom.png");

  const artifacts = await persistArtifacts({
    kind: "image",
    response: {
      data: [
        { b64_json: Buffer.from("one").toString("base64") },
        { b64_json: Buffer.from("two").toString("base64") },
      ],
    },
    output,
  });

  assert.match(artifacts[0].path, /custom\.png$/);
  assert.match(artifacts[1].path, /custom-02\.png$/);
  assert.equal(await readFile(artifacts[1].path, "utf8"), "two");
});

test("downloads remote url artifact when explicit output path is set", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));
  const output = join(outDir, "clip.mp4");
  const calls = [];

  const artifacts = await persistArtifacts({
    kind: "video",
    response: { data: [{ url: "https://cdn.test/clip.mp4" }] },
    output,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "video/mp4" }),
        async arrayBuffer() {
          return VIDEO_MP4;
        },
      };
    },
  });

  assert.equal(calls[0].url, "https://cdn.test/clip.mp4");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.deepEqual(artifacts, [{ path: output }]);
  assert.deepEqual(await readFile(output), VIDEO_MP4);
});

test("downloads temp_url artifact when explicit output path is set", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));
  const output = join(outDir, "clip.mp4");
  const calls = [];

  const artifacts = await persistArtifacts({
    kind: "video",
    response: { data: [{ temp_url: "https://cdn.test/temp-clip.mp4" }] },
    output,
    fetch: async (url) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "video/mp4" }),
        async arrayBuffer() {
          return VIDEO_MP4;
        },
      };
    },
  });

  assert.deepEqual(calls, ["https://cdn.test/temp-clip.mp4"]);
  assert.deepEqual(artifacts, [{ path: output }]);
  assert.deepEqual(await readFile(output), VIDEO_MP4);
});

test("extracts OpenAI video content url artifact", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));

  const artifacts = await persistArtifacts({
    kind: "video",
    outDir,
    response: {
      id: "task_123",
      status: "completed",
      content: [{ type: "video_url", video_url: { url: "https://cdn.test/video.mp4" } }],
    },
  });

  assert.deepEqual(artifacts, [{ url: "https://cdn.test/video.mp4" }]);
});

test("extracts Grok video url artifact", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "flatkey-artifacts-"));

  const artifacts = await persistArtifacts({
    kind: "video",
    outDir,
    response: {
      id: "task_grok",
      status: "completed",
      video: { url: "https://cdn.test/grok-video.mp4" },
    },
  });

  assert.deepEqual(artifacts, [{ url: "https://cdn.test/grok-video.mp4" }]);
});
