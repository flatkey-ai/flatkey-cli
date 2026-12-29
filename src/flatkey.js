// Flatkey API client. The hosted server at https://console.flatkey.ai/mcp plans its
// requests the same way.

export const DEFAULT_ROUTER_URL = "https://router.flatkey.ai";

// Models for a call that names none, best first. The server takes the first one the
// key can use whose request accepts the options of the call. A retired model is
// therefore passed over instead of failing every call that relied on it, and the
// video models cover every option between them: seedance-2.0 adds 1080p and 4k,
// happywan clips of up to 45 seconds, MiniMax-H3 768P and 2K.
export const DEFAULT_IMAGE_MODELS = ["gpt-image-2", "gpt-image-2.6-flare", "seedream-5-0-pro"];
export const DEFAULT_VIDEO_MODELS = ["seedance-2.0-mini", "seedance-2.0", "happywan", "MiniMax-H3"];
export const DEFAULT_VIDEO_SECONDS = 5;

export const IMAGE_OUTPUT_FORMATS = ["png", "jpeg", "webp", "gif"];
export const VIDEO_RATIOS = ["16:9", "9:16", "4:3", "3:4", "21:9", "1:1", "adaptive"];

const CLIENT_HEADERS = { "x-flatkey-client": "mcp" };

export class FlatkeyError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = "FlatkeyError";
    this.status = status;
    this.code = code;
  }
}

export class FlatkeyClient {
  constructor({ apiKey, routerUrl, fetch: fetchImpl } = {}) {
    this.apiKey = apiKey;
    this.routerUrl = trimSlash(routerUrl ?? DEFAULT_ROUTER_URL);
    this.fetch = fetchImpl ?? fetch;
  }

  generateImage(options) {
    return this.#send(planImageRequest({ ...options, apiKey: this.apiKey }));
  }

  generateVideo(options) {
    return this.#send(planVideoRequest(options));
  }

  getVideo(taskId) {
    return this.#send({ path: `/v1/videos/${encodeURIComponent(taskId)}` });
  }

  // Files the router serves itself, such as finished videos.
  isRouterFile(url) {
    return String(url).startsWith(`${this.routerUrl}/`);
  }

  videoContentUrl(taskId) {
    return `${this.routerUrl}/v1/videos/${encodeURIComponent(taskId)}/content`;
  }

  listModels() {
    return this.#send({ path: "/v1/available_models" });
  }

  getCredits() {
    return this.#send({ path: "/v1/credits" });
  }

  async uploadTempMedia({ kind, file, filename, contentType }) {
    const form = new FormData();
    form.append("file", new Blob([file], contentType ? { type: contentType } : {}), filename);
    const response = await this.#send({
      path: `/v1/temp-media/${kind === "video" ? "videos" : "images"}`,
      method: "POST",
      form,
    });
    const data = response?.data ?? response;
    const url = data?.signed_url ?? data?.signedUrl ?? data?.url
      ?? response?.signed_url ?? response?.signedUrl ?? response?.url;
    if (!url) throw new FlatkeyError(`Media upload failed: no URL returned for ${filename}`);
    return url;
  }

  // Downloads a result. The API key goes along only to the router, never to another host.
  async download(url) {
    const headers = this.isRouterFile(url)
      ? { ...CLIENT_HEADERS, Authorization: `Bearer ${this.apiKey}` }
      : {};
    const response = await this.fetch(url, { headers });
    if (!response.ok) throw new FlatkeyError(`Download failed with HTTP ${response.status}`, { status: response.status });
    return {
      buffer: Buffer.from(await response.arrayBuffer()),
      contentType: response.headers?.get?.("content-type") ?? undefined,
    };
  }

  async #send({ path, method = "GET", body, form, headers = {} }) {
    if (!this.apiKey) throw new FlatkeyError(MISSING_KEY_MESSAGE, { status: 401 });
    const init = {
      method,
      headers: {
        ...CLIENT_HEADERS,
        Authorization: `Bearer ${this.apiKey}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    };
    const response = await this.fetch(`${this.routerUrl}${path}`, init);
    let json = {};
    try {
      json = await response.json();
    } catch {
      json = {};
    }
    if (!response.ok || json?.success === false) {
      throw new FlatkeyError(errorMessage(json, response.status), {
        status: response.status,
        code: json?.code ?? json?.error?.code,
      });
    }
    return json;
  }
}

export const MISSING_KEY_MESSAGE =
  "Missing or invalid Flatkey API key. Create one at https://console.flatkey.ai/keys and set FLATKEY_API_KEY.";

function errorMessage(body, status) {
  const message = typeof body?.error?.message === "string"
    ? body.error.message
    : typeof body?.message === "string"
      ? body.message
      : undefined;
  if (message === "Token not provided" || /^Invalid token\b/i.test(message ?? "")) return MISSING_KEY_MESSAGE;
  return message ?? `Flatkey API request failed with HTTP ${status}`;
}

// ---- Request planning (pure functions, unit-tested) ----

const MAX_IMAGE_REFERENCES = 5;

// media: [{ url, kind: "image" | "video", role?, mime? }] in the caller's order.
// An image without a role is a reference image.
export function planImageRequest({ apiKey, model, prompt, media = [], ...options }) {
  if (media.some((entry) => entry.kind === "video")) {
    throw new Error("Image models only accept image inputs.");
  }
  if (media.length > MAX_IMAGE_REFERENCES) {
    throw new Error(`Too many reference images for ${model}: maximum ${MAX_IMAGE_REFERENCES}.`);
  }
  const gpt = /^gpt/i.test(model);
  const gemini = /gemini|nano-banana/i.test(model);
  const seedream = /seedream/i.test(model);

  // Failing beats silently dropping an option the caller asked for.
  const unsupported = [
    ...(gpt ? [] : ["frame_count", "frame_duration_ms", "complexity"]),
    ...(gemini ? ["size", "n", "quality", "output_format"] : []),
    ...(seedream ? ["n", "quality"] : []),
  ].find((name) => options[name] !== undefined);
  if (unsupported) throw new Error(`${unsupported} is not supported by ${model}.`);

  if (gemini) {
    return {
      // The key travels only in a header, never in the address.
      path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      method: "POST",
      headers: { "x-goog-api-key": apiKey ?? "" },
      body: {
        contents: [{
          parts: [
            { text: prompt },
            ...media.map((entry) => ({
              fileData: { mimeType: entry.mime ?? mimeFromUrl(entry.url), fileUri: entry.url },
            })),
          ],
        }],
        temp_url: true,
      },
    };
  }

  const body = clean({
    model,
    prompt,
    size: options.size,
    n: options.n,
    quality: options.quality,
    output_format: options.output_format,
    frame_count: options.frame_count,
    frame_duration_ms: options.frame_duration_ms,
    complexity: options.complexity,
    response_format: "url",
    // Only the GPT image models take temp_url.
    temp_url: gpt ? true : undefined,
    // Seedream prints "AI-generated" in the corner of a picture unless it is told not to.
    watermark: seedream ? false : undefined,
  });
  const urls = media.map((entry) => entry.url);
  if (urls.length === 0) return { path: "/v1/images/generations", method: "POST", body };
  if (seedream) {
    // Seedream has no edits endpoint: its references ride on generations.
    return {
      path: "/v1/images/generations",
      method: "POST",
      body: { ...body, image: urls.length === 1 ? urls[0] : urls },
    };
  }
  // Every other model honours reference images only on the edits endpoint.
  return {
    path: "/v1/images/edits",
    method: "POST",
    body: { ...body, images: gpt ? urls.map((url) => ({ image_url: url })) : urls },
  };
}

// The three request bodies video models read on POST /v1/videos.
const CONTENT = "content"; // a content array, one item with a role per picture or clip
const KLING = "kling"; // a flat body; Kling refuses any field it does not use
const GROK = "grok"; // a flat body, one field per picture role

// What each video model takes, by lower-case id (docs.flatkey.ai/guides/video-generation
// and the model guides). The API checks the same limits again; they are repeated here
// so that a call without a model reaches one that fits its options, and so that a
// wrong value is answered in the words of this tool.
const VIDEO_MODELS = new Map(Object.entries({
  "seedance-2.0": videoRules(CONTENT, ["480p", "720p", "1080p", "4k"], "720p", [4, 15], 9, 3),
  "seedance-2.0-fast": videoRules(CONTENT, ["480p", "720p"], "720p", [4, 15], 9, 3),
  "seedance-2.0-mini": videoRules(CONTENT, ["480p", "720p"], "720p", [4, 15], 9, 3),
  "seedance-2.5-flash": videoRules(CONTENT, ["480p", "720p"], "720p", [4, 30], 30, 10),
  "minimax-h3": videoRules(CONTENT, ["768P", "2K"], "768P", [4, 15], 9, 3),
  "minimax-h3-uncensored": videoRules(CONTENT, ["540P", "768P", "1080P"], "768P", [2, 15], 9, 3),
  "minimax-h3-max-uncensored": videoRules(CONTENT, ["540P", "768P", "1080P"], "768P", [5, 15], 9, 3),
  "wan3.0-video": videoRules(CONTENT, ["480p", "720p", "1080p"], "720p", [2, 30], 10, 5),
  "wan3.0-video-prime": videoRules(CONTENT, ["480p", "720p", "1080p"], "720p", [2, 30], 10, 5),
  "happywan": videoRules(CONTENT, ["480p", "720p", "1080p"], "720p", [2, 45], 50, 10),
  "happywan-prime": videoRules(CONTENT, ["480p", "720p", "1080p"], "720p", [2, 45], 50, 10),
  "magi-2": videoRules(CONTENT, ["1080p"], "1080p", [4, 30], 10, 5),
  "kling-4.0": videoRules(KLING, ["720p", "1080p"], "720p", [3, 30], 0, 0),
  "kling-4.0-flash": videoRules(KLING, ["720p", "1080p"], "720p", [3, 30], 0, 0),
  "kling-4.5-preview": videoRules(KLING, ["480p", "1080p"], "1080p", [3, 45], 0, 0),
  "grok-imagine-video": videoRules(GROK, ["480p", "720p"], "720p", [1, 15], 7, 0),
  "grok-imagine-video-1.5": videoRules(GROK, ["480p", "720p", "1080p"], "720p", [1, 15], 14, 0),
}));

// resolutions are in the model's own spelling and resolution is sent when the caller
// names none; images and videos are the most reference images and reference videos.
// Without seconds, the length is left to the API to check.
function videoRules(shape, resolutions, resolution, seconds, images, videos) {
  return { shape, resolutions, resolution, seconds, images, videos };
}

function videoRulesFor(model) {
  const known = VIDEO_MODELS.get(model.toLowerCase());
  if (known) return known;
  // Other ids of these families follow the family.
  const resolutions = ["480p", "720p", "1080p"];
  if (isSeedance25(model)) return videoRules(CONTENT, resolutions, "720p", [4, 30], 30, 10);
  if (/seedance/i.test(model)) return videoRules(CONTENT, resolutions, "720p", undefined, 9, 3);
  if (/^grok/i.test(model)) return videoRules(GROK, resolutions, "720p", undefined, 14, 0);
  return undefined;
}

export function planVideoRequest({ model, prompt, media = [], ...options }) {
  const rules = videoRulesFor(model);
  const videos = media.filter((entry) => entry.kind === "video").length;
  const frames = media.filter((entry) => entry.role === "first_frame" || entry.role === "last_frame").length;
  const images = media.length - videos - frames;

  // Sending media a model cannot use would spend credits on a plain text-to-video
  // result, so these cases fail before the request is made.
  if (videos > 0 && !rules?.videos) {
    throw new Error(`${model} does not accept reference videos. Use a Seedance model, or remove reference_videos.`);
  }
  if (!rules) return planPromptOnlyVideo({ model, prompt, media, options });
  if (images > 0 && rules.images === 0) {
    throw new Error(`${model} does not accept reference images. Use first_frame and last_frame, or a Seedance model.`);
  }
  if (images > rules.images) throw new Error(`Too many reference images for ${model}: maximum ${rules.images}.`);
  if (videos > rules.videos) throw new Error(`Too many reference videos for ${model}: maximum ${rules.videos}.`);

  // Length and resolution are always named. Left out, some models choose the length
  // and reserve credit for their longest clip, and some render their most expensive
  // resolution.
  const body = {
    model,
    prompt,
    resolution: pickResolution(model, rules, options.resolution),
    duration: pickSeconds(model, rules, options.duration),
  };
  if (rules.shape === KLING) addKlingOptions(body, options, media);
  else if (rules.shape === GROK) addGrokOptions(body, options, media);
  else addContentOptions(body, options, media);
  return { path: "/v1/videos", method: "POST", body };
}

// Each video model names its options differently, so options go only to the models
// mapped above. Any other model refuses them, and nobody pays for a video that
// ignored them. The one input image of Veo is the exception.
function planPromptOnlyVideo({ model, prompt, media, options }) {
  const inline = needsInlineImages(model);
  if (inline) {
    if (media.some((entry) => entry.role === "last_frame")) {
      throw new Error(`${model} does not accept a last frame. Pass one image as first_frame.`);
    }
    if (media.length > 1) {
      throw new Error(`${model} accepts one input image, used as the first frame. Got ${media.length}.`);
    }
    if (media.some((entry) => !String(entry.url).startsWith("data:"))) {
      throw new Error(`${model} needs its input image as base64 data, not a URL.`);
    }
  }
  const named = ["ratio", "resolution", "duration", "generate_audio"].some((name) => options[name] !== undefined);
  if (named || (media.length > 0 && !inline)) {
    throw new Error(
      `${model} takes only a prompt${inline ? " and one input image" : ""} through this server. ratio, resolution, duration, generate_audio `
        + "and media inputs are available with Seedance, MiniMax-H3, Wan 3.0, HappyWan, Magi 2, Kling 4 and Grok models.",
    );
  }
  const images = media.length > 0 ? media.map((entry) => entry.url) : undefined;
  return { path: "/v1/videos", method: "POST", body: clean({ model, prompt, images }) };
}

function pickResolution(model, { resolutions, resolution }, named) {
  if (named === undefined) return resolution;
  const match = resolutions.find((value) => value.toLowerCase() === named.toLowerCase());
  if (!match) throw new Error(`Invalid resolution for ${model}: ${named}. Allowed values: ${resolutions.join(", ")}.`);
  return match;
}

function pickSeconds(model, { seconds }, named) {
  if (named === undefined) return DEFAULT_VIDEO_SECONDS;
  if (seconds && (named < seconds[0] || named > seconds[1])) {
    throw new Error(`Invalid duration for ${model}: ${named}. Allowed: ${seconds[0]} to ${seconds[1]} seconds.`);
  }
  return named;
}

// Seedance, MiniMax-H3, Wan 3.0, HappyWan and Magi 2.
function addContentOptions(body, options, media) {
  body.content = [
    { type: "text", text: body.prompt },
    ...media.map((entry) => entry.kind === "video"
      ? { type: "video_url", video_url: { url: entry.url }, role: entry.role ?? "reference_video" }
      : { type: "image_url", image_url: { url: entry.url }, role: entry.role ?? "reference_image" }),
  ];
  body.generate_audio = options.generate_audio ?? true;
  // H3 needs a fixed ratio when there is no picture or clip to follow.
  const needsRatio = media.length === 0 && /^minimax-h3(-|$)/i.test(body.model);
  const ratio = options.ratio ?? (needsRatio ? "16:9" : undefined);
  if (ratio !== undefined) body.ratio = ratio;
  if (isSeedance25(body.model) && body.content.some((item) => item.role?.startsWith("reference_"))) {
    body.omni_reference_task_type = "auto";
  }
}

function addKlingOptions(body, options, media) {
  for (const name of ["ratio", "generate_audio"]) {
    if (options[name] !== undefined) {
      throw new Error(`${body.model} does not accept ${name}. Leave it out, or use a Seedance model.`);
    }
  }
  const first = media.find((entry) => entry.role === "first_frame");
  const last = media.find((entry) => entry.role === "last_frame");
  if (last && !first) throw new Error(`${body.model} needs a first_frame together with last_frame.`);
  if (first) body.image = first.url;
  if (last) body.metadata = { image_tail: last.url };
}

// image is Grok's first frame, reference_images the rest. Grok can refuse fields it
// does not know, so the sound switch is sent only when the caller asked for it.
function addGrokOptions(body, options, media) {
  if (media.some((entry) => entry.role === "last_frame")) {
    throw new Error(`${body.model} does not accept a last frame. Use a Seedance model.`);
  }
  if (options.ratio !== undefined) body.aspect_ratio = options.ratio;
  if (options.generate_audio !== undefined) body.generate_audio = options.generate_audio;
  const first = media.find((entry) => entry.role === "first_frame");
  const references = media.filter((entry) => entry !== first);
  if (first) body.image = first.url;
  if (references.length > 0) body.reference_images = references.map((entry) => ({ url: entry.url }));
}

// Veo routes read the input image only as a data URI or raw base64; a plain URL is ignored.
export function needsInlineImages(model) {
  return /^veo/i.test(String(model ?? ""));
}

function isSeedance25(model) {
  return String(model ?? "").toLowerCase().replaceAll(/[-_.]/g, "").includes("seedance25");
}

export function mimeFromUrl(url) {
  const path = String(url ?? "").split(/[?#]/)[0].toLowerCase();
  if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".gif")) return "image/gif";
  if (path.endsWith(".mp4")) return "video/mp4";
  if (path.endsWith(".mov")) return "video/quicktime";
  return "image/png";
}

// ---- Response reading ----

// Returns [{ url } | { base64, mimeType }] from any of the router's response shapes.
export function extractArtifacts(response) {
  return rawItems(response).map(toArtifact).filter(Boolean);
}

function rawItems(response) {
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.artifacts)) return response.artifacts;
  if (Array.isArray(response?.content)) return response.content;
  if (Array.isArray(response?.candidates)) {
    return response.candidates.flatMap((candidate) => candidate.content?.parts ?? []);
  }
  for (const value of [
    response?.temp_url,
    response?.metadata?.temp_url,
    response?.metadata?.url,
    response?.url,
    response?.video_url?.url,
    response?.video?.url,
    response?.video?.temp_url,
  ]) {
    if (typeof value === "string") return [{ url: value }];
  }
  return [];
}

function toArtifact(item) {
  const inline = item?.inlineData ?? item?.inline_data;
  const file = item?.fileData ?? item?.file_data;
  let url;
  for (const key of ["url", "video_url", "image_url", "data_url", "dataUrl", "temp_url"]) {
    if (typeof item?.[key] === "string") url = item[key];
    else if (typeof item?.[key]?.url === "string") url = item[key].url;
    if (url) break;
  }
  url ??= file?.fileUri ?? file?.file_uri;
  if (typeof url === "string" && url.startsWith("data:")) {
    const match = /^data:([^;,]+);base64,(.+)$/s.exec(url);
    return match ? { base64: match[2], mimeType: match[1] } : undefined;
  }
  if (typeof url === "string" && /^https?:\/\//.test(url)) return { url };
  const base64 = [item?.b64_json, item?.base64, inline?.data, item?.data].find((value) => typeof value === "string");
  if (base64) return { base64, mimeType: inline?.mimeType ?? inline?.mime_type ?? item?.mime_type };
  return undefined;
}

export function videoTaskId(response) {
  return [response?.id, response?.task_id, response?.taskId, response?.data?.id, response?.data?.task_id]
    .find((value) => typeof value === "string" && value.length > 0);
}

export function videoState(response) {
  if (extractArtifacts(response).length > 0) return "completed";
  const status = String(response?.status ?? response?.data?.status ?? "").toLowerCase();
  if (["completed", "done", "succeeded", "success"].includes(status)) return "completed";
  if (["failed", "failure", "cancelled", "canceled"].includes(status) || response?.error) return "failed";
  return "processing";
}

function rawModels(response) {
  return [response?.data, response?.models].find(Array.isArray);
}

// The ids in a model list, or undefined when the answer holds no list.
export function modelIds(response) {
  const raw = rawModels(response);
  return raw && new Set(raw.map((model) => model.id));
}

export function normalizeModels(response, type) {
  return (rawModels(response) ?? [])
    .map((model) => ({ id: model.id, type: model.type ?? inferModelType(model) }))
    .filter((model) => model.id && model.type)
    .filter((model) => !type || model.type === type);
}

function inferModelType(model) {
  for (const type of ["video", "audio", "image", "text"]) {
    if (model.capabilities?.includes(type)) return type;
  }
  if (/image|nano-banana/i.test(model.id)) return "image";
  if (/seedance|veo|sora|video/i.test(model.id)) return "video";
  if (/tts|audio|voice|speech/i.test(model.id)) return "audio";
  if (model.object === "model") return "text";
  return undefined;
}

function clean(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function trimSlash(value) {
  return String(value).replace(/\/+$/, "");
}
