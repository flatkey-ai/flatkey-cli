import assert from "node:assert/strict";
import { test } from "node:test";

import { planVideoRequest } from "../src/api.js";
import { parseArgv, runCommand } from "../src/cli.js";
import { mediaModelCandidates, normalizeModels } from "../src/models.js";
import { VIDEO_MODELS, videoCapabilities } from "../src/video/catalog.js";
import { checkLocalClips } from "../src/video/references.js";

const offline = { configDir: "test/no-user-config", env: {}, fetch: () => assert.fail("unexpected request") };
const model = "seedance-2.5";
const prompt = "A blue sailboat turns toward shore";
const clip = "https://media.test/motion.mp4";
const image = "https://media.test/opening.jpg";
const sound = "https://media.test/theme.mp3";
const preview = (...args) => runCommand(parseArgv(["video", "generate", "--dry-run", ...args]), offline);

test("plain generation and the current account catalog prefer the same public model", async () => {
  const catalog = { data: ["MiniMax-H3", "kling-4.0", "wan3.0-video", "seedance-2.0", "happywan", "magi-2"]
    .map((id) => ({ id, object: "model" })) };
  assert.equal(normalizeModels(catalog, "video").length, 6);
  assert.equal(mediaModelCandidates(catalog, "video", {})[0], "MiniMax-H3");
  assert.equal((await preview("--prompt", prompt)).previewModel, "MiniMax-H3");
  assert.equal((await preview("--prompt", prompt, "--draft")).previewModel, model);
  assert.equal((await preview("--prompt", prompt, "--resolution", "2K")).previewModel, "MiniMax-H3");
});

test("video defaults preserve older aliases and use native edits before reference-based edits", async () => {
  const list = (...ids) => ({ data: ids.map((id) => ({ id, type: "video" })) });
  const legacy = list("seedance-2.0-pro", "seedance-2-5-pro", "seedance2");
  assert.equal(mediaModelCandidates(legacy, "video", {})[0], "seedance-2.0-pro");
  assert.equal(mediaModelCandidates(legacy, "video", { action: "edit" })[0], "seedance-2-5-pro");
  assert.equal((await preview("--action", "edit", "--file", "source.mp4", "--prompt", prompt)).previewModel, model);
  assert.equal(videoCapabilities("seedance-3.0"), null);
  assert.equal(videoCapabilities("seedance-2.0-next"), null);
  for (const id of ["google/veo-3.1", "runway-video"]) {
    assert.deepEqual(mediaModelCandidates(list(id), "video", {}), [id]);
    assert.ok(planVideoRequest({ model: id, prompt }).url.endsWith("/v1/video/generations"));
  }
});

test("each advertised duration and resolution agrees with the video request planner", () => {
  for (const model of VIDEO_MODELS) {
    const { durationSeconds: range, resolutions } = videoCapabilities(model);
    for (const resolution of resolutions) {
      const valid = range.byResolution?.[resolution.toLowerCase()] ?? range.values ?? [range.min, range.max];
      const invalid = range.values ? [4, 6, 16] : [range.min - 1, range.max + 1];
      for (const duration of valid) {
        const { body } = planVideoRequest({ model, prompt, duration, resolution });
        assert.equal(body.resolution.toLowerCase(), resolution.toLowerCase(), model);
        assert.equal(body.duration, duration, model);
      }
      for (const duration of invalid) {
        assert.throws(() => planVideoRequest({ model, prompt, duration, resolution }), /duration/i, model);
      }
    }
  }
  assert.equal(videoCapabilities("MiniMax-H3").options.includes("--generate-audio"), false);
  assert.equal(videoCapabilities("kling-4.0").options.includes("--ratio"), false);
  assert.equal(videoCapabilities("kling-4.5-preview").options.includes("--prompt-mode"), true);
  assert.equal(videoCapabilities("seedance-2.5").options.includes("--generate-audio"), true);
});

test("previews distinguish route-dependent controls and fixed frame rates", async () => {
  const grok = await preview("--model", "grok-imagine-video-1.5", "--prompt", prompt,
    "--first-frame", "start.png", "--last-frame-url", image);
  assert.match(grok.warnings[0], /may not support --last-frame-url in every request/);
  assert.doesNotMatch(grok.warnings[0], /upstream|route/i);
  const sample = await preview("--model", model, "--prompt", prompt, "--camera-fixed", "--return-last-frame", "--fps", "24");
  assert.match(sample.warnings[0], /--camera-fixed.*--return-last-frame/);
  assert.match(sample.warnings[1], /24 fps/);
  assert.equal((await preview("--model", model, "--prompt", prompt)).warnings, undefined);
});

test("Kling 4.5 preview exposes its dedicated text and frame request shapes", async () => {
  const text = await preview("--model", "kling-4.5-preview", "--prompt", prompt,
    "--duration", "45", "--resolution", "480p", "--prompt-mode", "director");
  assert.deepEqual(text.request.body, {
    model: "kling-4.5-preview", prompt, duration: 45, resolution: "480p",
    metadata: { settings: { prompt_mode: "director" } },
  });
  const frames = await preview("--model", "kling-4.5-preview", "--prompt", prompt,
    "--first-frame-url", image, "--last-frame", "end.png");
  assert.equal(frames.request.body.resolution, "1080p");
  assert.equal(frames.request.body.image, image);
  assert.deepEqual(frames.request.body.metadata, { image_tail: "<upload: end.png>" });
  await assert.rejects(preview("--model", "kling-4.5-preview", "--prompt", prompt,
    "--first-frame-url", image, "--prompt-mode", "precision"), /text-to-video/i);
});

test("automatic selection prefers stable options and protects live requests from ignored settings", async () => {
  const auto = await preview("--prompt", prompt, "--return-last-frame");
  assert.equal(auto.previewModel, "happywan");
  assert.equal(auto.warnings, undefined);
  const args = ["video", "generate", "--api-key", "fixture", "--no-wait", "--json"];
  const grok = "grok-imagine-video-1.5";
  for (const input of [
    ["--model", grok, "--prompt", prompt, "--first-frame", "a.png", "--last-frame-url", image],
    ["--model", grok, "--prompt", prompt, "--generate-audio", "false"],
    ["--model", grok, "--image-url", image],
    ["--model", grok, "--prompt", prompt, ...Array.from({ length: 8 }, () => ["--image-url", image]).flat()],
    ["--model", model, "--prompt", prompt, "--camera-fixed", "--image-url", image],
    ["--model", "seedance-2.0", "--prompt", prompt, "--return-last-frame"],
  ]) {
    await assert.rejects(runCommand(parseArgv([...args, ...input]), offline), {
      code: "route_dependent_video_input", message: /--allow-route-dependent/,
    });
  }
  const accepted = await runCommand(parseArgv([...args, "--model", model, "--prompt", prompt, "--camera-fixed", "--allow-route-dependent"]), {
    ...offline, fetch: async (url, init) => {
      assert.ok(url.endsWith("/v1/videos"));
      const body = JSON.parse(init.body);
      assert.equal(body.camera_fixed, true);
      assert.equal(body.allow_route_dependent, undefined);
      return Response.json({ task_id: "task_conditional" });
    },
  });
  assert.match(accepted.warnings[0], /--camera-fixed/);
  assert.equal(accepted.taskId, "task_conditional");
});

test("remote reference syntax is validated before a URL probe or local upload", async () => {
  for (const id of ["magi-2", "minimax-h3-max-uncensored", "minimax-h3-uncensored", "grok-imagine-video-1.5"]) {
    await assert.rejects(preview("--model", id, "--prompt", prompt, "--image-url", "http://example.org/frame.png"), /HTTPS/);
  }
  await assert.rejects(preview("--model", "magi-2", "--image-url", image + "#anchor"), /fragment/);
  await assert.rejects(preview("--model", model, "--image-url", "https://u:p@example.org/a.jpg"), /credentials/);
  await assert.rejects(preview("--model", "minimax-h3-gpu-uncensored", "--prompt", prompt, "--watermark"), /watermark/);
});

test("local reference limits are checked before uploads and offline previews skip the probe", async () => {
  let probes = 0;
  const deps = {
    ...offline, runProcess: async (command, args) => {
      assert.equal(command, "ffprobe");
      assert.ok(args.includes("-protocol_whitelist"));
      probes++;
      return { stdout: JSON.stringify({ format: { duration: 8 } }) };
    },
  };
  const request = ["video", "generate", "--model", "wan3.0-video", "--file", "one.mp4", "--file", "two.mov", "--prompt", prompt];
  await runCommand(parseArgv([...request, "--dry-run"]), deps);
  assert.equal(probes, 0);
  await assert.rejects(runCommand(parseArgv([...request, "--api-key", "fixture"]), deps), /15 seconds.*total/);
  assert.equal(probes, 2);
  await assert.rejects(checkLocalClips({ model: "wan3.0-video", duration: "23" }, ["one.mp4"], deps), /total 30/);
  assert.equal(await checkLocalClips({ model: "happywan", duration: "45" }, ["one.mp4"], deps), "45");
  const short = { runProcess: async () => ({ stdout: '{"format":{"duration":1.5}}' }) };
  await assert.rejects(checkLocalClips({ model: "happywan-prime" }, ["a.mp4"], short), /2 and 45/);
  await assert.rejects(checkLocalClips({ model: "seedance-2.0", action: "edit" }, ["a.mp4"], short), /2 and 15/);
});

test("Seedance 2.0 local edits follow a known source length but work without ffprobe", async () => {
  const options = { model: "seedance-2.0", action: "edit" };
  const run = (length) => ({ runProcess: async () => ({ stdout: JSON.stringify({ format: { duration: length } }) }) });
  const file = ["shot.mp4"];
  assert.equal(await checkLocalClips(options, file, run(9.7)), 10);
  assert.equal(await checkLocalClips(options, file, run(2)), 4);
  assert.equal(await checkLocalClips({ ...options, duration: 6 }, file, run(9.7)), 6);
  assert.equal(await checkLocalClips(options, file, { runProcess: async () => { throw new Error("ENOENT"); } }), undefined);
});

test("generation has a billable duration, with tiers validated per Seedance model", () => {
  for (const id of [model, "seedance-2.5-flash", "seedance-2-5-pro", "doubao-seedance-2-5-pro"]) {
    const body = planVideoRequest({ model: id, prompt, video_url: clip }).body;
    assert.equal(body.duration, 5);
    assert.equal(body.omni_reference_task_type, "auto");
  }
  for (const id of [model, "seedance-2.0"]) {
    assert.equal(planVideoRequest({ model: id, prompt, resolution: "4K" }).body.resolution, "4k");
    assert.throws(() => planVideoRequest({ model: id, prompt, duration: "-1" }), /duration/i);
  }
  for (const id of ["seedance-2.0-fast", "seedance-2.0-mini", "seedance-2.5-flash"]) {
    assert.throws(() => planVideoRequest({ model: id, prompt, resolution: "1080p" }), /resolution/i);
  }
  assert.throws(() => planVideoRequest({ model: "seedance-2.0", prompt, duration: 16 }), /duration/i);
  assert.equal(planVideoRequest({ model, prompt, duration: "30" }).body.duration, 30);
  assert.throws(() => planVideoRequest({ model, prompt, duration: "31" }), /duration/i);
});

test("Seedance last frames need a matching first frame before media upload", async () => {
  for (const id of ["seedance-2.0", "seedance-2.0-fast", "seedance-2.0-mini", model, "seedance-2.5-flash"]) {
    const args = ["--model", id, "--prompt", prompt, "--last-frame-url", image];
    await assert.rejects(preview(...args), /last frame requires a first frame/i);
    await assert.rejects(runCommand(parseArgv(["video", "generate", ...args, "--api-key", "fixture",
      "--image", "reference.png"]), offline), /last frame requires a first frame/i);
    const paired = await preview(...args, "--first-frame", "start.png");
    assert.deepEqual(paired.request.body.content.slice(1).map(({ role }) => role), ["last_frame", "first_frame"]);
  }
});

test("Seedance 2.5 accepts ten reference audio clips and rejects eleven", async () => {
  const audio = Array.from({ length: 10 }, () => ["--audio-url", sound]).flat();
  for (const id of [model, "seedance-2.5-flash", "doubao-seedance-2-5-pro"]) {
    const args = ["--model", id, "--image-url", image, ...audio];
    const { request } = await preview(...args);
    assert.equal(request.body.content.filter(({ role }) => role === "reference_audio").length, 10);
    await assert.rejects(preview(...args, "--audio-url", sound), /audio.*maximum 10/i);
  }
});

test("Seedance editing and extension are distinct from ordinary reference generation", async () => {
  const edit = (await preview("--model", model, "--action", "edit", "--file", "source.mov", "--prompt", prompt)).request.body;
  assert.equal(edit.duration, -1);
  assert.equal(edit.omni_reference_task_type, "edit");
  assert.deepEqual(edit.content[1], { type: "video_url", video_url: { url: "<upload: source.mov>" }, role: "reference_video" });
  const extend = planVideoRequest({ model, action: "extend", duration: 7, prompt, video_url: clip }).body;
  assert.equal(extend.duration, 7);
  assert.equal(extend.omni_reference_task_type, "extend");
  const v2 = planVideoRequest({ model: "seedance-2.0", action: "edit", prompt, video_url: clip, duration: 6 }).body;
  assert.equal(v2.duration, 6);
  assert.equal(v2.omni_reference_task_type, undefined);
  for (const args of [{}, { video_url: [clip, clip] }, { video_url: clip, duration: 5 }, { video_url: clip, draft: true }]) {
    assert.throws(() => planVideoRequest({ model, action: "edit", prompt, ...args }), /video|edit|duration|draft/i);
  }
});

test("draft samples and final renders never mix incompatible inputs", async () => {
  const sample = (await preview("--model", model, "--prompt", prompt, "--draft", "--seed", "0", "--generate-audio", "false")).request.body;
  assert.equal(sample.draft, true);
  assert.equal(sample.seed, 0);
  assert.equal(sample.resolution, "480p");
  assert.equal(sample.generate_audio, false);
  const final = await preview("--model", model, "--draft-task-id", "task_42");
  assert.deepEqual(final.request.body, {
    model, resolution: "1080p", content: [{ type: "draft_task", draft_task: { id: "task_42" } }],
  });
  for (const flags of [["--prompt", prompt], ["--file", "a.png"], ["--draft"], ["--duration", "5"], ["--generate-audio", "false"], ["--ratio", "9:16"]]) {
    await assert.rejects(preview("--model", model, "--draft-task-id", "task_42", ...flags), /draft/i);
  }
  await assert.rejects(preview("--model", model, "--prompt", prompt, "--draft", "--resolution", "720p"), /480p/);
  await assert.rejects(preview("--model", "seedance-2.5-flash", "--draft-task-id", "task_42"), /draft/i);
});

test("ordered local, remote and audio references are preserved and flagged before upload", async () => {
  const request = (await preview("--model", model, "--prompt", prompt, "--image-url", image,
    "--audio-url", sound, "--file", "take.mp4", "--return-last-frame", "--watermark", "false")).request;
  assert.deepEqual(request.body.content.slice(1).map((item) => item.role), ["reference_image", "reference_audio", "reference_video"]);
  assert.deepEqual(request.body.content[2].audio_url, { url: sound });
  assert.equal(request.body.return_last_frame, true);
  assert.equal(request.body.watermark, false);
  await assert.rejects(preview("--model", model, "--first-frame", "a.png", "--first-frame-url", image), /first frame/i);
  await assert.rejects(preview("--model", model, "--audio-url", sound, "--prompt", prompt), /audio/i);
  await assert.rejects(preview("--model", "kling-4.0", "--prompt", prompt, "--file", "clip.mov"), /video/i);
  await assert.rejects(preview("--model", "kling-4.0", "--prompt", prompt, "--seed", "1"), /seed/i);
});

test("refuses malformed options and unsupported media before URL checks and uploads", async () => {
  for (const args of [
    ["--duration", "5s"], ["--duration", "5.5"], ["--seed", "1a"], ["--seed", "2147483648"],
    ["--fps", "0"], ["--ratio", "9:16", "--aspect", "16:9"], ["--action", "guess"],
    ["--first-frame", "a.png", "--first-frame", "b.png"], ["--video-url"], ["--image-url", "file:///x.jpg"],
  ]) {
    await assert.rejects(async () => runCommand(parseArgv(["video", "generate", "--model", model, "--api-key", "fixture",
      "--prompt", prompt, "--image-url", image, ...args]), offline), (error) => {
      assert.doesNotMatch(error.message, /unexpected request/);
      return true;
    });
  }
});
