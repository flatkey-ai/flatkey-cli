import { resolve } from "node:path";
import { inspectVideo } from "../video-copy.js";
import { videoProfile } from "./catalog.js";
import { inputError } from "./shared.js";

// Only local MP4/MOV files are probed. Remote references and files without
// readable duration metadata are checked by the service.
export async function checkLocalClips(options, files, deps) {
  const { model, action, duration } = options;
  const family = videoProfile(model)?.family;
  const seedanceEdit = family === "seedance-2.0" && action === "edit";
  if (!seedanceEdit && family !== "wan" && family !== "happywan") return duration;

  const wan = family === "wan";
  const min = wan ? 1 : 2;
  const max = family === "happywan" ? 45 : 15;
  let total = 0;
  for (const file of files) {
    let seconds;
    try {
      const result = await inspectVideo(resolve(file), { ...deps, localMovie: true, processTimeoutMs: 5000 });
      seconds = result.duration;
    } catch {
      // Video generation works without the optional ffprobe runtime.
      continue;
    }
    if (seconds < min || seconds > max) {
      throw inputError(`${model} requires each source video to be between ${min} and ${max} seconds.`);
    }
    total += seconds;
    if (total > max) throw inputError(`${model} accepts up to ${max} seconds of reference video in total.`);
  }
  if (wan && action !== "edit" && total + Number(duration ?? 5) > 30) {
    throw inputError("WAN 3.0 input and output video must total 30 seconds or less.");
  }
  if (seedanceEdit && total > 0 && duration === undefined) return Math.max(4, Math.round(total));
  return duration;
}
