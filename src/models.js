import { isLegacyVideoModel, VIDEO_MODELS, videoProfile } from "./video/catalog.js";
import { resolveTextProtocol } from "./text.js";

export const SONILO_MODEL = "sonilo-video-to-music";

export function imageModelFamily(model) {
  const name = String(model ?? "").trim().toLowerCase().split("/").at(-1);
  if (/^(?:gpt(?:-?4o)?|chatgpt)-image(?:$|[-._])/.test(name)) return "gpt";
  if (/^(?:gemini-)?nano-?banana(?:$|[-._\d])/.test(name)
    || (/^gemini-/.test(name) && /[-._]image(?:$|[-._])/.test(name))) return "gemini";
  if (/(?:^|[-._:])seedream(?:$|[-._\d])/.test(name)) return "seedream";
  if (/^grok-(?:imagine|\d+(?:\.\d+)*)-image(?:$|[-._])/.test(name)) return "grok";
  return undefined;
}

// Tried in this order when a request names no model. An offline --dry-run has no
// account list to choose from, so every id here must exist on the router.
export const PREFERRED_MEDIA_MODELS = {
  image: ["gpt-image-2", "seedream-5-0-pro", "grok-imagine-image-2.0", "gpt-image-2.6-flare", "gemini-nano-banana-3"],
  video: [...new Set(["MiniMax-H3", "grok-imagine-video", "happywan", "seedance-2.0", ...VIDEO_MODELS])],
};

export function normalizeModels(response, type) {
  const rawModels = Array.isArray(response?.data)
    ? response.data
    : Array.isArray(response?.models)
      ? response.models
      : [];

  return rawModels
    .filter((model) => typeof model?.id === "string" && model.id.length > 0)
    .map((model) => {
      const kind = model.type ?? inferType(model);
      return { id: model.id, type: kind, source: "remote", ...cliSupport(model, kind) };
    })
    .filter((model) => model.type)
    .filter((model) => !type || model.type === type);
}

function cliSupport({ id, supported_endpoint_types: endpoints }, kind) {
  if (kind === "image") return { cliSupported: Boolean(imageModelFamily(id)) };
  if (kind === "video") return { cliSupported: Boolean(videoProfile(id)) };
  if (kind === "audio" && id === SONILO_MODEL) return { cliSupported: true, command: "audio video-to-music" };
  if (kind === "text") {
    const protocol = resolveTextProtocol(id);
    // The catalog currently groups Jev with OpenAI text models, but it uses a separate decisions endpoint.
    if (protocol === "decisions") return { protocol, cliSupported: true, command: "text decide" };
    return { protocol, ...(endpoints?.length ? { cliSupported: endpoints.includes(protocol) } : {}) };
  }
  return {};
}

export function mediaModelCandidates(response, kind, options) {
  const available = normalizeModels(response, kind).filter((model) => kind !== "image" || model.cliSupported).map((model) => model.id);
  if (kind === "image" && (options.output_format === "gif" || options.frame_count || options.frame_duration_ms || options.complexity)) {
    return available.filter((id) => /^gpt-image-2\.6(?:$|-)/i.test(id.split("/").at(-1)));
  }
  if (kind === "video") {
    const order = videoPreference(options);
    // Keep older account aliases next to their canonical model. Unknown catalog
    // IDs can still use the legacy endpoint if it represents all requested inputs.
    const priority = (id) => {
      const index = order.indexOf(id);
      if (index >= 0) return index;
      const profile = videoProfile(id);
      if (!profile) return order.length;
      return order.findIndex((known) => videoProfile(known) === profile) + 0.5;
    };
    return [...new Set(available)].sort((left, right) => priority(left) - priority(right));
  }
  const preferred = PREFERRED_MEDIA_MODELS[kind].filter((id) => available.includes(id));
  return [...new Set([...preferred, ...available])];
}

function videoPreference(options) {
  const defaults = PREFERRED_MEDIA_MODELS.video;
  if (options.action === "edit") return ["seedance-2.5", ...defaults];
  // Keep existing automatic choices when more models gain frame and reference support.
  const inputs = options.__media_inputs ?? [];
  if (inputs.some(({ role }) => role === "first_frame" || role === "last_frame")) {
    return ["MiniMax-H3", "seedance-2.0", ...defaults];
  }
  if (inputs.filter(({ role }) => role === "reference_image").length > 1) {
    return ["MiniMax-H3", "happywan", ...defaults];
  }
  return defaults;
}

function inferType(model) {
  if (videoProfile(model.id) || isLegacyVideoModel(model.id)) return "video";
  if (model.id === SONILO_MODEL || model.supported_endpoint_types?.includes("video-to-music")) return "audio";
  if (model.capabilities?.includes("video")) return "video";
  if (model.capabilities?.includes("audio")) return "audio";
  if (model.capabilities?.includes("image")) return "image";
  if (model.capabilities?.includes("text")) return "text";
  if (model.supported_endpoint_types?.includes("image-generation") || imageModelFamily(model.id)) return "image";
  if (model.supported_endpoint_types?.includes("video") || model.supported_endpoint_types?.includes("openai-video")) return "video";
  if (/seedance|veo|sora|video|minimax-h3/i.test(model.id)) return "video";
  if (/image/i.test(model.id)) return "image";
  if (/tts|audio|voice|speech/i.test(model.id)) return "audio";
  if (model.object === "model") return "text";
  return undefined;
}
