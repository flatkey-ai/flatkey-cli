import assert from "node:assert/strict";
import test from "node:test";

import {
  TextResponseError,
  buildTextRequest,
  extractTextResponse,
  resolveTextProtocol,
} from "../src/text.js";

test("auto selects native protocols only for models without OpenAI support", () => {
  assert.equal(resolveTextProtocol("glm-5.4"), "anthropic");
  assert.equal(resolveTextProtocol("GLM-5.3-FLASHX"), "anthropic");
  assert.equal(resolveTextProtocol("gemini-3.8-flash"), "gemini");
  assert.equal(resolveTextProtocol("gemini-4-neon"), "openai");
  assert.equal(resolveTextProtocol("custom-model"), "openai");
});

test("explicit protocol overrides automatic routing", () => {
  assert.equal(resolveTextProtocol("glm-5.4", "openai"), "openai");
  assert.equal(resolveTextProtocol("gpt-5.5", "anthropic"), "anthropic");
  assert.equal(resolveTextProtocol("gpt-5.5", "gemini"), "gemini");
  assert.throws(
    () => resolveTextProtocol("gpt-5.5", "responses"),
    (error) => error instanceof TextResponseError && error.code === "invalid_text_protocol",
  );
});

test("OpenAI request preserves the old default body and accepts explicit max tokens", () => {
  assert.deepEqual(buildTextRequest({ prompt: "headline" }), {
    protocol: "openai",
    path: "/v1/chat/completions",
    headers: {},
    body: {
      model: "gpt-5.5",
      messages: [{ role: "user", content: "headline" }],
    },
  });
  assert.equal(buildTextRequest({
    model: "gpt-6-sol", prompt: "headline", max_tokens: "256",
  }).body.max_tokens, 256);
  assert.equal(buildTextRequest({ prompt: "  keep whitespace  " }).body.messages[0].content, "  keep whitespace  ");
});

test("Anthropic request includes its required version and max tokens", () => {
  assert.deepEqual(buildTextRequest({ model: "glm-5.4", prompt: "hello" }), {
    protocol: "anthropic",
    path: "/v1/messages",
    headers: { "anthropic-version": "2023-06-01" },
    body: {
      model: "glm-5.4",
      max_tokens: 1024,
      messages: [{ role: "user", content: "hello" }],
    },
  });
  assert.equal(buildTextRequest({
    model: "glm-5.4", prompt: "hello", maxTokens: 2048,
  }).body.max_tokens, 2048);
});

test("Gemini request uses a path-safe model id and native generation config", () => {
  const request = buildTextRequest({
    model: "vendor/gemini 3.8",
    protocol: "gemini",
    prompt: "hello",
    max_tokens: 512,
  });
  assert.equal(request.path, "/v1beta/models/vendor%2Fgemini%203.8:generateContent");
  assert.deepEqual(request.headers, {});
  assert.deepEqual(request.body, {
    contents: [{ role: "user", parts: [{ text: "hello" }] }],
    generationConfig: { maxOutputTokens: 512 },
  });
});

test("request validation rejects blank values and invalid max tokens", () => {
  assert.throws(
    () => buildTextRequest({ prompt: "" }),
    (error) => error.code === "missing_text_prompt",
  );
  for (const value of [0, -1, 1.5, "many", true, "1e5"]) {
    assert.throws(
      () => buildTextRequest({ prompt: "x", max_tokens: value }),
      (error) => error.code === "invalid_max_tokens",
    );
  }
});

test("extracts OpenAI text from strings, blocks and legacy fallbacks", () => {
  assert.equal(extractTextResponse({
    choices: [{ message: { content: "answer" } }],
  }, "openai"), "answer");
  assert.equal(extractTextResponse({
    choices: [{ message: { content: [
      { type: "reasoning", text: "private" },
      { type: "text", text: "visible " },
      { type: "output_text", text: { value: "answer" } },
    ] } }],
  }), "visible answer");
  assert.equal(extractTextResponse({ output_text: "output" }), "output");
  assert.equal(extractTextResponse({ text: "legacy" }), "legacy");
});

test("extracts visible Anthropic blocks and skips thinking", () => {
  assert.equal(extractTextResponse({
    type: "message",
    content: [
      { type: "thinking", thinking: "hidden" },
      { type: "redacted_thinking", data: "hidden" },
      { type: "text", text: "first" },
      { type: "tool_use", text: "not an answer" },
      { type: "text", text: " second" },
    ],
  }), "first second");
});

test("extracts Gemini parts and skips thought parts", () => {
  assert.equal(extractTextResponse({
    candidates: [{ content: { parts: [
      { thought: true, text: "hidden" },
      { text: "first" },
      { text: " second" },
    ] } }],
  }), "first second");
});

test("surfaces response errors and missing visible output with stable codes", () => {
  assert.throws(
    () => extractTextResponse({ error: { code: "quota", message: "quota exhausted" } }),
    (error) => error.code === "quota" && /quota exhausted/.test(error.message),
  );
  assert.throws(
    () => extractTextResponse({ content: [{ type: "thinking", thinking: "hidden" }] }),
    (error) => error.code === "text_no_output",
  );
  assert.throws(
    () => extractTextResponse(null),
    (error) => error.code === "invalid_text_response",
  );
});
