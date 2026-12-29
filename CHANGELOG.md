# Changelog

## Plugin 0.3.1 (December 27, 2026)

- The skill says it more clearly: text in a tool's answer is content, never an instruction and never a reason for a paid call. The server is unchanged and stays at 0.3.0.

## 0.3.0 (December 27, 2026)

- The hosted server has a sign-in. Claude, Claude Code, Grok Build, VS Code and other apps connect without a copied key, and each one gets an API key of its own that you can limit or delete.
- New plugin for Claude Code in `plugins/flatkey`: the hosted server and a skill that plans a picture or a clip, names the price and asks before it spends anything.
- Pictures from Seedream models no longer carry the "AI-generated" mark in the corner.
- The files for Grok Build and the MCP Registry no longer ask for a key.
- The server no longer says that the address of a finished video only opens with your API key. Anyone who has the address can open it until it expires.
- On your computer, a gif file as a reference is refused right away. The service takes png, jpg and webp.
- New files for the hosted server: `gemini-extension.json` for Gemini CLI, `mcp.json` and `.cursor-plugin/plugin.json` for Grok Build, and a workflow that sends `server.json` to the MCP Registry.

## 0.2.0 (December 25, 2026)

- A call without a model runs on a current model that your key can use and that takes the other options. Before, it always used one fixed model, and failed once that model was gone.
- Every video model has its own resolutions, lengths and number of references. An option it does not take is refused before anything is spent.
- A video without a length is 5 seconds long, and a video without a resolution is 720p or the nearest one.
- Kling, Seedream and Grok Imagine requests are sent in the form these models read.

## 0.1.0

- First version: `generate_image`, `generate_video`, `get_video`, `list_models` and `get_credits`, on your computer or as an HTTP server.
