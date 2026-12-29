import assert from "node:assert/strict";
import { test } from "node:test";

import { buildKlingVideo, buildWanVideo } from "../src/video/wan-kling.js";
import { buildVideoRequest } from "../src/video/request.js";

const image = (role, name = role) => ({ kind: "image", role, url: `https://media.test/${name}.jpg` });
const video = (name = "source") => ({ kind: "video", role: "reference_video", url: `https://media.test/${name}.mp4` });
const audio = (name = "sound") => ({ kind: "audio", role: "reference_audio", url: `https://media.test/${name}.wav` });

test("Wan 3 builds text and reference generation with current defaults", () => {
  assert.deepEqual(buildWanVideo({ model: "wan3.0-video", prompt: "Animate it" }, [
    image("reference_image", "look"), video(), audio(),
  ]), {
    model: "wan3.0-video",
    prompt: "Animate it",
    content: [
      { type: "text", text: "Animate it" },
      { type: "image_url", image_url: { url: "https://media.test/look.jpg" }, role: "reference_image" },
      { type: "video_url", video_url: { url: "https://media.test/source.mp4" }, role: "reference_video" },
      { type: "audio_url", audio_url: { url: "https://media.test/sound.wav" }, role: "reference_audio" },
    ],
    duration: 5,
    resolution: "720P",
    ratio: "adaptive",
    generate_audio: true,
  });
});

test("HappyWan carries supported options and chooses reference task type", () => {
  assert.deepEqual(buildWanVideo({
    model: "happywan-prime", prompt: "Follow the references", duration: 12,
    resolution: "1080p", ratio: "9:16", generate_audio: false,
    seed: 0, enhance_prompt: false, watermark: false, return_last_frame: true,
  }, [image("reference_image")]), {
    model: "happywan-prime",
    prompt: "Follow the references",
    content: [
      { type: "text", text: "Follow the references" },
      { type: "image_url", image_url: { url: "https://media.test/reference_image.jpg" }, role: "reference_image" },
    ],
    duration: 12,
    resolution: "1080P",
    ratio: "9:16",
    generate_audio: false,
    seed: 0,
    prompt_extend: false,
    watermark: false,
    reference_task_type: "reference",
    return_last_frame: true,
  });
});

test("Wan edit accepts exactly one source video and follows its duration", () => {
  assert.deepEqual(buildWanVideo({
    model: "wan3.0-video-prime", action: "edit", prompt: "Remove the logo",
  }, [video()]), {
    model: "wan3.0-video-prime",
    prompt: "Edit the source video. Remove the logo",
    content: [
      { type: "text", text: "Edit the source video. Remove the logo" },
      { type: "video_url", video_url: { url: "https://media.test/source.mp4" }, role: "reference_video" },
    ],
    duration: -1,
    resolution: "720P",
    ratio: "adaptive",
    generate_audio: true,
  });
  assert.equal(buildWanVideo({ model: "happywan", action: "edit", prompt: "Change the style" }, [video()]).reference_task_type, "edit");
});

test("Wan models reject invalid action, ranges, frame pairs and edit media", () => {
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", action: "extend" }, []), /Invalid action.*extend/i);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", prompt: "x", duration: 31 }, []), /2.*30/);
  assert.throws(() => buildWanVideo({ model: "happywan", prompt: "x", duration: 46 }, []), /2.*45/);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", prompt: "x", resolution: "4k" }, []), /480P.*720P.*1080P/);
  assert.doesNotThrow(() => buildWanVideo({ model: "happywan", prompt: "x" }, [image("last_frame")]));
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", prompt: "x" }, [image("first_frame"), image("reference_image")]), /frames.*reference files/i);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", action: "edit", prompt: "Change it" }, [image("reference_image")]), /exactly one source video/i);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", action: "edit", prompt: " " }, [video()]), /non-empty prompt/i);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", action: "edit", prompt: "Change it", duration: 5 }, [video()]), /edit.*duration/i);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", action: "edit", prompt: "Change it", ratio: "16:9" }, [video()]), /edit.*ratio/i);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", prompt: "  " }, []), /prompt or media/i);
});

test("Wan models enforce their published reference counts", () => {
  const images = Array.from({ length: 11 }, (_, index) => image("reference_image", `image-${index}`));
  const videos = Array.from({ length: 6 }, (_, index) => video(`video-${index}`));
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", prompt: "x" }, images), /maximum (?:of )?10 image/i);
  assert.throws(() => buildWanVideo({ model: "wan3.0-video", prompt: "x" }, videos), /maximum (?:of )?5 videos/i);
  assert.doesNotThrow(() => buildWanVideo({ model: "happywan", prompt: "x" }, [...images, ...videos]));
  assert.throws(() => buildWanVideo({ model: "happywan", prompt: "x" }, Array.from({ length: 11 }, (_, index) => video(String(index)))), /maximum (?:of )?10 videos/i);
});

test("Kling 4 builds text, first-frame and first-last-frame requests", () => {
  assert.deepEqual(buildKlingVideo({ model: "kling-4.0", prompt: "Camera pulls back" }, []), {
    model: "kling-4.0", prompt: "Camera pulls back", duration: 5, resolution: "720p",
  });
  assert.deepEqual(buildKlingVideo({
    model: "kling-4.0-flash", prompt: "Change the light", duration: 8, resolution: "1080P",
  }, [image("first_frame", "start"), image("last_frame", "end")]), {
    model: "kling-4.0-flash", prompt: "Change the light", duration: 8, resolution: "1080p",
    image: "https://media.test/start.jpg",
    metadata: { image_tail: "https://media.test/end.jpg" },
  });
  assert.equal(buildKlingVideo({ model: "kling-4.0", prompt: "x" }, [image("reference_image")]).image,
    "https://media.test/reference_image.jpg");
});

test("Kling 4.5 Preview builds text modes and frame requests with its own limits", () => {
  assert.deepEqual(buildKlingVideo({
    model: "kling-4.5-preview", prompt: "Track the sailboat", duration: 45,
    resolution: "480P", prompt_mode: "director",
  }), {
    model: "kling-4.5-preview", prompt: "Track the sailboat", duration: 45, resolution: "480p",
    metadata: { settings: { prompt_mode: "director" } },
  });
  assert.deepEqual(buildKlingVideo({
    model: "kling-4.5-preview", prompt: "Change the light", duration: 3,
  }, [image("first_frame", "start"), image("last_frame", "end")]), {
    model: "kling-4.5-preview", prompt: "Change the light", duration: 3, resolution: "1080p",
    image: "https://media.test/start.jpg",
    metadata: { image_tail: "https://media.test/end.jpg" },
  });
  assert.deepEqual(buildVideoRequest({
    model: " kling-4.5-preview ", prompt: "Track the sailboat", prompt_mode: " PRECISION ",
  }, []), {
    path: "/v1/videos",
    body: {
      model: "kling-4.5-preview", prompt: "Track the sailboat", duration: 5, resolution: "1080p",
      metadata: { settings: { prompt_mode: "precision" } },
    },
  });
});

test("Kling 4.5 Preview rejects unsupported modes, ranges and combinations", () => {
  assert.throws(() => buildKlingVideo({ model: "kling-4.5-preview", prompt: "x", duration: 2 }), /3.*45/);
  assert.throws(() => buildKlingVideo({ model: "kling-4.5-preview", prompt: "x", duration: 46 }), /3.*45/);
  assert.throws(() => buildKlingVideo({ model: "kling-4.5-preview", prompt: "x", resolution: "720p" }), /480p.*1080p/);
  assert.throws(() => buildKlingVideo({ model: "kling-4.5-preview", prompt: "x", prompt_mode: "auto" }), /director.*precision/);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x", prompt_mode: "director" }), /only by kling-4\.5/i);
  assert.throws(() => buildKlingVideo({
    model: "kling-4.5-preview", prompt: "x", prompt_mode: "precision",
  }, [image("first_frame")]), /text-to-video/i);
});

test("Kling 4 rejects capabilities that the upstream cannot honour", () => {
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x", action: "edit" }, []), /Invalid action.*edit/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x", duration: 2 }, []), /3.*30/);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x", resolution: "480p" }, []), /720p.*1080p/);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x", ratio: "16:9" }, []), /ratio/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x", generate_audio: false }, []), /audio/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x" }, [video()]), /video input/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x" }, [audio()]), /audio input/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x" }, [image("reference_image", "a"), image("reference_image", "b")]), /one first frame/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x" }, [image("last_frame")]), /last frame.*first frame/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: " " }, []), /prompt is required/i);
  assert.throws(() => buildKlingVideo({ model: "kling-4.0", prompt: "x", action: "edit" }, []), (error) => {
    assert.equal(error.code, "unsupported_video_input");
    return true;
  });
});
