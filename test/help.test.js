import assert from "node:assert/strict";
import { test } from "node:test";

import { getAiHelp, getCommandHelp, getHumanHelp } from "../src/help.js";

test("ai help teaches agents setup and command usage", () => {
  const help = getAiHelp();

  assert.match(help, /FLATKEY_API_KEY/);
  assert.match(help, /flatkey onboard --api-key/);
  assert.match(help, /flatkey image generate/);
  assert.match(help, /flatkey video generate/);
  assert.match(help, /flatkey video copy/);
  assert.match(help, /flatkey audio generate/);
  assert.match(help, /flatkey audio sfx/);
  assert.match(help, /flatkey audio music/);
  assert.match(help, /flatkey audio voices/);
  assert.match(help, /flatkey text generate/);
  assert.match(help, /flatkey text decide/);
  assert.match(help, /flatkey credits --json/);
  assert.match(help, /flatkey status --json/);
  assert.match(help, /flatkey models --json/);
  assert.match(help, /JSON mode/);
  assert.match(help, /Missing key/);
});

test("human help lists core commands", () => {
  const help = getHumanHelp();

  assert.match(help, /Usage: flatkey/);
  assert.match(help, /image generate/);
  assert.match(help, /models/);
  assert.match(help, /audio voices/);
  assert.match(help, /text generate/);
});

test("help describes shared output flags and the parameter families", () => {
  for (const [group, action] of [["text", "generate"], ["text", "decide"], ["image", "generate"],
    ["video", "generate"], ["video", "copy"], ["audio", "video-to-music"]]) {
    const help = getCommandHelp(group, action);
    for (const flag of ["--prompt-file", "--out ", "--output-format", "--json"]) assert.ok(help.includes(flag), flag);
    if (group === "video" || group === "audio") {
      assert.match(help, /--poll-interval/);
      assert.match(help, /--wait-timeout/);
    }
  }
  for (const flag of ["--system", "--temperature", "--top-p", "--stop", "--seed", "--reasoning-effort", "--max-completion-tokens"]) {
    assert.ok(getCommandHelp("text", "generate").includes(flag));
  }
  for (const flag of ["--ratio", "--response-format", "--output-compression"]) {
    assert.ok(getCommandHelp("image", "generate").includes(flag));
  }
  assert.match(getAiHelp(), /artifacts, output and outputFormat/);
});

test("command help covers each command and action", () => {
  for (const topic of [
    "onboard",
    "image",
    "image generate",
    "video",
    "video generate",
    "video copy",
    "video status",
    "video download",
    "audio",
    "audio generate",
    "audio sfx",
    "audio music",
    "audio video-to-music",
    "audio status",
    "audio download",
    "audio voices",
    "text",
    "text generate",
    "text decide",
    "credits",
    "status",
    "models",
    "version",
    "help",
  ]) {
    assert.match(getCommandHelp(...topic.split(" ")), /Usage: flatkey/);
  }
  assert.match(getCommandHelp("video", "generate"), /--resolution/);
  assert.match(getCommandHelp("video", "generate"), /--prompt-mode/);
  assert.match(getCommandHelp("audio", "video-to-music"), /--duration/);
  assert.match(getCommandHelp("audio", "download"), /--variant 0/);
  assert.match(getCommandHelp("text", "generate"), /--protocol/);
  assert.match(getCommandHelp("text", "decide"), /--questions/);
  assert.match(getCommandHelp("image", "generate"), /gemini-nano-banana-3/);
  assert.match(getCommandHelp("video", "generate"), /--generate-audio/);
  assert.match(getCommandHelp("video", "generate"), /768P.*2K.*MiniMax H3/);
  assert.match(getCommandHelp("video", "generate"), /first frames use adaptive/);
  assert.match(getCommandHelp("video", "generate"), /--no-wait/);
  for (const option of ["--action", "--audio-url", "--draft-task-id", "--return-last-frame", "--output-format", "--allow-route-dependent"]) {
    assert.ok(getCommandHelp("video", "generate").includes(option), option);
  }
  assert.match(getCommandHelp("models"), /--capabilities/);
  assert.match(getCommandHelp("video", "download"), /--last-frame/);
  for (const command of ["generate", "copy", "download"]) {
    const help = getCommandHelp("video", command);
    assert.match(help, /--output-format/);
    assert.match(help, /H\.264.*AAC/);
    assert.match(help, /original/);
  }
  assert.match(getCommandHelp("video", "status"), /--task-id/);
  assert.match(getCommandHelp("video", "download"), /-o/);
  assert.match(getCommandHelp("models"), /--pricing/);
  assert.match(getCommandHelp("video", "copy"), /--frame-ratio/);
  assert.match(getCommandHelp("video", "copy"), /--depth-resolution/);
  assert.match(getCommandHelp("image", "generate"), /--output-format/);
  assert.match(getCommandHelp("image", "generate"), /--frame-count/);
  assert.match(getCommandHelp("image", "generate"), /--frame-duration-ms/);
  assert.match(getCommandHelp("image", "generate"), /--complexity/);
});
