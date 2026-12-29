# Flatkey for DeepSeek Harness

[Flatkey](https://flatkey.ai) is an AI infrastructure platform with one API key for AI models and tools: images (Nano Banana 3, GPT Image 2.6), video (Seedance 2.5, Kling 4.0, Wan 3.0) and text (Gemini, DeepSeek, Qwen, Kimi, GLM).

This plugin adds its chat models to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`). For images and videos, add [dsh-flatkey-media](https://github.com/flatkey-ai/dsh-flatkey-media).

Flatkey makes this plugin and sells the API it connects to. DeepSeek Harness is a product of DeepSeek, and DeepSeek has nothing to do with this plugin.

## Install

You need DeepSeek Harness 0.3 and [pnpm](https://pnpm.io/installation), the tool `dsh` installs plugins with.

```sh
npx @deepseek-ai/dsh plugin --profile web add @flatkey-ai/dsh-flatkey
npx @deepseek-ai/dsh web
```

You can also do it in the window: open **Plugins**, click **Add plugin**, enter `@flatkey-ai/dsh-flatkey` and restart `dsh` if it asks you to.

pnpm takes a version from npm only once it is 24 hours old. If you want a newer one right away, add the plugin from GitHub. For that you also need [Git](https://git-scm.com/downloads):

```sh
npx @deepseek-ai/dsh plugin --profile web add github:flatkey-ai/dsh-flatkey
```

Then add your key:

1. If a box asks you to sign in to DeepSeek, close it with **Esc**.
2. Click **More** at the bottom left, then **Settings**, then **Models**.
3. Click **Edit** next to **Flatkey**, paste your API key and click **Apply**.
4. Start a new session and choose a Flatkey model in the model menu.

You get a key in the [Flatkey console](https://console.flatkey.ai/sign-up?redirect=/keys&utm_source=dsh&utm_medium=plugin&utm_campaign=own_dsh). A coding agent sends many requests on its own, so give it a separate key with its own credit limit.

If you prefer the terminal, set `FLATKEY_API_KEY` before you start `dsh` and skip steps 2 and 3.

![The model menu of DeepSeek Harness with the Flatkey models](docs/model-menu.png)

## Models

| Model | Context in tokens | Reads pictures | Effort |
| --- | ---: | :---: | --- |
| `deepseek-v4-1-flash-1214` | 1,000,000 | yes | Low, High, Max |
| `deepseek-v4-flash` | 1,048,576 | no | Low, High, Max |
| `deepseek-v4-pro` | 1,048,576 | no | Low, High, Max |
| `glm-5.4` | 1,000,000 | yes | Low, High, Max |
| `glm-5.3-flashx` | 1,000,000 | yes | |
| `kimi-k3.1-pro` | 1,048,576 | yes | |
| `qwen4-max` | 991,808 | yes | |
| `qwen3.8-flash` | 991,808 | yes | |
| `MiniMax-M4` | 1,000,000 | yes | |
| `gemini-4-hydrogen` | 1,048,576 | yes | |
| `gemini-4-neon` | 1,048,576 | yes | |

**Effort** in the model menu sets how long a model thinks. With **Default**, and for the models without levels, `dsh` sends no such setting and the model uses its own.

The prices are on [flatkey.ai/models](https://flatkey.ai/models). You pay for the tokens you use, there is no monthly plan to buy.

To use another model of your Flatkey account, add it on the same **Models** page. DeepSeek Harness then keeps your own list, also when a newer version of this plugin brings more models.

## On the command line

Install the plugin in the `headless` profile too:

```sh
npx @deepseek-ai/dsh plugin --profile headless add @flatkey-ai/dsh-flatkey
```

Save the model you want as `flatkey.yml`:

```yaml
- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: flatkey
    model: deepseek-v4-1-flash-1214
```

Then run a task in an empty folder:

```sh
export FLATKEY_API_KEY="YOUR_KEY"
npx @deepseek-ai/dsh --profile headless --patch ./flatkey.yml "Create a file hello.txt with a greeting."
```

## What the plugin does

The whole plugin is [one configuration file](cordis.patch.yml). It registers the provider `flatkey` with the adapter that is already part of DeepSeek Harness. The package contains no program, and nothing runs while it is installed.

- Your prompts, the tool definitions and results, attached pictures and your key go to `https://router.flatkey.ai/v1`. Read the [privacy policy](https://flatkey.ai/privacy).
- Your default model and the providers you added yourself stay as they are, with one exception. A provider you created with the ID `flatkey` is hidden while the plugin is installed and comes back when you remove it. The key you saved for it works for both.
- To see what was added without starting anything, run `npx @deepseek-ai/dsh --profile web --dump-config`.

DeepSeek Harness is still a preview and changes quickly. If it says that this plugin is incompatible, please [open an issue](https://github.com/flatkey-ai/dsh-flatkey/issues).

## Update or remove

```sh
npx @deepseek-ai/dsh plugin --profile web remove @flatkey-ai/dsh-flatkey
```

Restart `dsh` afterwards. To get a newer version, remove the plugin and add it again. Your saved key stays.

## Help

Write to support@flatkey.ai or [open an issue](https://github.com/flatkey-ai/dsh-flatkey/issues). Our [guide for DeepSeek Harness](https://docs.flatkey.ai/guides/deepseek-harness) lists common error messages and what to do.

## For contributors

```sh
npm ci --ignore-scripts
npm test
npm run check:models
```

`npm test` checks the configuration and that the table above matches it. `npm run check:models` compares the models with Flatkey's public price list and needs no key.

MIT license
