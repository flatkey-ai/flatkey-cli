import assert from "node:assert/strict";
import { test } from "node:test";

import { buildH3Video, buildMagiVideo } from "../src/video/h3-magi.js";

const text = "A paper boat crosses a moonlit lake";
const image = (role = "reference_image", index = 1) => ({
  kind: "image", role, url: `https://media.test/${index}.png`,
});
const video = (index = 1) => ({
  kind: "video", role: "reference_video", url: `https://media.test/${index}.mp4`,
});
const audio = (index = 1) => ({
  kind: "audio", role: "reference_audio", url: `https://media.test/${index}.mp3`,
});

test("builds the official MiniMax-H3 body and canonicalizes casing", () => {
  assert.deepEqual(buildH3Video({ model: "MiniMax-H3", prompt: text }, []), {
    model: "MiniMax-H3",
    content: [{ type: "text", text }],
    resolution: "768P",
    duration: 5,
    ratio: "16:9",
  });
  assert.equal(buildH3Video({
    model: "MiniMax-H3", prompt: text, resolution: "2k", duration: 15, ratio: "3:4",
  }, []).resolution, "2K");
});

test("builds each uncensored H3 contract with its exact tiers", () => {
  assert.deepEqual(buildH3Video({
    model: "minimax-h3-uncensored", prompt: text, generate_audio: false, watermark: false,
  }, []), {
    model: "minimax-h3-uncensored",
    content: [{ type: "text", text }],
    resolution: "720P",
    duration: 5,
    ratio: "16:9",
    generate_audio: false,
    aigc_watermark: false,
  });
  assert.equal(buildH3Video({
    model: "minimax-h3-max-uncensored", prompt: text, resolution: "720p", duration: 15, ratio: "9:16",
  }, []).resolution, "720P");
  assert.equal(buildH3Video({
    model: "minimax-h3-gpu-uncensored", prompt: text, resolution: "540p", duration: 10, ratio: "16:9",
  }, []).resolution, "540P");
  assert.equal(buildH3Video({
    model: "minimax-h3-max-uncensored", prompt: text,
  }, [image()]).ratio, "16:9");
});

test("enforces H3 duration, resolution and ratio matrices", () => {
  assert.throws(() => buildH3Video({
    model: "MiniMax-H3", prompt: text, duration: 3,
  }, []), /duration/i);
  assert.throws(() => buildH3Video({
    model: "minimax-h3-max-uncensored", prompt: text, resolution: "1080p", duration: 10,
  }, []), /1080P.*5 second/i);
  assert.throws(() => buildH3Video({
    model: "minimax-h3-gpu-uncensored", prompt: text, resolution: "540P", ratio: "9:16",
  }, []), /ratio/i);
  assert.throws(() => buildH3Video({
    model: "minimax-h3-uncensored", prompt: text, resolution: "2K",
  }, []), /resolution/i);
  assert.throws(() => buildH3Video({
    model: "minimax-h3-uncensored", prompt: text, ratio: "adaptive",
  }, []), /text-only.*fixed ratio/i);
});

test("enforces H3 content roles and reference limits", () => {
  const references = [image(), video(), audio()];
  const body = buildH3Video({ model: "MiniMax-H3", prompt: text, ratio: "adaptive" }, references);
  assert.equal(body.ratio, "adaptive");
  assert.equal(body.content.length, 4);
  assert.throws(() => buildH3Video({ model: "MiniMax-H3", prompt: text }, [
    image("first_frame"), image("reference_image", 2),
  ]), /mutually exclusive/i);
  assert.throws(() => buildH3Video({ model: "MiniMax-H3", prompt: text }, [
    image("first_frame"), image("first_frame", 2),
  ]), /at most once/i);
  assert.throws(() => buildH3Video({ model: "MiniMax-H3", prompt: text }, [audio()]), /requires a reference image or video/i);
  assert.throws(() => buildH3Video({ model: "MiniMax-H3", prompt: text }, Array.from({ length: 10 }, (_, i) => image("reference_image", i))), /9 images/i);
});

test("rejects unsupported H3 actions and official-model audio toggles", () => {
  assert.throws(() => buildH3Video({ model: "MiniMax-H3", prompt: text, action: "edit" }, [video()]), /does not support.*edit/i);
  assert.throws(() => buildH3Video({ model: "MiniMax-H3", prompt: text, generate_audio: true }, []), /generate.audio/i);
});

test("builds Magi-2 generation and edit bodies", () => {
  assert.deepEqual(buildMagiVideo({ model: "magi-2", prompt: text }, []), {
    model: "magi-2",
    content: [{ type: "text", text }],
    duration: 5,
    ratio: "16:9",
    resolution: "1080p",
    generate_audio: true,
    seed: -1,
  });
  const edit = buildMagiVideo({
    model: "magi-2", prompt: "Replace the sky", action: "edit", duration: 12,
    ratio: "9:16", generate_audio: false, enhance_prompt: true, seed: 42,
  }, [video()]);
  assert.deepEqual(edit, {
    model: "magi-2",
    content: [
      { type: "text", text: "Replace the sky" },
      { type: "video_url", video_url: { url: "https://media.test/1.mp4" }, role: "reference_video" },
    ],
    duration: 12,
    ratio: "9:16",
    resolution: "1080p",
    generate_audio: false,
    enhance_prompt: true,
    seed: 42,
    omni_reference_task_type: "auto",
  });
});

test("enforces Magi-2 media and settings", () => {
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text, action: "extend" }, [video()]), /does not support.*extend/i);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text, action: "edit" }, [image()]), /edit.*reference video/i);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text, resolution: "720p" }, []), /1080p/i);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text, duration: 31 }, []), /duration/i);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text }, [
    image("first_frame"), video(),
  ]), /without other media/i);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text }, [
    image("last_frame"),
  ]), /last frame requires a first frame/i);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text }, Array.from({ length: 11 }, (_, i) => image("reference_image", i))), /10 reference images/i);
});

test("supports Magi-specific options and refuses unsupported ones", () => {
  assert.equal(buildMagiVideo({ model: "magi-2", prompt: text, enhance_prompt: false }, []).enhance_prompt, false);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text, seed: 4294967296 }, []), /seed/i);
  assert.throws(() => buildMagiVideo({ model: "magi-2", prompt: text, watermark: true }, []), /watermark/i);
});
