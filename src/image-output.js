import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { FlatkeyError } from "./api.js";

const run = promisify(execFile);
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");
const demuxers = { png: "png_pipe", jpg: "jpeg_pipe", webp: "webp_pipe" };
const encoders = {
  png: ["-c:v", "png"],
  jpg: ["-c:v", "mjpeg", "-q:v", "2"],
  webp: ["-c:v", "libwebp", "-lossless", "1"],
};

export function imageExtension(bytes) {
  if (!(bytes instanceof Uint8Array)) return undefined;
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(12, bytes.byteLength));
  if (head.subarray(0, 8).equals(pngSignature)) return "png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP") return "webp";
  const gif = head.toString("latin1", 0, 6);
  if (gif === "GIF87a" || gif === "GIF89a") return "gif";
}

function dimensions(width, height) {
  if (width && height && width <= 0x7fffffff && height <= 0x7fffffff) return { width, height };
}

// Read the encoded canvas before any optional format conversion.
export function imageDimensions(bytes) {
  const type = imageExtension(bytes);
  if (!type) return undefined;
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type === "png" && data.length >= 33 && data.readUInt32BE(8) === 13 && data.toString("latin1", 12, 16) === "IHDR") {
    return dimensions(data.readUInt32BE(16), data.readUInt32BE(20));
  }
  if (type === "gif" && data.length >= 13) return dimensions(data.readUInt16LE(6), data.readUInt16LE(8));
  if (type === "jpg") return jpegDimensions(data);
  if (type === "webp") return webpDimensions(data);
}

function jpegDimensions(data) {
  let offset = 2;
  while (offset < data.length && data[offset++] === 0xff) {
    while (data[offset] === 0xff) offset++;
    const marker = data[offset++];
    // Never interpret entropy-coded scan data as segment headers.
    if (!marker || marker === 0xd8 || marker === 0xd9 || marker === 0xda) return undefined;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > data.length) return undefined;
    const length = data.readUInt16BE(offset);
    if (length < 2 || offset + length > data.length) return undefined;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 11 || length !== 8 + 3 * data[offset + 7]) return undefined;
      return dimensions(data.readUInt16BE(offset + 5), data.readUInt16BE(offset + 3));
    }
    offset += length;
  }
}

function webpDimensions(data) {
  if (data.length < 20) return undefined;
  const end = 8 + data.readUInt32LE(4);
  const length = data.readUInt32LE(16);
  if (end > data.length || 20 + length + (length & 1) > end) return undefined;
  const chunk = data.toString("latin1", 12, 16);
  if (chunk === "VP8X" && length === 10) {
    return dimensions(data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1);
  }
  if (chunk === "VP8L" && length >= 5 && data[20] === 0x2f) {
    const bits = data.readUInt32LE(21);
    if ((bits >>> 29) === 0) return dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (chunk === "VP8 " && length >= 10 && !(data[20] & 1) && data.readUIntBE(23, 3) === 0x9d012a) {
    return dimensions(data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff);
  }
}

export async function prepareImageOutput(bytes, format, tools = {}) {
  const source = imageExtension(bytes);
  const requested = format?.trim().toLowerCase();
  const target = requested === "jpeg" ? "jpg" : requested;
  if (target !== undefined && target !== "gif" && !Object.hasOwn(encoders, target)) {
    throw new FlatkeyError("Use png, jpeg, webp or gif for image output.", { code: "invalid_output_format" });
  }
  if (!source || !target || source === target) return { bytes, extension: source };
  if (source === "gif" || target === "gif") {
    throw new FlatkeyError("GIF output requires a GIF from the model. Keep the original image format.", {
      code: "image_output_format_mismatch",
    });
  }

  // Force the detected image demuxer so a response cannot trigger a file or network lookup.
  const args = [
    "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "pipe", "-f", demuxers[source],
    "-threads", "1", "-i", "pipe:0", "-map", "0:v:0", "-frames:v", "1",
    ...encoders[target], "-threads", "1", "-f", "image2pipe", "pipe:1",
  ];
  let converted;
  try {
    const job = run(tools.ffmpegPath || "ffmpeg", args, {
      windowsHide: true, encoding: "buffer", timeout: 60_000, killSignal: "SIGKILL", maxBuffer: 128 * 1024 * 1024,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    });
    // An early decoder exit closes stdin. The child exit status provides the conversion error.
    job.child.stdin.on("error", () => {});
    job.child.stdin.end(bytes);
    converted = (await job).stdout;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EACCES") {
      throw new FlatkeyError("Image conversion needs FFmpeg. Install it or set FLATKEY_FFMPEG_PATH.", {
        code: "image_conversion_unavailable",
      });
    }
    const reason = error.killed ? "Image conversion timed out." : "FFmpeg could not convert the image.";
    throw new FlatkeyError(reason, { code: "image_conversion_failed" });
  }
  if (imageExtension(converted) !== target) {
    throw new FlatkeyError("FFmpeg did not produce the requested image format.", { code: "image_conversion_failed" });
  }
  return { bytes: converted, extension: target };
}
