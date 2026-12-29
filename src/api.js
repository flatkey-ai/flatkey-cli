import { setTimeout as sleep } from "node:timers/promises";
import { withCliRequestHeaders } from "./requestHeaders.js";
import { imageModelFamily, PREFERRED_MEDIA_MODELS } from "./models.js";
import { buildVideoRequest } from "./video/request.js";
import { buildTextRequest } from "./text.js";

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
  if (typeof options.prompt !== "string" || !options.prompt.trim()) {
    throw new FlatkeyError("Supply a nonempty image --prompt.", { code: "missing_image_prompt" });
  }
  if (options.watermark !== undefined && family !== "seedream") {
    throw new Error(`--watermark is only supported by Seedream models, not ${model}.`);
  }
  const aspect = imageAspect(options, model, family);
  const mediaInputs = orderedMediaInputs(options);
  if (mediaInputs.length > 5) throw new Error("Too many reference images for flatkey image generate: maximum 5.");
  if (mediaInputs.some((entry) => entry.kind === "video")) {
    throw new Error("Image models only accept image inputs.");
  }
  if (family === "gpt") {
    const responseFormat = imageResponseFormat(options);
    const tempUrl = parseOptionalBoolean(options.temp_url ?? options.tempUrl) ?? (responseFormat === "url");
    if (tempUrl && responseFormat === "b64_json") throw new Error("Disable temp_url for --response-format b64_json.");
    const outputFormat = validateOptionalValue(optionValue(options, "output_format", "outputFormat"), IMAGE_OUTPUT_FORMATS, "output format");
    const payload = cleanObject({
      model,
      prompt: options.prompt,
      size: canvasSize(options.size, model),
      n: parseOptionalPositiveInteger(options.n, "--n"),
      quality: options.quality,
      // Animated GIF output and its frame controls are gpt-image-2.6 features.
      output_format: outputFormat,
      output_compression: imageCompression(optionValue(options, "output_compression", "outputCompression"), outputFormat),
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
      temp_url: tempUrl,
    });
    if ((payload.output_format === "gif" || payload.complexity !== undefined)
      && !/^gpt-image-2\.6(?:$|-)/i.test(model.split("/").at(-1))) {
      throw new Error("GIF output and --complexity require GPT Image 2.6.");
    }
    if (payload.frame_count !== undefined || payload.frame_duration_ms !== undefined) {
      if (payload.output_format !== "gif") throw new Error("Frame controls require --output-format gif.");
      if (payload.frame_count < 2 || payload.frame_count > 16) throw new Error("Invalid frame count. Use 2 to 16 frames.");
      if (payload.frame_duration_ms < 20 || payload.frame_duration_ms > 2000) {
        throw new Error("Invalid frame duration. Use 20 to 2000 milliseconds.");
      }
    }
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
  if (family === "grok") return planGrokImage(options, model, mediaInputs, aspect);

  if (optionValue(options, "response_format", "responseFormat") !== undefined) throw new Error(`--response-format is unsupported for ${model}.`);
  if (options.quality !== undefined) throw new Error(`--quality is unsupported for ${model}.`);
  assertSingleImageCount(options.n, model);
  const imageConfig = geminiImageConfig(model, options.size, aspect);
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
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        ...(imageConfig ? { imageConfig } : {}),
      },
      temp_url: true,
    },
  });
}

const seedreamTiers = new Map([
  ["seedream-5-0-pro", ["1K", "1.5K", "2K"]],
  ["seedream-5-0", ["2K", "3K", "4K"]],
  ["seedream-5-0-flash", []],
  ["seedream-4-5", ["2K", "4K"]],
]);

function canvasSize(size, model) {
  if (size === undefined) return undefined;
  const value = String(size).trim().toLowerCase().replace("×", "x");
  if (/^[1-9]\d*x[1-9]\d*$/.test(value) && value.split("x").every(n => Number.isSafeInteger(Number(n)))) return value;
  const seedream = imageModelFamily(model) === "seedream";
  const tiers = seedream ? seedreamTiers.get(model.toLowerCase().split("/").at(-1)) ?? ["1K", "1.5K", "2K", "3K", "4K"] : [];
  if (tiers.includes(value.toUpperCase())) return value.toUpperCase();
  if (!seedream && value === "auto") return value;
  const choices = ["WIDTHxHEIGHT", ...(seedream ? tiers : ["auto"])];
  throw new Error(`Invalid --size for ${model}. Use ${choices.join(", ")}.`);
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
    size: canvasSize(options.size, model),
    image: mediaInputs.length ? mediaInputs.map((entry) => entry.url) : undefined,
    output_format: validateOptionalValue(format, ["png", "jpeg"], "output format"),
    // A link points to the model maker's storage. When that download fails, a paid
    // picture is lost, so a picture that goes into a named file comes in the answer.
    response_format: imageResponseFormat(options, options.output || options.out ? "b64_json" : "url"),
    // Seedream prints an "AI-generated" mark in the corner unless this is false.
    watermark: parseOptionalBoolean(options.watermark) ?? false,
  }));
}

function planGrokImage(options, model, mediaInputs, aspect) {
  const modelId = model.toLowerCase().split("/").at(-1);
  if (!modelId.startsWith("grok-imagine-image")) {
    if (mediaInputs.length) throw new Error(`Model ${model} cannot edit reference images. Use a Grok Imagine image model.`);
    if (options.size !== undefined) throw new Error(`--size is unsupported for ${model}.`);
  }
  if (options.quality !== undefined && modelId !== "grok-imagine-image-2.0") {
    throw new Error(`--quality for Grok images requires grok-imagine-image-2.0. Selected model: ${model}.`);
  }
  const n = parseOptionalPositiveInteger(options.n, "--n");
  if (n > 10) {
    throw new Error(`Invalid --n for ${model}: expected an integer from 1 to 10.`);
  }
  const size = options.size === undefined ? undefined : String(options.size).trim().toLowerCase();
  const payload = cleanObject({
    model,
    prompt: options.prompt,
    n,
    quality: options.quality === "auto" ? undefined : validateOptionalValue(options.quality, ["low", "medium"], "quality"),
    aspect_ratio: aspect,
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
  return validateOptionalValue(format, ["url", "b64_json"], "--response-format");
}

function assertSingleImageCount(value, model) {
  if (value !== undefined && parseOptionalPositiveInteger(value, "--n") !== 1) {
    throw new Error(`--n for ${model} must be 1.`);
  }
}

function imageCompression(value, outputFormat) {
  if (value === undefined) return undefined;
  if (!["jpeg", "webp"].includes(outputFormat)) throw new Error("--output-compression requires --output-format jpeg or webp.");
  if (!/^\d+$/.test(String(value)) || Number(value) > 100) throw new Error("Invalid --output-compression. Use an integer from 0 to 100.");
  return Number(value);
}

const GEMINI_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
const GROK_RATIOS = ["auto", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "2:1", "1:2", "19.5:9", "9:19.5", "20:9", "9:20"];

function imageAspect({ ratio, aspect }, model, family) {
  if (ratio === undefined && aspect === undefined) return undefined;
  if (ratio !== undefined && aspect !== undefined && ratio !== aspect) throw new Error("--ratio and --aspect must agree.");
  if (family !== "gemini" && !/^(?:.*\/)?grok-imagine-image/i.test(model)) {
    throw new Error(`--ratio and --aspect are unsupported for ${model}.`);
  }
  return validateOptionalValue(ratio ?? aspect, family === "gemini" ? GEMINI_RATIOS : GROK_RATIOS, "--ratio/--aspect");
}

function geminiImageConfig(model, size, aspect) {
  if (size === undefined && aspect === undefined) return undefined;
  const value = size === undefined ? undefined : String(size).trim().toUpperCase();
  const sizeRatio = GEMINI_RATIOS.includes(value) ? value : undefined;
  if (sizeRatio && aspect && aspect !== sizeRatio) throw new Error("The ratio in --size must agree with --ratio or --aspect.");
  const aspectRatio = aspect ?? sizeRatio;
  const imageSize = sizeRatio ? undefined : value;
  const id = model.toLowerCase().split("/").at(-1);
  const lite = id === "gemini-3.1-flash-lite-image";
  if (lite && ["4:5", "5:4"].includes(aspectRatio)) throw new Error(`Unsupported aspect ratio ${aspectRatio} for ${model}.`);
  if (imageSize !== undefined && id.startsWith("gemini-2.5-flash-image")) throw new Error(`Use an aspect ratio for --size on ${model}.`);
  validateOptionalValue(imageSize, lite ? ["1K"] : ["1K", "2K", "4K"], "Gemini --size");
  return cleanObject({ imageSize, aspectRatio });
}

// gpt-image animation and complexity controls have no Gemini equivalent, so
// silently dropping them would hand back a still PNG with a .gif name.
const GPT_IMAGE_ONLY_OPTIONS = [
  ["output_format", "outputFormat"],
  ["output_compression", "outputCompression"],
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
  const { path, body } = buildVideoRequest({ ...options, model }, orderedMediaInputs(options));
  return planJsonPost(options, path, body);
}

export function planVideoStatusRequest(options, taskId) {
  return planRequest(options, `/v1/videos/${encodeURIComponent(taskId)}`);
}

export function planVideoContentRequest(options, taskId) {
  const asset = options.last_frame === true ? "last-frame" : "content";
  return planRequest(options, `/v1/videos/${encodeURIComponent(taskId)}/${asset}`);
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
      stability: audioNumber(options.stability, "--stability"),
      similarity_boost: audioNumber(optionValue(options, "similarityBoost", "similarity_boost"), "--similarity-boost"),
      style: audioNumber(options.style, "--style"),
    }),
  }));
}

export function generateAudioSfx(options) {
  return requestBinaryArtifactFromPlan(options, planAudioSfxRequest(options));
}

export function planAudioSfxRequest(options) {
  return planJsonPost(options, "/v1/sound-generation", cleanObject({
    text: options.text ?? options.prompt,
    duration_seconds: audioNumber(optionValue(options, "durationSeconds", "duration_seconds", "duration"), "--duration"),
  }));
}

export function generateAudioMusic(options) {
  return requestBinaryArtifactFromPlan(options, planAudioMusicRequest(options));
}

export function planAudioMusicRequest(options) {
  return planJsonPost(options, "/v1/music", cleanObject({
    prompt: options.prompt,
    music_length_ms: parseOptionalPositiveInteger(optionValue(options, "musicLengthMs", "music_length_ms"), "--music-length-ms"),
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
  const { path, protocol, headers, body } = buildTextRequest(options);
  return planRequest(options, path, {
    method: "POST",
    headers: {
      ...jsonHeaders(options.apiKey),
      ...headers,
      ...(protocol === "gemini" ? { "x-goog-api-key": options.apiKey } : {}),
    },
    body,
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
    omitLogBodies: true,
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
    omitLogBodies: true,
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

export function planRequest(options, path, init = {}) {
  return {
    url: buildUrl(options.baseUrl, path),
    method: init.method ?? "GET",
    headers: withCliRequestHeaders(init.headers ?? authHeaders(options.apiKey)),
    body: init.body,
  };
}

export async function requestJsonFromPlan(options, plan) {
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

export function invalidMediaDownload(bytes, mime) {
  if (!bytes.length || mime === "text/html" || mime === "application/xhtml+xml" || /[+/]json$/.test(mime)) return true;
  // A CDN can return an error page with HTTP 200 and the original media MIME type.
  const prefix = bytes.toString("utf8", 0, 256).trimStart();
  return /^(?:\{|\[|<!doctype\s+html\b|<(?:html|head|body|error)\b)/i.test(prefix);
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
  const mime = response.headers?.get?.("content-type")?.split(";", 1)[0].trim().toLowerCase();
  const bytes = Buffer.from(await response.arrayBuffer());
  if (invalidMediaDownload(bytes, mime)) {
    throw responseError(response, undefined, {
      message: "The download returned no usable audio.",
      code: "artifact_download_failed",
    });
  }
  return { data: [{ data: bytes.toString("base64") }] };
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
  if (!options.omitLogBodies && safeBody !== undefined) {
    options.verboseLog?.(`body: ${safeBody}`);
  }
}

function logResponse(options, response) {
  if (!options?.verbose) return;
  options.verboseLog?.(`<- ${response.status} ${response.statusText || ""}`.trim());
}

function logResponseBody(options, body) {
  if (!options?.verbose || options.omitLogBodies) return;
  options.verboseLog?.(`response: ${truncateLogValue(JSON.stringify(body))}`);
}

export function redactRequest(request) {
  return { ...request, headers: redactHeaders(request.headers) };
}

function redactHeaders(headers) {
  return Object.fromEntries(Object.entries(headers ?? {}).map(([key, value]) => [
    key,
    key.toLowerCase() === "authorization" ? "Bearer <redacted>"
      : ["x-goog-api-key", "x-api-key"].includes(key.toLowerCase()) ? "<redacted>" : `${value}`,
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

function parseOptionalPositiveInteger(value, name) {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid ${name}: ${value}. Expected a positive integer.`);
  }
  return parsed;
}

function audioNumber(value, flag) {
  if (value === undefined) return undefined;
  const number = Number(value);
  const duration = flag === "--duration";
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(String(value)) || !Number.isFinite(number)
    || (duration ? number <= 0 : number < 0 || number > 1)) {
    throw new Error(`Use ${duration ? "a positive duration" : "a number from 0 to 1"} for ${flag}.`);
  }
  return number;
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

function arrayOption(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function cleanObject(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  );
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
  push("audio_url", options.audio_url, "audio", "reference_audio");
  return legacy;
}

function inferMediaKindFromName(name, value) {
  const lowerName = String(name ?? "").toLowerCase();
  if (lowerName.includes("video")) return "video";
  if (lowerName === "audio_url") return "audio";
  if (typeof value === "string" && /\.(mp4|mov)$/i.test(value)) return "video";
  return "image";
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
