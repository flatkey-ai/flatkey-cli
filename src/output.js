import { extname } from "node:path";
import { videoOutputFormat } from "./video/shared.js";

export function validateOutput({ group, action, options }, canSave) {
  const { output, out } = options;
  if (output === undefined && out === undefined) return;
  if (!canSave) throw new Error(`flatkey ${group}${action ? " " + action : ""} does not write files. Remove --out and --output.`);
  if (output !== undefined && out !== undefined) throw new Error("Choose --out <directory> or --output <file>, not both.");
  for (const [flag, path] of [["--out", out], ["--output", output]]) {
    if (path !== undefined && (typeof path !== "string" || !path.trim())) throw new Error(`Missing value for ${flag}.`);
  }
  if (output && /[\\/]$/.test(output)) throw new Error("Use --out for a directory or supply a filename with --output.");
}

function canonical(value) {
  const name = value?.toLowerCase().trim();
  return name === "jpg" ? "jpeg" : name;
}

export function outputFormat({ group, action, options }) {
  const { output, output_format: requested } = options;
  const suffix = canonical(extname(output ?? "").slice(1));
  if (group === "video" && options.last_frame !== true) {
    return videoOutputFormat(requested ?? (suffix === "mov" ? "mov" : "mp4"), output);
  }
  const format = canonical(requested);
  const image = group === "image" || group === "video";
  const formats = image ? (group === "video" ? ["png", "jpeg", "webp"] : ["png", "jpeg", "webp", "gif"])
    : group === "text" ? (action === "decide" ? ["json"] : ["txt", "md", "json"]) : ["mp3"];
  if (format !== undefined && !formats.includes(format)) {
    throw new Error(`Invalid --output-format for ${group} ${action}. Use ${formats.join(", ")}.`);
  }
  if (suffix && !formats.includes(suffix) && group !== "text") {
    throw new Error(`Unsupported file extension .${suffix}. Use ${formats.join(", ")}.`);
  }
  if (suffix && format && suffix !== format) {
    throw new Error(`The output extension .${suffix} does not match --output-format ${format}.`);
  }
  if (image) return format || suffix || undefined;
  return format || (formats.includes(suffix) ? suffix : formats[0]);
}

export function taskState(status) {
  switch (String(status).toLowerCase()) {
    case "completed": case "done": case "success": case "succeeded": return "completed";
    case "failed": case "failure": case "cancelled": case "canceled": case "expired": case "rejected": case "error": return "failed";
    case "queued": case "pending": case "submitted": case "processing": case "running": case "in_progress": return "pending";
    default: return "unknown";
  }
}

// Keep the service's status and the command-specific fields for existing clients.
export function generationResult(command, result) {
  if (result.dryRun) return result;
  const { group, action, options } = command;
  const status = result.status ?? "completed";
  const kind = action === "decide" ? "decision" : group;
  const artifacts = action === "status" ? [] : result.artifacts ?? [];
  const output = artifacts[0]?.path ?? null;
  const format = artifacts[0]?.format ?? (output && extname(output).slice(1));
  return {
    ...result,
    kind,
    model: result.model ?? options.model ?? null,
    status,
    state: taskState(status),
    artifacts,
    output,
    outputFormat: result.outputFormat ?? (format ? canonical(format) : null),
  };
}
