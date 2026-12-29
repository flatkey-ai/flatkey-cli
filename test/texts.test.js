import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { planImageRequest, planVideoRequest } from "../src/flatkey.js";
import { SERVER_VERSION } from "../src/server.js";

// What the README and the registry file say has to match the program.

const SKILL = "flatkey-image-video";
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const minor = (version) => version.split(".").slice(0, 2).join(".");
const picture = { url: "https://example.com/a.png", kind: "image" };
const clip = { url: "https://example.com/a.mp4", kind: "video", role: "reference_video" };
const takes = (model, options = {}) => {
  try {
    planVideoRequest({ model, prompt: "waves", ...options });
    return true;
  } catch {
    return false;
  }
};

test("the README's table of video models matches the program", async () => {
  const rows = (await read("README.md")).split("\n")
    .map((line) => /^\| `([^`]+)` \| ([^|]*\d[pPkK][^|]*) \| (\d+) to (\d+) \| (\d+|none) \| (\d+|none) \|$/.exec(line))
    .filter(Boolean);
  assert.equal(rows.length, 16);
  for (const [, model, resolutions, shortest, longest, pictures, clips] of rows) {
    const named = resolutions.split(", ");
    for (const resolution of ["480p", "720p", "768P", "1080p", "2K", "4k"]) {
      assert.equal(takes(model, { resolution }), named.includes(resolution), `${model} ${resolution}`);
    }
    const [from, to] = [Number(shortest), Number(longest)];
    for (const [duration, expected] of [[from - 1, false], [from, true], [to, true], [to + 1, false]]) {
      assert.equal(takes(model, { duration }), expected, `${model} ${duration} seconds`);
    }
    for (const [entry, most] of [[picture, pictures], [clip, clips]]) {
      const count = most === "none" ? 0 : Number(most);
      assert.equal(takes(model, { media: Array(count).fill(entry) }), true, `${model} ${count} ${entry.kind}`);
      assert.equal(takes(model, { media: Array(count + 1).fill(entry) }), false, `${model} ${count + 1} ${entry.kind}`);
    }
    const frames = [{ ...picture, role: "first_frame" }, { ...picture, role: "last_frame" }];
    assert.equal(takes(model, { media: frames.slice(0, 1) }), true, `${model} first frame`);
    assert.equal(takes(model, { media: frames }), !model.startsWith("grok"), `${model} last frame`);
    assert.equal(takes(model, { ratio: "9:16" }), !model.startsWith("kling"), `${model} ratio`);
  }
});

test("package.json, server.json and the program name the same version and server", async () => {
  const [pack, registry] = (await Promise.all([read("package.json"), read("server.json")])).map(JSON.parse);
  assert.equal(pack.version, SERVER_VERSION);
  assert.equal(registry.version, SERVER_VERSION);
  assert.equal(pack.mcpName, registry.name);
  // The registry takes at most 100 characters.
  assert.ok(registry.description.length <= 100);
});

test("the files for Gemini CLI name this version, the hosted address and the key", async () => {
  const [registry, gemini] = (await Promise.all([read("server.json"), read("gemini-extension.json")])).map(JSON.parse);
  const { url } = registry.remotes[0];
  assert.equal(gemini.version, SERVER_VERSION);
  assert.deepEqual(gemini.mcpServers, { flatkey: { httpUrl: url, headers: { Authorization: "Bearer ${FLATKEY_API_KEY}" } } });
  assert.deepEqual(gemini.settings.map((setting) => [setting.envVar, setting.sensitive]), [["FLATKEY_API_KEY", true]]);
});

test("the plugins name one version and the hosted address, and leave the key to the sign-in", async () => {
  const files = ["server.json", ".cursor-plugin/plugin.json", "mcp.json", ".claude-plugin/marketplace.json"];
  const [registry, cursor, cursorServers, market] = (await Promise.all(files.map((path) => read(path)))).map(JSON.parse);
  const [{ url, headers }] = registry.remotes;
  assert.equal(headers, undefined);

  assert.equal(cursor.variables, undefined);
  assert.deepEqual(cursorServers.mcpServers, { flatkey: { url } });
  await Promise.all([cursor.logo, cursor.mcpServers, `${cursor.skills}${SKILL}/SKILL.md`].map((path) => read(path)));

  const [entry] = market.plugins;
  const [plugin, servers] = (await Promise.all([".claude-plugin/plugin.json", ".mcp.json"]
    .map((path) => read(`${entry.source}/${path}`)))).map(JSON.parse);
  assert.equal(market.plugins.length, 1);
  assert.equal(plugin.name, entry.name);
  // A plugin gets a new version for a change to its skill alone, so only the first two numbers follow the server.
  assert.equal(plugin.version, cursor.version);
  assert.equal(minor(plugin.version), minor(SERVER_VERSION));
  assert.equal(plugin.description, entry.description);
  assert.deepEqual(servers.mcpServers, { flatkey: { type: "http", url } });
});

test("the skill has a valid head, and its examples and tables match the program", async () => {
  const skill = await read(`plugins/flatkey/skills/${SKILL}/SKILL.md`);
  const [, head] = /^---\n([\s\S]*?)\n---\n/.exec(skill);
  assert.equal(/^name: (.+)$/m.exec(head)[1], SKILL);
  assert.ok(/^description: (.+)$/m.exec(head)[1].length <= 1024);

  const [image, video] = [...skill.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]));
  assert.equal(planImageRequest(image).body.model, image.model);
  assert.equal(planVideoRequest(video).body.duration, video.duration);

  const rows = skill.split("\n")
    .map((line) => /^\| `([^`]+)` \| [^|]+ \| ([^|]*\d[pPkK]`[^|]*) \| (\d+) to (\d+) \| (?:(\d+) pictures, (\d+) clips|none) \|$/.exec(line))
    .filter(Boolean);
  assert.equal(rows.length, 5);
  for (const [, model, resolutions, shortest, longest, pictures, clips] of rows) {
    for (const [, resolution] of resolutions.matchAll(/`([^`]+)`/g)) assert.equal(takes(model, { resolution }), true, `${model} ${resolution}`);
    const [from, to] = [Number(shortest), Number(longest)];
    for (const [duration, expected] of [[from - 1, false], [from, true], [to, true], [to + 1, false]]) {
      assert.equal(takes(model, { duration }), expected, `${model} ${duration} seconds`);
    }
    for (const [entry, most] of [[picture, Number(pictures ?? 0)], [clip, Number(clips ?? 0)]]) {
      assert.equal(takes(model, { media: Array(most).fill(entry) }), true, `${model} ${most} ${entry.kind}`);
      assert.equal(takes(model, { media: Array(most + 1).fill(entry) }), false, `${model} ${most + 1} ${entry.kind}`);
    }
    const frames = [{ ...picture, role: "first_frame" }, { ...picture, role: "last_frame" }];
    assert.equal(takes(model, { media: frames }), true, `${model} frames`);
  }
});

test("the setup texts in the README are valid JSON and name the hosted address", async () => {
  const readme = await read("README.md");
  const blocks = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]));
  assert.equal(blocks.length, 5);
  const { remotes: [{ url }] } = JSON.parse(await read("server.json"));
  assert.deepEqual(blocks[0].mcpServers.flatkey, { url });
  assert.deepEqual(blocks[1].servers.flatkey, { type: "http", url });
  assert.equal(blocks[2].mcpServers.flatkey.url, url);
  assert.match(blocks[2].mcpServers.flatkey.headers.Authorization, /^Bearer sk-/);
  const commands = readme.split("\n").filter((line) => /^(claude|codex|gemini) mcp add .*https:/.test(line));
  assert.equal(commands.length, 4);
  assert.deepEqual(
    commands.filter((command) => !command.endsWith(` ${url}`)),
    [`codex mcp add flatkey --url ${url} --bearer-token-env-var FLATKEY_API_KEY`],
  );
});

test("both READMEs install the plugin with the same line, and the plugin's names its real files", async () => {
  const [readme, own, market] = await Promise.all(["README.md", "plugins/flatkey/README.md", ".claude-plugin/marketplace.json"].map((path) => read(path)));
  const line = `/plugin install ${JSON.parse(market).plugins[0].name} --marketplace flatkey-ai/flatkey-mcp`;
  for (const text of [readme, own]) assert.ok(text.includes(line));
  const files = [...own.matchAll(/\]\((\.mcp\.json|skills\/[^)]+)\)/g)].map((match) => match[1]);
  assert.equal(files.length, 2);
  await Promise.all(files.map((path) => read(`plugins/flatkey/${path}`)));
});
