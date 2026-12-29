import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { planImageRequest } from "../src/api.js";
import { parseArgv, runCommand } from "../src/cli.js";
import { imageModelFamily } from "../src/models.js";

const prompt = "draw a cup";
const references = ["https://storage.test/first.jpg", "https://storage.test/second.png"];

test("rejects missing image flag values and invalid image counts before submission", () => {
  for (const flag of ["--prompt", "--n", "--size", "--quality", "--output"]) {
    assert.throws(() => parseArgv(["image", "generate", flag, "--dry-run"]), /Missing value/);
  }
  for (const model of ["gpt-image-2", "seedream-5-0", "grok-imagine-image", "gemini-nano-banana-3"]) {
    for (const n of ["garbage", "-2", "0", "1.5", "3x", "1e0", "9007199254740992"]) {
      assert.throws(() => planImageRequest({ model, prompt, n }), /--n/);
    }
  }
});

test("image plans require a nonblank prompt even with a reference image", () => {
  for (const model of ["gpt-image-2", "seedream-5-0", "grok-imagine-image", "gemini-nano-banana-3"]) {
    for (const value of [undefined, "", "   ", true]) {
      assert.throws(() => planImageRequest({ model, prompt: value, image_url: references }), /--prompt/);
    }
  }
});

test("image response format selects the native transport without changing the encoding", () => {
  for (const model of ["gpt-image-2", "seedream-5-0", "grok-imagine-image"]) {
    for (const image_url of [undefined, references]) {
      const options = { model, prompt, image_url, out: "pictures" };
      for (const response_format of ["b64_json", "url"]) {
        const { body } = planImageRequest({ ...options, response_format });
        assert.equal(body.response_format, response_format);
        assert.equal(body.temp_url, model === "gpt-image-2" ? response_format === "url" : undefined);
        assert.equal(body.output_format, undefined);
      }
      assert.throws(() => planImageRequest({ ...options, response_format: "png" }), /response.format/);
    }
  }
  assert.equal(planImageRequest({ model: "seedream-5-0", prompt, out: "pictures" }).body.response_format, "b64_json");
  assert.throws(() => planImageRequest({ model: "gemini-nano-banana-3", prompt, response_format: "b64_json" }), /--response-format/);
  assert.throws(() => planImageRequest({ prompt, response_format: "b64_json", temp_url: true }), /temp_url/);
});

test("GPT image compression preserves zero and requires a lossy output format", () => {
  for (const output_format of ["jpeg", "webp"]) {
    const options = { model: "gpt-image-2", prompt, output_format };
    for (const output_compression of ["0", "85", 100]) {
      assert.equal(planImageRequest({ ...options, output_compression }).body.output_compression, Number(output_compression));
    }
    for (const output_compression of ["", -1, 101, "3x", "1.5", "1e2"]) {
      assert.throws(() => planImageRequest({ ...options, output_compression }), /--output-compression/);
    }
  }
  for (const output_format of [undefined, "png", "gif"]) {
    assert.throws(() => planImageRequest({ prompt, output_format, output_compression: "50" }), /--output-format/);
  }
  for (const model of ["gemini-nano-banana-3", "grok-imagine-image", "seedream-5-0"]) {
    assert.throws(() => planImageRequest({ prompt, model, output_compression: "50" }), /--output-compression/);
  }
});

test("image ratios combine with resolution on Gemini and Grok Imagine generations and edits", () => {
  for (const image_url of [undefined, references]) {
    for (const flag of ["aspect", "ratio"]) {
      const options = { prompt, size: "2k", image_url, [flag]: "16:9" };
      const gemini = planImageRequest({ ...options, model: "gemini-nano-banana-3" });
      assert.deepEqual(gemini.body.generationConfig.imageConfig, { imageSize: "2K", aspectRatio: "16:9" });
      const grok = planImageRequest({ ...options, model: "grok-imagine-image-2.0" });
      assert.equal(grok.body.resolution, "2k");
      assert.equal(grok.body.aspect_ratio, "16:9");
      assert.equal(grok.body.size, undefined);
    }
  }
  const gemini = { prompt, model: "gemini-3-pro-image" };
  const grok = { prompt, model: "grok-imagine-image" };
  assert.deepEqual(planImageRequest({ ...gemini, size: "3:2", ratio: "3:2", aspect: "3:2" }).body.generationConfig.imageConfig, { aspectRatio: "3:2" });
  assert.equal(planImageRequest({ ...grok, aspect: "19.5:9" }).body.aspect_ratio, "19.5:9");
  for (const options of [gemini, grok]) {
    assert.throws(() => planImageRequest({ ...options, ratio: "1:1", aspect: "16:9" }), /--ratio.*--aspect/);
    assert.throws(() => planImageRequest({ ...options, ratio: "2K" }), /--ratio/);
  }
  assert.throws(() => planImageRequest({ ...gemini, size: "16:9", ratio: "1:1" }), /--size/);
  assert.throws(() => planImageRequest({ ...gemini, ratio: "19.5:9" }), /--ratio/);
  assert.throws(() => planImageRequest({ ...grok, ratio: "21:9" }), /--ratio/);
  for (const model of ["gpt-image-2", "seedream-5-0", "grok-2-image-1212"]) {
    assert.throws(() => planImageRequest({ model, prompt, aspect: "16:9" }), /--aspect/);
  }
});

test("Gemini image size and ratio restrictions follow the selected model", () => {
  const lite = { model: "gemini-3.1-flash-lite-image", prompt };
  assert.deepEqual(planImageRequest({ ...lite, size: "1K", aspect: "9:16" }).body.generationConfig.imageConfig, {
    imageSize: "1K", aspectRatio: "9:16",
  });
  assert.throws(() => planImageRequest({ ...lite, size: "2K" }), /--size/);
  assert.throws(() => planImageRequest({ ...lite, ratio: "4:5" }), /aspect ratio/);
  assert.throws(() => planImageRequest({ ...lite, size: "5:4" }), /aspect ratio/);
  const flash = { model: "gemini-2.5-flash-image", prompt };
  assert.deepEqual(planImageRequest({ ...flash, ratio: "3:4" }).body.generationConfig.imageConfig, { aspectRatio: "3:4" });
  assert.throws(() => planImageRequest({ ...flash, size: "1K" }), /--size/);
});

test("CLI image options reach the selected model in the offline request preview", async () => {
  const request = async (...args) => {
    const command = parseArgv(["image", "generate", "--prompt", prompt, "--dry-run", ...args]);
    return (await runCommand(command, { env: {}, fetch: () => { throw new Error("Unexpected request"); } })).request.body;
  };
  const gpt = await request("--model", "gpt-image-2", "--response-format", "b64_json", "--output-format", "webp", "--output-compression", "0");
  assert.equal(gpt.output_compression, 0);
  assert.equal(gpt.temp_url, false);
  assert.equal(gpt.response_format, "b64_json");
  const gemini = await request("--model", "gemini-nano-banana-3", "--size", "2K", "--aspect", "9:16");
  assert.deepEqual(gemini.generationConfig.imageConfig, { imageSize: "2K", aspectRatio: "9:16" });
  const grok = await request("--model", "grok-imagine-image", "--size", "1K", "--ratio", "16:9");
  assert.equal(grok.aspect_ratio, "16:9");
  assert.equal(grok.resolution, "1k");
});

test("GPT Image 2.6 enforces GIF frame and timing limits on generations and edits", () => {
  for (const model of ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"]) {
    for (const image_url of [undefined, references]) {
      const base = { model, prompt, image_url };
      assert.throws(() => planImageRequest({ ...base, frame_count: 8 }), /--output-format gif/);
      assert.throws(() => planImageRequest({ ...base, output_format: "png", frame_duration_ms: 100 }), /--output-format gif/);
      const gif = { ...base, output_format: "gif" };
      for (const count of [1, 17, "4.5", "9x"]) {
        assert.throws(() => planImageRequest({ ...gif, frame_count: count }), /frame count/);
      }
      for (const duration of [19, 2001, "99.3", "100ms"]) {
        assert.throws(() => planImageRequest({ ...gif, frame_duration_ms: duration }), /frame duration/);
      }
      for (const [frame_count, frame_duration_ms] of [[2, 20], [16, 2000]]) {
        const { body } = planImageRequest({ ...gif, frame_count, frame_duration_ms });
        assert.equal(body.frame_count, frame_count);
        assert.equal(body.frame_duration_ms, frame_duration_ms);
      }
    }
  }
});

test("routes only known image model families", () => {
  for (const [id, family] of [
    ["gpt-image-2.6", "gpt"], ["chatgpt-image-latest", "gpt"],
    ["nano-banana-pro-preview", "gemini"], ["gemini-3.1-flash-image-preview", "gemini"],
    ["gemini-nano-banana-3", "gemini"], ["google/gemini-nano-banana-3", "gemini"],
    ["dola-seedream-5-0-pro-260628", "seedream"], ["doubao-seedream-4-5", "seedream"],
    ["bytedance-seedream-5-0", "seedream"], ["bytedance/seedream-4-5", "seedream"],
    ["grok-imagine-image-2.0", "grok"], ["grok-2-image-1212", "grok"],
    ["gpt-5.5", undefined], ["gemini-3-pro", undefined], ["grok-4", undefined],
    ["grok-imagine-video", undefined], ["unknown-image", undefined],
  ]) assert.equal(imageModelFamily(id), family, id);
  assert.throws(() => planImageRequest({ model: "unknown-image", prompt }), { code: "unsupported_image_model" });
});

test("Seedream generates and edits on generations with ordered references", () => {
  const model = "seedream-5-0-pro";
  const text = planImageRequest({ model, prompt });
  assert.equal(new URL(text.url).pathname, "/v1/images/generations");
  assert.deepEqual(text.body, { model, prompt, response_format: "url", watermark: false });
  const edit = planImageRequest({ model, prompt, size: "2K", image_url: references, output_format: "png" });
  assert.equal(new URL(edit.url).pathname, "/v1/images/generations");
  assert.deepEqual(edit.body, { model, prompt, image: references, size: "2K", output_format: "png", response_format: "url", watermark: false });
  assert.throws(() => planImageRequest({ model, prompt, n: "2" }), /--n/);
  assert.throws(() => planImageRequest({ model, prompt, quality: "high" }), /--quality/);
  assert.throws(() => planImageRequest({ model, prompt, output_format: "gif" }), /--output-format/);
  assert.throws(() => planImageRequest({ model, prompt, temp_url: true }), /temp_url/);
  assert.throws(() => planImageRequest({ model: "seedream-4-5-251128", prompt, output_format: "png" }), /--output-format/);
});

test("Seedream leaves its mark out unless --watermark true asks for it", () => {
  const options = { model: "seedream-5-0", prompt };
  assert.equal(planImageRequest({ ...options, watermark: "true" }).body.watermark, true);
  assert.equal(planImageRequest({ ...options, watermark: "false" }).body.watermark, false);
  assert.throws(() => planImageRequest({ ...options, watermark: "maybe" }), /Allowed values: true, false/);
  for (const model of ["gpt-image-2.6-flare", "gemini-3.1-flash-image", "grok-imagine-image-2.0"]) {
    assert.throws(() => planImageRequest({ model, prompt, watermark: "false" }), /--watermark is only supported by Seedream/);
  }
});

test("a Seedream picture for a named file comes inside the answer, not by link", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-image-result-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const output = join(dir, "hero.jpg");
  const calls = [];
  const options = { model: "seedream-5-0", prompt, output, api_key: "test", json: true };
  const result = await runCommand({ group: "image", action: "generate", options }, {
    configDir: dir,
    env: {},
    fetch: async (url, init) => {
      calls.push([new URL(url).pathname, JSON.parse(init.body).response_format]);
      return Response.json({ data: [{ b64_json: bytes.toString("base64") }] });
    },
  });
  assert.deepEqual(calls, [["/v1/images/generations", "b64_json"]]);
  assert.deepEqual(result.artifacts, [{ path: output }]);
  assert.deepEqual(await readFile(output), bytes);
  assert.equal(result.response.data[0].b64_json, "<artifact omitted>");
  assert.equal(planImageRequest({ ...options, response_format: "url" }).body.response_format, "url");
});

test("Gemini requests carry the key in the headers, not in the address", () => {
  const request = planImageRequest({ apiKey: "secret-key", model: "gemini-3.1-flash-image", prompt });
  assert.equal(new URL(request.url).search, "");
  assert.equal(request.headers["x-goog-api-key"], "secret-key");
  assert.equal(request.headers.Authorization, "Bearer secret-key");
});

test("Gemini passes native image sizes and rejects unsupported generation controls", () => {
  const options = { model: "gemini-3-pro-image-preview", prompt };
  assert.equal(planImageRequest({ ...options, size: "2k" }).body.generationConfig.imageConfig.imageSize, "2K");
  assert.equal(planImageRequest({ ...options, size: "3:2" }).body.generationConfig.imageConfig.aspectRatio, "3:2");
  assert.throws(() => planImageRequest({ ...options, size: "unlimited" }), /--size/);
  assert.throws(() => planImageRequest({ ...options, quality: "high" }), /--quality/);
  assert.throws(() => planImageRequest({ ...options, n: "2" }), /--n/);
});

test("Nano Banana 3 and Gemini always ask for image output and preserve reference parts", () => {
  for (const model of ["gemini-nano-banana-3", "gemini-2.5-flash-image", "gemini-3.1-flash-lite-image"]) {
    const plan = planImageRequest({ model, prompt, apiKey: "test" });
    assert.equal(new URL(plan.url).pathname, "/v1beta/models/" + model + ":generateContent");
    assert.deepEqual(plan.body.generationConfig, { responseModalities: ["TEXT", "IMAGE"] });
    const edit = planImageRequest({ model, prompt, image_url: references, size: "16:9" });
    assert.deepEqual(edit.body.generationConfig, {
      responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9" },
    });
    assert.deepEqual(edit.body.contents[0].parts.slice(1).map(p => p.fileData.fileUri), references);
  }
  assert.equal(imageModelFamily("google/gemini-nano-banana-3"), "gemini");
  assert.equal(imageModelFamily("gemini-nano-bananagram"), undefined);
});

test("Grok uses native generation and separate single- and multi-image edits", () => {
  const model = "grok-imagine-image-2.0";
  const text = planImageRequest({ model, prompt, n: "2", size: "2K", quality: "medium" });
  assert.equal(new URL(text.url).pathname, "/v1/images/generations");
  assert.deepEqual(text.body, { model, prompt, n: 2, resolution: "2k", quality: "medium", response_format: "url" });
  const image = { type: "image_url", url: references[0] };
  const single = planImageRequest({ model, prompt, image_url: references[0] });
  assert.equal(new URL(single.url).pathname, "/v1/images/edits");
  assert.deepEqual(single.body, { model, prompt, image, response_format: "url" });
  const many = planImageRequest({ model, prompt, image_url: references });
  assert.deepEqual(many.body.images, [image, { type: "image_url", url: references[1] }]);
  const five = Array.from({ length: 5 }, (_, i) => `https://cdn.test/${i}.png`);
  assert.deepEqual(planImageRequest({ model, prompt, image_url: five }).body.images.map((entry) => entry.url), five);
  assert.throws(() => planImageRequest({ model, prompt, image_url: [...five, references[0]] }), /maximum 5/);
  assert.equal(planImageRequest({ model, prompt, quality: "auto" }).body.quality, undefined);
  assert.throws(() => planImageRequest({ model, prompt, size: "512x512" }), /size|resolution/i);
});

test("Grok preflight distinguishes legacy generation, Imagine edits and 2.0 quality", () => {
  const legacy = { model: "grok-2-image-1212", prompt };
  assert.deepEqual(planImageRequest(legacy).body, { ...legacy, response_format: "url" });
  assert.throws(() => planImageRequest({ ...legacy, image_url: references }), /reference images/i);
  assert.throws(() => planImageRequest({ ...legacy, size: "2K" }), /--size/);
  assert.throws(() => planImageRequest({ ...legacy, quality: "medium" }), /--quality/);
  const imagine = { model: "grok-imagine-image-pro", prompt, image_url: references, size: "1K" };
  assert.equal(planImageRequest(imagine).body.images.length, 2);
  assert.throws(() => planImageRequest({ ...imagine, quality: "low" }), /grok-imagine-image-2\.0/);
});

async function runImage(t, response, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), "flatkey-image-result-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const options = { model: "gemini-3.1-flash-image", prompt, out: dir, api_key: "test", json: true, ...extra };
  const run = () => runCommand({ group: "image", action: "generate", options }, {
    configDir: dir, env: {}, fetch: async () => Response.json(response),
  });
  return { dir, run };
}

test("image generation reports prompt and candidate blocks and empty responses", async (t) => {
  for (const [response, code, reason] of [
    [{ candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] }, "image_generation_blocked", /SAFETY/],
    [{ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } }, "image_generation_blocked", /PROHIBITED_CONTENT/],
    [{ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "no image" }] } }] }, "image_no_output", /no image/i],
    [{ data: [] }, "image_no_output", /no image/i],
    [{ data: "The model generated text only" }, "image_no_output", /no image/i],
    [{ data: [{ url: "data:image/png;base64," }] }, "image_no_output", /no image/i],
    [{ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "YQ==" } }] } }] }, "image_no_output", /no image/i],
  ]) {
    const { dir, run } = await runImage(t, response);
    await assert.rejects(run, (error) => error.code === code && reason.test(error.message));
    assert.deepEqual(await readdir(dir), []);
  }
});

test("Seedream base64 JPEG output uses the detected extension", async (t) => {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const { dir, run } = await runImage(t, { data: [{ b64_json: bytes.toString("base64") }] }, { model: "seedream-5-0-pro" });
  assert.deepEqual((await run()).artifacts, [{ path: join(dir, "image-01.jpg") }]);
});

test("concurrent auto-named JPEGs preserve existing images and number each new file", async (t) => {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const { dir, run } = await runImage(t, { data: [{ b64_json: bytes.toString("base64") }] }, {
    model: "seedream-5-0-pro",
  });
  const existing = join(dir, "image-01.jpg");
  await writeFile(existing, "original");
  const results = await Promise.all([run(), run()]);
  assert.deepEqual(results.map((result) => result.artifacts[0].path).sort(), [join(dir, "image-02.jpg"), join(dir, "image-03.jpg")]);
  assert.equal(await readFile(existing, "utf8"), "original");
});

test("one image in a later candidate succeeds and text parts do not consume output names", async (t) => {
  const url = "https://cdn.test/generated.jpg";
  const { run } = await runImage(t, { candidates: [
    { finishReason: "IMAGE_SAFETY", content: { parts: [] } },
    { finishReason: "STOP", content: { parts: [{ text: "here" }, { fileData: { fileUri: url, mimeType: "image/jpeg" } }] } },
  ] }, { out: undefined });
  assert.deepEqual((await run()).artifacts, [{ url }]);
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const second = await runImage(t, { candidates: [{ content: { parts: [
    { text: "here" }, { inline_data: { data: bytes.toString("base64"), mime_type: "image/jpeg" } },
  ] } }] });
  assert.deepEqual((await second.run()).artifacts, [{ path: join(second.dir, "image-01.jpg") }]);
  assert.deepEqual((await second.run()).artifacts, [{ path: join(second.dir, "image-02.jpg") }]);
  assert.deepEqual(await readFile(join(second.dir, "image-01.jpg")), bytes);
});
