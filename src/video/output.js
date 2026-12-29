import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { FlatkeyError } from "../api.js";
import { inspectMovie } from "./mp4.js";

const run = promisify(execFile);
const localMovie = ["-protocol_whitelist", "file", "-f", "mov"];

function outputError(message, code = "video_conversion_failed") {
  return new FlatkeyError(message, { code });
}

async function runTool(tool, binary, args, timeout) {
  try {
    const { stdout } = await run(binary || tool, args, { windowsHide: true, timeout, killSignal: "SIGKILL" });
    return stdout;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EACCES") {
      throw outputError(
        "Video conversion needs ffmpeg and ffprobe. Install FFmpeg or set FLATKEY_FFMPEG_PATH and FLATKEY_FFPROBE_PATH.",
        "video_conversion_unavailable",
      );
    }
    if (error.killed) throw outputError(tool + " timed out while processing the video.");
    const reason = error.stderr?.trim().split(/\r?\n/)[0]?.slice(0, 240);
    throw outputError(tool + " could not process this video." + (reason ? " " + reason : ""));
  }
}

async function probe(path, tools) {
  const result = await runTool("ffprobe", tools.ffprobePath, [
    "-v", "error", ...localMovie, "-show_entries", "stream=codec_type,codec_name:stream_disposition=attached_pic",
    "-of", "json", path,
  ], 30000);
  let streams;
  try {
    streams = JSON.parse(result)?.streams;
  } catch {
    throw outputError("ffprobe could not identify the media streams.");
  }
  if (!Array.isArray(streams)) throw outputError("ffprobe did not return a stream list.");
  const videos = streams.filter((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const audios = streams.filter((s) => s.codec_type === "audio");
  if (!videos.length) throw outputError("The downloaded file has no video track.", "invalid_video_output");
  return { videos, audios };
}

function codecArgs({ videos, audios }) {
  const args = [];
  for (const [i, video] of videos.entries()) {
    if (video.codec_name === "h264") continue;
    const stream = ":v:" + i;
    args.push("-c" + stream, "libx264", "-preset" + stream, "fast", "-crf" + stream, "18",
      "-pix_fmt" + stream, "yuv420p", "-filter" + stream, "pad=ceil(iw/2)*2:ceil(ih/2)*2");
  }
  for (const [i, audio] of audios.entries()) {
    if (audio.codec_name !== "aac") args.push("-c:a:" + i, "aac", "-b:a:" + i, "192k");
  }
  return args;
}

// Inspect the bytes instead of trusting the HTTP Content-Type or a user-provided suffix.
// The common MP4/H.264/AAC path never starts a subprocess or rewrites the file.
export async function prepareVideoOutput(bytes, format, tools = {}) {
  const movie = inspectMovie(bytes);
  if (!movie) throw outputError("Expected a complete MP4 or MOV video.", "invalid_video_output");
  if (format === "original" || (movie.container === format && movie.compatible)) {
    return { bytes, extension: movie.container };
  }

  const work = await mkdtemp(join(tmpdir(), "flatkey-convert-"));
  try {
    const input = join(work, "source." + movie.container);
    const output = join(work, "result." + format);
    await writeFile(input, bytes, { flag: "wx", mode: 0o600 });
    const tracks = await probe(input, tools);
    const codecs = codecArgs(tracks);
    if (movie.container === format && !codecs.length) return { bytes, extension: format };
    await runTool("ffmpeg", tools.ffmpegPath, [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-n", "-xerror", ...localMovie, "-i", input,
      "-map", "0:V", "-map", "0:a?", "-c", "copy", ...codecs, "-movflags", "+faststart", "-f", format, output,
    ], 900000);

    const normalized = await readFile(output);
    const verified = await probe(output, tools);
    if (inspectMovie(normalized)?.container !== format ||
      verified.videos.length !== tracks.videos.length || verified.audios.length !== tracks.audios.length ||
      verified.videos.some((s) => s.codec_name !== "h264") || verified.audios.some((s) => s.codec_name !== "aac")) {
      throw outputError("Video conversion did not preserve the requested container and H.264/AAC tracks.");
    }
    return { bytes: normalized, extension: format };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
