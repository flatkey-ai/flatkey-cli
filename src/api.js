import { setTimeout as sleep } from "node:timers/promises";
import { withCliRequestHeaders } from "./requestHeaders.js";
import { imageModelFamily, PREFERRED_MEDIA_MODELS } from "./models.js";

export const DEFAULT_BASE_URL = "https://router.flatkey.ai";
export const DEFAULT_CONSOLE_URL = "https://console.flatkey.ai";
export const IMAGE_OUTPUT_FORMATS = ["png", "jpeg", "webp", "gif"];
const jsonResponseMetadata = new WeakMap();

export function getResponseMetadata(body) {
  return jsonResponseMetadata.get(body);
}

export class FlatkeyError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "FlatkeyError";
    Object.assign(this, details);
  }
}

export async function generateImage(options) {
  return requestJsonFromPlan(options, planImageRequest(options));
}

export async function uploadTempMediaImage(options) {
  return uploadTempMediaByKind(options, "images");
}

export async function uploadTempMediaVideo(options) {
  return uploadTempMediaByKind(options, "videos");
}

async function uploadTempMediaByKind(options, kind) {
  const form = new FormData();
  form.append("file", new Blob([options.file], cleanObject({
    type: options.contentType,
  })), options.filename ?? (kind === "videos" ? "video" : "image"));
  return requestJsonFromPlan(options, planRequest(options, `/v1/temp-media/${kind}`, {
    method: "POST",
    headers: authHeaders(options.apiKey),
    body: form,
  }));
}

export function planImageRequest(options) {
  const model = options.model ?? PREFERRED_MEDIA_MODELS.image[0];
  const family = imageModelFamily(model);
  if (!family) {
    throw new FlatkeyError(`Unsupported image model: ${model}. Run \`flatkey models --type image\` to find a supported model.`, {
      code: "unsupported_image_model",
    });
  }
  if (options.watermark !== undefined && family !== "seedream") {
    throw new Error(`--watermark is only supported by Seedream models, not ${model}.`);
  }
  const mediaInputs = orderedMediaInputs(options);
  assertReferenceLimits(mediaInputs, "image", model);
  if (mediaInputs.some((entry) => entry.kind === "video")) {
    throw new Error("Image models only accept image inputs.");
  }
  if (family === "gpt") {
    const responseFormat = options.response_format ?? options.responseFormat ?? "url";
    const tempUrl = options.temp_url ?? options.tempUrl;
    const payload = cleanObject({
      model,
      prompt: options.prompt,
      size: options.size,
      n: parseOptionalInteger(options.n),
      quality: options.quality,
      // Animated GIF output and its frame controls are gpt-image-2.6 features.
      output_format: validateOptionalValue(
        optionValue(options, "output_format", "outputFormat"),
        IMAGE_OUTPUT_FORMATS,
        "output format",
      ),
      frame_count: parseOptionalPositiveInteger(
        optionValue(options, "frame_count", "frameCount"),
        "frame count",
      ),
      frame_duration_ms: parseOptionalPositiveInteger(
        optionValue(options, "frame_duration_ms", "frameDurationMs"),
        "frame duration",
      ),
      complexity: options.complexity,
      response_format: responseFormat,
      temp_url: tempUrl ?? true,
    });
    if (mediaInputs.length === 0) {
      return planJsonPost(options, "/v1/images/generations", payload);
    }
    // Reference images are only honoured on the edits endpoint; generations
    // silently ignores them and runs a plain text-to-image.
    return planJsonPost(options, "/v1/images/edits", {
      ...payload,
      images: mediaInputs.map((entry) => ({ image_url: entry.url })),
    });
  }

  assertGptImageOnlyOptions(options, model, family);
  if ((family === "seedream" || family === "grok") && parseOptionalBoolean(optionValue(options, "temp_url", "tempUrl"))) {
    throw new Error(`temp_url is unsupported for ${model}. Use response_format=url for hosted images.`);
  }
  if (family === "seedream") return planSeedreamImage(options, model, mediaInputs);
  if (family === "grok") return planGrokImage(options, model, mediaInputs);

  if (options.quality !== undefined) throw new Error(`--quality is unsupported for ${model}.`);
  assertSingleImageCount(options.n, model);
  const path = `/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return planRequest(options, path, {
    method: "POST",
    headers: {
      ...jsonHeaders(options.apiKey),
      "x-goog-api-key": options.apiKey,
    },
    body: {
      contents: [{
        parts: [
          { text: options.prompt },
          // Gemini native parts: an OpenAI-style image_url part is ignored upstream.
          ...mediaInputs.map((entry) => ({
            fileData: { mimeType: imageMimeType(entry), fileUri: entry.url },
          })),
        ],
      }],
      ...(options.size === undefined ? {} : { generationConfig: geminiImageSize(options.size) }),
      temp_url: true,
    },
  });
}

function planSeedreamImage(options, model, mediaInputs) {
  if (options.quality !== undefined) throw new Error(`--quality is unsupported for ${model}.`);
  assertSingleImageCount(options.n, model);
  const format = optionValue(options, "output_format", "outputFormat");
  if (format !== undefined && /seedream[-_.]?4[-_.]?5/i.test(model)) {
    throw new Error(`--output-format is unsupported for ${model}.`);
  }
  return planJsonPost(options, "/v1/images/generations", cleanObject({
    model,
    prompt: options.prompt,
    size: options.size,
    image: mediaInputs.length ? mediaInputs.map((entry) => entry.url) : undefined,
    output_format: validateOptionalValue(format, ["png", "jpeg"], "output format"),
    // A link points to the model maker's storage. When that download fails, a paid
    // picture is lost, so a picture that goes into a named file comes in the answer.
    response_format: imageResponseFormat(options, options.output ? "b64_json" : "url"),
    // Seedream prints an "AI-generated" mark in the corner unless this is false.
    watermark: parseOptionalBoolean(options.watermark) ?? false,
  }));
}

function planGrokImage(options, model, mediaInputs) {
  const modelId = model.toLowerCase().split("/").at(-1);
  if (!modelId.startsWith("grok-imagine-image")) {
    if (mediaInputs.length) throw new Error(`Model ${model} cannot edit reference images. Use a Grok Imagine image model.`);
    if (options.size !== undefined) throw new Error(`--size is unsupported for ${model}.`);
  }
  if (options.quality !== undefined && modelId !== "grok-imagine-image-2.0") {
    throw new Error(`--quality for Grok images requires grok-imagine-image-2.0. Selected model: ${model}.`);
  }
  const n = options.n === undefined ? undefined : Number(options.n);
  if (n !== undefined && (!Number.isInteger(n) || n < 1 || n > 10)) {
    throw new Error(`Invalid --n for ${model}: expected an integer from 1 to 10.`);
  }
  const size = options.size === undefined ? undefined : String(options.size).trim().toLowerCase();
  const payload = cleanObject({
    model,
    prompt: options.prompt,
    n,
    quality: options.quality === "auto" ? undefined : validateOptionalValue(options.quality, ["low", "medium"], "quality"),
    resolution: validateOptionalValue(size, ["1k", "2k"], "Grok image size"),
    response_format: imageResponseFormat(options),
  });
  if (mediaInputs.length === 0) return planJsonPost(options, "/v1/images/generations", payload);
  const images = mediaInputs.map((entry) => ({ type: "image_url", url: entry.url }));
  if (images.length === 1) payload.image = images[0];
  else payload.images = images;
  return planJsonPost(options, "/v1/images/edits", payload);
}

function imageResponseFormat(options, fallback = "url") {
  const format = optionValue(options, "response_format", "responseFormat") ?? fallback;
  return validateOptionalValue(format, ["url", "b64_json"], "response format");
}

function assertSingleImageCount(value, model) {
  if (value !== undefined && Number(value) !== 1) {
    throw new Error(`--n for ${model} must be 1.`);
  }
}

function geminiImageSize(size) {
  const value = String(size).trim().toUpperCase();
  const tiers = ["1K", "2K", "4K"];
  const ratios = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
  if (tiers.includes(value)) return { responseModalities: ["TEXT", "IMAGE"], imageConfig: { imageSize: value } };
  if (ratios.includes(value)) return { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: value } };
  throw new Error(`Invalid Gemini --size: ${size}. Use 1K, 2K, 4K or a supported aspect ratio.`);
}

// gpt-image animation and complexity controls have no Gemini equivalent, so
// silently dropping them would hand back a still PNG with a .gif name.
const GPT_IMAGE_ONLY_OPTIONS = [
  ["output_format", "outputFormat"],
  ["frame_count", "frameCount"],
  ["frame_duration_ms", "frameDurationMs"],
  ["complexity"],
];

function assertGptImageOnlyOptions(options, model, family) {
  for (const aliases of GPT_IMAGE_ONLY_OPTIONS) {
    const value = optionValue(options, ...aliases);
    if (value === undefined) continue;
    if (aliases[0] === "output_format") {
      validateOptionalValue(value, IMAGE_OUTPUT_FORMATS, "output format");
      if (family === "seedream" && ["png", "jpeg"].includes(value)) continue;
    }
    const flag = `--${aliases[0].replaceAll("_", "-")}`;
    const supported = aliases[0] === "output_format" && ["png", "jpeg"].includes(value)
      ? "gpt and Seedream 5.x image models" : "gpt image models";
    throw new Error(`${flag} is only supported by ${supported}, not ${model}.`);
  }
}

function imageMimeType(entry) {
  if (entry.mime) return entry.mime;
  const path = String(entry.url ?? "").split(/[?#]/)[0].toLowerCase();
  if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".gif")) return "image/gif";
  return "image/png";
}

export function generateVideo(options) {
  return requestJsonFromPlan(options, planVideoRequest(options));
}

export function getVideo(options, taskId) {
  return requestJsonFromPlan(options, planVideoStatusRequest(options, taskId));
}

export function planVideoRequest(options) {
  const model = options.model ?? PREFERRED_MEDIA_MODELS.video[0];
  const mediaInputs = orderedMediaInputs(options);
  assertReferenceLimits(mediaInputs, "video", model);
  const supportsRoles = isSeedanceModel(model) || isMiniMaxModel(model);
  if (mediaInputs.some((entry) => entry.kind === "video" && ["first_frame", "last_frame"].includes(videoInputRole(entry)))) {
    throw new Error("Video first-frame and last-frame inputs must be images.");
  }
  if (!supportsRoles) {
    const unsupported = mediaInputs.find((entry) => videoInputRole(entry) !== "reference_image" || entry.kind === "video");
    if (unsupported) {
      const role = videoInputRole(unsupported).replaceAll("_", " ");
      throw new FlatkeyError(`The CLI cannot send ${role} inputs with video model ${model}.`, { code: "unsupported_video_input" });
    }
    if (/(?:^|\/)grok-imagine-video(?:$|[-.])/i.test(model) && mediaInputs.length > 1) {
      throw new FlatkeyError(`Video model ${model} accepts one reference image through this CLI request.`, { code: "unsupported_video_input" });
    }
  }
  const imageUrls = mediaInputs
    .filter((entry) => entry.kind !== "video")
    .map((entry) => entry.url);
  const ratio = validateOptionalValue(
    optionValue(options, "ratio", "aspect")
      ?? (isMiniMaxModel(model) ? "16:9" : isSeedance25Model(model) ? "adaptive" : undefined),
    ["16:9", "9:16", "4:3", "3:4", "21:9", "1:1", "adaptive"],
    "ratio",
  );
  if (isSeedance25Model(model) && ratio !== "adaptive"
    && mediaInputs.some((entry) => videoInputRole(entry) === "first_frame")) {
    throw new Error("Seedance 2.5 first-frame input requires an adaptive ratio. Omit --ratio or use --ratio adaptive.");
  }
  const resolution = validateOptionalValue(
    options.resolution ?? (isMiniMaxModel(model) ? "768P" : undefined),
    isMiniMaxModel(model) ? ["768P", "2K"] : ["480p", "720p", "1080p"],
    "resolution",
  );
  const basePayload = cleanObject({
    model,
    prompt: options.prompt,
    // Clips are billed by the second. MiniMax H3 needs a length, and the router refuses
    // Seedance's -1 ("let the model choose") because such a clip has no price.
    duration: options.duration === undefined && (isMiniMaxModel(model) || isSeedance25Model(model))
      ? 5
      : parseOptionalFloat(options.duration),
    aspect: ratio,
    ratio,
    resolution,
    quality: resolution,
    fps: parseOptionalInteger(options.fps),
    generate_audio: parseOptionalBoolean(options.generate_audio) ?? true,
    omni_reference_task_type: isSeedance25Model(model) && mediaInputs.some((entry) => ["reference_video", "reference_image"].includes(videoInputRole(entry)))
      ? "auto"
      : undefined,
    temp_url: true,
    images: !isSeedanceModel(model) && imageUrls.length > 0 ? imageUrls : undefined,
  });
  const content = supportsRoles ? buildSeedanceContent(options, mediaInputs) : [];
  if (content.length > 0) {
    return planJsonPost(options, videoGenerationPath(model), cleanObject({
      ...basePayload,
      content,
    }));
  }
  return planJsonPost(options, "/v1/video/generations", basePayload);
}

export function planVideoStatusRequest(options, taskId) {
  return planRequest(options, `/v1/videos/${encodeURIComponent(taskId)}`);
}

export function planVideoContentRequest(options, taskId) {
  return planRequest(options, `/v1/videos/${encodeURIComponent(taskId)}/content`);
}

export async function fetchVideoContent(options, taskId) {
  const { url, method, headers } = planVideoContentRequest(options, taskId);
  const response = await fetchWithRetry(options, url, { method, headers });
  if (!response.ok) throw responseError(response, await readJson(response));
  return response;
}

export function generateAudio(options) {
  return requestBinaryArtifactFromPlan(options, planAudioRequest(options));
}

export function planAudioRequest(options) {
  const voiceId = optionValue(options, "voiceId", "voice_id") ?? "EXAVITQu4vr4xnSDxMaL";
  return planJsonPost(options, `/v1/text-to-speech/${encodeURIComponent(voiceId)}`, cleanObject({
    text: options.text ?? options.prompt,
    model_id: options.model ?? options.model_id ?? "eleven_multilingual_v2",
    voice_settings: cleanObject({
      stability: parseOptionalFloat(options.stability),
      similarity_boost: parseOptionalFloat(optionValue(options, "similarityBoost", "similarity_boost")),
      style: parseOptionalFloat(options.style),
    }),
  }));
}

export function generateAudioSfx(options) {
  return requestBinaryArtifactFromPlan(options, planAudioSfxRequest(options));
}

export function planAudioSfxRequest(options) {
  return planJsonPost(options, "/v1/sound-generation", cleanObject({
    text: options.text ?? options.prompt,
    duration_seconds: parseOptionalFloat(optionValue(options, "durationSeconds", "duration_seconds", "duration")),
  }));
}

export function generateAudioMusic(options) {
  return requestBinaryArtifactFromPlan(options, planAudioMusicRequest(options));
}

export function planAudioMusicRequest(options) {
  return planJsonPost(options, "/v1/music", cleanObject({
    prompt: options.prompt,
    music_length_ms: parseOptionalInteger(optionValue(options, "musicLengthMs", "music_length_ms")),
  }));
}

export function getVoices(options) {
  return requestJson(options, "/v1/voices");
}

export function planVoicesRequest(options) {
  return planRequest(options, "/v1/voices");
}

export function generateText(options) {
  return requestJsonFromPlan(options, planTextRequest(options));
}

export function planTextRequest(options) {
  return planJsonPost(options, "/v1/chat/completions", {
    model: options.model ?? "gpt-5.5",
    messages: [{ role: "user", content: options.prompt }],
  });
}

export function getCredits(options) {
  return requestJson(options, "/v1/credits");
}

export function getStatus(options) {
  return requestJson(options, "/v1/status");
}

export function getModels(options) {
  return requestJson(options, "/v1/available_models");
}

export function getPublicModelPricing(options) {
  return requestJson({ ...options, apiKey: undefined, baseUrl: options.baseUrl ?? DEFAULT_CONSOLE_URL },
    "/api/website/pricing?group=plg");
}

export async function createDeviceAuthorization(options) {
  return requestJson({
    ...options,
    baseUrl: options.consoleUrl ?? DEFAULT_CONSOLE_URL,
  }, "/api/cli/device_authorizations", {
    method: "POST",
    body: JSON.stringify({
      client_name: options.clientName ?? "flatkey-cli",
      client_version: options.clientVersion,
      device_id: options.deviceId,
    }),
  });
}

export async function pollDeviceAuthorization(options) {
  return requestJson({
    ...options,
    baseUrl: options.consoleUrl ?? DEFAULT_CONSOLE_URL,
  }, "/api/cli/device_authorizations/token", {
    method: "POST",
    body: JSON.stringify({
      device_code: options.deviceCode,
    }),
  });
}

async function postJson(options, path, payload) {
  return requestJsonFromPlan(options, planJsonPost(options, path, payload));
}

function planJsonPost(options, path, payload) {
  return planRequest(options, path, {
    method: "POST",
    headers: jsonHeaders(options.apiKey),
    body: payload,
  });
}

function planRequest(options, path, init = {}) {
  return {
    url: buildUrl(options.baseUrl, path),
    method: init.method ?? "GET",
    headers: withCliRequestHeaders(init.headers ?? authHeaders(options.apiKey)),
    body: init.body,
  };
}

async function requestJsonFromPlan(options, plan) {
  const request = {
    method: plan.method,
    headers: plan.headers,
    ...(options.signal ? { signal: options.signal } : {}),
    body: plan.body === undefined
      ? undefined
      : isFormData(plan.body)
        ? plan.body
        : JSON.stringify(plan.body),
  };
  logRequest(options, plan.url, request);
  const response = await fetchWithRetry(options, plan.url, request);
  logResponse(options, response);
  const body = await readJson(response);
  logResponseBody(options, body);
  if (!response.ok || body?.success === false) {
    throw responseError(response, body);
  }
  if (body && typeof body === "object") jsonResponseMetadata.set(body, httpMetadata(response, body));
  return body;
}

function retryAfterMs(response) {
  const value = response.headers?.get?.("retry-after")?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : undefined;
}

function httpMetadata(response, body) {
  return {
    status: response.status,
    requestId: response.headers?.get?.("x-oneapi-request-id") ?? response.headers?.get?.("x-request-id")
      ?? body?.request_id ?? body?.error?.request_id ?? undefined,
  };
}

export function responseError(response, body, fallback = {}) {
  return new FlatkeyError(fallback.message ?? extractErrorMessage(body, response.status), {
    ...httpMetadata(response, body),
    code: body?.error?.code ?? body?.code ?? fallback.code ?? (response.ok ? "api_error" : "http_error"),
    retryAfterMs: retryAfterMs(response),
  });
}

// An explicit throttle rejects the request. A lost response or gateway failure
// can follow an accepted generation, so only read requests replay those cases.
export async function fetchWithRetry(options, url, init = {}) {
  const fetchImpl = options.fetch ?? fetch;
  const readOnly = ["GET", "HEAD"].includes(init.method ?? "GET");
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, init);
    } catch (error) {
      const networkFailure = error instanceof TypeError || Boolean(error.cause?.code || error.code);
      if (!networkFailure || init.signal?.aborted || error.name === "AbortError") throw error;
      if (!readOnly || attempt >= 2) {
        throw new FlatkeyError(error.message, { code: "network_error", cause: error });
      }
    }
    let delay = 500 * 2 ** attempt;
    if (response) {
      const transient = response.status === 429 || (readOnly && [408, 500, 502, 503, 504].includes(response.status));
      if (!transient || attempt >= 2) return response;
      delay = retryAfterMs(response) ?? delay;
      if (delay > 30_000) return response;
      await response.body?.cancel?.();
    }
    if (options.sleep) await options.sleep(delay);
    else await sleep(delay, undefined, { signal: init.signal });
  }
}

function isFormData(value) {
  return typeof FormData !== "undefined" && value instanceof FormData;
}

async function requestBinaryArtifactFromPlan(options, plan) {
  const request = {
    method: plan.method,
    headers: plan.headers,
    body: plan.body === undefined ? undefined : JSON.stringify(plan.body),
  };
  logRequest(options, plan.url, request);
  const response = await fetchWithRetry(options, plan.url, request);
  logResponse(options, response);
  if (!response.ok) {
    const body = await readJson(response);
    logResponseBody(options, body);
    throw responseError(response, body);
  }
  return {
    data: [{ data: Buffer.from(await response.arrayBuffer()).toString("base64") }],
  };
}

function logRequest(options, url, request) {
  if (!options?.verbose) return;
  const safeHeaders = redactHeaders(request.headers);
  const safeBody = request.body === undefined
    ? undefined
    : isFormData(request.body)
      ? "<form-data>"
      : request.body;
  options.verboseLog?.(`-> ${request.method} ${url.replace(/([?&]key=)[^&]*/ig, "$1<redacted>")}`);
  options.verboseLog?.(`headers: ${JSON.stringify(safeHeaders)}`);
  if (safeBody !== undefined) {
    options.verboseLog?.(`body: ${safeBody}`);
  }
}

function logResponse(options, response) {
  if (!options?.verbose) return;
  options.verboseLog?.(`<- ${response.status} ${response.statusText || ""}`.trim());
}

function logResponseBody(options, body) {
  if (!options?.verbose) return;
  options.verboseLog?.(`response: ${truncateLogValue(JSON.stringify(body))}`);
}

function redactHeaders(headers) {
  return Object.fromEntries(Object.entries(headers ?? {}).map(([key, value]) => [
    key,
    key.toLowerCase() === "authorization" ? "Bearer <redacted>"
      : key.toLowerCase() === "x-goog-api-key" ? "<redacted>" : `${value}`,
  ]));
}

function truncateLogValue(value) {
  if (value === undefined) return "";
  return value.length > 1200 ? `${value.slice(0, 1200)}…` : value;
}

async function requestJson(options, path, init = {}) {
  return requestJsonFromPlan(options, planRequest(options, path, {
    method: init.method ?? "GET",
    headers: {
      ...authHeaders(options.apiKey),
      ...init.headers,
    },
    body: init.body ? JSON.parse(init.body) : undefined,
  }));
}

function buildUrl(baseUrl = DEFAULT_BASE_URL, path) {
  return `${baseUrl.replace(/\/$/, "")}${path}`;
}

function authHeaders(apiKey) {
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

function jsonHeaders(apiKey) {
  return {
    ...authHeaders(apiKey),
    "content-type": "application/json",
  };
}

function parseOptionalInteger(value) {
  if (value === undefined) return undefined;
  return Number.parseInt(value, 10);
}

function parseOptionalPositiveInteger(value, name) {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid ${name}: ${value}. Expected a positive integer.`);
  }
  return parsed;
}

function parseOptionalFloat(value) {
  if (value === undefined) return undefined;
  return Number.parseFloat(value);
}

function parseOptionalBoolean(value) {
  if (value === undefined) return undefined;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new Error(`Invalid boolean value: ${value}. Allowed values: true, false`);
}

function optionValue(options, ...keys) {
  for (const key of keys) {
    if (options[key] !== undefined) return options[key];
  }
  return undefined;
}

function validateOptionalValue(value, allowed, name) {
  if (value === undefined) return undefined;
  if (allowed.includes(value)) return value;
  throw new Error(`Invalid ${name}: ${value}. Allowed values: ${allowed.join(", ")}`);
}

function isSeedanceModel(model) {
  return /seedance/i.test(model);
}

function isMiniMaxModel(model) {
  return /^minimax-h3$/i.test(model);
}

function videoGenerationPath(model) {
  // Seedance keeps text, image, and video-reference content on /v1/videos.
  // The legacy route does not reliably fetch video references upstream.
  if (isSeedanceModel(model)) return "/v1/videos";
  return "/v1/video/generations";
}

function videoInputRole(entry) {
  if (entry.role) return entry.role;
  const name = entry.name?.replace(/_url$/, "");
  if (name === "first_frame" || name === "last_frame") return name;
  return entry.kind === "video" ? "reference_video" : "reference_image";
}

function buildSeedanceContent(options, mediaInputs = orderedMediaInputs(options)) {
  const content = [];
  if (options.prompt !== undefined) {
    content.push({ type: "text", text: options.prompt });
  }
  for (const entry of mediaInputs) {
    if (entry.kind === "video") {
      content.push({ type: "video_url", video_url: { url: entry.url }, role: videoInputRole(entry) });
      continue;
    }
    content.push({ type: "image_url", image_url: { url: entry.url }, role: videoInputRole(entry) });
  }
  return content;
}

function arrayOption(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function cleanObject(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  );
}

function assertReferenceLimits(mediaInputs, kind, model) {
  const imageInputs = mediaInputs.filter((entry) => entry.kind !== "video");
  const videoInputs = mediaInputs.filter((entry) => entry.kind === "video");
  if (isSeedance25Model(model)) {
    if (imageInputs.length > 30) {
      throw new Error(`Too many reference images for flatkey ${kind} generate with Seedance 2.5: maximum 30.`);
    }
    if (videoInputs.length > 10) {
      throw new Error(`Too many reference videos for flatkey ${kind} generate with Seedance 2.5: maximum 10.`);
    }
    return;
  }
  if (imageInputs.length > 5) {
    throw new Error(`Too many reference images for flatkey ${kind} generate: maximum 5.`);
  }
}

function orderedMediaInputs(options) {
  const hidden = Array.isArray(options.__media_inputs) ? options.__media_inputs : [];
  if (hidden.length > 0 && hidden[0] && Object.prototype.hasOwnProperty.call(hidden[0], "url")) {
    return hidden;
  }
  if (hidden.length > 0) {
    return hidden.map((entry) => ({
      ...entry,
      url: entry.url ?? entry.value,
      kind: entry.kind ?? inferMediaKindFromName(entry.name, entry.value),
    }));
  }

  const legacy = [];
  const push = (name, value, kind = "image", role) => {
    for (const item of arrayOption(value)) {
      legacy.push({ name, url: item, kind: kind === "image" ? inferMediaKindFromName(name, item) : kind, role });
    }
  };
  push("file", options.file, "image");
  push("image", options.image, "image");
  push("image_url", options.image_url, "image");
  push("first_frame", options.first_frame, "image", "first_frame");
  push("first_frame_url", options.first_frame_url, "image", "first_frame");
  push("last_frame", options.last_frame, "image", "last_frame");
  push("last_frame_url", options.last_frame_url, "image", "last_frame");
  push("video_url", options.video_url, "video", "reference_video");
  return legacy;
}

function inferMediaKindFromName(name, value) {
  const lowerName = String(name ?? "").toLowerCase();
  if (lowerName.includes("video")) return "video";
  if (typeof value === "string" && /\.(mp4|mov)$/i.test(value)) return "video";
  return "image";
}

function isSeedance25Model(model) {
  return String(model ?? "").toLowerCase().replaceAll(/[-_.]/g, "").includes("seedance25");
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function extractErrorMessage(body, status) {
  const message = typeof body?.error?.message === "string"
    ? body.error.message
    : typeof body?.message === "string"
      ? body.message
      : undefined;
  if (isAuthTokenError(message)) return missingApiKeyMessage();
  if (message) return message;
  return `Flatkey API request failed with HTTP ${status}`;
}

function isAuthTokenError(message) {
  return message === "Token not provided" || /^Invalid token\b/i.test(message ?? "");
}

function missingApiKeyMessage() {
  return "Missing or invalid Flatkey API key. Run `flatkey login`, or create a key at https://console.flatkey.ai/keys and run `flatkey onboard --api-key <key>`.";
}
