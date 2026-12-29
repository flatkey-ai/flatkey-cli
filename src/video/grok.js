import { compact, generationDuration, inputError, requireChoice, requireRange } from "./shared.js";

const MODEL_SPECS = {
  "grok-imagine-video": { resolutions: ["480p", "720p"], references: 7, sourceVideo: true },
  "grok-imagine-video-1.5": { resolutions: ["480p", "720p", "1080p"], references: 14, lastFrame: true },
  "grok-imagine-video-1.5-lite": { resolutions: ["480p", "720p", "1080p"], references: 14 },
};
const RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "5:2"];

export function buildGrokVideo(options, inputs) {
  const model = canonicalModel(options.model);
  const spec = MODEL_SPECS[model];
  if (!spec) throw inputError(`Unsupported Grok video model: ${options.model}.`);

  const action = options.action ?? "generate";
  requireChoice(action, ["generate", "edit", "extend"], "action");
  const prompt = String(options.prompt ?? "").trim();
  const media = collectInputs(inputs);

  if (action === "generate") return buildGenerate(options, media, { model, prompt, spec });
  return buildSourceVideoAction(options, media, { action, model, prompt, spec });
}

function buildGenerate(options, media, context) {
  const { model, prompt, spec } = context;
  if (media.videos.length) throw inputError("Reference video requires action edit or extend for Grok video.");
  if (media.audios.length) throw inputError("Grok video does not accept reference audio.");
  if (media.last) {
    if (!spec.lastFrame) throw inputError(`${model} does not support a last frame.`);
    if (!media.first) throw inputError("A Grok last frame requires a first frame.");
  }
  if (!prompt && !media.first && media.references.length === 0) {
    throw inputError("Grok video requires a prompt or image input.");
  }
  if (media.references.length > spec.references) {
    throw inputError(`${model} accepts a maximum of ${spec.references} reference images.`);
  }
  if (media.references.length && (media.first || media.last)) {
    throw inputError("Grok reference images cannot be combined with first or last frames.");
  }

  const duration = options.duration === undefined
    ? undefined
    : generationDuration(model, options.duration);
  if (model === "grok-imagine-video" && media.references.length && duration > 10) {
    throw inputError("grok-imagine-video reference generation supports a maximum duration of 10 seconds.");
  }
  const resolution = normalizeResolution(options.resolution, spec);
  if (resolution === "1080p" && media.references.length) {
    throw inputError("Grok reference generation does not support 1080p resolution.");
  }

  return compact({
    model: options.model,
    prompt: prompt || undefined,
    duration,
    aspect_ratio: options.ratio === undefined ? undefined : requireChoice(options.ratio, RATIOS, "ratio"),
    resolution,
    generate_audio: options.generate_audio,
    image: media.first ? { url: media.first.url } : undefined,
    last_frame: media.last ? { url: media.last.url } : undefined,
    reference_images: media.references.length ? media.references.map(({ url }) => ({ url })) : undefined,
  });
}

function buildSourceVideoAction(options, media, context) {
  const { action, model, prompt, spec } = context;
  if (!spec.sourceVideo) throw inputError(`${action} is only supported by grok-imagine-video.`);
  if (!prompt) throw inputError(`Grok video ${action} requires a prompt.`);
  if (media.videos.length !== 1) throw inputError(`Grok video ${action} requires exactly one source video.`);
  if (media.first || media.last || media.references.length || media.audios.length) {
    throw inputError(`Images and reference audio are not accepted for Grok video ${action}.`);
  }
  if (options.ratio !== undefined || options.resolution !== undefined) {
    throw inputError(`Ratio and resolution are not accepted for Grok video ${action}.`);
  }
  if (options.generate_audio !== undefined) {
    throw inputError(`Generate audio is not accepted for Grok video ${action}.`);
  }
  if (action === "edit" && options.duration !== undefined) {
    throw inputError("Duration is not accepted for Grok video edit.");
  }

  return compact({
    model: options.model,
    action,
    prompt,
    duration: action === "extend" && options.duration !== undefined
      ? requireRange(options.duration, 2, 10, "duration")
      : undefined,
    video: { url: media.videos[0].url },
  });
}

function collectInputs(inputs) {
  const media = { first: undefined, last: undefined, references: [], videos: [], audios: [] };
  for (const input of inputs) {
    if (input.kind === "image" && input.role === "first_frame") media.first = input;
    else if (input.kind === "image" && input.role === "last_frame") media.last = input;
    else if (input.kind === "image" && input.role === "reference_image") media.references.push(input);
    else if (input.kind === "video" && input.role === "reference_video") media.videos.push(input);
    else if (input.kind === "audio" && input.role === "reference_audio") media.audios.push(input);
    else throw inputError(`Unsupported Grok video input role: ${input.role}.`);
  }
  return media;
}

function canonicalModel(model) {
  return String(model ?? "").trim().toLowerCase().replace(/^x-ai\//, "");
}

function normalizeResolution(value, spec) {
  if (value === undefined) return undefined;
  return requireChoice(String(value).trim().toLowerCase(), spec.resolutions, "resolution");
}
