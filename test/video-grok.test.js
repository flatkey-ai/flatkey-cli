import assert from "node:assert/strict";
import { test } from "node:test";

import { buildGrokVideo } from "../src/video/grok.js";

const image = (url, role = "reference_image") => ({ kind: "image", role, url });
const video = (url) => ({ kind: "video", role: "reference_video", url });

test("builds Grok generation requests with native parameter names", () => {
  assert.deepEqual(buildGrokVideo({
    model: "grok-imagine-video-1.5",
    prompt: "a paper boat",
    duration: 6,
    ratio: "3:2",
    resolution: "1080P",
    generate_audio: false,
  }, []), {
    model: "grok-imagine-video-1.5",
    prompt: "a paper boat",
    duration: 6,
    aspect_ratio: "3:2",
    resolution: "1080p",
    generate_audio: false,
  });
});

test("maps Grok frames and references without truncating them", () => {
  assert.deepEqual(buildGrokVideo({
    model: "grok-imagine-video-1.5",
    prompt: "morph the scene",
  }, [
    image("https://cdn.test/first.png", "first_frame"),
    image("https://cdn.test/last.png", "last_frame"),
  ]), {
    model: "grok-imagine-video-1.5",
    prompt: "morph the scene",
    image: { url: "https://cdn.test/first.png" },
    last_frame: { url: "https://cdn.test/last.png" },
  });

  const references = Array.from({ length: 14 }, (_, index) => image(`https://cdn.test/${index}.png`));
  assert.deepEqual(buildGrokVideo({ model: "grok-imagine-video-1.5-lite" }, references).reference_images,
    references.map(({ url }) => ({ url })));
});

test("builds classic Grok edit and extension requests", () => {
  assert.deepEqual(buildGrokVideo({
    model: "grok-imagine-video",
    action: "edit",
    prompt: "make it snow",
  }, [video("https://cdn.test/source.mp4")]), {
    model: "grok-imagine-video",
    action: "edit",
    prompt: "make it snow",
    video: { url: "https://cdn.test/source.mp4" },
  });
  assert.deepEqual(buildGrokVideo({
    model: "grok-imagine-video",
    action: "extend",
    prompt: "pan out",
    duration: 5,
  }, [video("https://cdn.test/source.mp4")]), {
    model: "grok-imagine-video",
    action: "extend",
    prompt: "pan out",
    duration: 5,
    video: { url: "https://cdn.test/source.mp4" },
  });
});

test("enforces Grok model capabilities before submission", () => {
  const cases = [
    [{ model: "grok-imagine-video", prompt: "x", resolution: "1080p" }, [], /resolution/i],
    [{ model: "grok-imagine-video-1.5", action: "edit", prompt: "x" }, [video("https://cdn.test/s.mp4")], /only supported/i],
    [{ model: "grok-imagine-video", action: "edit", prompt: "x", duration: 4 }, [video("https://cdn.test/s.mp4")], /duration/i],
    [{ model: "grok-imagine-video", action: "edit", prompt: "x", generate_audio: false }, [video("https://cdn.test/s.mp4")], /audio/i],
    [{ model: "grok-imagine-video", action: "extend", prompt: "x", duration: 11 }, [video("https://cdn.test/s.mp4")], /duration/i],
    [{ model: "grok-imagine-video", prompt: "x" }, [image("https://cdn.test/a.png", "last_frame")], /last.frame/i],
    [{ model: "grok-imagine-video-1.5", prompt: "x" }, [image("https://cdn.test/a.png", "last_frame")], /first frame/i],
    [{ model: "grok-imagine-video-1.5", prompt: "x" }, [image("https://cdn.test/a.png", "first_frame"), image("https://cdn.test/b.png")], /cannot be combined/i],
    [{ model: "grok-imagine-video", prompt: "x" }, Array.from({ length: 8 }, (_, i) => image(`https://cdn.test/${i}.png`)), /maximum of 7/i],
    [{ model: "grok-imagine-video", prompt: "x", duration: 11 }, [image("https://cdn.test/a.png")], /maximum duration of 10/i],
    [{ model: "grok-imagine-video-1.5", prompt: "x", resolution: "1080p" }, [image("https://cdn.test/a.png")], /1080p/i],
    [{ model: "grok-imagine-video-1.5", prompt: "x", duration: 16 }, [], /duration/i],
    [{ model: "grok-imagine-video-1.5", prompt: "x", ratio: "7:5" }, [], /ratio/i],
    [{ model: "grok-imagine-video-1.5", prompt: "x" }, [video("https://cdn.test/s.mp4")], /action edit or extend/i],
  ];
  for (const [options, inputs, expected] of cases) {
    assert.throws(() => buildGrokVideo(options, inputs), expected);
  }
});

test("requires meaningful Grok inputs and edit parameters", () => {
  assert.throws(() => buildGrokVideo({ model: "grok-imagine-video-1.5" }, []), /prompt or image/i);
  assert.throws(() => buildGrokVideo({ model: "grok-imagine-video", action: "edit", prompt: "x" }, []), /source video/i);
  assert.throws(() => buildGrokVideo({ model: "grok-imagine-video", action: "extend" }, [video("https://cdn.test/s.mp4")]), /prompt/i);
  assert.throws(() => buildGrokVideo({ model: "grok-imagine-video", action: "remix", prompt: "x" }, []), /action/i);
  assert.throws(() => buildGrokVideo({ model: "grok-imagine-video-2", prompt: "x" }, []), /model/i);
});
