import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeModels } from "../src/models.js";

test("returns empty list for empty model registry responses", () => {
  assert.deepEqual(normalizeModels({ data: [] }), []);
  assert.deepEqual(normalizeModels({ models: [] }, "video"), []);
  assert.deepEqual(normalizeModels({}, "image"), []);
});

test("normalizes remote model arrays", () => {
  const models = normalizeModels({
    data: [
      { id: "img-x", type: "image" },
      { id: "vid-x", capabilities: ["video"] },
    ],
  });

  assert.deepEqual(models, [
    { id: "img-x", type: "image", source: "remote", cliSupported: false },
    { id: "vid-x", type: "video", source: "remote", cliSupported: false },
  ]);
});

test("normalizes OpenAI model list response from /v1/models", () => {
  const models = normalizeModels({
    object: "list",
    data: [
      { id: "gpt-5.5", object: "model" },
      { id: "seedance2", object: "model" },
      { id: "gpt-image-2", object: "model" },
      { id: "nano-banana-pro-preview", object: "model" },
    ],
  });

  assert.deepEqual(models, [
    { id: "gpt-5.5", type: "text", source: "remote", protocol: "openai" },
    { id: "seedance2", type: "video", source: "remote", cliSupported: true },
    { id: "gpt-image-2", type: "image", source: "remote", cliSupported: true },
    { id: "nano-banana-pro-preview", type: "image", source: "remote", cliSupported: true },
  ]);
});

test("lists a video-to-music model as audio although its name says video", () => {
  assert.deepEqual(normalizeModels({
    data: [{ id: "sonilo-video-to-music", object: "model", supported_endpoint_types: ["video-to-music"] }],
  }), [{ id: "sonilo-video-to-music", type: "audio", source: "remote", cliSupported: true, command: "audio video-to-music" }]);
});

test("distinguishes known adapters and flags unrecognized protocols in a future catalog", () => {
  const data = [
    { id: "glm-5.4", type: "text", supported_endpoint_types: ["anthropic"] },
    { id: "gemini-3.8-flash", type: "text", supported_endpoint_types: ["gemini"] },
    { id: "new-model", type: "text", supported_endpoint_types: ["new-protocol"] },
    { id: "gemini-nano-banana-3", object: "model", supported_endpoint_types: ["gemini"] },
    { id: "kling-4.5-preview", object: "model" },
    { id: "sonilo-video-to-music", object: "model" },
  ];
  assert.deepEqual(normalizeModels({ data }).map(m => [m.type, m.cliSupported, m.protocol]), [
    ["text", true, "anthropic"], ["text", true, "gemini"], ["text", false, "openai"],
    ["image", true, undefined], ["video", true, undefined], ["audio", true, undefined],
  ]);
});
