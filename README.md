# Flatkey CLI

[![npm version](https://img.shields.io/npm/v/@flatkey-ai/cli.svg)](https://www.npmjs.com/package/@flatkey-ai/cli)
[![npm downloads](https://img.shields.io/npm/dm/@flatkey-ai/cli.svg)](https://www.npmjs.com/package/@flatkey-ai/cli)
[![Publish npm](https://github.com/flatkey-ai/flatkey-cli/actions/workflows/npm-publish.yml/badge.svg)](https://github.com/flatkey-ai/flatkey-cli/actions/workflows/npm-publish.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Creative generation from the terminal for media teams and AI agents. Generate images, videos, audio, and text through one Flatkey credit balance.

[Flatkey](https://flatkey.ai/?utm_source=github&utm_medium=readme&utm_campaign=flatkey_cli) is an AI infrastructure platform with one API key for AI models and tools: images (Nano Banana 3, GPT Image 2.6), video (Seedance 2.5, Kling 4.0, Wan 3.0) and text (Gemini, DeepSeek, Qwen, Kimi, GLM).

Languages: [English](README.md) | [简体中文](docs/readme/README.zh-CN.md) | [日本語](docs/readme/README.ja-JP.md)

Website: [flatkey.ai](https://flatkey.ai/?utm_source=github&utm_medium=readme&utm_campaign=flatkey_cli)

```bash
npm install -g @flatkey-ai/cli
flatkey login

flatkey image generate --prompt "editorial cover, neon city at dawn" -o cover.png
flatkey video generate --prompt "cinematic product launch clip" -o launch.mp4
flatkey audio generate --prompt "你好，这是 Flatkey 的配音测试" -o speech.mp3
flatkey models --json
flatkey credits --json
```

## Why Flatkey CLI

- One CLI for image, video, audio, and text generation.
- One `FLATKEY_API_KEY`, one credit balance.
- Agent-friendly JSON mode with clean stdout.
- Local output support with `--output` / `-o`.
- Cross-platform npm package for macOS, Linux, and Windows.
- Cool terminal progress animation for human runs; disabled in `--json` mode.

## Product Comparison

Flatkey is built for media teams that want programmatic generation without paying a premium for a closed creative suite or waiting in long queues. Higgsfield is strong for creator-facing workflows, and Dreamina/Jimeng has good ByteDance video models, but both can become expensive or slow once the workflow moves from manual creation to repeated AI-agent testing. In our testing, Dreamina/Jimeng video generation can wait up to 5 hours during peak time, which makes one-by-one prompt iteration impractical.

| Need | Flatkey | Higgsfield | Dreamina / Jimeng |
| --- | --- | --- | --- |
| Cost for repeat testing | Most models are listed at least 20% below their official price. You pay per use, without a subscription. Current prices: [flatkey.ai/models](https://flatkey.ai/models?utm_source=github&utm_medium=readme&utm_campaign=flatkey_cli). | Credit packages can be expensive once premium video/image models are used heavily. | Subscription credits can be cheaper in some local workflows, but API-style automation usually has plan and region constraints. |
| Programmatic access | First-class CLI and API-router workflow. Designed for agents, scripts, and batch testing. | Strong product UI for creators; CLI-style automation is not the primary product promise. | CLI/API access is gated behind higher-tier setup in many workflows, not the default creator entry path. |
| Queue / iteration speed | Built for fast CLI retries, `--dry-run`, local outputs, and unified model routing. | Good for polished creator workflows, but heavy credit usage makes broad testing costly. | Peak-time queues can block video iteration; we have observed waits up to 5 hours for a single video generation test. |
| Modalities | Image, video, TTS, SFX, music, text, credits, status, and model discovery behind one Flatkey key. | Strong image/video creator stack and media tooling. | Strong ByteDance image/video models, especially Seedance/Dreamina-style workflows. |
| Agent ergonomics | `--json`, `--output/-o`, `--dry-run`, `models`, `audio voices`, and predictable stdout/stderr. | More oriented around human creative workflows. | More oriented around app/product workflow than simple agent protocol. |
| Best fit | Media teams building repeatable generation pipelines and AI-agent workflows. | Creators who want a polished visual production suite. | Teams already deep in CapCut/Dreamina/Jimeng ecosystem and willing to accept plan/queue tradeoffs. |

In short: use Flatkey when the job is repeated media generation, cost-sensitive testing, and AI-agent automation. Use creator suites when you want their native editing UI more than a programmable router.

## Install

```bash
npm install -g @flatkey-ai/cli
```

Run without installing:

```bash
npx @flatkey-ai/cli help --ai
```

Check local version:

```bash
flatkey --version
flatkey -v
```

## Auth

Recommended: sign in through the Flatkey console:

```bash
flatkey login
```

`flatkey login` opens a browser authorization page, waits for approval, then saves the CLI API key and account metadata in your local Flatkey config. After login, check the active auth state:

```bash
flatkey auth status
flatkey status --json
```

If your terminal cannot open a browser automatically, print the approval URL and open it yourself:

```bash
flatkey login --no-open
```

For staging or self-hosted console testing:

```bash
flatkey login --console-url https://console.flatkey.ai
```

To remove the saved API key:

```bash
flatkey logout
```

Alternative: use an environment variable:

```bash
export FLATKEY_API_KEY=<key>
```

Or save a manually created key locally:

```bash
flatkey onboard --api-key <key>
```

Create a key at [console.flatkey.ai/keys](https://console.flatkey.ai/keys), then pass it with `--api-key`.

## Commands

For live image and video generation, the CLI selects a model from your account's catalog that supports the requested options. Pass `--model` to use a specific model ID and skip the catalog lookup.

### Files and JSON results

Use `--prompt` for a short instruction or `--prompt-file brief.txt` for a UTF-8 file. Use `-o` (or `--output`) to name a file and `--out` to choose a directory. Choose one destination per command. Directory output uses numbered names such as `text-01.md`, `image-01.jpg` and `video-01.mp4`. Additional files from one named export use a suffix such as `cover-02.png`.

```bash
flatkey text generate --prompt "Write a short product description" --output-format md --out ./results --json
flatkey image generate --prompt "A ceramic bowl on a table" --output-format png --out ./results --json
flatkey video generate --prompt "Slow pan across a tabletop" --output-format mp4 --out ./results --json
```

| Command | Local formats | Without a destination |
| --- | --- | --- |
| `text generate` | `txt`, `md`, `json` | Prints the answer. A JSON file contains a `text` field. |
| `text decide` | `json` | Prints the answers object. |
| `image generate` | `png`, `jpeg`, `webp`, GPT Image 2.6 `gif` | Preserves a remote link when available. Inline images and explicit format requests are saved under `flatkey-output`. |
| `video generate`, `copy`, `download` | `mp4`, `mov`, `original` | Saves under `flatkey-output`. |
| `audio video-to-music`, `download` | `mp3`, `m4a`, `wav` | Saves under `flatkey-output`. |

`--output-format` controls the file. When omitted, the CLI uses a recognized filename extension such as `.md`, `.jpg` or `.mov`. For `video download --last-frame`, choose PNG, JPEG or WebP.

`--json` writes a single result object to stdout. Generation and task results include `kind`, `model`, `status`, `state`, `artifacts`, `output` and `outputFormat`. Read `state` for a common value (`pending`, `completed`, `failed` or `unknown`) and `status` for task-specific detail. Each artifact has a `path` or `url`. The first local path is also in `output`. The path and format are `null` when unavailable. Text and decisions retain `text` or `answers`.

For example, a text command with `--out ./results --json` returns these fields alongside the provider response.

```json
{"kind":"text","model":"gpt-5.5","status":"completed","state":"completed","text":"Hello","artifacts":[{"path":"results/text-01.txt"}],"output":"results/text-01.txt","outputFormat":"txt"}
```

Asynchronous tasks include a `taskId`. A pending result has an empty `artifacts` list. Use `--no-wait` to return on acceptance or set `--wait-timeout 600 --poll-interval 5` in whole seconds to control automatic polling for video and soundtrack jobs. Resume with the same ID if a download fails.

### Generate Image

```bash
flatkey image generate \
  --prompt "magazine cover, reflective typography, studio lighting" \
  --model gpt-image-2 \
  -o cover.png
```

Pass a local reference with `--file` or a remote reference with `--image-url`. When HEAD cannot verify a signed URL, the CLI checks up to the first 64 KiB with GET.

| Image model | Endpoint with references | Reference format |
| --- | --- | --- |
| GPT Image | `/v1/images/edits` | `images[].image_url` |
| Gemini image (including Nano Banana) | `/v1beta/models/{model}:generateContent` | `fileData` parts with the URL and MIME type. |
| Seedream | `/v1/images/generations` | An `image` array of URLs. With `-o` or `--out`, the default response includes the image bytes. Seedream 5 supports native PNG and JPEG. Use `--watermark true` for a visible mark. |
| Grok Imagine | `/v1/images/edits` | One `image` object or an `images` array. Up to three references work in every request. A fourth or fifth may be refused. |

`grok-2-image-1212` generates images from text. For Grok edits, choose an Imagine model. To set `--quality`, use `grok-imagine-image-2.0` with `low`, `medium`, or `auto`.

On Gemini and Grok Imagine, use `--ratio 16:9` (alias `--aspect`) with a supported resolution such as `--size 1K`. Gemini 2.5 Flash Image accepts an aspect ratio alone. GPT Image, Seedream and Grok support `--response-format url` or `b64_json` for API transport. Use `--output-compression 85` for a GPT Image JPEG or WebP.

The CLI detects the returned format from the bytes. If the requested still format differs, it uses FFmpeg locally. When conversion fails, the CLI preserves the original with a new name and reports `error.originalPath`. Saved images include `width` and `height` when available. If a model returns different dimensions from an explicit `WIDTHxHEIGHT` request, the CLI reports a warning and preserves the full frame.

If Gemini blocks the request or returns no image, the CLI exits with a nonzero status. With `--json`, stderr includes `error.code` (`image_generation_blocked` or `image_no_output`).

Animated GIFs (GPT Image 2.6):

```bash
flatkey image generate \
  --prompt "a paper crane folding itself, soft studio light" \
  --model gpt-image-2.6-flare \
  --output-format gif \
  --frame-count 9 \
  --frame-duration-ms 200 \
  --quality high \
  --complexity low \
  -o crane.gif
```

GPT Image accepts `png`, `jpeg`, `webp`, or `gif`. For a GPT Image 2.6 animation, use `--output-format gif`, `--frame-count` (2–16), `--frame-duration-ms` (20–2000), `--quality`, and `--complexity`. Saved files use the requested format's extension, such as `flatkey-output/image-01.gif`.

Upload a local image and get a temporary signed URL:

```bash
flatkey image upload --file ./reference.png
```

For Nano Banana 3, use `--model gemini-nano-banana-3`. The CLI requests image output through Gemini's native API and accepts local or remote reference images.

### Generate Video

Inspect the video models in your account before choosing a model. `--capabilities` adds the available actions, inputs, generation durations, resolutions, and model-specific options. Add `--pricing` to include public PLG rates.

```bash
flatkey models --type video --capabilities --pricing --json

flatkey video generate \
  --model seedance-2.5 \
  --prompt "8 second cinematic product reveal, glossy black background" \
  --duration 8 \
  --ratio 16:9 \
  --resolution 720p \
  -o launch.mp4
```

The CLI validates each model's actions, media roles, duration, aspect ratio, resolution, and flags before submission. Your account catalog determines which models you can use, including `grok-imagine-video-1.5-lite` and `minimax-h3-gpu-uncensored`.

| Family | CLI support |
| --- | --- |
| Seedance 2.0 / 2.5 | Generate 4–15s clips on base 2.0 and 4–30s clips on base 2.5 with ordered image, video, and audio references. Both support edit. Base 2.5 also supports extend, 480p drafts, 1080p final rendering, explicit MOV output, and up to 4K. |
| Wan 3.0 / HappyWan | Generate or edit with references or boundary frames. Wan generates 2–30s clips and HappyWan 2–45s clips. An edit follows the source duration. HappyWan supports last-frame retrieval. |
| Kling 4.0 | Generate 3–30s clips at 720p or 1080p from a prompt, optional first frame, and optional last frame. |
| Kling 4.5 Preview | `kling-4.5-preview` generates 3–45s clips at 480p or 1080p (default). Supply opening and optional closing frames, or use `--prompt-mode director` or `precision` for text-only generation. |
| Grok Imagine Video | Generate clips up to 15s from text, a first frame, or reference images. The original model also supports video edit and 2–10s extensions. Grok 1.5 may refuse a last frame. |
| MiniMax H3 | Generate with per-variant validation. `MiniMax-H3` accepts 4–15s at 768P or 2K. The `uncensored` variants have their own limits: 2–15s, or exactly 5, 10 or 15s. |
| Magi-2 | Generate 4–30s clips at 1080p with prompt enhancement, seed and audio controls. For `--action edit`, supply a reference video. Magi-2 uses automatic reference mode. |

Use `--image` or repeatable `--file` for local images. Local image and MP4/MOV files are uploaded before submission, and reference order is preserved. Use `--video-url` for a remote video and `--audio-url` for remote audio. Audio references currently accept URLs only. `--first-frame` and `--last-frame` designate boundary images and cannot be mixed with ordinary references on models that keep those input modes separate.

`video generate`, `video copy`, and `video download` save MP4 with H.264 video by default. Existing audio is AAC; a silent result stays silent. A compliant MP4 is verified and saved without rewriting it. A compliant MOV is remuxed to MP4, and only incompatible streams are transcoded. Remuxing, transcoding, and complex container checks require `ffmpeg` and `ffprobe` on `PATH`; set `FLATKEY_FFMPEG_PATH` and `FLATKEY_FFPROBE_PATH` to use explicit executable paths.

Use `--output-format original` to keep the generated MP4 or MOV unchanged. Use `--output-format mov` for an explicit MOV result. These format controls apply to generation, copy, and task downloads. When `-o` is supplied, its extension must match the requested format. A last frame remains a separate image file.

```bash
flatkey video generate --model seedance-2.5 --prompt "Slow dolly in" -o clip.mp4
flatkey video download "$task_id" --output-format original --out ./original
```

```bash
flatkey video generate \
  --model seedance-2.5 \
  --action edit \
  --file input.mp4 \
  --prompt "Keep the subject and add drifting fog" \
  --dry-run --json

flatkey video generate \
  --model grok-imagine-video \
  --action extend \
  --file input.mp4 \
  --prompt "Continue the camera move" \
  --duration 5 \
  --dry-run --json
```

Some settings don't work in every request. Seedance may ignore the camera lock or the last frame. Grok may refuse audio settings, more than seven reference images, or a closing frame with Grok 1.5. Automatic selection prefers a model without these limits. Check `--dry-run --json` for `warnings`. To send a flagged combination anyway, add `--allow-route-dependent`. The setting may then be ignored, or the request refused.

When `ffprobe` is available, the CLI checks local clip lengths before uploading. Wan 3.0 accepts 1–15s per clip, up to 15s of input and 30s of combined input and output. HappyWan accepts 2–45s per clip, up to 45s of input. A Seedance 2.0 edit takes a 2–15s source. Its default output length follows the source rounded to whole seconds, with a 4s minimum and a 5s fallback when the length is unknown.

Seedance 2.5 can generate a 480p draft. Rendering a completed draft starts a separate 1080p task with the original settings. The CLI prints the next command and exposes its arguments in `renderArgs` in JSON. For last-frame requests, use `lastFrameArgs`.

```bash
flatkey video generate --model seedance-2.5 --draft --prompt "Slow dolly in" --json
draft_task_id="task_..."
flatkey video generate --model seedance-2.5 --draft-task-id "$draft_task_id" -o final.mp4
```

Request and download a final frame when the selected model supports it.

```bash
flatkey video generate --model happywan --prompt "A paper boat crosses a pond" --return-last-frame --no-wait --json
task_id="task_..."
flatkey video download "$task_id" --last-frame -o final-frame.jpg
```

### Copy Video

Recreate a local 5-15 second video using a generated Depth Anything V2 video
reference:

```bash
flatkey video copy \
  --source input.mp4 \
  --frame-ratio 80 \
  --depth-resolution 480p \
  -o result.mp4
```

`video copy` preserves the source duration by default and rounds it to the nearest whole second for the generation request. The source and requested duration must be between 5 and 15 seconds. Depth processing uses a platform runtime downloaded by the CLI. Runtime distribution is configured through `FLATKEY_VIDEO_RUNTIME_BASE_URL` until the Flatkey runtime release channel is published. The generated depth video is uploaded as the primary motion reference. If the selected model cannot fetch video references, the CLI falls back to three depth keyframes and reports `depth-keyframes-fallback` in JSON output.

### Resume a video task

Use `--no-wait` with `video generate` or `video copy` to return the `taskId` as soon as an asynchronous task is accepted. If the CLI already has a task ID, timeouts and failures include it as `error.taskId` in JSON. Use the same ID to check a queued task and download its completed output in the requested format without starting another generation task.

```bash
flatkey video generate --prompt "slow camera pan" --no-wait --json
task_id="task_..."
flatkey video status "$task_id" --json
flatkey video download --task-id "$task_id" -o launch.mp4 --json
```

### Generate Audio

Text to speech:

```bash
flatkey audio generate \
  --prompt "你好，这是 Flatkey 网关的语音测试。" \
  --voice-id EXAVITQu4vr4xnSDxMaL \
  --model eleven_multilingual_v2 \
  --stability 0.5 \
  --similarity-boost 0.75 \
  --style 0 \
  -o speech.mp3
```

List voices:

```bash
flatkey audio voices --json
```

Sound effects:

```bash
flatkey audio sfx \
  --prompt "glass shattering on the floor" \
  --duration 3 \
  -o sfx.mp3
```

Music:

```bash
flatkey audio music \
  --prompt "calm ambient piano, sad mood" \
  --music-length-ms 10000 \
  -o music.mp3
```

### Score a video with Sonilo

Supply one local MP4 or MOV with `--file` or a remote clip with `--video-url`. Set `--duration` to the clip length in seconds, up to 3600. The minimum billed duration is 10 seconds per variant. Choose `--output-format mp3`, `m4a` or `wav`. The default is one MP3.

```bash
flatkey audio video-to-music --file clip.mp4 --duration 12.5 --preserve-speech --ducking --no-wait --json
flatkey audio status TASK_ID --json
flatkey audio download TASK_ID --variant 0 -o score.mp3
```

Use the returned `taskId` for both commands. Omit `--no-wait` to poll and download automatically. `--variants` accepts 1–10. Downloads include all tracks unless you select a zero-based `--variant`. You can also start this workflow with `audio music --model sonilo-video-to-music`.

### Generate Text

`--protocol auto` selects Anthropic Messages for `glm-5.4` and `glm-5.3-flashx`, Gemini for `gemini-3.8-flash`, and Chat Completions for other chat models. Set `--protocol anthropic`, `gemini` or `openai` to override this choice. `--max-tokens` sets the output limit. Messages defaults to 1024.

Use `--system` for instructions and repeat `--stop` for multiple stop sequences. `--temperature` accepts 0–2 and `--top-p` accepts 0–1. For Anthropic, choose one and keep temperature at or below 1. OpenAI and Gemini accept `--seed`. OpenAI also accepts `--reasoning-effort` and `--max-completion-tokens`. Choose one token limit. Models can restrict or ignore sampling options. Use `--dry-run --json` to inspect the native request.

```bash
flatkey text generate \
  --prompt "write 5 sharp headlines for a creator tool launch" \
  --model gpt-5.5 \
  -o headlines.txt
```

### Evaluate input with Jev

`text decide` sends text or JSON to [Jev 1.13](https://docs.flatkey.ai/guides/jev). A single `--prompt` gives the probability of a yes in `answers.answer.noul`. Use `--questions` for named judgments (`noul`), labels (`choice`) or ratings (`score`). The `-o` option saves the answers object. The alias `text generate --model typesafe/jev-1.13` uses the same endpoint.

```bash
flatkey text decide --state "Please send the invoice today" --prompt "Is there a deadline?" --json
flatkey text decide --state '{"color":"blue"}' \
  --questions '{"color":{"type":"choice","instructions":"Pick a color","criteria":{"blue":"Blue","red":"Red"}}}' \
  -o answers.json --json
```

### Credits, Status, Models

```bash
flatkey credits --json
flatkey status --json
flatkey models --json
flatkey models --capabilities --json
flatkey models --type video --capabilities --pricing --json
flatkey help --ai
```

`models --json` shows `cliSupported` for known CLI adapters, `protocol` for text and `command` for Sonilo and Jev. Add `--capabilities` to list CLI options and output formats for each model. Video entries include actions, inputs, durations and resolutions. `models --pricing` adds public PLG unit rates in USD. The JSON includes `pricingGroup: "plg"` and a `pricing` entry for each model (`null` when no public rate is listed). The actual charge depends on your account and usage.

## Models

| Type | Models |
| --- | --- |
| Image | GPT Image (`gpt-image-2`, `gpt-image-2.6-flare`), Gemini (`gemini-3-pro-image`, `gemini-3.1-flash-image`), Seedream (`seedream-5-0-pro`, `seedream-5-0`, `seedream-4-5`), Grok (`grok-imagine-image-2.0`) |
| Video | Seedance 2.0/2.5, Wan 3.0, HappyWan, Kling 4.0/4.5 Preview, Grok Imagine Video, MiniMax H3, Magi-2, and legacy Veo/Sora models |
| Audio | `sonilo-video-to-music`, `eleven_multilingual_v2`, ElevenLabs voices, sound effects, music |
| Text | `gpt-5.5`, Claude, Gemini, GLM, Grok, and Jev decisions |

These are examples. `flatkey models` shows the current catalog for your key. Availability can change between requests. ElevenLabs voice commands require access to `eleven_multilingual_v2`.

`models`, `credits`, `status` and generation calls all use the Flatkey router. Login, temporary uploads and the public rates of `models --pricing` use the Flatkey console.

## Agent Protocol

Use this when wiring Flatkey into Codex, Claude Code, Cursor, or other agents:

```bash
flatkey help --ai
```

Agent rules:

- Prefer `FLATKEY_API_KEY`.
- Always pass `--json` for machine-readable output.
- Use `--output` / `-o` when the generated file path matters.
- Use `flatkey image upload --file <path>` for a temporary signed image URL.
- Use `--image`, `--first-frame`, or `--last-frame` to pass local images into video generation.
- Call `flatkey models --json` before choosing a model.
- Call `flatkey audio voices --json` before choosing a TTS `voice_id`.

Use `--dry-run` for an offline preview. Local references appear as `<upload: path>` and remote URLs appear as supplied, with no upload or URL probe. A `video copy` preview uses a placeholder for the depth video and skips the video runtime. When `--model` is omitted, `previewModel` identifies the model used to illustrate the request offline.

```bash
flatkey video generate \
  --prompt "fashion campaign hero shot" \
  --model seedance-2.5 \
  --dry-run \
  --json
```

## Agent Skill

[`skills/flatkey-media`](skills/flatkey-media/SKILL.md) is an [Agent Skill](https://agentskills.io) for this CLI. With it, a coding agent plans the pictures and clips, names the price, asks for a yes, previews every request for free and checks the result before it hands it over.

```bash
# Claude Code, Codex, Cursor and other agents
npx skills add flatkey-ai/flatkey-cli --skill flatkey-media

# Hermes Agent
hermes skills install flatkey-ai/flatkey-cli/skills/flatkey-media
```

## Routing

- API router (generation, models, credits, status): `https://router.flatkey.ai`
- Model registry: `https://router.flatkey.ai/v1/available_models`
- Voice registry: `https://router.flatkey.ai/v1/voices`
- Console (login, temporary uploads, public rates): `https://console.flatkey.ai`

Override router only when developing or testing:

```bash
flatkey image generate --prompt "test" --base-url http://127.0.0.1:3000 --json
```

## Release Channels

Primary release:

- npm package: [`@flatkey-ai/cli`](https://www.npmjs.com/package/@flatkey-ai/cli)

Planned wrappers:

- Homebrew formula.
- Debian `.deb` package for apt-based install.
- Windows MSI package.

## Development

```bash
git clone https://github.com/flatkey-ai/flatkey-cli.git
cd flatkey-cli
npm install
npm test
node bin/flatkey.js --version
```

With `FLATKEY_API_KEY` set, check the current account catalog after a model launch. This reads the model list once, previews every request offline and lists any gaps. It skips paid generation tests.

```bash
FLATKEY_CATALOG_CHECK=1 node --test test/live-flatkey.test.js
```

## Links

- Website: [flatkey.ai](https://flatkey.ai/?utm_source=github&utm_medium=readme&utm_campaign=flatkey_cli_links)
- npm: [`@flatkey-ai/cli`](https://www.npmjs.com/package/@flatkey-ai/cli)
- Issues: [github.com/flatkey-ai/flatkey-cli/issues](https://github.com/flatkey-ai/flatkey-cli/issues)
