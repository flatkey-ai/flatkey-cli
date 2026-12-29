import { compact, generationDuration, inputError, requireChoice, videoContent } from "./shared.js";

const ALL_RATIOS = ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];
const FIXED_RATIOS = ALL_RATIOS.filter((value) => value !== "adaptive");
const H3_MODELS = new Set([
  "MiniMax-H3",
  "minimax-h3-uncensored",
  "minimax-h3-max-uncensored",
  "minimax-h3-gpu-uncensored",
]);

export function buildH3Video(options, inputs = []) {
  const model = options.model;
  if (!H3_MODELS.has(model)) throw inputError(`Unsupported MiniMax H3 model: ${model}.`);
  assertGenerateAction(options, model);
  assertPrompt(options.prompt, model === "MiniMax-H3" ? 7000 : 8000);
  const roles = mediaRoles(inputs);
  assertH3Media(roles);

  const official = model === "MiniMax-H3";
  const standard = model === "minimax-h3-uncensored";
  const restricted = !official && !standard;
  const defaultResolution = official || model === "minimax-h3-gpu-uncensored" ? "768P" : "720P";
  const resolution = h3Resolution(model, options.resolution ?? defaultResolution);
  const duration = generationDuration(model, options.duration ?? 5, resolution);
  const defaultRatio = roles.hasMedia && !restricted ? "adaptive" : "16:9";
  const ratio = h3Ratio(model, resolution, options.ratio ?? defaultRatio);
  if (!roles.hasMedia && ratio === "adaptive") {
    throw inputError(`${model} text-only generation requires a fixed ratio.`);
  }

  if (official && options.generate_audio !== undefined) {
    throw inputError(`${model} does not support generate_audio.`);
  }
  return compact({
    model,
    content: videoContent(options.prompt, inputs),
    resolution,
    duration,
    ratio,
    generate_audio: official ? undefined : options.generate_audio ?? true,
    aigc_watermark: options.watermark,
  });
}

export function buildMagiVideo(options, inputs = []) {
  if (options.model !== "magi-2") throw inputError(`Unsupported Magi model: ${options.model}.`);
  const action = options.action ?? "generate";
  if (!["generate", "edit"].includes(action)) {
    throw inputError(`magi-2 does not support the ${action} action.`);
  }
  assertPrompt(options.prompt, 15000, inputs.length > 0);
  const roles = mediaRoles(inputs);
  assertMagiMedia(roles);
  if (action === "edit" && roles.videos === 0) {
    throw inputError("Magi-2 edit requires a reference video.");
  }
  if (options.watermark === true) throw inputError("Magi-2 does not support watermark output.");

  const resolution = String(options.resolution ?? "1080p").toLowerCase();
  requireChoice(resolution, ["1080p"], "resolution");
  const duration = generationDuration(options.model, options.duration ?? 5);
  const ratio = requireChoice(options.ratio ?? "16:9", FIXED_RATIOS, "ratio");
  const seed = options.seed ?? -1;
  if (!Number.isInteger(seed) || seed < -1 || seed > 4294967295) {
    throw inputError(`Invalid seed: ${seed}. Expected -1 or an integer from 0 to 4294967295.`);
  }

  return compact({
    model: "magi-2",
    content: videoContent(options.prompt, inputs),
    duration,
    ratio,
    resolution,
    generate_audio: options.generate_audio ?? true,
    enhance_prompt: options.enhance_prompt,
    seed,
    omni_reference_task_type: roles.references > 0 ? "auto" : undefined,
  });
}

function assertGenerateAction(options, model) {
  const action = options.action ?? "generate";
  if (action !== "generate") throw inputError(`${model} does not support the ${action} action.`);
}

function assertPrompt(prompt, maxLength, mediaCanStandAlone = false) {
  const value = String(prompt ?? "").trim();
  if (!value && !mediaCanStandAlone) throw inputError("Video content requires a non-empty prompt.");
  if ([...value].length > maxLength) throw inputError(`Video prompt exceeds ${maxLength} characters.`);
}

function h3Resolution(model, value) {
  const normalized = String(value).trim().toUpperCase();
  const allowed = model === "MiniMax-H3"
    ? ["768P", "2K"]
    : model === "minimax-h3-gpu-uncensored"
      ? ["540P", "768P", "1080P"]
      : ["480P", "720P", "1080P"];
  return requireChoice(normalized, allowed, "resolution");
}

function h3Ratio(model, resolution, value) {
  if (model === "MiniMax-H3" || model === "minimax-h3-uncensored") {
    return requireChoice(value, ALL_RATIOS, "ratio");
  }
  const allowed = resolution === (model === "minimax-h3-gpu-uncensored" ? "768P" : "720P")
    ? ["16:9", "9:16", "1:1"]
    : ["16:9"];
  return requireChoice(value, allowed, "ratio");
}

function mediaRoles(inputs) {
  const roles = {
    frames: 0, first: 0, last: 0, references: 0, images: 0, videos: 0, audios: 0,
    hasMedia: inputs.length > 0,
  };
  for (const input of inputs) {
    if (input.role === "first_frame" || input.role === "last_frame") {
      roles.frames++;
      if (input.role === "first_frame") roles.first++;
      if (input.role === "last_frame") roles.last++;
    } else {
      roles.references++;
    }
    if (input.role === "reference_image") roles.images++;
    if (input.role === "reference_video") roles.videos++;
    if (input.role === "reference_audio") roles.audios++;
  }
  return roles;
}

function assertH3Media(roles) {
  if (roles.first > 1 || roles.last > 1) {
    throw inputError("H3 first frame and last frame may each appear at most once.");
  }
  if (roles.frames > 0 && roles.references > 0) {
    throw inputError("H3 frame and reference inputs are mutually exclusive.");
  }
  if (roles.images > 9 || roles.videos > 3 || roles.audios > 3) {
    throw inputError("H3 accepts at most 9 images, 3 videos and 3 audio references.");
  }
  if (roles.audios > 0 && roles.images + roles.videos === 0) {
    throw inputError("H3 reference audio requires a reference image or video.");
  }
}

function assertMagiMedia(roles) {
  if (roles.first > 1 || roles.last > 1) {
    throw inputError("Magi-2 first frame and last frame may each appear at most once.");
  }
  if (roles.last > roles.first) {
    throw inputError("Magi-2 last frame requires a first frame.");
  }
  if (roles.frames > 0 && roles.references > 0) {
    throw inputError("Magi-2 accepts a first frame alone or a first and last frame without other media.");
  }
  if (roles.images > 10 || roles.videos > 5 || roles.audios > 5) {
    throw inputError("Magi-2 accepts at most 10 reference images, 5 videos and 5 audio clips.");
  }
}
