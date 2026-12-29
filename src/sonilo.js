import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  FlatkeyError,
  fetchWithRetry,
  planRequest,
  redactRequest,
  requestJsonFromPlan,
  responseError,
} from "./api.js";
import { persistArtifacts } from "./artifacts.js";
import { SONILO_MODEL } from "./models.js";

export { SONILO_MODEL };
const OUTPUT_FORMATS = ["mp3", "m4a", "wav"];

export async function runSonilo(action, options = {}) {
  if (action !== "download" && options.variant !== undefined) {
    throw inputError("--variant is only available for audio download.", "invalid_variant_option");
  }
  if (action === "status") return soniloStatus(options);
  if (action === "download") return soniloDownload(options);
  if (action !== "video-to-music") throw inputError(`Unknown Sonilo action: ${action}.`, "unknown_action");

  // Validate before submission. Node coerces timers above 2^31 - 1 ms to 1 ms.
  const timeoutMs = options.no_wait ? undefined : integerInRange(
    options.env?.FLATKEY_AUDIO_WAIT_TIMEOUT_MS ?? 10 * 60_000, 1, 2_147_483_647, "audio wait timeout");
  const planned = await planSoniloSubmit(options);
  if (options.dry_run) {
    return {
      dryRun: true,
      kind: "audio video-to-music",
      request: { ...redactRequest(planned.request), body: planned.preview },
    };
  }

  const task = normalizeTask(await requestJsonFromPlan(options, planned.request));
  failTask(task);
  if (options.no_wait) return submissionReceipt(task, options);
  const completed = task.status === "succeeded" ? task : await waitForTask(options, task.taskId, timeoutMs);
  return downloadCompletedTask(options, completed);
}

export async function planSoniloSubmit(options = {}) {
  const model = String(options.model ?? SONILO_MODEL).trim();
  if (model !== SONILO_MODEL) throw inputError(`Unsupported video-to-music model: ${model}.`, "unsupported_model");
  const videoUrl = text(options.video_url ?? options.videoUrl);
  const file = text(options.file);
  if (Boolean(videoUrl) === Boolean(file)) {
    throw inputError("Provide exactly one video with --file or --video-url.", "invalid_video_source");
  }
  if (options.duration_seconds === undefined && options.duration === undefined) {
    throw inputError("Missing --duration for video-to-music generation.", "missing_duration");
  }
  const duration = positiveNumberAtMost(options.duration_seconds ?? options.duration, 3600, "duration");
  const outputFormat = requestedFormat(options) ?? "mp3";
  const variants = integerInRange(options.variants_num ?? options.variants ?? 1, 1, 10, "variants");
  const preserveSpeech = booleanValue(options.preserve_speech, "preserve speech");
  const ducking = booleanValue(options.ducking, "ducking");
  const segments = segmentsValue(options.segments);
  const prompt = text(options.prompt);
  const form = new FormData();
  form.set("model", model);
  if (videoUrl) {
    validateRemoteVideoUrl(videoUrl);
    form.set("video_url", videoUrl);
  } else {
    validateVideoFile(file);
    let bytes = Buffer.alloc(0);
    if (!options.dry_run) {
      try { bytes = await readFile(file); } catch (cause) {
        throw new FlatkeyError(`Cannot read local video: ${file}.`, { code: "video_file_unreadable", cause });
      }
    }
    form.set("video", new Blob([bytes], { type: videoMime(file) }), basename(file));
  }
  form.set("duration_seconds", String(duration));
  form.set("output_format", outputFormat);
  form.set("variants_num", String(variants));
  form.set("mode", "async");
  if (prompt) form.set("prompt", prompt);
  if (segments) form.set("segments", segments);
  if (preserveSpeech !== undefined) form.set("preserve_speech", String(preserveSpeech));
  if (ducking !== undefined) form.set("ducking", String(ducking));
  const preview = {
    model,
    ...(videoUrl ? { video_url: videoUrl } : { video: `<upload: ${file}>` }),
    duration_seconds: duration,
    output_format: outputFormat,
    variants_num: variants,
    mode: "async",
    ...(prompt ? { prompt } : {}),
    ...(segments ? { segments } : {}),
    ...(preserveSpeech === undefined ? {} : { preserve_speech: preserveSpeech }),
    ...(ducking === undefined ? {} : { ducking }),
  };
  return { request: planRequest(options, "/v1/video-to-music", { method: "POST", body: form }), preview };
}

export function planSoniloStatus(options = {}, taskId = options.task_id) {
  return planRequest(options, `/v1/video-to-music/${encodeURIComponent(requiredTaskId(taskId))}`);
}

export function planSoniloContent(options = {}, taskId = options.task_id, variant = options.variant ?? 0) {
  variant = integerInRange(variant, 0, 9, "variant");
  return planRequest(options,
    `/v1/video-to-music/${encodeURIComponent(requiredTaskId(taskId))}/content?variant=${variant}`);
}

export function normalizeTask(response, fallbackTaskId) {
  const root = object(response);
  const item = object(root?.data) ?? root;
  const taskId = text(item?.task_id ?? item?.id ?? fallbackTaskId);
  if (!taskId) throw invalidResponse("missing task ID");
  if (!validTaskId(taskId) || (fallbackTaskId && taskId !== fallbackTaskId)) throw invalidResponse("unexpected task ID");
  const rawStatus = text(item?.status)?.toLowerCase();
  const status = ["succeeded", "completed", "success"].includes(rawStatus) ? "succeeded"
    : ["failed", "failure", "cancelled", "canceled"].includes(rawStatus) ? "failed"
      : ["queued", "pending", "processing", "running", "in_progress"].includes(rawStatus) ? "processing"
        : undefined;
  if (!status) throw invalidResponse("unknown task status");
  const audio = Array.isArray(item.audio) ? item.audio.map((entry, variant) => {
    const value = object(entry) ?? {};
    return {
      variant,
      ...(text(value.content_type ?? value.mime_type) ? { contentType: text(value.content_type ?? value.mime_type) } : {}),
      ...(Number.isFinite(Number(value.file_size_bytes)) ? { fileSizeBytes: Number(value.file_size_bytes) } : {}),
      ...(Number.isInteger(Number(value.stream_index)) ? { streamIndex: Number(value.stream_index) } : {}),
    };
  }) : undefined;
  return {
    kind: "audio",
    taskId,
    status,
    model: text(item.model) ?? SONILO_MODEL,
    ...(Number.isFinite(Number(item.duration_seconds)) ? { durationSeconds: Number(item.duration_seconds) } : {}),
    ...(audio ? { audio } : {}),
    ...(status === "failed" ? { error: { message: taskErrorMessage(item.error) } } : {}),
  };
}

async function soniloStatus(options) {
  const taskId = requiredTaskId(options.task_id);
  if (options.dry_run) {
    return { dryRun: true, kind: "audio video-to-music status", request: redactRequest(planSoniloStatus(options, taskId)) };
  }
  return taskRequest(options, taskId);
}

async function soniloDownload(options) {
  const taskId = requiredTaskId(options.task_id);
  requestedFormat(options);
  if (options.variant !== undefined) integerInRange(options.variant, 0, 9, "variant");
  if (options.dry_run) {
    return { dryRun: true, kind: "audio video-to-music download", request: redactRequest(planSoniloContent(options, taskId)) };
  }
  const task = await taskRequest(options, taskId);
  failTask(task);
  if (task.status !== "succeeded") {
    throw new FlatkeyError(`Video-to-music task ${taskId} is still processing.`, {
      code: "video_to_music_not_ready", taskId, taskStatus: task.status,
    });
  }
  return downloadCompletedTask(options, task);
}

async function waitForTask(options, taskId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  const polling = { ...options, signal: controller.signal };
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) abort();
  try {
    while (!controller.signal.aborted && Date.now() < deadline) {
      const task = await taskRequest(polling, taskId, "processing");
      if (controller.signal.aborted || Date.now() >= deadline) break;
      failTask(task);
      if (task.status === "succeeded") return task;
      const delay = Math.min(2_000, deadline - Date.now());
      if (delay > 0) await (options.sleep ? options.sleep(delay) : sleep(delay, undefined, { signal: controller.signal }));
    }
  } catch (error) {
    if (!controller.signal.aborted && Date.now() < deadline) throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
  }
  const cancelled = options.signal?.aborted;
  const message = cancelled ? "Stopped waiting for the soundtrack." : "Timed out waiting for the soundtrack.";
  const code = cancelled ? "video_to_music_wait_cancelled" : "video_to_music_wait_timeout";
  throw taskError(taskId, "processing", new FlatkeyError(message, { code }));
}

function taskError(taskId, taskStatus, cause) {
  const action = taskStatus === "succeeded" ? "download" : "status";
  return new FlatkeyError(`${cause.message} Run \`flatkey audio ${action} ${taskId}\` to access this task.`, {
    taskId, taskStatus, cause, code: cause.code, status: cause.status,
    requestId: cause.requestId, retryAfterMs: cause.retryAfterMs,
  });
}

async function downloadCompletedTask(options, task) {
  try {
    return await saveVariants(options, task);
  } catch (error) {
    throw taskError(task.taskId, task.status, error);
  }
}

async function saveVariants(options, task) {
  const variants = options.variant === undefined
    ? task.audio?.map(({ variant }) => variant) ?? []
    : [integerInRange(options.variant, 0, 9, "variant")];
  if (!variants.length) throw invalidResponse("a succeeded task returned no audio variants");
  if (task.audio && variants.some((variant) => !task.audio[variant])) {
    throw inputError("The selected variant is not available for this task.", "invalid_variant");
  }
  let format = requestedFormat(options);
  const data = [];
  for (const variant of variants) {
    try {
      const plan = planSoniloContent(options, task.taskId, variant);
      const response = await fetchWithRetry(options, plan.url, { method: "GET", headers: plan.headers, signal: options.signal });
      if (!response.ok) {
        throw responseError(response, await readJson(response), {
          message: `Failed to download video-to-music output (HTTP ${response.status}).`,
          code: "artifact_download_failed",
        });
      }
      const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || mime === "text/html" || mime?.includes("json")) {
        throw new FlatkeyError("The soundtrack download returned no audio.", { code: "artifact_download_failed" });
      }
      const actual = audioFormat(mime) ?? audioFormat(task.audio?.[variant]?.contentType);
      if (format && actual && format !== actual) {
        throw inputError(`The soundtrack format is ${actual}. Download it with a matching file extension.`, "invalid_output_format");
      }
      format ??= actual;
      data.push({ data: bytes });
    } catch (error) {
      if (error.code === "network_error" || error instanceof TypeError) {
        error.code = "artifact_download_failed";
        error.message = "The music was generated, but downloading it failed (network error).";
      }
      throw error;
    }
  }
  const artifacts = await persistArtifacts({
    kind: "audio", response: { data }, output: options.output, outDir: options.out, format,
  });
  return { kind: "audio", taskId: task.taskId, status: task.status, model: task.model, artifacts };
}

function submissionReceipt(task, options) {
  const args = ["audio", "download", task.taskId];
  if (options.baseUrl) args.push("--base-url", options.baseUrl);
  if (options.output) args.push("--output", options.output);
  else if (options.out) args.push("--out", options.out);
  if (options.output_format) args.push("--output-format", options.output_format);
  return { kind: "audio", taskId: task.taskId, status: task.status, model: task.model, downloadArgs: args };
}

function failTask(task) {
  if (task.status !== "failed") return;
  throw taskError(task.taskId, task.status, new FlatkeyError(task.error.message, { code: "video_to_music_task_failed" }));
}

function requestedFormat(options) {
  const extension = extname(options.output ?? "").slice(1).toLowerCase();
  const format = options.output_format?.trim().toLowerCase();
  if ((format !== undefined && !OUTPUT_FORMATS.includes(format)) || (extension && !OUTPUT_FORMATS.includes(extension))
    || (format && extension && format !== extension)) {
    throw inputError("Use matching --output-format and file extension (mp3, m4a or wav).", "invalid_output_format");
  }
  return format ?? (extension || undefined);
}

function audioFormat(mime) {
  const type = mime?.split(";")[0].trim().toLowerCase();
  if (["audio/wav", "audio/x-wav", "audio/wave"].includes(type)) return "wav";
  if (["audio/mp4", "audio/x-m4a", "audio/m4a"].includes(type)) return "m4a";
  if (["audio/mpeg", "audio/mp3"].includes(type)) return "mp3";
}

function segmentsValue(value) {
  if (value === undefined || value === "") return undefined;
  if (typeof value === "string") {
    try { JSON.parse(value); } catch { throw inputError("Invalid segments JSON.", "invalid_segments"); }
    return value;
  }
  if (value && typeof value === "object") return JSON.stringify(value);
  throw inputError("Invalid segments JSON.", "invalid_segments");
}

function booleanValue(value, name) {
  if (value === undefined) return undefined;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw inputError(`Invalid ${name}: use true or false.`, `invalid_${name.replaceAll(" ", "_")}`);
}

function positiveNumberAtMost(value, max, name) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > max) {
    throw inputError(`Invalid ${name}: expected a positive number no greater than ${max}.`, `invalid_${name.replaceAll(" ", "_")}`);
  }
  return parsed;
}

function integerInRange(value, min, max, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw inputError(`Invalid ${name}: expected an integer from ${min} to ${max}.`, `invalid_${name.replaceAll(" ", "_")}`);
  }
  return parsed;
}

function videoMime(path) {
  return String(path).toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4";
}

function validTaskId(value) {
  return value !== "." && value !== ".." && /^[A-Za-z0-9._:-]{1,200}$/.test(value);
}

function requiredTaskId(value) {
  const taskId = text(value);
  if (!taskId) throw inputError("Missing video-to-music task ID.", "missing_task_id");
  if (!validTaskId(taskId)) {
    throw inputError("Invalid video-to-music task ID.", "invalid_task_id");
  }
  return taskId;
}

async function taskRequest(options, taskId, taskStatus) {
  try {
    return normalizeTask(await requestJsonFromPlan(options, planSoniloStatus(options, taskId)), taskId);
  } catch (error) {
    throw taskError(taskId, taskStatus, error);
  }
}

function validateRemoteVideoUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw inputError("Invalid --video-url.", "invalid_video_url"); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname) {
    throw inputError("Invalid --video-url. Use an HTTP or HTTPS URL without embedded credentials.", "invalid_video_url");
  }
}

function validateVideoFile(path) {
  if (!/\.(?:mp4|mov)$/i.test(path)) {
    throw inputError("Video-to-music local input must be an MP4 or MOV file.", "invalid_video_file");
  }
}

function taskErrorMessage(error) {
  if (typeof error === "string" && error.trim()) return error.trim();
  if (typeof error?.message === "string" && error.message.trim()) return error.message.trim();
  return "Video-to-music task failed.";
}

function invalidResponse(detail) {
  return new FlatkeyError(`Invalid video-to-music response: ${detail}.`, { code: "invalid_response" });
}

function inputError(message, code) { return new FlatkeyError(message, { code }); }
function text(value) { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
function object(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : undefined; }
async function readJson(response) { try { return await response.json(); } catch { return {}; } }
