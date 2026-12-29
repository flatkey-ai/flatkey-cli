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

test("OpenAI orders the system message first and keeps explicit zeroes and repeated stops", () => {
  const { body } = buildTextRequest({
    prompt: "hello", system: "  stay concise  ", temperature: "0", top_p: ".75",
    stop: ["\n\n", " END", "尾", "done"], max_tokens: 32,
  });
  assert.deepEqual(body, {
    model: "gpt-5.5",
    messages: [{ role: "system", content: "  stay concise  " }, { role: "user", content: "hello" }],
    temperature: 0, top_p: 0.75, stop: ["\n\n", " END", "尾", "done"], max_tokens: 32,
  });
  assert.equal(buildTextRequest({ prompt: "x", temperature: 2 }).body.temperature, 2);
});

test("Anthropic keeps system and stop sequences outside messages and accepts one sampling option", () => {
  const base = { model: "glm-5.4", prompt: "hello" };
  assert.deepEqual(buildTextRequest({ ...base, system: "short", stop: "END", temperature: "1" }).body, {
    model: base.model, max_tokens: 1024, messages: [{ role: "user", content: "hello" }],
    system: "short", stop_sequences: ["END", "END"], temperature: 1,
  });
  assert.equal(buildTextRequest({ ...base, top_p: 0 }).body.top_p, 0);
  assert.deepEqual(buildTextRequest({ ...base, stop: ["A", "B"] }).body.stop_sequences, ["A", "B"]);
  assert.deepEqual(buildTextRequest({ ...base, model: "claude", protocol: "anthropic", stop: "END" }).body.stop_sequences, ["END"]);
  assert.throws(() => buildTextRequest({ ...base, top_p: "0", temperature: 0 }), /--temperature.*--top-p/);
  assert.throws(() => buildTextRequest({ ...base, temperature: "1.01" }), { code: "invalid_temperature" });
});

test("Gemini merges sampling with the token limit and uses a separate system instruction", () => {
  const base = { model: "gemini-3.8-flash", prompt: "hello", system: "short" };
  const stops = ["1", "2", "3", "4", "5"];
  const { body } = buildTextRequest({ ...base, max_tokens: 64, temperature: "2", top_p: "1", stop: stops });
  assert.deepEqual(body, {
    contents: [{ role: "user", parts: [{ text: "hello" }] }],
    systemInstruction: { parts: [{ text: "short" }] },
    generationConfig: { maxOutputTokens: 64, temperature: 2, topP: 1, stopSequences: stops },
  });
  assert.equal("generationConfig" in buildTextRequest(base).body, false);
  assert.deepEqual(buildTextRequest({ ...base, temperature: "0" }).body.generationConfig, { temperature: 0 });
});

test("OpenAI sends reasoning and completion controls without adding a legacy token limit", () => {
  for (const effort of ["none", "minimal", "low", "medium", "high", "xhigh"]) {
    const { body } = buildTextRequest({
      prompt: "hello", seed: "0", reasoning_effort: effort, max_completion_tokens: "128",
    });
    assert.deepEqual(body, {
      model: "gpt-5.5", messages: [{ role: "user", content: "hello" }],
      seed: 0, reasoning_effort: effort, max_completion_tokens: 128,
    });
  }
  assert.equal(buildTextRequest({ prompt: "x", seed: -22 }).body.seed, -22);
});

test("Gemini preserves signed integer seeds in generationConfig", () => {
  for (const seed of [0, "-22", Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]) {
    const { body } = buildTextRequest({ protocol: "gemini", prompt: "x", seed, max_tokens: 16 });
    assert.deepEqual(body.generationConfig, { seed: Number(seed), maxOutputTokens: 16 });
    assert.equal("seed" in body, false);
  }
});

test("protocols reject unsupported flags and conflicting completion limits before submission", () => {
  const build = (options) => buildTextRequest({ prompt: "x", ...options });
  assert.throws(() => build({ model: "glm-5.4", seed: 0 }), /--seed.*anthropic/i);
  for (const protocol of ["anthropic", "gemini"]) {
    assert.throws(() => build({ protocol, reasoning_effort: "none" }), /--reasoning-effort/);
    assert.throws(() => build({ protocol, max_completion_tokens: 1 }), /--max-completion-tokens/);
  }
  assert.throws(() => build({ max_tokens: 16, max_completion_tokens: 32 }), /--max-tokens.*--max-completion-tokens/);
  assert.throws(() => build({ maxTokens: 16, maxCompletionTokens: 32 }), { code: "conflicting_token_limits" });
});

test("invalid seed, reasoning and completion values fail without numeric rounding or coercion", () => {
  const build = (options) => buildTextRequest({ prompt: "x", ...options });
  for (const value of [true, null, [1], "", "1e2", 1.5, "1.5", "9007199254740993", NaN, Infinity]) {
    assert.throws(() => build({ seed: value }), { code: "invalid_seed" });
    assert.throws(() => build({ max_completion_tokens: value }), { code: "invalid_max_completion_tokens" });
  }
  for (const value of ["0", -1]) {
    assert.throws(() => build({ max_completion_tokens: value }), { code: "invalid_max_completion_tokens" });
  }
  for (const value of ["", true, "off", "max", "high-ish"]) {
    assert.throws(() => build({ reasoning_effort: value }), { code: "invalid_reasoning_effort" });
  }
});

test("text controls reject invalid numbers, empty strings and excessive stop sequences", () => {
  const build = (options) => buildTextRequest({ prompt: "x", ...options });
  for (const value of [true, false, null, [], "", " ", "1abc", "0x1", NaN, Infinity, "-0.1", 2.1]) {
    assert.throws(() => build({ temperature: value }), { code: "invalid_temperature" });
    assert.throws(() => build({ top_p: value }), { code: "invalid_top_p" });
  }
  assert.throws(() => build({ top_p: 1.01 }), { code: "invalid_top_p" });
  assert.throws(() => build({ system: " " }), { code: "missing_text_system" });
  for (const stop of [true, null, "", [], ["ok", ""], ["ok", false]]) {
    assert.throws(() => build({ stop }), { code: "invalid_stop" });
  }
  const five = ["a", "b", "c", "d", "e"];
  assert.throws(() => build({ stop: five }), /--stop.*4/);
  assert.throws(() => build({ protocol: "gemini", stop: [...five, "f"] }), /--stop.*5/);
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
