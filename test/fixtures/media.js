import { readFileSync } from "node:fs";

export const VIDEO_MP4 = readFileSync(new URL("./video-h264-aac.mp4", import.meta.url));
export const VIDEO_MOV = readFileSync(new URL("./video-h264-aac.mov", import.meta.url));

export function distinctVideo(tag) {
  const payload = Buffer.from(String(tag));
  const box = Buffer.alloc(8 + payload.length);
  box.writeUInt32BE(box.length);
  box.write("free", 4, "ascii");
  payload.copy(box, 8);
  return Buffer.concat([VIDEO_MP4, box]);
}
