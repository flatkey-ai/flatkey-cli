import { extname } from "node:path";
import { videoProfile } from "./catalog.js";

export function inputError(message) {
  return Object.assign(new Error(message), { code: "unsupported_video_input" });
}

export function videoOutputFormat(value = "mp4", output) {
  const format = requireChoice(String(value).trim().toLowerCase(), ["mp4", "mov", "original"], "--output-format");
  if (output !== undefined) {
    if (typeof output !== "string" || !output.trim()) throw inputError("Missing value for --output.");
    const extension = extname(output).toLowerCase();
    const allowed = format === "original" ? [".mp4", ".mov"] : ["." + format];
    if (extension && !allowed.includes(extension)) {
      throw inputError(`The output extension ${extension} does not match --output-format ${format}. Use ${allowed.join(" or ")}.`);
    }
  }
  return format;
}

export function compact(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

export function requireChoice(value, allowed, name) {
  if (!allowed.includes(value)) {
    throw inputError(`Invalid ${name}: ${value}. Allowed values: ${allowed.join(", ")}.`);
  }
  return value;
}

export function requireRange(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw inputError(`Invalid ${name}: ${value}. Expected an integer from ${min} to ${max}.`);
  }
  return value;
}

export function generationDuration(model, value, resolution) {
  const { min, max, values, byResolution } = videoProfile(model).durationSeconds;
  if (!values) return requireRange(value, min, max, "duration");
  const tiers = byResolution?.[resolution?.toLowerCase()];
  if (tiers && !tiers.includes(value)) {
    throw inputError(`${model} at ${resolution} supports only a ${tiers.join(" or ")} second duration.`);
  }
  return requireChoice(value, values, "duration");
}

export function videoContent(prompt, inputs) {
  const content = prompt?.trim() ? [{ type: "text", text: prompt }] : [];
  for (const { kind, url, role } of inputs) {
    const type = `${kind}_url`;
    content.push({ type, [type]: { url }, role });
  }
  return content;
}
