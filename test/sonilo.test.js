import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  normalizeTask,
  planSoniloContent,
  planSoniloStatus,
  planSoniloSubmit,
  runSonilo,
  SONILO_MODEL,
} from "../src/sonilo.js";

const baseUrl = "https://router.test";
const taskId = "task_public";

function options(extra = {}) {
  return { apiKey: "fixture-key", baseUrl, video_url: "https://storage.test/input.mp4", duration: 10, ...extra };
}

test("plans the documented multipart request and a safe dry-run preview", async () => {
  const planned = await planSoniloSubmit(options({
    prompt: "gentle score",
    duration: "0.5",
    output_format: "m4a",
    variants: "2",
    preserve_speech: "false",
    ducking: true,
    segments: [{ start: 0, end: 5, prompt: "calm" }],
  }));
  assert.equal(planned.request.url, `${baseUrl}/v1/video-to-music`);
  assert.equal(planned.request.method, "POST");
  assert.equal(planned.request.headers.Authorization, "Bearer fixture-key");
  assert.equal(planned.request.headers["x-flatkey-client"], "cli");
  assert.equal(planned.request.headers["content-type"], undefined);
  assert.equal(planned.request.body.get("model"), SONILO_MODEL);
  assert.equal(planned.request.body.get("video_url"), "https://storage.test/input.mp4");
  assert.equal(planned.request.body.get("duration_seconds"), "0.5");
  assert.equal(planned.request.body.get("output_format"), "m4a");
  assert.equal(planned.request.body.get("variants_num"), "2");
  assert.equal(planned.request.body.get("mode"), "async");
  assert.equal(planned.request.body.get("preserve_speech"), "false");
  assert.equal(planned.request.body.get("ducking"), "true");
  assert.deepEqual(JSON.parse(planned.request.body.get("segments")), [{ start: 0, end: 5, prompt: "calm" }]);

  const dry = await runSonilo("video-to-music", options({ dry_run: true }));
  assert.equal(dry.request.headers.Authorization, "Bearer <redacted>");
  assert.equal(dry.request.body.video_url, "https://storage.test/input.mp4");
  assert.equal(JSON.stringify(dry).includes("fixture-key"), false);
});

test("local dry-run does not read the file and real upload includes its bytes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-sonilo-file-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "source.mov");
  const dry = await runSonilo("video-to-music", options({ video_url: undefined, file, dry_run: true }));
  assert.equal(dry.request.body.video, `<upload: ${file}>`);
  await writeFile(file, "movie-bytes");
  const planned = await planSoniloSubmit(options({ video_url: undefined, file }));
  const video = planned.request.body.get("video");
  assert.equal(video.name, "source.mov");
  assert.equal(video.type, "video/quicktime");
  assert.equal(await video.text(), "movie-bytes");
});

test("rejects invalid sources and options before making a request", async () => {
  const invalid = [
    [{ video_url: undefined }, "invalid_video_source"],
    [{ file: "input.mp4" }, "invalid_video_source"],
    [{ duration: 0 }, "invalid_duration"],
    [{ duration: 3601 }, "invalid_duration"],
    [{ output_format: "aac" }, "invalid_output_format"],
    [{ variants: 11 }, "invalid_variants"],
    [{ preserve_speech: "sometimes" }, "invalid_preserve_speech"],
    [{ segments: "[" }, "invalid_segments"],
    [{ model: "sonilo-other" }, "unsupported_model"],
    [{ duration: undefined }, "missing_duration"],
    [{ video_url: "file:///input.mp4" }, "invalid_video_url"],
    [{ video_url: undefined, file: "input.avi" }, "invalid_video_file"],
  ];
  for (const [extra, code] of invalid) {
    await assert.rejects(() => planSoniloSubmit(options(extra)), (error) => error.code === code);
  }
  await assert.rejects(() => runSonilo("video-to-music", options({ variant: 0 })),
    (error) => error.code === "invalid_variant_option");
  await assert.rejects(() => runSonilo("status", options({ task_id: taskId, variant: 0 })),
    (error) => error.code === "invalid_variant_option");
});

test("derives the submitted format from the filename and rejects incompatible options offline", async () => {
  const planned = await planSoniloSubmit(options({ output: "score.WAV" }));
  assert.equal(planned.request.body.get("output_format"), "wav");
  for (const extra of [{ output: "score.wav", output_format: "mp3" }, { output_format: "ogg" }]) {
    await assert.rejects(() => runSonilo("download", options({ task_id: taskId, dry_run: true, ...extra })),
      { code: "invalid_output_format" });
  }
  for (const id of [".", "..", "task/other"]) {
    assert.throws(() => planSoniloStatus(options(), id), { code: "invalid_task_id" });
  }
  assert.throws(() => normalizeTask({ id: "other", status: "processing" }, taskId), { code: "invalid_response" });
});

test("recovery preserves the task ID on missing variants, empty files and mislabeled audio", async () => {
  for (const [extra, response, code] of [
    [{ variant: 1 }, undefined, "invalid_variant"],
    [{}, new Response(null), "artifact_download_failed"],
    [{}, Response.json({ error: "no file" }), "artifact_download_failed"],
    [{ output_format: "mp3" }, new Response("wave", { headers: { "content-type": "audio/wav" } }), "invalid_output_format"],
  ]) {
    await assert.rejects(() => runSonilo("download", options({
      task_id: taskId, ...extra,
      fetch: async (url) => url.includes("/content") ? response
        : Response.json({ task_id: taskId, status: "succeeded", audio: [{}] }),
    })), { code, taskId, taskStatus: "succeeded" });
  }
});

test("normalizes task responses without exposing upstream audio URLs", () => {
  const result = normalizeTask({
    id: taskId,
    status: "succeeded",
    duration_seconds: 12,
    audio: [
      { url: "https://api.sonilo.com/secret.mp3", content_type: "audio/mpeg", file_size_bytes: 100 },
      { url: "https://provider.test/secret.m4a", content_type: "audio/mp4", stream_index: 1 },
    ],
  });
  assert.deepEqual(result.audio, [
    { variant: 0, contentType: "audio/mpeg", fileSizeBytes: 100 },
    { variant: 1, contentType: "audio/mp4", streamIndex: 1 },
  ]);
  assert.equal(JSON.stringify(result).includes("sonilo.com"), false);
  assert.equal(JSON.stringify(result).includes("provider.test"), false);
});

test("no-wait returns a credential-free resumable download command", async () => {
  const calls = [];
  const result = await runSonilo("video-to-music", options({
    no_wait: true,
    output: "score.mp3",
    fetch: async (url, init) => {
      calls.push({ url, init });
      return Response.json({ task_id: taskId, status: "processing", model: SONILO_MODEL });
    },
  }));
  assert.deepEqual(result.downloadArgs, [
    "audio", "download", taskId, "--base-url", baseUrl, "--output", "score.mp3",
  ]);
  assert.equal(result.downloadArgs.includes("fixture-key"), false);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].init.body instanceof FormData);
});

test("waits, downloads every variant through the Flatkey proxy, and saves audio", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-sonilo-output-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const calls = [];
  let polls = 0;
  const result = await runSonilo("video-to-music", options({
    out: dir,
    variants: 2,
    sleep: async () => {},
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (init.method === "POST") return Response.json({ task_id: taskId, status: "processing" });
      if (url === `${baseUrl}/v1/video-to-music/${taskId}`) {
        polls++;
        return Response.json(polls === 1
          ? { id: taskId, status: "processing" }
          : { id: taskId, status: "succeeded", audio: [{ content_type: "audio/mpeg" }, { content_type: "audio/mpeg" }] });
      }
      if (url.endsWith("variant=0")) return new Response("first", { headers: { "content-type": "audio/mpeg" } });
      if (url.endsWith("variant=1")) return new Response("second", { headers: { "content-type": "audio/mpeg" } });
      throw new Error(`unexpected URL ${url}`);
    },
  }));
  assert.deepEqual(result.artifacts.map(({ path }) => path), [join(dir, "audio-01.mp3"), join(dir, "audio-02.mp3")]);
  assert.equal(await readFile(result.artifacts[0].path, "utf8"), "first");
  assert.equal(await readFile(result.artifacts[1].path, "utf8"), "second");
  assert.deepEqual(calls.map(({ url }) => url), [
    `${baseUrl}/v1/video-to-music`,
    `${baseUrl}/v1/video-to-music/${taskId}`,
    `${baseUrl}/v1/video-to-music/${taskId}`,
    `${baseUrl}/v1/video-to-music/${taskId}/content?variant=0`,
    `${baseUrl}/v1/video-to-music/${taskId}/content?variant=1`,
  ]);
  assert.ok(calls.every(({ url }) => url.startsWith(baseUrl)));
  assert.ok(calls.every(({ init }) => new Headers(init.headers).get("authorization") === "Bearer fixture-key"));
});

test("status, single-variant recovery, and dry-run use public task routes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-sonilo-recovery-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.throws(() => planSoniloStatus(options(), "id/a"), (error) => error.code === "invalid_task_id");
  assert.equal(planSoniloContent(options(), taskId, 1).url,
    `${baseUrl}/v1/video-to-music/${taskId}/content?variant=1`);
  const dry = await runSonilo("download", options({ task_id: taskId, variant: 1, dry_run: true }));
  assert.equal(dry.request.url, `${baseUrl}/v1/video-to-music/${taskId}/content?variant=1`);

  const calls = [];
  const result = await runSonilo("download", options({
    task_id: taskId,
    variant: 1,
    out: dir,
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (!url.includes("/content")) {
        return Response.json({ id: taskId, status: "succeeded", audio: [{}, { content_type: "audio/wav" }] });
      }
      return new Response("wave", { headers: { "content-type": "audio/wav" } });
    },
  }));
  assert.equal(result.artifacts[0].path, join(dir, "audio-01.wav"));
  assert.equal(await readFile(result.artifacts[0].path, "utf8"), "wave");
  assert.equal(calls.length, 2);
});

test("invalid wait deadlines cannot submit a paid task and do not affect no-wait", async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(init.method);
    return Response.json({ id: taskId, status: "processing" });
  };
  for (const value of ["0", "abc", "2147483648"]) {
    await assert.rejects(() => runSonilo("video-to-music", options({
      fetch, env: { FLATKEY_AUDIO_WAIT_TIMEOUT_MS: value },
    })), { code: "invalid_audio_wait_timeout" });
    assert.deepEqual(calls, []);
  }
  const receipt = await runSonilo("video-to-music", options({
    fetch, no_wait: true, env: { FLATKEY_AUDIO_WAIT_TIMEOUT_MS: "0" },
  }));
  assert.equal(receipt.taskId, taskId);
  assert.deepEqual(calls, ["POST"]);
});

test("the deadline interrupts a pending status call without repeating the submission", async () => {
  const calls = [];
  let signal;
  await assert.rejects(() => runSonilo("video-to-music", options({
    env: { FLATKEY_AUDIO_WAIT_TIMEOUT_MS: "100" },
    fetch: async (url, init) => {
      calls.push(init.method);
      if (init.method === "POST") return Response.json({ id: taskId, status: "processing" });
      signal = init.signal;
      assert.ok(signal);
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    },
  })), { code: "video_to_music_wait_timeout", taskId, taskStatus: "processing",
    message: /flatkey audio status task_public/ });
  assert.equal(signal.aborted, true);
  assert.deepEqual(calls, ["POST", "GET"]);
});

test("cancelling during status backoff stops the retry and retains the accepted task", async () => {
  const controller = new AbortController();
  const calls = [];
  await assert.rejects(() => runSonilo("video-to-music", options({
    signal: controller.signal,
    fetch: async (url, init) => {
      calls.push(init.method);
      if (init.method === "POST") return Response.json({ id: taskId, status: "processing" });
      setImmediate(() => controller.abort());
      return new Response(null, { status: 429, headers: { "retry-after": "1" } });
    },
  })), { code: "video_to_music_wait_cancelled", taskId, taskStatus: "processing",
    message: /flatkey audio status task_public/ });
  assert.deepEqual(calls, ["POST", "GET"]);
});

test("a lost submission response never triggers another paid submission", async () => {
  const calls = [];
  await assert.rejects(() => runSonilo("video-to-music", options({
    sleep: async () => {},
    fetch: async (url, init) => {
      calls.push(init.method);
      throw new TypeError("connection lost");
    },
  })), { code: "network_error" });
  assert.deepEqual(calls, ["POST"]);
});

test("a status error keeps the HTTP context and a human-readable recovery command", async () => {
  const calls = [];
  await assert.rejects(() => runSonilo("video-to-music", options({
    fetch: async (url, init) => {
      calls.push(init.method);
      if (init.method === "POST") return Response.json({ id: taskId, status: "processing" });
      return Response.json({ error: { code: "lookup_failed", message: "Cannot retrieve task." } }, {
        status: 403, headers: { "x-request-id": "req-test" },
      });
    },
  })), { code: "lookup_failed", status: 403, requestId: "req-test", taskId, taskStatus: "processing",
    message: /flatkey audio status task_public/ });
  assert.deepEqual(calls, ["POST", "GET"]);
});

test("preserves task identity for failures, not-ready downloads, and timeouts", async () => {
  await assert.rejects(() => runSonilo("video-to-music", options({
    fetch: async () => Response.json({ id: taskId, status: "failed", error: { message: "render failed" } }),
  })), { code: "video_to_music_task_failed", taskId, taskStatus: "failed",
    message: /render failed.*flatkey audio status task_public/ });

  await assert.rejects(() => runSonilo("download", options({
    task_id: taskId,
    fetch: async () => Response.json({ id: taskId, status: "processing" }),
  })), (error) => error.code === "video_to_music_not_ready" && error.taskId === taskId);

  await assert.rejects(() => runSonilo("video-to-music", options({
    env: { FLATKEY_AUDIO_WAIT_TIMEOUT_MS: "1" },
    fetch: async (url, init) => Response.json(init.method === "POST"
      ? { id: taskId, status: "processing" }
      : { id: taskId, status: "processing" }),
  })), (error) => error.code === "video_to_music_wait_timeout" && error.taskId === taskId);

  await assert.rejects(() => runSonilo("download", options({
    task_id: taskId,
    fetch: async (url) => {
      if (!url.includes("/content")) return Response.json({ id: taskId, status: "succeeded", audio: [{}] });
      throw new TypeError("fetch failed");
    },
    sleep: async () => {},
  })), (error) => error.code === "artifact_download_failed"
    && error.taskId === taskId && error.taskStatus === "succeeded"
    && error.message.includes("flatkey audio download " + taskId));
});

test("a local save failure retains the completed task ID for recovery", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-sonilo-save-failure-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await assert.rejects(() => runSonilo("download", options({
    task_id: taskId,
    output: dir,
    fetch: async (url) => url.includes("/content")
      ? new Response("music", { headers: { "content-type": "audio/mpeg" } })
      : Response.json({ id: taskId, status: "succeeded", audio: [{ content_type: "audio/mpeg" }] }),
  })), (error) => error.taskId === taskId && error.taskStatus === "succeeded"
    && error.message.includes("flatkey audio download " + taskId));
});
