const FULL = ["480p", "720p", "1080p"];
const LOW = ["480p", "720p"];
const FRAMES = ["first_frame", "last_frame"];
const REFERENCES = ["reference_image", "reference_video", "reference_audio"];
const MEDIA = [...FRAMES, ...REFERENCES];
const GENERATE = ["generate"];
const EDIT = ["generate", "edit"];
const EXTEND = [...EDIT, "extend"];
const SEEDANCE = ["seed", "watermark", "return_last_frame", "camera_fixed", "fps"];
const WAN = ["seed", "watermark", "enhance_prompt"];

function profile(family, resolutions, actions, inputs, durationSeconds, extras = [], rules = {}) {
  return { family, resolutions, actions, inputs, durationSeconds, extras, ...rules };
}

const seedanceRules = { routeDependent: ["--camera-fixed", "--return-last-frame"] };
const seedance20 = profile("seedance-2.0", [...FULL, "4k"], EDIT, MEDIA, { min: 4, max: 15 }, SEEDANCE, seedanceRules);
const seedance25 = profile("seedance-2.5", [...FULL, "4k"], EXTEND, MEDIA, { min: 4, max: 30 },
  [...SEEDANCE, "draft", "draft_task_id", "output_format"], seedanceRules);
const economy = { ...seedance20, resolutions: LOW, actions: GENERATE };
const wan = profile("wan", FULL, EDIT, MEDIA, { min: 2, max: 30 }, WAN);
const happyWan = profile("happywan", FULL, EDIT, MEDIA, { min: 2, max: 45 }, [...WAN, "return_last_frame"]);
const kling = profile("kling", ["720p", "1080p"], GENERATE, FRAMES, { min: 3, max: 30 });
const kling45 = profile("kling", ["480p", "1080p"], GENERATE, FRAMES, { min: 3, max: 45 }, ["prompt_mode"]);
const h3 = profile("h3", FULL, GENERATE, MEDIA, { min: 2, max: 15 }, ["watermark"], { httpsOnly: true });
const h3MaxDuration = { values: [5, 10, 15], byResolution: { "1080p": [5] } };
const grokDuration = { min: 1, max: 15 };
const grokRules = { httpsOnly: true, routeDependent: ["--generate-audio"] };

// This order is shared by offline previews and selection from the account catalog.
const profiles = new Map([
  ["seedance-2.0", seedance20],
  ["seedance-2.5", seedance25],
  ["seedance-2.0-fast", economy],
  ["seedance-2.0-mini", economy],
  ["seedance-2.5-flash", { ...seedance25, resolutions: LOW, actions: GENERATE, extras: [...SEEDANCE, "output_format"] }],
  ["MiniMax-H3", profile("h3", ["768P", "2K"], GENERATE, MEDIA, { min: 4, max: 15 }, ["watermark"])],
  ["wan3.0-video", wan],
  ["wan3.0-video-prime", wan],
  ["happywan", happyWan],
  ["happywan-prime", happyWan],
  ["kling-4.0", kling],
  ["kling-4.0-flash", kling],
  ["kling-4.5-preview", kling45],
  ["grok-imagine-video", profile("grok", LOW, EXTEND, ["first_frame", "reference_image", "source_video"], grokDuration, [], grokRules)],
  ["grok-imagine-video-1.5", profile("grok", FULL, GENERATE, [...FRAMES, "reference_image"], grokDuration, [],
    { httpsOnly: true, routeDependent: ["--last-frame", "--last-frame-url", "--generate-audio"] })],
  ["grok-imagine-video-1.5-lite", profile("grok", FULL, GENERATE, ["first_frame", "reference_image"], grokDuration)],
  ["magi-2", profile("magi", ["1080p"], EDIT, MEDIA, { min: 4, max: 30 }, ["seed", "enhance_prompt"], { httpsOnly: true })],
  ["minimax-h3-uncensored", h3],
  ["minimax-h3-max-uncensored", { ...h3, durationSeconds: h3MaxDuration }],
  ["minimax-h3-gpu-uncensored", profile("h3", ["540P", "768P", "1080P"], GENERATE, MEDIA, h3MaxDuration)],
]);

export const VIDEO_MODELS = [...profiles.keys()];

export function videoProfile(model) {
  const id = String(model ?? "").trim().toLowerCase().replace(/^x-ai\//, "");
  if (id === "minimax-h3") return profiles.get("MiniMax-H3");
  if (profiles.has(id)) return profiles.get(id);
  // Older accounts expose provider-prefixed Seedance IDs and the seedance2 alias.
  const alias = /(?:^|[-_/])seedance[-_.]?2(?:[-_.]?([05]))?(?:[-_.](pro|fast|mini|flash))?(?:[-_.]\d{6,8})?$/.exec(id);
  if (!alias) return undefined;
  const [, minor, variant] = alias;
  if (minor === "5") {
    if (variant === "flash") return profiles.get("seedance-2.5-flash");
    if (!variant || variant === "pro") return seedance25;
  } else {
    if (variant === "fast" || variant === "mini") return economy;
    if (!variant || variant === "pro") return seedance20;
  }
}

export function videoCapabilities(model) {
  const spec = videoProfile(model);
  if (!spec) return null;
  const { family, actions, inputs, resolutions, durationSeconds, extras } = spec;
  const options = extras.filter((key) => key !== "fps");
  if (!options.includes("output_format")) options.push("output_format");
  if (family !== "kling") {
    options.unshift("ratio");
    if (model.toLowerCase() !== "minimax-h3") options.push("generate_audio");
  }
  return {
    actions, inputs, resolutions, durationSeconds,
    ...(spec.routeDependent ? { routeDependent: spec.routeDependent } : {}),
    ...(spec.httpsOnly ? { httpsOnly: true } : {}),
    options: options.map((key) => "--" + key.replaceAll("_", "-")).filter((flag) => !spec.routeDependent?.includes(flag)),
  };
}

export function videoRouteIssues(options) {
  const spec = videoProfile(options.model);
  if (!spec?.routeDependent) return [];
  const flags = spec.routeDependent.filter((flag) => {
    const value = options[flag.slice(2).replaceAll("-", "_")];
    return flag === "--generate-audio" ? value !== undefined : Boolean(value);
  });
  if (spec.family === "grok" && (!options.action || options.action === "generate")) {
    if (!options.prompt) flags.push("generation without a prompt");
    if (["21:9", "5:2"].includes(options.ratio ?? options.aspect)) flags.push("ultrawide aspect ratios");
    if (options.__media_inputs?.filter(({ role }) => role === "reference_image").length > 7) {
      flags.push("more than seven reference images");
    }
  }
  return flags;
}

export function videoWarnings(options, issues) {
  const warnings = [];
  if (issues.length) {
    warnings.push(`Support for ${issues.join(", ")} on ${options.model} depends on the upstream route. Some routes may reject or ignore these settings.`);
  }
  if (options.fps !== undefined && videoProfile(options.model)?.family.startsWith("seedance")) {
    warnings.push("Seedance uses 24 fps. The API does not accept a custom frame rate.");
  }
  return warnings;
}

export function isLegacyVideoModel(model) {
  return /(?:^|\/)(?:veo|sora)(?:[-_.0-9]|$)/i.test(model);
}
