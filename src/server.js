import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join, resolve } from "node:path";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import {
  DEFAULT_IMAGE_MODELS,
  DEFAULT_VIDEO_MODELS,
  DEFAULT_VIDEO_SECONDS,
  FlatkeyClient,
  IMAGE_OUTPUT_FORMATS,
  VIDEO_RATIOS,
  extractArtifacts,
  mimeFromUrl,
  modelIds,
  needsInlineImages,
  normalizeModels,
  planImageRequest,
  planVideoRequest,
  videoState,
  videoTaskId,
} from "./flatkey.js";

export const SERVER_NAME = "flatkey";
export const SERVER_VERSION = "0.3.0";

const LOCAL_MEDIA_TYPES = {
  ".png": { kind: "image", contentType: "image/png" },
  ".jpg": { kind: "image", contentType: "image/jpeg" },
  ".jpeg": { kind: "image", contentType: "image/jpeg" },
  ".webp": { kind: "image", contentType: "image/webp" },
  ".mp4": { kind: "video", contentType: "video/mp4" },
  ".mov": { kind: "video", contentType: "video/quicktime" },
};

const EXTENSIONS = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/**
 * @param {object} config
 * @param {string} [config.apiKey]    Flatkey API key used for every call.
 * @param {boolean} [config.local]    true when the server runs on the user's own machine (stdio).
 *                                    Enables reading local reference files and saving results to disk.
 * @param {string} [config.outputDir] Local mode: save every result here.
 */
export function createFlatkeyServer(config = {}) {
  const local = config.local ?? false;
  const outputDir = config.outputDir ? expandHome(config.outputDir) : undefined;
  const sleep = config.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  const pollIntervalMs = config.pollIntervalMs ?? 5000;
  const client = config.client ?? new FlatkeyClient(config);

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions: [
        "Flatkey generates images and videos through one API key.",
        "Call list_models before choosing a model you are not sure exists.",
        "Video generation is asynchronous: generate_video returns a task_id when the video is not ready yet; call get_video with it until status is completed.",
        local
          ? "Finished videos are saved to disk and the path is returned; image URLs are temporary, so pass save_to to keep a copy."
          : "Image and video URLs are temporary and open for anyone who has them, so tell the user to save what they want to keep.",
      ].join(" "),
    },
  );

  const fileHint = local
    ? "Each entry is an https URL or a local file path (local files are uploaded to Flatkey temporary storage first)."
    : "Each entry must be a public https URL.";
  const saveTo = local
    ? {
        save_to: z.string().optional().describe(
          "Local file or folder to save the result to, e.g. ~/Pictures/cover.png. Without it the result is returned as a temporary URL"
            + (outputDir ? ` and also saved in ${outputDir}.` : "."),
        ),
      }
    : {};

  server.registerTool(
    "generate_image",
    {
      title: "Generate image",
      description:
        "Generate or edit an image with a Flatkey image model (GPT Image, Gemini, Seedream, Grok and others). "
        + "Pass reference_images to edit or restyle existing images. Spends Flatkey credits.",
      inputSchema: {
        prompt: z.string().min(1).describe("What the image should show."),
        model: z.string().trim().optional().describe('Image model id. Leave it out for a current default that takes the other options. Use list_models with type "image" to see what is available.'),
        reference_images: z.array(z.string()).max(30).optional().describe(`Reference images to edit or follow. ${fileHint}`),
        size: z.string().optional().describe('Not for Gemini image models. e.g. "1024x1024", "1536x1024", "1024x1536".'),
        n: z.number().int().min(1).max(4).optional().describe("Not for Gemini and Seedream image models. Number of images."),
        quality: z.enum(["low", "medium", "high", "auto"]).optional().describe("Not for Gemini and Seedream image models."),
        output_format: z.enum(IMAGE_OUTPUT_FORMATS).optional().describe("Not for Gemini image models. gif produces an animation, with gpt image models only."),
        frame_count: z.number().int().min(1).optional().describe("Animated gif only: number of frames."),
        frame_duration_ms: z.number().int().min(1).optional().describe("Animated gif only: milliseconds per frame."),
        ...saveTo,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    tool(async (args) => {
      const media = await resolveMedia([
        ...(args.reference_images ?? []).map((value) => ({ value, kind: "image" })),
      ]);
      const model = await chooseModel("image", args.model, DEFAULT_IMAGE_MODELS,
        (candidate) => planImageRequest({ ...args, model: candidate, media }));
      const response = await client.generateImage({ ...args, model, media });
      const artifacts = extractArtifacts(response);
      if (artifacts.length === 0) {
        throw new Error(`${model} returned no image. The prompt may have been refused, or the model is not an image model.`);
      }
      return deliver({ kind: "image", artifacts, summary: { model }, saveTo: args.save_to, format: args.output_format });
    }),
  );

  server.registerTool(
    "generate_video",
    {
      title: "Generate video",
      description:
        "Start a video generation with a Flatkey video model (Seedance, Kling, Wan, MiniMax H3, Grok and others) from a prompt, optionally with "
        + "reference images, reference videos, or first and last frames. Waits up to wait_seconds for the result; if the video "
        + "is still rendering it returns status \"processing\" and a task_id to pass to get_video. Spends Flatkey credits.",
      inputSchema: {
        prompt: z.string().min(1).describe("What happens in the video: subject, action, camera, style."),
        model: z.string().trim().optional().describe('Video model id. Leave it out for a current default that takes the other options. Use list_models with type "video" to see what is available.'),
        duration: z.number().int().min(1).max(60).optional().describe(
          `Length in whole seconds. Default ${DEFAULT_VIDEO_SECONDS}. Most models make 4 to 15; Seedance 2.5, Kling 4.0, Wan 3.0 and Magi 2 up to 30, HappyWan up to 45.`,
        ),
        ratio: z.enum(VIDEO_RATIOS).optional().describe("Not for Kling models. Aspect ratio; adaptive follows the input images."),
        resolution: z.string().optional().describe(
          "480p, 720p or 1080p for most models; also 4k for seedance-2.0; 768P or 2K for MiniMax-H3; only 1080p for magi-2. Default 720p, or the model's nearest.",
        ),
        generate_audio: z.boolean().optional().describe("Not for Kling models. Generate a sound track where the model supports it. Default true."),
        reference_images: z.array(z.string()).max(50).optional().describe(`Not for Kling models. Images the video should follow (character, product, style). ${fileHint}`),
        reference_videos: z.array(z.string()).max(10).optional().describe(`Only for Seedance, MiniMax-H3, Wan 3.0, HappyWan and Magi 2: videos to follow for motion (.mp4 or .mov). ${fileHint}`),
        first_frame: z.string().optional().describe(`Image used as the first frame. ${local ? "URL or local file path." : "Public https URL."}`),
        last_frame: z.string().optional().describe(`Not for Grok models. Image used as the last frame, together with first_frame. ${local ? "URL or local file path." : "Public https URL."}`),
        wait_seconds: z.number().int().min(0).max(280).optional().describe("How long to wait for the finished video before returning a task_id. Default 45."),
        ...saveTo,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    tool(async (args, extra) => {
      const media = await resolveMedia([
        ...(args.first_frame ? [{ value: args.first_frame, kind: "image", role: "first_frame" }] : []),
        ...(args.last_frame ? [{ value: args.last_frame, kind: "image", role: "last_frame" }] : []),
        ...(args.reference_images ?? []).map((value) => ({ value, kind: "image" })),
        ...(args.reference_videos ?? []).map((value) => ({ value, kind: "video", role: "reference_video" })),
      ], { inline: needsInlineImages(args.model), model: args.model });
      const model = await chooseModel("video", args.model, DEFAULT_VIDEO_MODELS,
        (candidate) => planVideoRequest({ ...args, model: candidate, media }));
      const response = await client.generateVideo({ ...args, model, media });
      const taskId = videoTaskId(response);
      return waitForVideo({ response, taskId, model, waitSeconds: args.wait_seconds ?? 45, saveTo: args.save_to, extra });
    }),
  );

  server.registerTool(
    "get_video",
    {
      title: "Get video result",
      description:
        "Check a video generation started with generate_video. Returns status processing, completed (with the video URL) or failed. "
        + "Checking does not spend credits.",
      inputSchema: {
        task_id: z.string().min(1).describe("The task_id returned by generate_video."),
        wait_seconds: z.number().int().min(0).max(280).optional().describe("Keep checking for up to this long before returning. Default 30."),
        ...saveTo,
      },
      annotations: { readOnlyHint: !local, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    tool(async (args, extra) => {
      const response = await client.getVideo(args.task_id);
      return waitForVideo({ response, taskId: args.task_id, waitSeconds: args.wait_seconds ?? 30, saveTo: args.save_to, extra });
    }),
  );

  server.registerTool(
    "list_models",
    {
      title: "List models",
      description: "List the model ids this Flatkey key can use, optionally filtered by type.",
      inputSchema: {
        type: z.enum(["image", "video", "audio", "text"]).optional().describe("Only models of this type."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    tool(async (args) => {
      const models = normalizeModels(await client.listModels(), args.type);
      return text({ count: models.length, models });
    }),
  );

  server.registerTool(
    "get_credits",
    {
      title: "Get credit balance",
      description: "Show the Flatkey credit balance for this key. Top up at https://console.flatkey.ai.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    tool(async () => text(await client.getCredits())),
  );

  return server;

  // ---- helpers ----

  // The model a call runs on: the one it names, else the first preferred model the
  // key can use whose request accepts the options of the call. The tool's answer
  // says which one it was.
  async function chooseModel(type, named, preferred, plan) {
    if (named) return named;
    // A list that cannot be read must not stop a generation: the request itself
    // then says what is wrong, for example that the key is not valid.
    const usable = await client.listModels().then(modelIds, () => undefined);
    const refusals = [];
    for (const model of preferred) {
      if (usable && !usable.has(model)) continue;
      try {
        plan(model);
        return model;
      } catch (error) {
        refusals.push(error.message);
      }
    }
    if (refusals.length > 0) throw new Error(refusals.join(" "));
    throw new Error(`None of the default ${type} models is available to this key. Call list_models with type "${type}" and pass one as model.`);
  }

  async function waitForVideo({ response, taskId, model, waitSeconds, saveTo: target, extra }) {
    const deadline = Date.now() + waitSeconds * 1000;
    const progressToken = extra?._meta?.progressToken;
    let last = response;
    let checks = 0;
    for (;;) {
      const state = videoState(last);
      if (state === "failed") {
        throw new Error(last?.error?.message ?? last?.message ?? `Video generation failed${taskId ? `: ${taskId}` : ""}`);
      }
      if (state === "completed") {
        let artifacts = extractArtifacts(last);
        // Some models finish without a URL in the status body; the router then serves the file itself.
        if (artifacts.length === 0 && taskId) artifacts = [{ url: client.videoContentUrl(taskId) }];
        return deliver({ kind: "video", artifacts, summary: clean({ status: "completed", task_id: taskId, model }), saveTo: target });
      }
      if (!taskId) throw new Error("Flatkey accepted the request but returned no task id and no video.");
      if (Date.now() + pollIntervalMs > deadline || extra?.signal?.aborted) {
        return text(clean({
          status: "processing",
          task_id: taskId,
          model,
          next: `The video is still rendering. Call get_video with task_id "${taskId}" in about 30 seconds.`,
        }));
      }
      await sleep(pollIntervalMs);
      checks += 1;
      if (progressToken !== undefined) {
        await extra.sendNotification({
          method: "notifications/progress",
          params: { progressToken, progress: checks, message: "Rendering video" },
        }).catch(() => {});
      }
      last = await client.getVideo(taskId);
    }
  }

  async function resolveMedia(entries, { inline = false, model } = {}) {
    const media = [];
    for (const entry of entries) {
      if (/^https?:\/\//i.test(entry.value)) {
        const guessedVideo = /\.(mp4|mov)([?#]|$)/i.test(entry.value);
        if (entry.kind === "image" && guessedVideo) throw new Error(`Expected an image but got a video: ${entry.value}`);
        if (inline && entry.kind === "image") {
          // The server fetching a caller-supplied URL is only safe on the caller's own machine.
          if (!local) {
            throw new Error(`${model} needs its input image as base64 data, which this hosted server cannot prepare from a URL. Use a Seedance model for image-to-video, or run the server locally.`);
          }
          const { buffer, contentType } = await client.download(entry.value);
          media.push({ url: toDataUri(buffer, contentType ?? mimeFromUrl(entry.value), entry.value), kind: "image", role: entry.role });
          continue;
        }
        media.push({ url: entry.value, kind: entry.kind, role: entry.role });
        continue;
      }
      if (!local) {
        throw new Error(`"${entry.value}" is not a public https URL. This hosted server cannot read files from your computer.`);
      }
      const path = resolve(expandHome(entry.value));
      const type = LOCAL_MEDIA_TYPES[extname(path).toLowerCase()];
      if (!type || type.kind !== entry.kind) {
        throw new Error(`Unsupported ${entry.kind} file: ${entry.value}`);
      }
      if (inline && type.kind === "image") {
        media.push({ url: toDataUri(await readFile(path), type.contentType, entry.value), kind: "image", role: entry.role });
        continue;
      }
      const url = await client.uploadTempMedia({
        kind: type.kind,
        file: await readFile(path),
        filename: basename(path),
        contentType: type.contentType,
      });
      media.push({ url, kind: type.kind, role: entry.role, mime: type.contentType });
    }
    return media;
  }

  async function deliver({ kind, artifacts, summary, saveTo: target, format }) {
    const content = [];
    const results = [];
    const saveDir = target ?? outputDir;
    for (const [index, artifact] of artifacts.entries()) {
      const result = {};
      const routerFile = artifact.url ? client.isRouterFile(artifact.url) : false;
      if (artifact.url) result.url = artifact.url;
      // The URL of a finished video is temporary and a video costs far more than a picture,
      // so local mode always keeps a copy.
      if (local && (saveDir || !artifact.url || routerFile)) {
        let buffer;
        let mimeType = artifact.mimeType;
        if (artifact.base64) buffer = Buffer.from(artifact.base64, "base64");
        else ({ buffer, contentType: mimeType } = await client.download(artifact.url));
        result.path = await save({ buffer, kind, index, count: artifacts.length, mimeType, format, target: saveDir });
      } else if (artifact.base64) {
        // No disk to write to: hand the bytes to the client as an image block.
        if (kind === "image") {
          content.push({ type: "image", data: artifact.base64, mimeType: artifact.mimeType ?? "image/png" });
          result.inline = true;
        }
      }
      results.push(result);
    }
    content.unshift({ type: "text", text: JSON.stringify({ ...summary, [`${kind}s`]: results }, null, 2) });
    return { content };
  }

  async function save({ buffer, kind, index, count, mimeType, format, target }) {
    const extension = (format === "jpeg" ? "jpg" : format)
      ?? EXTENSIONS[String(mimeType ?? "").split(";")[0].trim()]
      ?? (kind === "video" ? "mp4" : "png");
    let path = resolve(expandHome(target ?? join(homedir(), "flatkey-output")));
    const isDir = !extname(path) || await stat(path).then((info) => info.isDirectory(), () => false);
    if (isDir) {
      await mkdir(path, { recursive: true });
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
      path = join(path, `flatkey-${kind}-${stamp}${count > 1 ? `-${index + 1}` : ""}.${extension}`);
    } else {
      await mkdir(resolve(path, ".."), { recursive: true });
      if (index > 0) path = `${path.slice(0, -extname(path).length)}-${index + 1}${extname(path)}`;
    }
    await writeFile(path, buffer);
    return path;
  }
}

const MAX_INLINE_IMAGE_BYTES = 10 * 1024 * 1024;

function toDataUri(buffer, contentType, source) {
  if (buffer.length > MAX_INLINE_IMAGE_BYTES) {
    throw new Error(`Input image is larger than 10 MB: ${source}`);
  }
  const mimeType = String(contentType).split(";")[0].trim();
  if (!mimeType.startsWith("image/")) throw new Error(`Expected an image but got ${mimeType}: ${source}`);
  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

// Turns thrown errors into MCP tool errors the model can read and act on.
function tool(handler) {
  return async (args, extra) => {
    try {
      return await handler(args ?? {}, extra);
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error?.message ?? String(error) }] };
    }
  };
}

function text(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function clean(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function expandHome(path) {
  if (path === "~") return homedir();
  if (typeof path === "string" && path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}
