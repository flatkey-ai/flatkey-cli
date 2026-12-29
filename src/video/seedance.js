import { compact, generationDuration, inputError, requireChoice, requireRange, videoContent } from "./shared.js";

const RATIOS = ["16:9", "9:16", "4:3", "3:4", "1:1", "adaptive"];

export function buildSeedanceVideo(options, inputs, profile) {
  const { model, prompt, action, draft, draft_task_id: draftId } = options;
  const is25 = profile.family === "seedance-2.5";
  if (draftId !== undefined) return renderDraft(options, inputs);
  if (!prompt?.trim() && !inputs.length) throw inputError("Seedance requires a prompt or media input.");
  if (draft && action !== "generate") throw inputError("--draft cannot be combined with an edit or extension.");
  if (draft && options.resolution !== undefined && options.resolution !== "480p") {
    throw inputError("Seedance draft samples require 480p. Omit --resolution or use 480p.");
  }

  const images = inputs.filter(({ kind }) => kind === "image");
  const videos = inputs.filter(({ kind }) => kind === "video");
  const audio = inputs.filter(({ kind }) => kind === "audio");
  const hasFirstFrame = images.some(({ role }) => role === "first_frame");
  if (!hasFirstFrame && images.some(({ role }) => role === "last_frame")) {
    throw inputError("A Seedance last frame requires a first frame.");
  }
  for (const [items, max, label] of [[images, is25 ? 30 : 9, "images"], [videos, is25 ? 10 : 3, "videos"]]) {
    if (items.length > max) throw inputError(`Too many reference ${label} for ${model}: maximum ${max}.`);
  }
  if (is25 && audio.length > 10) throw inputError(`Too many reference audio clips for ${model}: maximum 10.`);
  if (audio.length && !images.length && !videos.length) {
    throw inputError("Reference audio requires a reference image or video.");
  }
  if (action !== "generate" && (!prompt?.trim() || videos.length !== 1 || inputs.length !== 1)) {
    throw inputError(`Seedance ${action} requires a prompt and exactly one source video.`);
  }
  const followSource = is25 && action === "edit";
  if (followSource && options.duration !== undefined && options.duration !== -1) {
    throw inputError("Seedance 2.5 edit follows the source video. Omit --duration.");
  }
  const duration = followSource ? -1 : generationDuration(model, options.duration ?? 5);
  const ratio = requireChoice(options.ratio ?? "adaptive", is25 ? RATIOS : [...RATIOS, "21:9"], "ratio");
  if (is25 && ratio !== "adaptive" && hasFirstFrame) {
    throw inputError("Seedance 2.5 first-frame input requires an adaptive ratio. Omit --ratio or use --ratio adaptive.");
  }
  if (followSource && ratio !== "adaptive") throw inputError("Seedance 2.5 edit requires an adaptive ratio.");
  const resolution = requireChoice(options.resolution ?? (draft ? "480p" : "720p"), profile.resolutions, "resolution");
  if (options.seed !== undefined) requireRange(options.seed, -1, 2147483647, "seed");
  if (options.fps !== undefined) requireChoice(options.fps, [24], "fps");
  if (options.output_format !== undefined) requireChoice(options.output_format, ["mp4", "mov"], "output format");
  const references = inputs.some(({ role }) => role.startsWith("reference_"));
  return compact({
    model,
    content: videoContent(prompt, inputs),
    duration,
    ratio,
    resolution,
    generate_audio: options.generate_audio ?? true,
    seed: options.seed,
    watermark: options.watermark,
    camera_fixed: options.camera_fixed,
    return_last_frame: options.return_last_frame,
    output_format: options.output_format,
    draft,
    omni_reference_task_type: is25 && references ? (action === "generate" ? "auto" : action) : undefined,
  });
}

// A final render inherits every option from the completed sample.
function renderDraft(options, inputs) {
  const id = options.draft_task_id;
  if (typeof id !== "string" || !id.trim()) throw inputError("Missing value for --draft-task-id.");
  const inherited = ["prompt", "duration", "seed", "generate_audio", "ratio", "fps", "camera_fixed",
    "watermark", "return_last_frame", "output_format", "draft"];
  if (inputs.length || options.action !== "generate" || inherited.some((key) => options[key] !== undefined)) {
    throw inputError("A draft render reuses the original settings. Supply only --model and --draft-task-id.");
  }
  if (options.resolution !== undefined && options.resolution !== "1080p") {
    throw inputError("A draft render requires 1080p.");
  }
  return {
    model: options.model,
    resolution: "1080p",
    content: [{ type: "draft_task", draft_task: { id: id.trim() } }],
  };
}
