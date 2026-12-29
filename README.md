# Flatkey for Pi

[Flatkey](https://flatkey.ai) is an AI infrastructure platform with one API key for AI models and tools: images (Nano Banana 3, GPT Image 2.6), video (Seedance 2.5, Kling 4.0, Wan 3.0) and text (Gemini, DeepSeek, Qwen, Kimi, GLM).

This package adds its chat models to the coding agent [Pi](https://github.com/earendil-works/pi). For images and videos, use the same account with the [Flatkey MCP server](https://github.com/flatkey-ai/flatkey-mcp).

Flatkey makes this package and sells the API it connects to. Pi is made by others, and they have nothing to do with this package.

## Install

You need Pi 1.11 or newer.

```sh
pi install npm:@flatkey-ai/pi-flatkey
```

Then add your key:

1. Create a key in the [Flatkey console](https://console.flatkey.ai/sign-up?redirect=/keys&utm_source=pi&utm_medium=plugin&utm_campaign=own_pi). A coding agent sends many requests on its own, so give it a separate key with its own credit limit.
2. Start `pi` and enter `/login flatkey`.
3. Paste the key.

If you prefer the terminal, set `FLATKEY_API_KEY` before you start `pi` and skip steps 2 and 3. A key you saved with `/login` comes first. `/logout` removes it.

## Use

Start Pi with a Flatkey model:

```sh
pi --model flatkey/deepseek-v4-1-flash-1214
```

Inside Pi, `/model` changes the model and `/thinking` changes how long it thinks. **Ctrl+S** in either list saves your choice for new sessions.

| Model | Context in tokens | Reads pictures | Thinking levels |
| --- | ---: | :---: | --- |
| `deepseek-v4-1-flash-1214` | 1,000,000 | yes | off, low, high, max |
| `deepseek-v4-flash` | 1,048,576 | no | off, low, high, max |
| `deepseek-v4-pro` | 1,048,576 | no | off, low, high, max |
| `glm-5.4` | 1,000,000 | yes | low, high, max |
| `glm-5.3-flashx` | 1,000,000 | yes | |
| `kimi-k3.1-pro` | 1,048,576 | yes | low, high, max |
| `qwen4-max` | 991,808 | yes | |
| `qwen3.8-flash` | 991,808 | yes | |
| `MiniMax-M4` | 1,000,000 | yes | |
| `gemini-4-hydrogen` | 1,048,576 | yes | |
| `gemini-4-neon` | 1,048,576 | yes | |

For the models without levels, Pi sends no such setting and the model uses its own. Thinking is billed like any other output.

## Costs

You pay for the tokens you use, there is no monthly plan to buy. The prices are on [flatkey.ai/models](https://flatkey.ai/models).

Pi shows what a session costs. It works that out from the prices of December 26, 2026 in this package, so take it as an estimate:

- The three DeepSeek models cost double from Monday to Friday, 01:00 to 04:00 and 06:00 to 10:00 UTC, except on public holidays in China. Pi doesn't know about that.
- What you really paid for each request is under [Usage Logs](https://console.flatkey.ai/usage-logs/common) in the Flatkey console.

## Longer replies

Pi tells the model how long a reply may get, thinking included. This package allows 64,000 tokens, and 32,000 for `glm-5.4`, `kimi-k3.1-pro`, `qwen4-max`, `gemini-4-hydrogen` and `gemini-4-neon`. To change that for a model, add this to `~/.pi/agent/models.json`:

```json
{
  "providers": {
    "flatkey": {
      "modelOverrides": {
        "glm-5.4": { "maxTokens": 64000 }
      }
    }
  }
}
```

## Other models of your account

Your Flatkey account has more models than this list. To use one in Pi, add it to `~/.pi/agent/models.json` under a provider name of its own, such as `flatkey-more`. Pi ignores models you add under `flatkey` while this package is installed.

```json
{
  "providers": {
    "flatkey-more": {
      "name": "Flatkey (more models)",
      "baseUrl": "https://router.flatkey.ai/v1",
      "api": "openai-completions",
      "apiKey": "$FLATKEY_API_KEY",
      "compat": {
        "maxTokensField": "max_tokens",
        "supportsStore": false,
        "supportsDeveloperRole": false,
        "supportsStrictMode": false
      },
      "models": [{ "id": "MODEL_ID", "contextWindow": 1000000, "maxTokens": 32000 }]
    }
  }
}
```

Replace `MODEL_ID` with the model's ID from [flatkey.ai/models](https://flatkey.ai/models), and set its context length. If you saved your key with `/login`, enter `/login flatkey-more` as well.

## Decisions in scripts

The package also brings `jev-1.13`, a decision model by TypeSafe. It doesn't chat, so it isn't in `/model`. It answers questions about a text with a label, a score or yes/no, and says how sure it is. On December 26, 2026, a million input tokens cost $0.042 and the answers cost nothing.

Scripts reach it through Pi's `codemode` tool, which is off until you add `"defaultTools": ["+codemode"]` to `~/.pi/agent/settings.json`:

```js
const jev = await models.getModelOfType("classifier", "flatkey", "jev-1.13");
const result = await models.classify(jev, {
  state: { ticket: "I was charged twice this month." },
  questions: {
    refund: {
      type: "bool",
      instructions: "Does the customer want money back?",
      criteria: { true: "They ask for a refund or complain about a charge", false: "Anything else" },
    },
  },
});
return result.stopReason === "stop" ? result.answers.refund.probability : result.errorMessage;
```

Other extensions call it with `ctx.modelRegistry.classify()`.

## If something fails

| Pi shows | What to do |
| --- | --- |
| `401` and "Invalid token" | The key is wrong or was deleted. Enter `/login flatkey` and paste a new one. |
| `402` | Your balance is used up. Add credit in the [wallet](https://console.flatkey.ai/wallet). |
| `403` and "quota" | The key reached its own limit. Raise it on the [keys page](https://console.flatkey.ai/keys). |
| No Flatkey model in `/model` | Pi has no key for it. Enter `/login flatkey`, or set `FLATKEY_API_KEY` and start Pi again. |

## What the package does

The whole package is [one file](extensions/flatkey.js). It registers the provider `flatkey` with the chat format and the decision format that are already part of Pi. It has no dependencies, and nothing runs while it is installed.

Your prompts, the tool definitions and results, attached pictures and your key go to `https://router.flatkey.ai/v1`. Read the [privacy policy](https://flatkey.ai/privacy).

## Update or remove

```sh
pi update --extensions
pi remove npm:@flatkey-ai/pi-flatkey
```

## Help

Write to support@flatkey.ai or [open an issue](https://github.com/flatkey-ai/pi-flatkey/issues).

## For contributors

```sh
npm test
npm run check:models
```

`npm test` checks the provider and that the table above matches it. `npm run check:models` compares the models and prices with Flatkey's public price list. Neither needs a key.

MIT license
