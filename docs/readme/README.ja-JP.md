# Flatkey CLI

[![npm version](https://img.shields.io/npm/v/@flatkey-ai/cli.svg)](https://www.npmjs.com/package/@flatkey-ai/cli)
[![npm downloads](https://img.shields.io/npm/dm/@flatkey-ai/cli.svg)](https://www.npmjs.com/package/@flatkey-ai/cli)
[![Publish npm](https://github.com/flatkey-ai/flatkey-cli/actions/workflows/npm-publish.yml/badge.svg)](https://github.com/flatkey-ai/flatkey-cli/actions/workflows/npm-publish.yml)

Flatkey CLI は、メディアチームと AI Agent 向けの生成 CLI です。画像、動画、音声、効果音、音楽、テキスト生成を 1 つの Flatkey credit 残高で扱えます。

[Flatkey](https://flatkey.ai/?utm_source=github&utm_medium=readme_ja&utm_campaign=flatkey_cli) は、1 つの API キーで AI モデルとツールを使える AI インフラプラットフォームです。画像（Nano Banana 3、GPT Image 2.6）、動画（Seedance 2.5、Kling 4.0、Wan 3.0）、テキスト（Gemini、DeepSeek、Qwen、Kimi、GLM）に対応しています。

Languages: [English](../../README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja-JP.md)

Website: [flatkey.ai](https://flatkey.ai/?utm_source=github&utm_medium=readme_ja&utm_campaign=flatkey_cli)

## Install

```bash
npm install -g @flatkey-ai/cli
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

`flatkey login` opens the Flatkey console authorization page, waits for approval, then saves the CLI API key and account metadata locally. After login, check the active auth state:

```bash
flatkey auth status
flatkey status --json
```

If your terminal cannot open a browser automatically, print the approval URL and open it yourself:

```bash
flatkey login --no-open
```

Remove the saved API key:

```bash
flatkey logout
```

Alternative: use `FLATKEY_API_KEY`:

```bash
export FLATKEY_API_KEY=<your-flatkey-api-key>
```

Or save a manually created key locally:

```bash
flatkey onboard --api-key <key>
```

## Quick Start

```bash
flatkey image generate --prompt "editorial cover, neon city at dawn" -o cover.png
flatkey video generate --prompt "cinematic product launch clip" -o launch.mp4
flatkey audio generate --prompt "Flatkey voice test" -o speech.mp3
flatkey models --json
flatkey credits --json
```

## Commands

画像や動画を生成するとき、CLI はアカウントのモデル一覧から指定したオプションに対応するモデルを選びます。`--model` でモデル ID を指定すると、一覧の取得を省略してそのモデルを使います。

### 画像生成

```bash
flatkey image generate \
  --prompt "magazine cover, reflective typography, studio lighting" \
  --model gpt-image-2 \
  -o cover.png
```

ローカルの参照画像は `--file`、リモート画像は `--image-url` で指定します。生成時に HEAD で署名付き URL の形式を確認できない場合、CLI は GET で先頭の最大 64 KiB を読み取ります。

| 画像モデル | 参照画像を送るエンドポイント | 参照画像の形式 |
| --- | --- | --- |
| GPT Image | `/v1/images/edits` | `images[].image_url` |
| Gemini（Nano Banana を含む） | `/v1beta/models/{model}:generateContent` | URL と MIME タイプを含む `fileData` パート |
| Seedream | `/v1/images/generations` | URL の配列 `image`。Seedream 5 の出力には `--output-format png` または `jpeg` を指定可能 |
| Grok Imagine | `/v1/images/edits` | 1 枚なら `image`、複数枚なら `images`。3 枚までは常に利用可能。4 枚目と 5 枚目は拒否される場合があります |

`grok-2-image-1212` はテキストから画像を生成します。参照画像の編集には Imagine モデルを選んでください。`grok-imagine-image-2.0` では `--quality` に `low`、`medium`、`auto` を指定できます。

Gemini がリクエストをブロックした場合や画像を返さなかった場合、CLI の終了コードは非ゼロです。`--json` を付けると、標準エラー出力の `error.code` にそれぞれ `image_generation_blocked` または `image_no_output` が入ります。

Nano Banana 3 を使うには `--model gemini-nano-banana-3` を指定します。Gemini のネイティブ API で画像を生成し、ローカル画像や URL を参照できます。

### 動画生成

最初に、アカウントで利用できる動画モデルを確認します。`--capabilities` は CLI が対応するアクション、入力、生成時間、解像度、モデル固有オプションを表示し、`--pricing` は公開 PLG 料金を追加します。

```bash
flatkey models --type video --capabilities --pricing --json

flatkey video generate \
  --model seedance-2.5 \
  --prompt "8 second cinematic product reveal, glossy black background" \
  --duration 8 \
  --resolution 720p \
  -o launch.mp4
```

CLI は送信前にアクション、素材、長さ、アスペクト比、解像度を確認します。`grok-imagine-video-1.5-lite` と `minimax-h3-gpu-uncensored` を含め、利用できるモデルはアカウントの一覧で確認できます。

| モデルファミリー | 主な対応内容 |
| --- | --- |
| Seedance 2.0 / 2.5 | 基本 2.0 は 4～15 秒、基本 2.5 は 4～30 秒を生成し、順序付きの画像、動画、音声参照と編集に対応。基本 2.5 は延長、480p ドラフト、1080p 本番レンダー、明示的な MOV 出力、最大 4K にも対応。 |
| Wan 3.0 / HappyWan | 生成、編集、参照素材、先頭・最終フレームに対応。Wan は 2～30 秒、HappyWan は 2～45 秒を生成し、編集は元動画の長さに従います。HappyWan は最終フレームを取得可能。 |
| Kling 4.0 | 3～30 秒の動画を 720p または 1080p で、プロンプト、先頭フレーム、先頭・最終フレームから生成。 |
| Kling 4.5 Preview | `kling-4.5-preview` は 3～45 秒、480p または 1080p（既定）に対応します。先頭・最終フレームも使用できます。テキストのみの場合は `--prompt-mode director` または `precision` を指定できます。 |
| Grok Imagine Video | 最大 15 秒をテキスト、先頭フレーム、参照画像から生成。元のモデルは動画編集と 2～10 秒の延長にも対応。Grok 1.5 では最終フレームが拒否される場合があります。 |
| MiniMax H3 | バリアントごとの制約を検証。`MiniMax-H3` は 4～15 秒、768P または 2K に対応。`uncensored` の各モデルは 2～15 秒、または 5・10・15 秒のいずれかに対応。 |
| Magi-2 | 4～30 秒、1080p の生成、プロンプト拡張、シード、音声設定に対応。`--action edit` には参照動画が必要です。参照モードは自動で決まります。 |

ローカル画像は `--image` または複数の `--file` で指定できます。ローカル画像と MP4/MOV は送信前にアップロードされ、参照素材の順序は保持されます。リモート動画には `--video-url`、リモート音声には `--audio-url` を使います。音声参照は現在 URL のみです。`--first-frame` と `--last-frame` は境界フレームを指定します。一部のモデルでは境界フレームと通常の参照素材を同時に指定できません。

`video generate`、`video copy`、`video download` は、既定で H.264 動画を MP4 コンテナに保存します。音声がある場合は AAC に統一し、音声がない動画は無音のままです。要件を満たす MP4 は検証後にそのまま保存します。要件を満たす MOV は MP4 へリマックスし、互換性のないストリームだけをトランスコードします。リマックス、トランスコード、複雑なコンテナの検査には `ffmpeg` と `ffprobe` が必要です。`FLATKEY_FFMPEG_PATH` と `FLATKEY_FFPROBE_PATH` で実行ファイルのパスを指定できます。

生成された MP4 または MOV を変更せず保存するには `--output-format original`、MOV を明示的に保存するには `--output-format mov` を使います。これらは生成、コピー、タスクのダウンロードに利用できます。`-o` を指定する場合、拡張子は出力形式と一致する必要があります。最終フレームは引き続き別の画像ファイルとして保存されます。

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

リクエストによっては使えない設定があります。Seedance ではカメラ固定や最終フレームの取得が無視される場合があり、Grok では音声設定、8 枚以上の参照画像、Grok 1.5 の終了フレームが拒否される場合があります。自動選択ではこれらの制約がないモデルを優先します。`--dry-run --json` の `warnings` を確認し、設定が無視されるかリクエストが拒否される可能性を許容する場合は `--allow-route-dependent` を追加してください。

`ffprobe` がある場合はアップロード前にローカル動画の長さを確認します。Wan 3.0 は各 1～15 秒、入力合計 15 秒以内、生成時の入出力合計 30 秒以内です。HappyWan は各 2～45 秒、入力合計 45 秒以内です。Seedance 2.0 の編集では 2～15 秒の素材を使い、既定の出力時間は元動画の秒数を四捨五入して最短 4 秒に調整します。長さが不明な場合は 5 秒です。

Seedance 2.5 の 480p ドラフトが完成すると、設定を引き継いだ別の 1080p レンダリングタスクを開始できます。CLI は次のコマンドを表示します。JSON の `renderArgs` は本番レンダリング用、`lastFrameArgs` はリクエスト済みの最終フレームを取得するための引数です。

```bash
flatkey video generate --model seedance-2.5 --draft --prompt "Slow dolly in" --json
draft_task_id="task_..."
flatkey video generate --model seedance-2.5 --draft-task-id "$draft_task_id" -o final.mp4
```

モデルが対応している場合は、生成後に最終フレームを画像として保存できます。

```bash
flatkey video generate --model happywan --prompt "A paper boat crosses a pond" --return-last-frame --no-wait --json
task_id="task_..."
flatkey video download "$task_id" --last-frame -o final-frame.jpg
```

`video generate` と `video copy` に `--no-wait` を付けると、非同期タスクの受理直後に `taskId` が返ります。CLI がタスク ID を受け取った後でタイムアウトや失敗が起きても、JSON のエラーには `error.taskId` が残ります。待機中や処理中は同じ ID で状態を確認し、完了後に希望の形式でダウンロードできます。生成タスクをやり直す必要はありません。

```bash
flatkey video generate --prompt "slow camera pan" --no-wait --json
task_id="task_..."
flatkey video status "$task_id" --json
flatkey video download --task-id "$task_id" -o launch.mp4 --json
```

### オフラインでのプレビュー

`--dry-run --json` でリクエストをプレビューできます。ローカル素材は `<upload: パス>`、リモート URL は入力どおりに表示し、アップロードや URL の検査を省略します。`video copy --source input.mp4 --dry-run` は動画ランタイムを起動せず、深度動画をプレースホルダーで示します。`--model` を省略した場合は、`previewModel` がオフラインプレビューに使用したモデルを示します。

### Text to Speech

音声合成と音声一覧の取得には、`eleven_multilingual_v2` を利用できる API キーが必要です。動画の音楽生成には Sonilo を使います。

```bash
flatkey audio generate \
  --prompt "This is a Flatkey voice test." \
  --voice-id EXAVITQu4vr4xnSDxMaL \
  --model eleven_multilingual_v2 \
  --stability 0.5 \
  --similarity-boost 0.75 \
  --style 0 \
  -o speech.mp3
```

### Voices

```bash
flatkey audio voices --json
```

### Sound Effects

```bash
flatkey audio sfx \
  --prompt "glass shattering on the floor" \
  --duration 3 \
  -o sfx.mp3
```

### Music

```bash
flatkey audio music \
  --prompt "calm ambient piano, sad mood" \
  --music-length-ms 10000 \
  -o music.mp3
```

### Sonilo で動画に音楽を付ける

`--file` でローカルの MP4 または MOV を 1 本指定するか、`--video-url` で動画の URL を指定します。`--duration` には動画の長さを秒単位で指定します。小数を使え、上限は 3600 秒です。1 曲ごとに最低 10 秒分が課金されます。既定は MP3 で、`--output-format` には `mp3`、`m4a`、`wav` を指定できます。

```bash
flatkey audio video-to-music --file clip.mp4 --duration 12.5 --preserve-speech --ducking --no-wait --json
flatkey audio status TASK_ID --json
flatkey audio download TASK_ID --variant 0 -o score.mp3
```

`TASK_ID` を返された `taskId` に置き換えます。`--no-wait` を省略すると、完了まで待って保存します。`--variants` は 1～10 曲です。既定ではすべてを保存し、`--variant 0` は最初の曲だけを保存します。

### Text

`--protocol auto` は `glm-5.4` と `glm-5.3-flashx` に Anthropic Messages、`gemini-3.8-flash` に Gemini、その他のチャットモデルには Chat Completions を使います。`--protocol` で `anthropic`、`gemini`、`openai` を明示できます。`--max-tokens` で出力の上限を設定できます。Messages の既定値は 1024 です。

```bash
flatkey text generate \
  --prompt "write 5 sharp headlines for a creator tool launch" \
  --model gpt-5.5 \
  -o headlines.txt
```

### Jev で判定、分類、採点を行う

`text decide` は [Jev 1.13](https://docs.flatkey.ai/guides/jev) にテキストや JSON を渡します。`--prompt` で一つの質問を指定すると、肯定する確率を `answers.answer.noul` に返します。`--questions` で複数の判定（`noul`）、分類（`choice`）、採点（`score`）を指定できます。`-o` は回答を JSON で保存します。

```bash
flatkey text decide --state "今日中に請求書を送ってください" --prompt "期限がありますか？" --json
flatkey text decide --state '{"color":"blue"}' \
  --questions '{"color":{"type":"choice","instructions":"色を選ぶ","criteria":{"blue":"青","red":"赤"}}}' \
  -o answers.json --json
```

### Credits, Status, Models

```bash
flatkey credits --json
flatkey status --json
flatkey models --json
flatkey models --type video --capabilities --pricing --json
flatkey help --ai
```

`models --json` では `cliSupported` で判定可能なモデルの対応状況を確認できます。テキストモデルには既定の `protocol`、Sonilo と Jev には実行する `command` も表示されます。動画モデルに `--capabilities` を付けると、アクション、入力、解像度、オプションも表示されます。`models --pricing` は PLG の公開単価を米ドルで表示します。JSON では `pricingGroup` に `"plg"`、各モデルの `pricing` に料金情報が入ります。単価が未掲載の場合は `null` です。実際の請求額はアカウントと利用量によって決まります。

## Agent Protocol

Give this to an AI agent:

```text
Use Flatkey CLI for media generation.

Install: npm install -g @flatkey-ai/cli
Auth: prefer flatkey login; FLATKEY_API_KEY also works.

Rules:
1. Use --json for machine-readable output.
2. Use --output or -o when a local file path matters.
3. Run flatkey models --json before choosing a model.
4. Run flatkey audio voices --json before choosing a TTS voice_id.
5. Use --dry-run --json to preview a generation request offline.
```

## Routing

- API router (generation, models, credits, status): `https://router.flatkey.ai`
- Model registry: `https://router.flatkey.ai/v1/available_models`
- Voice registry: `https://router.flatkey.ai/v1/voices`
- Console (login, temporary uploads, public rates): `https://console.flatkey.ai`

## Links

- Website: [flatkey.ai](https://flatkey.ai/?utm_source=github&utm_medium=readme_ja&utm_campaign=flatkey_cli_links)
- npm: [`@flatkey-ai/cli`](https://www.npmjs.com/package/@flatkey-ai/cli)
- Issues: [github.com/flatkey-ai/flatkey-cli/issues](https://github.com/flatkey-ai/flatkey-cli/issues)
