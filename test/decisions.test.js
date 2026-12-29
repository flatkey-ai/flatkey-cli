import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { planTextRequest } from "../src/api.js";
import { parseArgv, runCommand } from "../src/cli.js";
import { normalizeModels } from "../src/models.js";

const model = "typesafe/jev-1.13";
const prompt = "Does the message ask for a receipt?";
const state = { message: "Please send me a receipt." };
const questions = {
  receipt: { type: "noul", instructions: prompt },
  topic: { type: "choice", instructions: "Choose the topic.", criteria: { sales: "Orders", billing: "Invoices" } },
  priority: { type: "score", instructions: "How urgent is it?", criteria: ["Low", "Medium", "High"] },
};

test("Jev has a dedicated command even when the remote catalog advertises openai", () => {
  const [entry] = normalizeModels({ data: [{ id: model, type: "text", supported_endpoint_types: ["openai"] }] });
  assert.equal(entry.protocol, "decisions");
  assert.equal(entry.command, "text decide");
  assert.equal(entry.cliSupported, true);
  for (const id of [model, "jev-1.13", "jev-1.13.0"]) {
    const request = planTextRequest({ model: id, state: "Send a receipt", prompt });
    assert.equal(request.url, "https://router.flatkey.ai/api/alpha/decisions");
    assert.deepEqual(request.body, { model, state: "Send a receipt", questions: { answer: { type: "noul", instructions: prompt } } });
  }
});

test("Jev previews and the text generate alias stay offline and do not expose the key", async () => {
  for (const args of [["decide"], ["generate", "--model", model]]) {
    const result = await runCommand(parseArgv(["text", ...args, "--prompt", prompt, "--state", JSON.stringify(state),
      "--api-key", "private-fixture", "--dry-run", "--json"]), { env: {}, fetch: () => assert.fail("network") });
    assert.equal(result.dryRun, true);
    assert.deepEqual(result.request.body.state, state);
    assert.equal(result.request.body.questions.answer.instructions, prompt);
    assert.ok(!JSON.stringify(result).includes("private-fixture"));
  }
});

test("preserves all three Jev answer types, numeric zero and usage, and saves the answers to JSON", async (t) => {
  const configDir = await mkdtemp(join(tmpdir(), "flatkey-decide-"));
  t.after(() => rm(configDir, { recursive: true, force: true }));
  const out = join(configDir, "result.json");
  const answers = {
    receipt: { type: "noul", noul: 0.99 },
    topic: { type: "choice", choice: "billing", confidence: 0.87 },
    priority: { type: "score", score: 0, legend: { 0: "Low", 1: "Medium", 2: "High" } },
  };
  const usage = { input_tokens: 90, output_tokens: 12 };
  const command = parseArgv(["text", "decide", "--state", JSON.stringify(state), "--questions", JSON.stringify(questions),
    "--base-url", "https://router.test", "--api-key", "fixture", "-o", out, "--json"]);
  let calls = 0;
  const result = await runCommand(command, { configDir, env: {}, fetch: async (url, init) => {
    ++calls;
    assert.equal(url, "https://router.test/api/alpha/decisions");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer fixture");
    assert.deepEqual(JSON.parse(init.body), { model, state, questions });
    return Response.json({ model, answers, usage });
  } });
  assert.equal(calls, 1);
  assert.deepEqual(result, {
    kind: "decision", model, answers, usage, status: "completed", state: "completed",
    output: out, outputFormat: "json", artifacts: [{ path: out }],
  });
  assert.deepEqual(JSON.parse(await readFile(out, "utf8")), answers);
});

test("invalid Jev flags, malformed criteria and missing answers produce actionable errors", async () => {
  for (const extra of [
    { state: "{unclosed", prompt }, { questions: "{}" }, { questions: "not-json" },
    { prompt, questions }, { prompt, max_tokens: 20 }, { prompt, protocol: "openai" },
    { questions: { x: { type: "box", instructions: prompt } } },
    { questions: { x: { type: "noul", instructions: "  " } } },
    { questions: { x: { type: "score", instructions: prompt, criteria: ["low"] } } },
    { questions: { x: { type: "choice", instructions: prompt, criteria: [] } } },
  ]) assert.throws(() => planTextRequest({ model, ...extra }), /Jev|state|questions|protocol/i);
  const command = parseArgv(["text", "decide", "--prompt", prompt, "--api-key", "fixture", "--json"]);
  await assert.rejects(runCommand(command, { env: {}, fetch: async () => Response.json({ answers: {} }) }),
    { code: "invalid_decision_response" });
  assert.throws(() => parseArgv(["text", "decide", "--model", "gpt-5.5", "--prompt", prompt]), /Jev/);
});
