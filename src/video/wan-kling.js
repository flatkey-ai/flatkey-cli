import { compact, generationDuration, inputError, requireChoice, videoContent } from "./shared.js";

const WAN_MODELS = ["wan3.0-video", "wan3.0-video-prime"];
const HAPPYWAN_MODELS = ["happywan", "happywan-prime"];
const KLING_MODELS = ["kling-4.0", "kling-4.0-flash", "kling-4.5-preview"];
const WAN_RATIOS = ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];

export function buildWanVideo(options, inputs = []) {
  const model = String(options.model).toLowerCase();
  const happyWan = HAPPYWAN_MODELS.includes(model);
  requireChoice(model, happyWan ? HAPPYWAN_MODELS : WAN_MODELS, "WAN video model");
  const action = requireChoice(options.action ?? "generate", ["generate", "edit"], "action");
  const frames = inputs.filter(({ role }) => role === "first_frame" || role === "last_frame");
  const references = inputs.filter(({ role }) => role !== "first_frame" && role !== "last_frame");
  if (frames.length && references.length) {
    throw inputError("Keep either the frames or the reference files, not both.");
  }
  if (!happyWan && frames.length && !frames.some(({ role }) => role === "first_frame")) {
    throw inputError("WAN 3.0 requires a first frame before the last frame.");
  }

  const imageCount = references.filter(({ kind }) => kind !== "video").length;
  const videoCount = references.filter(({ kind }) => kind === "video").length;
  const maxImages = happyWan ? 50 : 10;
  const maxVideos = happyWan ? 10 : 5;
  if (imageCount > maxImages) throw inputError(`${model} accepts a maximum of ${maxImages} image or audio references.`);
  if (videoCount > maxVideos) throw inputError(`${model} accepts a maximum of ${maxVideos} videos.`);

  const prompt = options.prompt?.trim() ?? "";
  let duration;
  let requestPrompt = prompt;
  if (action === "edit") {
    if (!prompt) throw inputError(`${model} edit requires a non-empty prompt.`);
    if (inputs.length !== 1 || videoCount !== 1) {
      throw inputError(`${model} edit requires exactly one source video.`);
    }
    if (options.duration !== undefined && options.duration !== -1) {
      throw inputError(`${model} edit follows the source video duration. Omit --duration.`);
    }
    if (options.ratio !== undefined && options.ratio.toLowerCase() !== "adaptive") {
      throw inputError(`${model} edit follows the source video ratio. Omit --ratio or use adaptive.`);
    }
    duration = -1;
    if (!happyWan) requestPrompt = `Edit the source video. ${prompt}`;
  } else {
    if (!prompt && inputs.length === 0) throw inputError(`${model} requires a prompt or media input.`);
    duration = generationDuration(model, options.duration ?? 5);
  }

  const resolution = requireChoice((options.resolution ?? "720P").toUpperCase(), ["480P", "720P", "1080P"], "resolution");
  const ratio = action === "edit"
    ? "adaptive"
    : requireChoice((options.ratio ?? "adaptive").toLowerCase(), WAN_RATIOS, "ratio");
  const body = {
    model,
    prompt: requestPrompt || undefined,
    content: videoContent(requestPrompt, inputs),
    duration,
    resolution,
    ratio,
    generate_audio: options.generate_audio ?? true,
    seed: options.seed,
    prompt_extend: options.enhance_prompt,
    watermark: options.watermark,
  };
  if (happyWan) {
    body.reference_task_type = action === "edit"
      ? "edit"
      : references.length ? "reference" : "auto";
    body.return_last_frame = options.return_last_frame;
  }
  return compact(body);
}

export function buildKlingVideo(options, inputs = []) {
  const model = requireChoice(String(options.model).toLowerCase(), KLING_MODELS, "Kling video model");
  const preview45 = model === "kling-4.5-preview";
  requireChoice(options.action ?? "generate", ["generate"], "action");
  if (options.ratio !== undefined) throw inputError(`${model} does not accept a ratio.`);
  if (options.generate_audio !== undefined) throw inputError(`${model} does not support generated audio.`);
  const prompt = options.prompt?.trim() ?? "";
  if (!prompt) throw inputError(`${model} prompt is required.`);
  const duration = generationDuration(model, options.duration ?? 5);
  const resolution = requireChoice((options.resolution ?? (preview45 ? "1080p" : "720p")).toLowerCase(),
    preview45 ? ["480p", "1080p"] : ["720p", "1080p"], "resolution");
  if (inputs.some(({ kind }) => kind === "video")) throw inputError(`${model} does not support video input.`);
  if (inputs.some(({ kind }) => kind === "audio")) throw inputError(`${model} does not support audio input.`);
  const first = inputs.filter(({ role }) => role !== "last_frame");
  const last = inputs.filter(({ role }) => role === "last_frame");
  if (first.length > 1) throw inputError(`${model} accepts one first frame and an optional last frame.`);
  if (last.length && !first.length) throw inputError("A last frame requires a first frame.");
  const promptMode = options.prompt_mode === undefined
    ? undefined
    : requireChoice(options.prompt_mode, ["director", "precision"], "prompt mode");
  if (promptMode && !preview45) throw inputError("--prompt-mode is supported only by kling-4.5-preview.");
  if (promptMode && first.length) throw inputError("--prompt-mode is available only for Kling 4.5 text-to-video requests.");

  return compact({
    model,
    prompt,
    duration,
    resolution,
    image: first[0]?.url,
    metadata: last[0]
      ? { image_tail: last[0].url }
      : promptMode ? { settings: { prompt_mode: promptMode } } : undefined,
  });
}
