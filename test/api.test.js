import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FlatkeyError,
  createDeviceAuthorization,
  generateAudio,
  generateImage,
  generateText,
  generateVideo,
  getCredits,
  getModels,
  getStatus,
  planImageRequest,
  planAudioRequest,
  planAudioMusicRequest,
  planTextRequest,
  planAudioSfxRequest,
  planVoicesRequest,
  planVideoRequest,
  pollDeviceAuthorization,
  uploadTempMediaImage,
  uploadTempMediaVideo,
} from "../src/api.js";

function fetchRecorder(responseBody = { ok: true }) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      async arrayBuffer() {
        return Buffer.from("binary");
      },
      async json() {
        return responseBody;
      },
    };
  };
  return { fetch, calls };
}

test("builds nano image request using gemini-style route", async () => {
  const { fetch, calls } = fetchRecorder({ candidates: [] });

  await generateImage({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "gemini-3-pro-image",
    prompt: "poster",
    fetch,
  });

  assert.equal(
    calls[0].url,
    "https://router.test/v1beta/models/gemini-3-pro-image:generateContent",
  );
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer key");
  assert.equal(calls[0].init.headers["x-goog-api-key"], "key");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    contents: [{ parts: [{ text: "poster" }] }],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    temp_url: true,
  });
});

test("builds OpenAI image request for gpt image models", async () => {
  const { fetch, calls } = fetchRecorder({ data: [] });

  await generateImage({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "gpt-image-2",
    prompt: "cover",
    size: "1024x1024",
    n: "2",
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/images/generations");
  assert.equal(calls[0].init.headers.Authorization, "Bearer key");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: "gpt-image-2",
    prompt: "cover",
    size: "1024x1024",
    n: 2,
    response_format: "url",
    temp_url: true,
  });
});

test("builds OpenAI animated gif image request", () => {
  const request = planImageRequest({
    apiKey: "key",
    model: "gpt-image-2.6",
    prompt: "folding paper crane",
    output_format: "gif",
    frame_count: "9",
    frame_duration_ms: "200",
    quality: "high",
    complexity: "low",
  });

  assert.equal(request.url, "https://router.flatkey.ai/v1/images/generations");
  assert.deepEqual(request.body, {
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
});

test("keeps gif options on the edits endpoint with reference images", () => {
  const request = planImageRequest({
    apiKey: "key",
    model: "gpt-image-2.6",
    prompt: "animate this logo",
    output_format: "gif",
    frame_count: "4",
    __media_inputs: [
      { name: "file", url: "https://storage.test/logo.png", kind: "image" },
    ],
  });

  assert.equal(request.url, "https://router.flatkey.ai/v1/images/edits");
  assert.equal(request.body.output_format, "gif");
  assert.equal(request.body.frame_count, 4);
  assert.deepEqual(request.body.images, [{ image_url: "https://storage.test/logo.png" }]);
});

test("rejects unsupported image output formats", () => {
  assert.throws(
    () => planImageRequest({
      apiKey: "key",
      model: "gpt-image-2.6",
      prompt: "cover",
      output_format: "tiff",
    }),
    /Invalid output format: tiff/,
  );
});

test("rejects non-positive gif frame options", () => {
  assert.throws(
    () => planImageRequest({
      apiKey: "key",
      model: "gpt-image-2.6",
      prompt: "cover",
      output_format: "gif",
      frame_count: "many",
    }),
    /Invalid frame count: many/,
  );
  assert.throws(
    () => planImageRequest({
      apiKey: "key",
      model: "gpt-image-2.6",
      prompt: "cover",
      output_format: "gif",
      frame_duration_ms: "0",
    }),
    /Invalid frame duration: 0/,
  );
});

test("routes Seedream models to images/generations with image URLs", async () => {
  const { fetch, calls } = fetchRecorder({ data: [] });

  await generateImage({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "seedream-5-0-pro",
    prompt: "classical figure painting",
    size: "1024x1024",
    __media_inputs: [
      { name: "file", url: "https://storage.test/a.png", kind: "image" },
      { name: "image_url", url: "https://storage.test/b.jpg", kind: "image" },
    ],
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/images/generations");
  assert.equal(calls[0].init.headers.Authorization, "Bearer key");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: "seedream-5-0-pro",
    prompt: "classical figure painting",
    size: "1024x1024",
    image: ["https://storage.test/a.png", "https://storage.test/b.jpg"],
    response_format: "url",
    watermark: false,
  });
});

test("builds Seedream text-to-image request without temp_url", () => {
  const request = planImageRequest({
    apiKey: "key",
    model: "seedream-5-0",
    prompt: "a red apple",
  });

  assert.equal(request.url, "https://router.flatkey.ai/v1/images/generations");
  assert.deepEqual(request.body, {
    model: "seedream-5-0",
    prompt: "a red apple",
    response_format: "url",
    watermark: false,
  });
  assert.equal("temp_url" in request.body, false);
});

test("rejects gpt-only image options on Seedream models", () => {
  assert.throws(
    () => planImageRequest({
      apiKey: "key",
      model: "seedream-5-0-pro",
      prompt: "cover",
      output_format: "gif",
    }),
    /--output-format is only supported by gpt image models, not seedream-5-0-pro/,
  );
});

test("rejects gpt-only image options on gemini models", () => {
  assert.throws(
    () => planImageRequest({
      apiKey: "key",
      model: "gemini-3.1-flash-image",
      prompt: "cover",
      output_format: "gif",
    }),
    /--output-format is only supported by gpt image models, not gemini-3.1-flash-image/,
  );
  assert.throws(
    () => planImageRequest({
      apiKey: "key",
      model: "gemini-3.1-flash-image",
      prompt: "cover",
      frame_count: "9",
    }),
    /--frame-count is only supported by gpt image models/,
  );
});

test("builds OpenAI image edit request with reference images", () => {
  const request = planImageRequest({
    apiKey: "key",
    model: "gpt-image-2",
    prompt: "cover",
    __media_inputs: [
      { name: "file", url: "https://storage.test/a.png", kind: "image" },
      { name: "image_url", url: "https://storage.test/b.webp", kind: "image" },
    ],
  });
  assert.equal(request.url, "https://router.flatkey.ai/v1/images/edits");
  assert.deepEqual(request.body, {
    model: "gpt-image-2",
    prompt: "cover",
    images: [
      { image_url: "https://storage.test/a.png" },
      { image_url: "https://storage.test/b.webp" },
    ],
    response_format: "url",
    temp_url: true,
  });
});

test("builds gemini image request with fileData reference parts", () => {
  const request = planImageRequest({
    apiKey: "key",
    model: "gemini-3.1-flash-image",
    prompt: "add a star",
    __media_inputs: [
      { name: "file", url: "https://storage.test/a.png", kind: "image", mime: "image/png" },
      { name: "image_url", url: "https://storage.test/b.jpg?sig=1", kind: "image" },
    ],
  });
  assert.match(request.url, /\/v1beta\/models\/gemini-3.1-flash-image:generateContent$/);
  assert.deepEqual(request.body, {
    contents: [{
      parts: [
        { text: "add a star" },
        { fileData: { mimeType: "image/png", fileUri: "https://storage.test/a.png" } },
        { fileData: { mimeType: "image/jpeg", fileUri: "https://storage.test/b.jpg?sig=1" } },
      ],
    }],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    temp_url: true,
  });
});

test("rejects more than five reference images", () => {
  assert.throws(
    () => planImageRequest({
      apiKey: "key",
      model: "gpt-image-2",
      prompt: "cover",
      __media_inputs: [
        { name: "file", url: "https://storage.test/1.png", kind: "image" },
        { name: "file", url: "https://storage.test/2.png", kind: "image" },
        { name: "file", url: "https://storage.test/3.png", kind: "image" },
        { name: "file", url: "https://storage.test/4.png", kind: "image" },
        { name: "file", url: "https://storage.test/5.png", kind: "image" },
        { name: "file", url: "https://storage.test/6.png", kind: "image" },
      ],
    }),
    /maximum 5/,
  );
});

test("uploads temporary media image with multipart file", async () => {
  const { fetch, calls } = fetchRecorder({
    success: true,
    data: { signed_url: "https://storage.test/signed" },
  });

  await uploadTempMediaImage({
    apiKey: "key",
    baseUrl: "https://router.test",
    filename: "cat.png",
    file: Buffer.from("png"),
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/temp-media/images");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer key");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.equal(calls[0].init.headers["content-type"], undefined);
  assert.equal(calls[0].init.body instanceof FormData, true);
});

test("uploads temporary media video with multipart file", async () => {
  const { fetch, calls } = fetchRecorder({
    success: true,
    data: { signed_url: "https://storage.test/video" },
  });

  await uploadTempMediaVideo({
    apiKey: "key",
    baseUrl: "https://router.test",
    filename: "clip.mp4",
    file: Buffer.from("mp4"),
    contentType: "video/mp4",
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/temp-media/videos");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer key");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.equal(calls[0].init.body instanceof FormData, true);
});

test("builds video generation request", async () => {
  const { fetch, calls } = fetchRecorder({ data: [] });

  await generateVideo({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "veo-3",
    prompt: "walkthrough",
    duration: "8",
    ratio: "16:9",
    resolution: "720p",
    fps: "24",
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/video/generations");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: "veo-3",
    prompt: "walkthrough",
    duration: 8,
    aspect: "16:9",
    ratio: "16:9",
    resolution: "720p",
    quality: "720p",
    fps: 24,
    generate_audio: true,
    temp_url: true,
  });
});

test("Seedance defaults to audio and accepts false, while MiniMax-H3 omits the switch", () => {
  assert.equal(planVideoRequest({ prompt: "silent clip" }).body.generate_audio, undefined);
  assert.equal(planVideoRequest({
    apiKey: "key",
    model: "seedance-2.0",
    prompt: "silent clip",
  }).body.generate_audio, true);

  assert.equal(planVideoRequest({
    apiKey: "key",
    model: "seedance-2.0",
    prompt: "silent clip",
    generate_audio: "false",
  }).body.generate_audio, false);
});

test("video request keeps aspect alias for ratio", () => {
  assert.deepEqual(planVideoRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "seedance-2.0",
    prompt: "walkthrough",
    aspect: "9:16",
  }).body, {
    model: "seedance-2.0",
    content: [{ type: "text", text: "walkthrough" }],
    ratio: "9:16",
    resolution: "720p",
    duration: 5,
    generate_audio: true,
  });
});

test("rejects unsupported video ratio and resolution values", () => {
  assert.throws(
    () => planVideoRequest({
      apiKey: "key",
      prompt: "walkthrough",
      ratio: "2:1",
    }),
    /Invalid ratio: 2:1/,
  );
  assert.throws(
    () => planVideoRequest({
      apiKey: "key",
      prompt: "walkthrough",
      resolution: "8k",
    }),
    /Invalid resolution: 8k/i,
  );
});

test("supports MiniMax-H3 resolution values and defaults duration to 5", () => {
  assert.deepEqual(planVideoRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "MiniMax-H3",
    prompt: "a bird flies over a lake",
    resolution: "768P",
  }).body, {
    model: "MiniMax-H3",
    duration: 5,
    ratio: "16:9",
    resolution: "768P",
    content: [{ type: "text", text: "a bird flies over a lake" }],
  });

  assert.equal(planVideoRequest({
    apiKey: "key",
    model: "MiniMax-H3",
    prompt: "a bird flies over a lake",
    duration: "8",
    resolution: "2K",
  }).body.duration, 8);
});

test("defaults MiniMax-H3 resolution to 768P", () => {
  const body = planVideoRequest({
    apiKey: "key",
    model: "MiniMax-H3",
    prompt: "小鸟飞过",
  }).body;

  assert.equal(body.resolution, "768P");
  assert.equal(body.quality, undefined);
});

test("defaults MiniMax-H3 text-only ratio to 16:9", () => {
  const body = planVideoRequest({
    apiKey: "key",
    model: "MiniMax-H3",
    prompt: "小鸟飞过",
  }).body;

  assert.equal(body.aspect, undefined);
  assert.equal(body.ratio, "16:9");
});

test("builds MiniMax-H3 content with a non-empty text item", () => {
  assert.deepEqual(planVideoRequest({
    apiKey: "key",
    model: "MiniMax-H3",
    prompt: "小鸟飞过",
    resolution: "768P",
  }).body.content, [
    { type: "text", text: "小鸟飞过" },
  ]);
});

test("builds seedance2 video generation request", async () => {
  const { fetch, calls } = fetchRecorder({ data: [] });

  await generateVideo({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "seedance2",
    prompt: "newsroom b-roll",
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/videos");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: "seedance2",
    content: [{ type: "text", text: "newsroom b-roll" }],
    duration: 5,
    resolution: "720p",
    ratio: "adaptive",
    generate_audio: true,
  });
});

test("builds seedance video request with official content payload", () => {
  assert.deepEqual(planVideoRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "Seedance2.0-pro",
    prompt: "小猫睡觉",
    output: "a.mp4",
  }).body, {
    model: "Seedance2.0-pro",
    content: [{ type: "text", text: "小猫睡觉" }],
    duration: 5,
    resolution: "720p",
    ratio: "adaptive",
    generate_audio: true,
  });
});

test("builds seedance video request with reference media content", () => {
  const request = planVideoRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "seedance-2.0-pro",
    prompt: "小猫睡觉",
    image_url: ["https://example.com/a.png", "https://example.com/b.png"],
    video_url: ["https://example.com/ref.mp4"],
    first_frame_url: "https://example.com/first.png",
    last_frame_url: "https://example.com/last.png",
  });
  assert.equal(request.url, "https://router.test/v1/videos");
  assert.deepEqual(request.body, {
    model: "seedance-2.0-pro",
    duration: 5,
    resolution: "720p",
    ratio: "adaptive",
    content: [
      { type: "text", text: "小猫睡觉" },
      { type: "image_url", image_url: { url: "https://example.com/a.png" }, role: "reference_image" },
      { type: "image_url", image_url: { url: "https://example.com/b.png" }, role: "reference_image" },
      { type: "image_url", image_url: { url: "https://example.com/first.png" }, role: "first_frame" },
      { type: "image_url", image_url: { url: "https://example.com/last.png" }, role: "last_frame" },
      { type: "video_url", video_url: { url: "https://example.com/ref.mp4" }, role: "reference_video" },
    ],
    generate_audio: true,
  });
});

test("builds seedance video request with ordered cli media inputs", () => {
  const request = planVideoRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "seedance2",
    prompt: "小猫睡觉",
    __media_inputs: [
      { name: "file", url: "https://storage.test/a.png", kind: "image", role: "reference_image" },
      { name: "image_url", url: "https://storage.test/b.webp", kind: "image", role: "reference_image" },
      { name: "video_url", url: "https://storage.test/ref.mp4", kind: "video", role: "reference_video" },
    ],
  });
  assert.equal(request.url, "https://router.test/v1/videos");
  assert.deepEqual(request.body.content, [
    { type: "text", text: "小猫睡觉" },
    { type: "image_url", image_url: { url: "https://storage.test/a.png" }, role: "reference_image" },
    { type: "image_url", image_url: { url: "https://storage.test/b.webp" }, role: "reference_image" },
    { type: "video_url", video_url: { url: "https://storage.test/ref.mp4" }, role: "reference_video" },
  ]);
});

test("builds Seedance 2.5 reference media request with adaptive ratio", () => {
  const request = planVideoRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "seedance-2-5-pro",
    prompt: "保持人物动作和镜头运动",
    ratio: "adaptive",
    image_url: ["https://example.com/a.png"],
    video_url: ["https://example.com/ref.mp4"],
  });

  assert.equal(request.url, "https://router.test/v1/videos");
  assert.equal(request.body.ratio, "adaptive");
  assert.equal(request.body.duration, 5);
  assert.equal(request.body.omni_reference_task_type, "auto");
  assert.deepEqual(request.body.content, [
    { type: "text", text: "保持人物动作和镜头运动" },
    { type: "image_url", image_url: { url: "https://example.com/a.png" }, role: "reference_image" },
    { type: "video_url", video_url: { url: "https://example.com/ref.mp4" }, role: "reference_video" },
  ]);
});

test("Seedance 2.5 allows expanded image and video reference counts", () => {
  const imageUrls = Array.from({ length: 30 }, (_, index) => `https://example.com/${index}.png`);
  const videoUrls = Array.from({ length: 10 }, (_, index) => `https://example.com/${index}.mp4`);
  const body = planVideoRequest({
    apiKey: "key",
    model: "doubao-seedance-2-5-pro",
    prompt: "clip",
    image_url: imageUrls,
    video_url: videoUrls,
  }).body;

  assert.equal(body.content.length, 41);
  assert.throws(
    () => planVideoRequest({
      apiKey: "key",
      model: "seedance-2.5-pro",
      prompt: "clip",
      image_url: [...imageUrls, "https://example.com/extra.png"],
    }),
    /maximum 30/,
  );
  assert.throws(
    () => planVideoRequest({
      apiKey: "key",
      model: "seedance-2.5-pro",
      prompt: "clip",
      video_url: [...videoUrls, "https://example.com/extra.mp4"],
    }),
    /maximum 10/,
  );
});

test("passes image references to generic video request images", () => {
  assert.deepEqual(planVideoRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "veo-3",
    prompt: "walkthrough",
    image_url: ["https://example.com/a.png"],
  }).body, {
    model: "veo-3",
    prompt: "walkthrough",
    images: ["https://example.com/a.png"],
    generate_audio: true,
    temp_url: true,
  });
});

test("builds text generation request for gpt-5.5", async () => {
  const { fetch, calls } = fetchRecorder({ choices: [{ message: { content: "copy" } }] });

  await generateText({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "gpt-5.5",
    prompt: "write headline",
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/chat/completions");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: "gpt-5.5",
    messages: [{ role: "user", content: "write headline" }],
  });
});

test("rejects empty audio, HTTP 200 error pages and malformed numeric controls", async () => {
  for (const [body, type] of [["", "audio/mpeg"], ["{}", "application/problem+json"],
    ["<html>error</html>", "audio/mpeg"], ["<error>no audio</error>", "text/xml"]]) {
    await assert.rejects(generateAudio({
      apiKey: "test", prompt: "test", fetch: async () => new Response(body, { headers: { "Content-Type": type } }),
    }), { code: "artifact_download_failed" });
  }
  for (const value of ["1x", "-1", "1.1", "NaN", ""]) {
    for (const field of ["stability", "similarity_boost", "style"]) {
      assert.throws(() => planAudioRequest({ prompt: "voice", [field]: value }), /from 0 to 1/);
    }
    assert.throws(() => planAudioMusicRequest({ prompt: "sound", music_length_ms: value }), /--music-length-ms/);
  }
  for (const value of ["3x", "-1", "0", "NaN"]) {
    assert.throws(() => planAudioSfxRequest({ prompt: "tap", duration: value }), /--duration/);
  }
});

test("builds audio generation request", async () => {
  const { fetch, calls } = fetchRecorder({ data: [] });

  await generateAudio({
    apiKey: "key",
    baseUrl: "https://router.test",
    model: "eleven_multilingual_v2",
    prompt: "voiceover",
    voiceId: "voice-123",
    stability: "0.5",
    similarityBoost: "0.75",
    style: "0",
    fetch,
  });

  assert.equal(calls[0].url, "https://router.test/v1/text-to-speech/voice-123");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    text: "voiceover",
    model_id: "eleven_multilingual_v2",
    voice_settings: {
      stability: 0.5,
      similarity_boost: 0.75,
      style: 0,
    },
  });
});

test("builds audio sfx, music, and voices requests", () => {
  assert.equal(planAudioSfxRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    prompt: "glass shattering",
    duration: "3",
  }).url, "https://router.test/v1/sound-generation");
  assert.deepEqual(planAudioSfxRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    prompt: "glass shattering",
    duration: "3",
  }).body, {
    text: "glass shattering",
    duration_seconds: 3,
  });

  assert.equal(planAudioMusicRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    prompt: "calm ambient piano",
    musicLengthMs: "10000",
  }).url, "https://router.test/v1/music");
  assert.deepEqual(planAudioMusicRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
    prompt: "calm ambient piano",
    musicLengthMs: "10000",
  }).body, {
    prompt: "calm ambient piano",
    music_length_ms: 10000,
  });

  assert.equal(planVoicesRequest({
    apiKey: "key",
    baseUrl: "https://router.test",
  }).url, "https://router.test/v1/voices");
});

test("builds credits, status, and models requests", async () => {
  const { fetch, calls } = fetchRecorder({});

  await getCredits({ apiKey: "key", baseUrl: "https://router.test", fetch });
  await getStatus({ apiKey: "key", baseUrl: "https://router.test", fetch });
  await getModels({ apiKey: "key", baseUrl: "https://router.test", fetch });

  assert.equal(calls[0].url, "https://router.test/v1/credits");
  assert.equal(calls[1].url, "https://router.test/v1/status");
  assert.equal(calls[2].url, "https://router.test/v1/available_models");
  assert.equal(calls[0].init.headers.Authorization, "Bearer key");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.equal(calls[2].init.headers.Authorization, "Bearer key");
  assert.equal(calls[2].init.headers["x-flatkey-client"], "cli");
});

test("credits and status default to the router", async () => {
  const { fetch, calls } = fetchRecorder({});

  await getCredits({ apiKey: "key", fetch });
  await getStatus({ apiKey: "key", fetch });

  assert.equal(calls[0].url, "https://router.flatkey.ai/v1/credits");
  assert.equal(calls[1].url, "https://router.flatkey.ai/v1/status");
  assert.equal(calls[0].init.headers.Authorization, "Bearer key");
});

test("creates and polls CLI device authorization on console API", async () => {
  const { fetch, calls } = fetchRecorder({ status: "pending" });

  await createDeviceAuthorization({
    consoleUrl: "https://console.test",
    clientName: "flatkey-cli",
    clientVersion: "0.1.6",
    deviceId: "device-1",
    fetch,
  });
  await pollDeviceAuthorization({
    consoleUrl: "https://console.test",
    deviceCode: "device-code",
    fetch,
  });

  assert.equal(calls[0].url, "https://console.test/api/cli/device_authorizations");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["x-flatkey-client"], "cli");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    client_name: "flatkey-cli",
    client_version: "0.1.6",
    device_id: "device-1",
  });
  assert.equal(calls[1].url, "https://console.test/api/cli/device_authorizations/token");
  assert.equal(calls[1].init.headers["x-flatkey-client"], "cli");
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    device_code: "device-code",
  });
});

test("verbose device login logs HTTP status without disclosing authorization data", async () => {
  const logs = [];
  const opts = {
    consoleUrl: "https://console.test",
    verbose: true,
    verboseLog: (line) => logs.push(line),
    fetch: async (url) => Response.json(url.endsWith("/token")
      ? { data: { status: "approved", api_key: "credential-fixture" } }
      : { device_code: "code-fixture", verification_uri_complete: "https://console.test/authorize?token=private-fixture" }),
  };
  const device = await createDeviceAuthorization({ ...opts, deviceId: "device-fixture" });
  const approval = await pollDeviceAuthorization({ ...opts, deviceCode: device.device_code });
  assert.equal(approval.data.api_key, "credential-fixture");
  assert.match(logs.join("\n"), /POST https:\/\/console.test\/api\/cli\/device_authorizations\/token/);
  assert.match(logs.join("\n"), /<- 200/);
  assert.doesNotMatch(logs.join("\n"), /fixture|api_key|device_code|verification_uri_complete/);
});

test("plans available model list request from new-api relay route", async () => {
  const { fetch, calls } = fetchRecorder({
    success: true,
    object: "list",
    data: [{ id: "gpt-5.5", object: "model", owned_by: "flatkey" }],
  });

  await getModels({ apiKey: "env-key", fetch });

  assert.equal(calls[0].url, "https://router.flatkey.ai/v1/available_models");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.headers.Authorization, "Bearer env-key");
});

test("honors explicit base url for available model list request", async () => {
  const { fetch, calls } = fetchRecorder({ success: true, object: "list", data: [] });

  await getModels({ apiKey: "env-key", baseUrl: "https://router.test", fetch });

  assert.equal(calls[0].url, "https://router.test/v1/available_models");
});

test("plans dry-run requests for target media models", () => {
  assert.equal(planImageRequest({
    apiKey: "key",
    model: "gpt-image-2",
    prompt: "poster",
  }).url, "https://router.flatkey.ai/v1/images/generations");

  assert.match(planImageRequest({
    apiKey: "key",
    model: "nano-banana-pro-preview",
    prompt: "poster",
  }).url, /\/v1beta\/models\/nano-banana-pro-preview:generateContent$/);

  assert.equal(planVideoRequest({
    apiKey: "key",
    model: "seedance2",
    prompt: "clip",
  }).body.model, "seedance2");

  assert.equal(planTextRequest({
    apiKey: "key",
    model: "gpt-5.5",
    prompt: "headline",
  }).body.model, "gpt-5.5");
});

test("throws FlatkeyError with API message on HTTP failure", async () => {
  const fetch = async () => ({
    ok: false,
    status: 402,
    async json() {
      return { error: { message: "credits exhausted" } };
    },
  });

  await assert.rejects(
    () => getCredits({ apiKey: "key", baseUrl: "https://router.test", fetch }),
    (error) => error instanceof FlatkeyError && /credits exhausted/.test(error.message),
  );
});

test("throws FlatkeyError when API returns success false with HTTP 200", async () => {
  const fetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { success: false, message: "temp media upload failed" };
    },
  });

  await assert.rejects(
    () => getCredits({ apiKey: "key", baseUrl: "https://router.test", fetch }),
    (error) => error instanceof FlatkeyError && /temp media upload failed/.test(error.message),
  );
});

test("normalizes auth token API messages to login guidance", async () => {
  const fetch = async (url) => ({
    ok: false,
    status: 401,
    async json() {
      return url.endsWith("/status")
        ? { message: "Token not provided" }
        : { error: { message: "Invalid token (request id: req_123)" } };
    },
  });

  await assert.rejects(
    () => getStatus({ apiKey: "key", baseUrl: "https://router.test", fetch }),
    (error) => error instanceof FlatkeyError
      && /Missing or invalid Flatkey API key/.test(error.message)
      && /flatkey login/.test(error.message)
      && /flatkey onboard --api-key/.test(error.message),
  );
  await assert.rejects(
    () => getCredits({ apiKey: "key", baseUrl: "https://router.test", fetch }),
    (error) => error instanceof FlatkeyError
      && /Missing or invalid Flatkey API key/.test(error.message)
      && /flatkey login/.test(error.message)
      && /flatkey onboard --api-key/.test(error.message)
      && !/Invalid token/.test(error.message),
  );
});
