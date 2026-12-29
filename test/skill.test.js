import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parseArgv, runCommand } from "../src/cli.js";

const skill = (await readFile(new URL("../skills/flatkey-media/SKILL.md", import.meta.url), "utf8")).replaceAll("\r\n", "\n");

test("the skill's header follows the Agent Skills format", () => {
  const header = skill.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";
  assert.match(header, /^name: flatkey-media$/m);
  const description = header.match(/^description: (.+)$/m)?.[1] ?? "";
  assert.ok(description.length > 0 && description.length <= 1024);
});

test("every image and video command in the skill previews offline", async () => {
  const commands = [...skill.matchAll(/```bash\n([\s\S]*?)```/g)]
    .flatMap(([, block]) => block.replace(/\\\n\s*/g, "").split("\n"))
    .filter((line) => /^flatkey (?:image|video) /.test(line));
  assert.ok(commands.length > 0);
  for (const command of commands) {
    const args = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, plain]) => quoted ?? plain).slice(1);
    const result = await runCommand(parseArgv([...args, "--dry-run"]), {
      fetch: () => assert.fail(`${command} sent a request`),
    });
    assert.equal(result.dryRun, true, command);
  }
});
