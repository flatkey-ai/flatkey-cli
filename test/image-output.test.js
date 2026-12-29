import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { FlatkeyError } from "../src/api.js";
import { imageDimensions, imageExtension, prepareImageOutput } from "../src/image-output.js";

// A 16 × 16 blue image.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAI0lEQVR4nGNkYPjHQApgIUk1w6gG4gALkergYFQDMYDkUAIAaRMBPMpWW/QAAAAASUVORK5CYII=",
  "base64",
);
const gif = Buffer.from("GIF89a");
const missing = { ffmpegPath: "flatkey-missing-image-ffmpeg" };
const canConvert = spawnSync("ffmpeg", ["-version"], {
  windowsHide: true, stdio: "ignore", timeout: 5000, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
}).status === 0;
const conversion = { skip: canConvert ? false : "Requires FFmpeg" };

// A 16 × 10 image encoded as JPEG and as lossy and lossless WebP.
const jpeg = Buffer.from(
  "/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAHAQEBAAAAAAAAAAAAAAAAAAAFBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAAoAEAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AI4Av4p//9k=",
  "base64",
);
const vp8 = Buffer.from("UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoQAAoAAgA0JaACdLoAA5gA/vmTb/+QH/+QH/+QH/8gP+IXeyAwAA==", "base64");
const vp8l = Buffer.from("UklGRhwAAABXRUJQVlA4TA8AAAAvD0ACAAcQ0f/+ByKi/wEA", "base64");
const vp8x = Buffer.from("524946461600000057454250565038580a00000000000000030201ff0300", "hex");

test("image dimensions use the encoded PNG, GIF, JPEG and WebP headers without changing the input", () => {
  const pixel = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
  for (const [bytes, width, height] of [
    [png, 16, 16], [pixel, 1, 1], [jpeg, 16, 10], [vp8, 16, 10], [vp8l, 16, 10], [vp8x, 66052, 1024],
  ]) {
    const view = new Uint8Array([1, ...bytes, 2]).subarray(1, bytes.length + 1);
    assert.deepEqual(imageDimensions(view), { width, height });
    assert.deepEqual(Buffer.from(view), bytes);
  }
});

test("JPEG sizing skips fill, metadata and standalone markers before progressive SOF", () => {
  const progressive = Buffer.from("ffd8ffffe100040102ff01ffd1ffc2000b080400060001011100ffd9", "hex");
  assert.deepEqual(imageDimensions(progressive), { width: 1536, height: 1024 });
  for (const prefix of ["ffd8ffda", "ffd8ffd9", "ffd8ffe10000", "ffd8ffe10001", "ffd8ffe1ffff"]) {
    assert.equal(imageDimensions(Buffer.concat([Buffer.from(prefix, "hex"), progressive.subarray(13)])), undefined);
  }
});

test("invalid image lengths, dimensions and incomplete headers are ignored", () => {
  for (const bytes of [png, jpeg, gif, vp8, vp8l, vp8x]) {
    for (let length = 0; length < bytes.length; length++) {
      const result = imageDimensions(bytes.subarray(0, length));
      if (result) assert.deepEqual(result, imageDimensions(bytes));
    }
  }
  for (const [input, index, value] of [
    [png, 11, 12], [png, 12, 0], [png, 19, 0], [png, 20, 255], [vp8, 4, 12], [vp8, 16, 255],
    [vp8, 20, 1], [vp8, 23, 0], [vp8l, 20, 0], [vp8l, 24, 0xff], [vp8x, 16, 9],
  ]) {
    const broken = Buffer.from(input);
    broken[index] = value;
    assert.equal(imageDimensions(broken), undefined);
  }
  for (const input of [undefined, null, "", Buffer.from("GIF89a\0\0\0\0\0\0\0"), Buffer.alloc(10000, 0xff),
    Buffer.from("ffd8ffff", "hex"), Buffer.from("ffd8ffc0000b080400060002011100", "hex")]) {
    assert.equal(imageDimensions(input), undefined);
  }
});

test("image signatures distinguish still images, GIF revisions and unrelated bytes", () => {
  assert.equal(imageExtension(png), "png");
  assert.equal(imageExtension(new Uint8Array([0, 0xff, 0xd8, 0xff, 0xe0]).subarray(1)), "jpg");
  assert.equal(imageExtension(Buffer.from("RIFF1234WEBP")), "webp");
  for (const header of ["GIF87a", "GIF89a"]) assert.equal(imageExtension(Buffer.from(header)), "gif");
  for (const bytes of [Buffer.alloc(0), png.subarray(0, 7), Buffer.from("RIFF1234WAVE"), Buffer.from("GIF87b"),
    Buffer.from("gif-bytes"), Buffer.from([0xff, 0xd8]), Buffer.from("<html>")]) {
    assert.equal(imageExtension(bytes), undefined);
  }
});

test("matching, unspecified and unrecognized image bytes never invoke FFmpeg", async () => {
  for (const [input, format, extension] of [
    [png, undefined, "png"], [png, "png", "png"], [gif, "gif", "gif"], [jpeg, "JPEG", "jpg"],
    [jpeg, "jpg", "jpg"], [Buffer.from("unknown"), "png", undefined],
  ]) {
    const result = await prepareImageOutput(input, format, missing);
    assert.equal(result.extension, extension);
    assert.equal(result.bytes, input);
  }
});

test("incompatible GIF requests and unknown formats fail before conversion", async () => {
  for (const [bytes, format] of [[png, "gif"], [gif, "jpeg"], [gif, "webp"]]) {
    await assert.rejects(prepareImageOutput(bytes, format, missing), { code: "image_output_format_mismatch" });
  }
  await assert.rejects(prepareImageOutput(png, "svg", missing), { code: "invalid_output_format" });
});

test("a missing FFmpeg binary reports the recovery setting", async () => {
  await assert.rejects(prepareImageOutput(png, "jpeg", missing), (error) => {
    assert.ok(error instanceof FlatkeyError);
    assert.equal(error.code, "image_conversion_unavailable");
    assert.match(error.message, /FLATKEY_FFMPEG_PATH/);
    return true;
  });
});

test("FFmpeg converts PNG, JPEG and WebP in both directions and preserves dimensions", conversion, async () => {
  let bytes = png;
  for (const target of ["jpeg", "webp", "png", "webp", "jpg", "png"]) {
    const result = await prepareImageOutput(bytes, target);
    const extension = target === "jpeg" ? "jpg" : target;
    assert.equal(result.extension, extension);
    assert.equal(imageExtension(result.bytes), extension);
    bytes = result.bytes;
    assert.deepEqual(imageDimensions(bytes), { width: 16, height: 16 });
  }
});

test("corrupt input fails conversion without reporting a missing tool", conversion, async () => {
  await assert.rejects(prepareImageOutput(png.subarray(0, 12), "webp"), { code: "image_conversion_failed" });
});
