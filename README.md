# Flatkey MCP server

Make pictures and videos inside Claude, Codex, Cursor (now Grok Build), Gemini CLI, DeepSeek Harness or any other MCP client, with one Flatkey account.

| "Make a product photo of a matte black water bottle on wet stone, with thin mist and morning light." | "Now turn it into a 5-second video with a slow push-in." |
| :---: | :---: |
| <img src="docs/bottle.jpg" width="400" alt="A matte black water bottle on a wet stone, with mist behind it"> | <img src="docs/bottle.webp" width="400" alt="The same bottle in a short video, the camera moves slowly closer"> |

We made both through this server. Picture: `gpt-image-2.6-flare`. Video: `seedance-2.0-mini`.

Flatkey is an AI infrastructure platform with one API key for AI models and tools.

- **Picture models:** Nano Banana 3, GPT Image 2.6, Gemini image models, Seedream, Grok Imagine
- **Video models:** Seedance, Kling, Wan, HappyWan, MiniMax H3, Magi 2, Grok Imagine
- **One account and one prepaid balance** for all of them. You need no monthly plan. Prices: [flatkey.ai/pricing](https://flatkey.ai/pricing?utm_source=github&utm_medium=readme&utm_campaign=flatkey_mcp)

## Set up

First [create a Flatkey account](https://console.flatkey.ai/sign-up?redirect=/keys&utm_source=github&utm_medium=readme&utm_campaign=flatkey_mcp) and add credit. Then pick one of two ways:

| | Hosted by Flatkey | On your computer |
| --- | --- | --- |
| You install | nothing | Node.js 20 or newer |
| You sign in with | your Flatkey account, in the browser | an API key |
| Pictures and videos you give it | public https addresses | addresses and local files |
| Results | addresses | files on your disk, or addresses |

### Hosted by Flatkey

The address is `https://console.flatkey.ai/mcp` (Streamable HTTP). Add it to your app and sign in: the browser opens Flatkey, shows which app asks, and you allow it. You copy no key.

For every app you allow, Flatkey makes an API key of its own and names it after the app, for example `Claude Code (MCP)`. You find these keys on the [API Keys page](https://console.flatkey.ai/keys). Set a limit there, or delete a key to end the access of its app.

**Claude app.** Open Customize > [Connectors](https://claude.ai/customize/connectors), click **+ Add** and then **Add custom connector**. Enter the address above and click **Continue**. **Sign-in method** shows OAuth: leave it and click **Add**. Then connect and sign in. If Claude says "You already have a connector with this URL", remove the old one first.

**Claude Code**

```bash
claude mcp add --transport http --scope user flatkey https://console.flatkey.ai/mcp
```

Then type `/mcp` in Claude Code, pick `flatkey` and sign in. Or install the plugin, which brings the server and a [skill](plugins/flatkey/skills/flatkey-image-video/SKILL.md). With the skill, Claude plans a picture or a clip, names the price and asks before it spends anything:

```text
/plugin install flatkey --marketplace flatkey-ai/flatkey-mcp
```

**Grok Build, formerly Cursor** (`~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "flatkey": { "url": "https://console.flatkey.ai/mcp" }
  }
}
```

Then open Customize and sign in next to `flatkey`. In the terminal version, type `/mcps`, pick the server and press `i`.

**VS Code.** Run "MCP: Add Server" from the Command Palette, choose HTTP and enter the address. Or write it into `.vscode/mcp.json`:

```json
{
  "servers": {
    "flatkey": { "type": "http", "url": "https://console.flatkey.ai/mcp" }
  }
}
```

**Codex.** This command adds the server and opens the browser for the sign-in:

```bash
codex mcp add flatkey --url https://console.flatkey.ai/mcp
```

**Gemini CLI.** Add the server, then type `/mcp auth flatkey` in Gemini CLI and answer Yes:

```bash
gemini mcp add --transport http --scope user flatkey https://console.flatkey.ai/mcp
```

**DeepSeek Harness.** Install our plugin [dsh-flatkey-media](https://github.com/flatkey-ai/dsh-flatkey-media) and click Connect Flatkey.

**With an API key.** Scripts, servers and apps without a sign-in send a key in the `Authorization` header. [Create one](https://console.flatkey.ai/keys) first. It starts with `sk-`. Most apps read this form:

```json
{
  "mcpServers": {
    "flatkey": {
      "url": "https://console.flatkey.ai/mcp",
      "headers": { "Authorization": "Bearer sk-your-flatkey-key" }
    }
  }
}
```

Claude Code takes the key as `--header "Authorization: Bearer sk-your-flatkey-key"` at the end of the command above. Codex reads it from an environment variable, so it stays out of the settings file:

```bash
export FLATKEY_API_KEY=sk-your-flatkey-key
codex mcp add flatkey --url https://console.flatkey.ai/mcp --bearer-token-env-var FLATKEY_API_KEY
```

For Gemini CLI, this repository is also an extension. It asks for your key when you install it:

```bash
gemini extensions install https://github.com/flatkey-ai/flatkey-mcp
```

### On your computer

The npm package is [`@flatkey-ai/mcp`](https://www.npmjs.com/package/@flatkey-ai/mcp). It needs an [API key](https://console.flatkey.ai/keys).

**Claude Code**

```bash
claude mcp add flatkey -e FLATKEY_API_KEY=sk-your-flatkey-key -- npx -y @flatkey-ai/mcp
```

**Claude Desktop** (`claude_desktop_config.json`) and **Cursor** (`~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "flatkey": {
      "command": "npx",
      "args": ["-y", "@flatkey-ai/mcp"],
      "env": { "FLATKEY_API_KEY": "sk-your-flatkey-key" }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.flatkey]
command = "npx"
args = ["-y", "@flatkey-ai/mcp"]
env = { FLATKEY_API_KEY = "sk-your-flatkey-key" }
```

### Check that it works

Ask this first. It costs nothing:

> List the video models I can use on Flatkey and show my balance.

Then make something:

> Make a 16:9 product shot of a matte black water bottle on wet stone, and save it to ~/Pictures/bottle.png

> Turn ~/Pictures/bottle.png into a 5-second video with a slow push-in

## Tools

| Tool | What it does | Spends credits |
| --- | --- | --- |
| `generate_image` | Makes a picture from text, or edits and restyles the pictures in `reference_images`. GPT image models also make animated GIFs. | yes |
| `generate_video` | Makes a video from text, from a first frame, from a first and a last frame, or after reference pictures and videos. | yes |
| `get_video` | Looks up a video that was still rendering and returns it once it is ready. | no |
| `list_models` | Lists the models your key can use. Filter by `image`, `video`, `audio` or `text`. | no |
| `get_credits` | Shows your balance. | no |

An agent decides by itself how often it calls a tool. To cap what it can spend, set a limit on the key it uses: on the [API Keys page](https://console.flatkey.ai/keys) open the menu (⋯) of the key, choose Edit, switch off Unlimited Quota and enter an amount. After a sign-in, that key has the name of your app.

### Videos take a while

A 5-second clip usually takes 2 to 4 minutes, which is longer than many clients wait for a tool. So `generate_video` waits up to `wait_seconds` and then answers:

```json
{ "status": "processing", "task_id": "task_abc", "next": "Call get_video with task_id ..." }
```

The agent calls `get_video` with that number until `status` is `completed`. On your computer `wait_seconds` goes up to 280, on the hosted server up to 50.

### Which model runs

Name one with `model`, or leave it out. The server then picks a current model that takes the other options you passed, and the result says which one it was. A video without a `duration` is 5 seconds long. A video without a `resolution` is 720p, or the nearest one the model has.

### What each video model takes

An option that a model does not take is refused before the request is sent, so you never pay for a video that ignored it.

| Model | Resolutions | Seconds | Reference pictures | Reference videos |
| --- | --- | --- | --- | --- |
| `seedance-2.5` | 480p, 720p, 1080p | 4 to 30 | 30 | 10 |
| `seedance-2.5-flash` | 480p, 720p | 4 to 30 | 30 | 10 |
| `seedance-2.0` | 480p, 720p, 1080p, 4k | 4 to 15 | 9 | 3 |
| `seedance-2.0-fast` | 480p, 720p | 4 to 15 | 9 | 3 |
| `seedance-2.0-mini` | 480p, 720p | 4 to 15 | 9 | 3 |
| `kling-4.0` | 720p, 1080p | 3 to 30 | none | none |
| `kling-4.0-flash` | 720p, 1080p | 3 to 30 | none | none |
| `kling-4.5-preview` | 480p, 1080p | 3 to 45 | none | none |
| `wan3.0-video` | 480p, 720p, 1080p | 2 to 30 | 10 | 5 |
| `wan3.0-video-prime` | 480p, 720p, 1080p | 2 to 30 | 10 | 5 |
| `happywan` | 480p, 720p, 1080p | 2 to 45 | 50 | 10 |
| `happywan-prime` | 480p, 720p, 1080p | 2 to 45 | 50 | 10 |
| `MiniMax-H3` | 768P, 2K | 4 to 15 | 9 | 3 |
| `magi-2` | 1080p | 4 to 30 | 10 | 5 |
| `grok-imagine-video` | 480p, 720p | 1 to 15 | 7 | none |
| `grok-imagine-video-1.5` | 480p, 720p, 1080p | 1 to 15 | 14 | none |

- All of them take a `first_frame`. All but the Grok models also take a `last_frame` with it.
- Kling models take no `ratio` and no `generate_audio`.
- Reference videos cost extra: Seedance, Wan, HappyWan and MiniMax H3 also bill the seconds of the reference. Seedance first reserves credit for the longest reference the model accepts and gives back what was not used. See the guides for [Seedance](https://docs.flatkey.ai/guides/seedance), [Wan and HappyWan](https://docs.flatkey.ai/guides/wan-3) and [MiniMax H3](https://docs.flatkey.ai/guides/minimax-h3).

For pictures: Gemini image models take no `size`, `n`, `quality` or `output_format`, and Seedream models take no `n` or `quality`. Every picture model takes up to 5 reference pictures.

## Files and addresses

- The address of a finished picture or video is temporary, and anyone who has it can open it until it expires. Treat it as private, and save what you want to keep.
- On your computer, `save_to` (a file or a folder) keeps a copy. `FLATKEY_OUTPUT_DIR` keeps every result in one folder. Finished videos are always saved: where you asked, or in `~/flatkey-output`.
- Local files that you pass as a frame or a reference are uploaded to Flatkey's temporary storage first. Pictures can be png, jpg or webp, videos mp4 or mov.
- The hosted server reads no local files and has no `save_to`. If you only have a file, run the server on your computer.

Prompts, pictures and videos go to Flatkey and the model services it uses. The [privacy policy](https://flatkey.ai/privacy) says what is kept and for how long (section 9).

## Settings for the server on your computer

| Variable | Meaning |
| --- | --- |
| `FLATKEY_API_KEY` | Your Flatkey key. Required. |
| `FLATKEY_OUTPUT_DIR` | Save every result in this folder. Same as `--output-dir`. |
| `FLATKEY_BASE_URL` | Another API address, for tests. Default `https://router.flatkey.ai`. |

## Run it as a server for others

The same program can serve many people over Streamable HTTP. Every caller sends their own key as `Authorization: Bearer <key>`. The server has no key of its own and stores nothing between requests.

```bash
npx -y @flatkey-ai/mcp --http --port 3000
```

```bash
docker build -t flatkey-mcp . && docker run -p 3000:3000 flatkey-mcp
```

The tools answer at `POST /mcp`, the health check at `GET /health`.

## Development

```bash
npm ci
npm test
```

The tests start the real server over stdio and HTTP and talk to a small stand-in for the Flatkey API ([test/stand-in.js](test/stand-in.js)). They need no key and spend no credits.

## Look at the tools first

[![flatkey-ai/flatkey-mcp MCP server](https://glama.ai/mcp/servers/flatkey-ai/flatkey-mcp/badges/score.svg)](https://glama.ai/mcp/servers/flatkey-ai/flatkey-mcp)

On [Glama's page about this server](https://glama.ai/mcp/servers/flatkey-ai/flatkey-mcp) you can read what each of the five tools does and which score Glama gives their descriptions, before you install anything. You can also open the tools in Glama's [MCP Inspector](https://glama.ai/mcp/inspector). Glama is an independent directory of MCP servers.

## More

- [Guide in the Flatkey docs](https://docs.flatkey.ai/guides/flatkey-mcp)
- [flatkey.ai/mcp](https://flatkey.ai/mcp?utm_source=github&utm_medium=readme&utm_campaign=flatkey_mcp)
- Something does not work? Open an issue here, or write to support@flatkey.ai. Please never post your API key.

## License

[MIT](LICENSE)
