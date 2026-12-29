# Flatkey: images and videos

A plugin for Claude Code and Grok Build. It connects the agent to [Flatkey](https://flatkey.ai/mcp)'s hosted server for pictures and videos, and it brings a guide that makes the agent plan first, name the price and ask before it spends anything.

Flatkey makes this plugin. You need a Flatkey account with credit, and there is no monthly plan to buy.

## Install

In Claude Code:

```text
/plugin install flatkey --marketplace flatkey-ai/flatkey-mcp
```

Then type `/mcp`, pick the `flatkey` server and sign in. The browser opens Flatkey, shows which app asks, and you allow it. You copy no key.

Ask for something, for example:

> Plan three clips of 5 seconds for this product: https://example.com/bottle.png. Stay under $2 in total.

## What is in it

| File | What it does |
| --- | --- |
| [`.mcp.json`](.mcp.json) | Names the server `https://console.flatkey.ai/mcp`. It holds no key. |
| [`skills/flatkey-image-video/SKILL.md`](skills/flatkey-image-video/SKILL.md) | The guide: check the balance, plan, price, ask, make, check the result, report the cost. |

The plugin has no hooks, no commands and no program that runs on your computer.

The server has five tools. `generate_image` and `generate_video` spend credit. `get_video`, `list_models` and `get_credits` don't.

## Network, sign-in and data

- The agent talks to one address, `console.flatkey.ai`, and opens the pictures and videos at the addresses it gets back.
- The sign-in is OAuth 2.1 with PKCE. Flatkey then makes an API key for this app alone and names it after the app, for example `Claude Code (MCP)`.
- To limit or end the access, open the [API Keys page](https://console.flatkey.ai/keys). In the menu (⋯) of that key you can set an amount or delete the key. The guide is only an instruction to a model. The limit of the key is what really holds.
- Prompts, settings and the addresses of references go to Flatkey and the model services it uses. Read the [privacy policy](https://flatkey.ai/privacy).
- The address of a finished picture or video works for a limited time, and anyone who has it can open the file.

## Help and license

Write to support@flatkey.ai or [open an issue](https://github.com/flatkey-ai/flatkey-mcp/issues). [Guide in the Flatkey docs](https://docs.flatkey.ai/guides/flatkey-mcp). [MIT license](https://github.com/flatkey-ai/flatkey-mcp/blob/main/LICENSE).
