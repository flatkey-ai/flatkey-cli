import { videoProfile } from "./catalog.js";
import { buildGrokVideo } from "./grok.js";
import { buildH3Video, buildMagiVideo } from "./h3-magi.js";
import { buildSeedanceVideo } from "./seedance.js";
import { compact, inputError, requireChoice, requireRange, videoOutputFormat } from "./shared.js";
import { buildKlingVideo, buildWanVideo } from "./wan-kling.js";

const BUILDERS = {
  "seedance-2.0": buildSeedanceVideo, "seedance-2.5": buildSeedanceVideo,
  wan: buildWanVideo, happywan: buildWanVideo, kling: buildKlingVideo,
  grok: buildGrokVideo, h3: buildH3Video, magi: buildMagiVideo,
};

const BOOLEANS = ["generate_audio", "draft", "return_last_frame", "enhance_prompt", "watermark", "camera_fixed"];
const EXTRAS = ["seed", "fps", "draft_task_id", "prompt_mode", ...BOOLEANS.slice(1)];
const flag = (key) => "--" + key.replaceAll("_", "-");

function videoOptions(raw) {
  const options = { ...raw, action: raw.action ?? "generate", ratio: raw.ratio ?? raw.aspect };
  if (raw.ratio !== undefined && raw.aspect !== undefined && raw.ratio !== raw.aspect) {
    throw inputError("--ratio and --aspect must agree.");
  }
  for (const key of ["model", "prompt", "resolution", "ratio", "action", "output_format", "draft_task_id", "prompt_mode"]) {
    const value = options[key];
    if (value !== undefined && (typeof value !== "string" || !value.trim())) {
      throw inputError(`Missing value for ${flag(key)}.`);
    }
  }
  if (options.model) options.model = options.model.trim();
  if (options.prompt) options.prompt = options.prompt.trim();
  if (options.resolution) options.resolution = options.resolution.trim().toLowerCase();
  if (options.prompt_mode) options.prompt_mode = options.prompt_mode.trim().toLowerCase();
  if (options.output_format) options.output_format = videoOutputFormat(options.output_format);
  for (const key of BOOLEANS) {
    if (raw[key] === undefined) continue;
    if (![true, false, "true", "false"].includes(raw[key])) throw inputError(`Use true or false for ${flag(key)}.`);
    options[key] = raw[key] === true || raw[key] === "true";
  }
  for (const key of ["duration", "seed", "fps"]) {
    if (raw[key] === undefined) continue;
    if (!/^-?\d+$/.test(String(raw[key])) || !Number.isSafeInteger(Number(raw[key]))) {
      throw inputError(`Invalid ${flag(key)}: expected a whole number.`);
    }
    options[key] = Number(raw[key]);
  }
  return options;
}

function videoInputs(media, profile) {
  const family = profile?.family;
  const frames = new Set();
  return media.map(({ kind, role, url, name }) => {
    const option = name?.replace(/_url$/, "");
    const frame = option === "first_frame" || option === "last_frame";
    role ??= frame ? option : "reference_" + kind;
    if (!["image", "video", "audio"].includes(kind) || typeof url !== "string" || !url.trim()) {
      throw inputError(`Missing or invalid media for ${flag(name ?? "file")}.`);
    }
    if (role === "first_frame" || role === "last_frame") {
      if (kind !== "image") throw inputError("Video first-frame and last-frame inputs must be images.");
      if (frames.has(role)) throw inputError(`Only one ${role.replace("_", " ")} is allowed.`);
      frames.add(role);
    } else if (role !== "reference_" + kind) {
      throw inputError(`Unsupported ${kind} input role: ${role}.`);
    }
    if (name?.endsWith("_url")) {
      if (url.startsWith("asset://")) {
        if (!/^asset:\/\/ast_[a-zA-Z0-9]{32}$/.test(url) || !(family?.startsWith("seedance") || family === "magi")) {
          throw inputError(`Unsupported asset for ${flag(name)}. Use an HTTPS URL or a compatible model.`);
        }
      } else {
        if (url !== url.trim() || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
          throw inputError(`Invalid ${flag(name)}: expected an HTTP or HTTPS URL.`);
        }
        const parsed = new URL(url);
        if (parsed.username || parsed.password) throw inputError(`Remove embedded credentials from ${flag(name)}.`);
        if (profile?.httpsOnly && parsed.protocol !== "https:") {
          throw inputError(`${flag(name)} requires an HTTPS URL for this model.`);
        }
        if (family === "magi" && (url.includes("#") || Buffer.byteLength(url) > 8192)) {
          throw inputError(`Use a Magi-2 media URL of at most 8192 bytes without a fragment for ${flag(name)}.`);
        }
      }
    }
    return { kind, role, url };
  });
}

export function buildVideoRequest(raw, media) {
  const options = videoOptions(raw);
  const profile = videoProfile(options.model);
  const inputs = videoInputs(media, profile);
  const allowed = profile?.extras ?? ["fps"];
  // Most models have no container parameter. The local save step handles it.
  if (!allowed.includes("output_format") || options.output_format === "original" || options.draft_task_id) {
    delete options.output_format;
  }
  for (const key of EXTRAS) {
    if (options[key] !== undefined && !allowed.includes(key)) {
      throw inputError(`${flag(key)} is unsupported for ${options.model}.`);
    }
  }
  if (!(profile?.actions ?? ["generate"]).includes(options.action)) {
    throw inputError(`${options.model} does not support --action ${options.action}.`);
  }
  if (!profile) return { path: "/v1/video/generations", body: legacyRequest(options, inputs) };
  if (profile.family === "h3") {
    options.model = options.model.toLowerCase() === "minimax-h3" ? "MiniMax-H3" : options.model.toLowerCase();
  }
  if (profile.family === "magi") options.model = "magi-2";
  return { path: "/v1/videos", body: BUILDERS[profile.family](options, inputs, profile) };
}

// Keep the original endpoint for explicit custom model IDs and older Veo/Sora catalogs.
function legacyRequest(options, inputs) {
  const { model, prompt, duration, ratio, resolution, fps } = options;
  if (inputs.some((entry) => entry.role !== "reference_image")) {
    throw inputError(`${model} only supports reference images through the legacy video endpoint.`);
  }
  if (!prompt && !inputs.length) throw inputError("Supply a video prompt or reference image.");
  if (inputs.length > 5) throw inputError("Too many reference images for video generation: maximum 5.");
  if (ratio !== undefined) requireChoice(ratio, ["16:9", "9:16", "4:3", "3:4", "21:9", "1:1", "adaptive"], "ratio");
  if (resolution !== undefined) requireChoice(resolution, ["480p", "720p", "1080p"], "resolution");
  if (duration !== undefined) requireRange(duration, 1, Number.MAX_SAFE_INTEGER, "duration");
  if (fps !== undefined) requireRange(fps, 1, Number.MAX_SAFE_INTEGER, "fps");
  return compact({
    model, prompt, duration, aspect: ratio, ratio, resolution, quality: resolution, fps,
    generate_audio: options.generate_audio ?? true, temp_url: true,
    images: inputs.length ? inputs.map(({ url }) => url) : undefined,
  });
}
