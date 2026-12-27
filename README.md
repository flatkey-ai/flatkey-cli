# @flatkey-ai/n8n-nodes-flatkey

n8n nodes for [Flatkey](https://flatkey.ai/?utm_source=n8n&utm_medium=plugin&utm_campaign=own_n8n). They generate images and videos and run chat models in the AI Agent, all with one API key.

Flatkey makes this package and sells the API it connects to. [n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/reference/license/) workflow automation platform.

[Installation](#installation) · [Credential](#credential) · [Flatkey](#flatkey) · [Flatkey Chat Model](#flatkey-chat-model) · [Costs](#costs) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

1. In n8n, open **Settings > Community nodes** and select **Install**.
2. Enter `@flatkey-ai/n8n-nodes-flatkey` and confirm.

n8n's [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) explains the other ways to install.

## Credential

1. [Create an API key](https://console.flatkey.ai/sign-up?redirect=/keys&utm_source=n8n&utm_medium=plugin&utm_campaign=own_n8n) in the Flatkey console and add balance.
2. In n8n, create a **Flatkey API** credential and paste the key. n8n tests it by reading your balance, which is free.

Give n8n a key of its own. You can [limit](https://docs.flatkey.ai/dashboard/api-keys) how much a key spends and which models it uses.

## Flatkey

| Resource | Operation | What it does |
| --- | --- | --- |
| Image | Generate | Makes an image from a prompt, or changes images you already have |
| Video | Generate | Makes a video from a prompt, from a first and a last frame, or from reference images and videos. It waits until the video is finished and returns the MP4 file |
| Video | Get | Gets a video that was ordered earlier by its ID |
| Account | Get Balance | Returns the balance that is left and what was used so far |

Where a node asks for a file, enter the name of an input field that holds one, such as `data`, or an HTTPS address. Separate several files with commas. Images can be JPEG, PNG or WebP with up to 20 MB, videos MP4 or MOV with up to 200 MB.

When a workflow has several items, all their videos are ordered first and then made side by side.

### Image models

| Model | Resolutions | Reference images |
| --- | --- | ---: |
| Seedream 4.5 | 2K, 4K | 14 |
| Seedream 5.0 | 2K, 3K, 4K | 14 |
| Seedream 5.0 Pro | 1K, 1.5K, 2K | 10 |
| Gemini 3 Pro Image, Gemini 3.1 Flash Image, Nano Banana 3 | 1K, 2K, 4K | 5 |

### Video models

| Model | Resolutions | Seconds | Reference images | Reference videos |
| --- | --- | --- | ---: | ---: |
| Seedance 2.0 | 480p, 720p, 1080p, 4k | 4 to 15 | 9 | 3 |
| Seedance 2.0 Fast, Seedance 2.0 Mini | 480p, 720p | 4 to 15 | 9 | 3 |
| Seedance 2.5 | 480p, 720p, 1080p | 4 to 30 | 30 | 10 |
| Seedance 2.5 Flash | 480p, 720p | 4 to 30 | 30 | 10 |
| MiniMax H3 | 768P, 2K | 4 to 15 | 9 | 3 |
| Wan 3.0, Wan 3.0 Prime | 480p, 720p, 1080p | 2 to 30 | 10 | 5 |
| HappyWan, HappyWan Prime | 480p, 720p, 1080p | 2 to 45 | 50 | 10 |
| Kling 4.0, Kling 4.0 Flash | 720p, 1080p | 3 to 30 | none | none |

Every model can also start from a first frame, or from a first and a last frame.

### As a tool of an AI Agent

Connect the node to the **Tool** input of an AI Agent, and let the model fill in the prompt. For images, turn on the option **Return a Link**. An agent reads text, so it can pass on a link but not a file.

## Flatkey Chat Model

Connect it to the **Chat Model** input of an AI Agent or a chain. It starts with DeepSeek V4.1 Flash. The list shows the DeepSeek, Gemini, GLM, Grok, Kimi, MiniMax and Qwen models of your account. Any other chat model from [flatkey.ai/models](https://flatkey.ai/models?utm_source=n8n&utm_medium=plugin&utm_campaign=own_n8n) works by its ID.

DeepSeek models answer without thinking first, unless you turn on the option **Thinking**. Leave it off when your agent has tools: DeepSeek wants its thoughts back after each tool, and n8n does not send them.

## Costs

Flatkey charges for every image, second of video and token. The prices are at [flatkey.ai/models](https://flatkey.ai/models?utm_source=n8n&utm_medium=plugin&utm_campaign=own_n8n), and what you paid is in your [usage logs](https://console.flatkey.ai/usage-logs/common).

- **Leave n8n's setting "Retry On Fail" off for Generate.** It runs the whole node again, and that orders and charges a second image or video. The node repeats free requests by itself: uploads, looks at the progress and downloads.
- **A video that was ordered is made and charged even when you stop the workflow.** A video that fails is refunded automatically.
- **Save what you want to keep,** for example with a Google Drive or S3 node. Flatkey keeps finished images and videos for 30 days, and you find them under [Media Collections](https://console.flatkey.ai/usage-logs/task) in the console.

## Compatibility

Made for n8n 2 and tested with n8n 2.49.9 and 2.50.18.

## Resources

- [Flatkey in n8n](https://docs.flatkey.ai/guides/n8n)
- [Images](https://docs.flatkey.ai/guides/image-generation) and [videos](https://docs.flatkey.ai/guides/video-generation) with Flatkey, with the rules of each model
- [n8n's guide to community nodes](https://docs.n8n.io/integrations/community-nodes/)
- Help: [open an issue](https://github.com/flatkey-ai/n8n-nodes-flatkey/issues) or write to support@flatkey.ai

## Development

You need Node.js 22 or newer.

```sh
npm ci
npm run build
npm run lint
npm test
npm run dev    # starts n8n with these nodes
```

The tests run the built nodes against a stand-in for n8n and need no key.

## License

[MIT](LICENSE)
