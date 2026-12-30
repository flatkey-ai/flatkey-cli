# Flatkey CLI

[![npm version](https://img.shields.io/npm/v/@flatkey-ai/cli.svg)](https://www.npmjs.com/package/@flatkey-ai/cli)
[![npm downloads](https://img.shields.io/npm/dm/@flatkey-ai/cli.svg)](https://www.npmjs.com/package/@flatkey-ai/cli)
[![Publish npm](https://github.com/flatkey-ai/flatkey-cli/actions/workflows/npm-publish.yml/badge.svg)](https://github.com/flatkey-ai/flatkey-cli/actions/workflows/npm-publish.yml)

给媒体团队和 AI Agent 用的 Flatkey 命令行工具。一个 CLI 调用图片、视频、语音、音效、音乐和文本生成，共用同一套 Flatkey credits。

[Flatkey](https://flatkey.ai/?utm_source=github&utm_medium=readme_zh&utm_campaign=flatkey_cli) 是 AI 基础设施平台，一个 API 密钥即可使用各类 AI 模型和工具：图像（Nano Banana 3、GPT Image 2.6）、视频（Seedance 2.5、Kling 4.0、Wan 3.0）和文本（Gemini、DeepSeek、Qwen、Kimi、GLM）。

语言：[English](../../README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja-JP.md)

官网：[flatkey.ai](https://flatkey.ai/?utm_source=github&utm_medium=readme_zh&utm_campaign=flatkey_cli)

## 安装

```bash
npm install -g @flatkey-ai/cli
```

查看本地版本：

```bash
flatkey --version
flatkey -v
```

## 鉴权

推荐用浏览器登录：

```bash
flatkey login
```

`flatkey login` 会打开 Flatkey 控制台授权页，授权成功后把 CLI API key 和账号信息保存到本地配置。登录后可以检查当前生效的鉴权状态：

```bash
flatkey auth status
flatkey status --json
```

如果终端不能自动打开浏览器，可以只打印授权链接，手动复制打开：

```bash
flatkey login --no-open
```

退出登录并移除本地保存的 API key：

```bash
flatkey logout
```

也可以用环境变量：

```bash
export FLATKEY_API_KEY=<your-flatkey-api-key>
```

或手动创建 key 后保存到本地配置：

```bash
flatkey onboard --api-key <key>
```

## 快速开始

```bash
flatkey image generate --prompt "editorial cover, neon city at dawn" -o cover.png
flatkey video generate --prompt "cinematic product launch clip" -o launch.mp4
flatkey audio generate --prompt "你好，这是 Flatkey 的配音测试" -o speech.mp3
flatkey models --json
flatkey credits --json
```

## 常用命令

正式生成图片或视频时，CLI 会从当前账号的模型目录中选择能处理本次参数的模型。传入 `--model` 可固定模型 ID，跳过目录查询。

### 生成图片

```bash
flatkey image generate \
  --prompt "magazine cover, reflective typography, studio lighting" \
  --model gpt-image-2 \
  -o cover.png
```

本地参考图用 `--file`，远程参考图用 `--image-url`。正式请求中，如果 HEAD 无法确认签名 URL 的素材类型，CLI 会用 GET 检查文件开头最多 64 KiB。

| 图像模型 | 有参考图时的接口 | 参考图格式 |
| --- | --- | --- |
| GPT Image | `/v1/images/edits` | `images[].image_url` |
| Gemini（含 Nano Banana） | `/v1beta/models/{model}:generateContent` | `fileData` 部件包含 URL 和 MIME 类型 |
| Seedream | `/v1/images/generations` | `image` 是 URL 数组。Seedream 5 支持 `--output-format png` 或 `jpeg`。 |
| Grok Imagine | `/v1/images/edits` | 单图用 `image`，多图用 `images`。3 张以内的参考图始终可用，第 4、5 张可能被拒绝。 |

`grok-2-image-1212` 用于文生图，编辑参考图时请选择 Imagine 型号。需要指定质量时，可选 `grok-imagine-image-2.0` 并传入 `--quality low`、`medium` 或 `auto`。

Gemini 拦截请求或未返回图片时，CLI 以非零状态退出。使用 `--json` 时，标准错误输出中的 `error.code` 分别是 `image_generation_blocked` 和 `image_no_output`。

使用 Nano Banana 3 时指定 `--model gemini-nano-banana-3`。CLI 会通过 Gemini 原生接口请求图片输出，支持本地和远程参考图。

### 生成视频

先查看账号中已开放的视频模型。`--capabilities` 会列出 CLI 支持的操作、素材类型、生成时长、分辨率和模型专属参数，`--pricing` 会附带公开的 PLG 单价。

```bash
flatkey models --type video --capabilities --pricing --json

flatkey video generate \
  --model seedance-2.5 \
  --prompt "8 second cinematic product reveal, glossy black background" \
  --duration 8 \
  --resolution 720p \
  -o launch.mp4
```

CLI 会在提交前检查操作、素材类型、时长、画幅和分辨率。账号目录决定当前可用的型号，包括已适配的 `grok-imagine-video-1.5-lite` 和 `minimax-h3-gpu-uncensored`。

| 模型系列 | 主要能力 |
| --- | --- |
| Seedance 2.0 / 2.5 | 基础 2.0 生成 4–15 秒，基础 2.5 生成 4–30 秒，均支持有序的图片、视频、音频参考和编辑。基础 2.5 还支持扩展、480p 草稿、1080p 正式渲染、显式 MOV 输出和最高 4K。 |
| Wan 3.0 / HappyWan | 支持生成、编辑、参考素材和首尾帧。Wan 生成 2–30 秒，HappyWan 生成 2–45 秒，编辑会跟随源视频时长。HappyWan 可返回末帧。 |
| Kling 4.0 | 支持 3–30 秒的 720p、1080p 文生视频，以及首帧和首尾帧生成。 |
| Kling 4.5 Preview | `kling-4.5-preview` 支持 3–45 秒，分辨率为 480p 或 1080p（默认）。支持首帧和首尾帧。纯文本生成可选 `--prompt-mode director` 或 `precision`。 |
| Grok Imagine Video | 支持最长 15 秒的文本、首帧或参考图生成。原版还支持视频编辑和 2–10 秒扩展。Grok 1.5 可能会拒绝尾帧。 |
| MiniMax H3 | `MiniMax-H3` 支持 4–15 秒，分辨率为 768P 或 2K。`minimax-h3-uncensored` 支持 2–15 秒，Max 和 GPU 型号可选 5、10 或 15 秒，1080P 仅支持 5 秒。 |
| Magi-2 | 生成 4–30 秒、1080p 的视频，支持提示词增强、种子和音频控制。`--action edit` 需要参考视频，模型会自动识别参考模式。 |

本地图片可用 `--image` 或重复传入 `--file`。本地图片和 MP4/MOV 会先上传，参考素材顺序保持不变。远程视频用 `--video-url`，远程音频用 `--audio-url`，音频参考目前只接受 URL。`--first-frame`、`--last-frame` 用于边界帧。部分模型会把边界帧和普通参考素材作为互斥输入模式。

`video generate`、`video copy` 和 `video download` 默认保存为 MP4 容器，视频编码统一为 H.264。原视频有音轨时统一为 AAC，没有音轨时保持静音。符合要求的 MP4 经校验后原样保存，编码符合要求的 MOV 只更换容器，只有不兼容的音视频流才会转码。更换容器、转码和复杂容器检查需要电脑上能找到 `ffmpeg` 和 `ffprobe`，也可以分别用 `FLATKEY_FFMPEG_PATH`、`FLATKEY_FFPROBE_PATH` 指定可执行文件路径。

加 `--output-format original` 可原样保存生成的 MP4 或 MOV；加 `--output-format mov` 可显式保存 MOV。这两个格式选项适用于生成、复刻和任务下载。使用 `-o` 时，文件后缀必须与目标格式一致。末帧仍单独保存为图片。

```bash
flatkey video generate --model seedance-2.5 --prompt "缓慢推进镜头" -o clip.mp4
flatkey video download "$task_id" --output-format original --out ./original
```

```bash
flatkey video generate \
  --model seedance-2.5 \
  --action edit \
  --file input.mp4 \
  --prompt "保留人物和镜头运动，增加薄雾" \
  --dry-run --json

flatkey video generate \
  --model grok-imagine-video \
  --action extend \
  --file input.mp4 \
  --prompt "继续当前镜头运动" \
  --duration 5 \
  --dry-run --json
```

有些设置并非每次请求都有效：Seedance 可能忽略固定镜头或末帧返回，Grok 可能拒绝音频开关、超过 7 张参考图或 Grok 1.5 尾帧。自动选模优先选择能满足这些要求的型号。用 `--dry-run --json` 查看 `warnings`。如果接受参数可能被忽略或请求被拒绝，可加 `--allow-route-dependent` 提交。

安装了 `ffprobe` 时，CLI 会在上传前检查本地片段时长。Wan 3.0 单段 1–15 秒，输入合计不超过 15 秒，生成时输入和输出合计不超过 30 秒。HappyWan 单段 2–45 秒，输入合计不超过 45 秒。Seedance 2.0 编辑使用 2–15 秒源视频，默认输出时长按原片四舍五入到整秒，最短 4 秒，无法读取时长时默认 5 秒。

Seedance 2.5 可以先生成 480p 草稿。草稿完成后，正式渲染会沿用原参数，新建一个 1080p 任务。CLI 会给出下一条命令，JSON 中的 `renderArgs` 可用于正式渲染，`lastFrameArgs` 可用于下载已申请的末帧。

```bash
flatkey video generate --model seedance-2.5 --draft --prompt "缓慢推进镜头" --json
draft_task_id="task_..."
flatkey video generate --model seedance-2.5 --draft-task-id "$draft_task_id" -o final.mp4
```

模型支持末帧时，可在生成后单独下载图片。

```bash
flatkey video generate --model happywan --prompt "纸船穿过池塘" --return-last-frame --no-wait --json
task_id="task_..."
flatkey video download "$task_id" --last-frame -o final-frame.jpg
```

`video generate` 和 `video copy` 支持 `--no-wait`，异步任务受理后立即返回 `taskId`。CLI 已收到任务 ID 时，等待超时或任务失败的 JSON 错误中会保留 `error.taskId`。排队或处理中的任务可以用同一 ID 查询，完成后按所需格式下载，无需重新生成。

```bash
flatkey video generate --prompt "slow camera pan" --no-wait --json
task_id="task_..."
flatkey video status "$task_id" --json
flatkey video download --task-id "$task_id" -o launch.mp4 --json
```

### 离线预演

加 `--dry-run --json` 可以离线查看请求。本地素材显示为 `<upload: 路径>`，远程 URL 原样保留，跳过上传和 URL 探测。`video copy --source input.mp4 --dry-run` 会用占位符表示待生成的深度视频，无需启动视频运行时。预演中省略 `--model` 时，`previewModel` 给出离线示例使用的模型。

### 生成语音

语音生成和音色查询需要当前密钥能访问 `eleven_multilingual_v2`。视频配乐使用独立的 Sonilo 模型。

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

### 查询音色

```bash
flatkey audio voices --json
```

### 生成音效

```bash
flatkey audio sfx \
  --prompt "glass shattering on the floor" \
  --duration 3 \
  -o sfx.mp3
```

### 生成音乐

```bash
flatkey audio music \
  --prompt "calm ambient piano, sad mood" \
  --music-length-ms 10000 \
  -o music.mp3
```

### 用 Sonilo 给视频配乐

用 `--file` 传入一个本地 MP4 或 MOV，或用 `--video-url` 指定远程视频。按视频实际秒数填写 `--duration`，支持小数，最长 3600 秒，每个版本至少按 10 秒计费。默认生成一条 MP3，可用 `--output-format` 选择 `mp3`、`m4a` 或 `wav`。

```bash
flatkey audio video-to-music --file clip.mp4 --duration 12.5 --preserve-speech --ducking --no-wait --json
flatkey audio status TASK_ID --json
flatkey audio download TASK_ID --variant 0 -o score.mp3
```

将 `TASK_ID` 替换为提交返回的 `taskId`。省略 `--no-wait` 时会等待完成并下载。用 `--variants` 生成 1–10 个版本，默认全部下载，`--variant 0` 只取第一条。也可以用 `audio music --model sonilo-video-to-music` 提交任务。

### 生成文本

默认使用 `--protocol auto`。两个 GLM 型号 `glm-5.4` 和 `glm-5.3-flashx` 走 Anthropic Messages，`gemini-3.8-flash` 走 Gemini 原生接口，其他聊天模型走 Chat Completions。可通过 `--protocol anthropic`、`gemini` 或 `openai` 手动选择。用 `--max-tokens` 限制输出长度，Messages 默认 1024。

```bash
flatkey text generate \
  --prompt "write 5 sharp headlines for a creator tool launch" \
  --model gpt-5.5 \
  -o headlines.txt
```

### 用 Jev 判断、分类和评分

`flatkey text decide` 默认调用 [Jev 1.13](https://docs.flatkey.ai/guides/jev)。用 `--state` 提供待判断的文本、JSON 对象或列表。用 `--prompt` 提一个是非问题，`answers.answer.noul` 返回肯定回答的概率。批量提问用 `--questions` 传入具名问题，支持 `noul` 判断、`choice` 分类和 `score` 评分。`-o` 保存答案对象。也可用 `text generate --model typesafe/jev-1.13` 进入同一流程。

```bash
flatkey text decide --state "请今天发出账单" --prompt "有截止时间吗？" --json
flatkey text decide --state '{"color":"blue"}' \
  --questions '{"color":{"type":"choice","instructions":"选择颜色","criteria":{"blue":"蓝","red":"红"}}}' \
  -o answers.json --json
```

### Credits、状态、模型

```bash
flatkey credits --json
flatkey status --json
flatkey models --json
flatkey models --type video --capabilities --pricing --json
flatkey help --ai
```

`models --json` 用 `cliSupported` 标记 CLI 是否支持该模型的请求格式。目录随当前密钥的可用模型变化。文本模型包含默认协议 `protocol`，Sonilo 和 Jev 包含入口命令 `command`。视频模型加 `--capabilities` 后还会列出动作、输入、分辨率和选项。`models --pricing` 增加公开的 PLG 美元单价。JSON 中的 `pricingGroup` 为 `"plg"`，每个模型的 `pricing` 字段列出价格，没有公开单价时为 `null`。实际费用取决于账号和用量。

## 给 AI Agent 的最短说明

把这段直接给 AI：

```text
你可以用 Flatkey CLI 做媒体生成。

安装：npm install -g @flatkey-ai/cli
鉴权：优先运行 flatkey login；也可以使用环境变量 FLATKEY_API_KEY。

规则：
1. 需要机器可读输出时，命令加 --json。
2. 需要本地文件时，必须加 --output 或 -o。
3. 不确定模型时，先跑 flatkey models --json。
4. 做 TTS 前，先跑 flatkey audio voices --json 拿 voice_id。
5. 用 --dry-run --json 离线预览生成请求。
```

## 路由

- API 路由（生成、模型、额度、状态）：`https://router.flatkey.ai`
- 模型列表：`https://router.flatkey.ai/v1/available_models`
- 音色列表：`https://router.flatkey.ai/v1/voices`
- 控制台（登录、临时上传、公开单价）：`https://console.flatkey.ai`

## 链接

- 官网：[flatkey.ai](https://flatkey.ai/?utm_source=github&utm_medium=readme_zh&utm_campaign=flatkey_cli_links)
- npm：[`@flatkey-ai/cli`](https://www.npmjs.com/package/@flatkey-ai/cli)
- Issues：[github.com/flatkey-ai/flatkey-cli/issues](https://github.com/flatkey-ai/flatkey-cli/issues)
