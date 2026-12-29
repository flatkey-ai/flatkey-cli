import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { inspectMovie } from "../src/video/mp4.js";

const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url));

test("recognizes a complete MP4 with H.264 video and AAC audio", async () => {
  assert.deepEqual(inspectMovie(await fixture("video-h264-aac.mp4")), {
    container: "mp4",
    compatible: true,
  });
});

test("accepts H.264 MP4 video without an audio track", async () => {
  assert.deepEqual(inspectMovie(await fixture("video-h264.mp4")), {
    container: "mp4",
    compatible: true,
  });
});

test("identifies a QuickTime container with compatible H.264 and AAC tracks", async () => {
  assert.deepEqual(inspectMovie(await fixture("video-h264-aac.mov")), {
    container: "mov",
    compatible: true,
  });
});

test("rejects an MP4 whose video track uses MPEG-4 Part 2", async () => {
  assert.deepEqual(inspectMovie(await fixture("video-mpeg4.mp4")), {
    container: "mp4",
    compatible: false,
  });
});

test("accepts avc3 but rejects missing AVC configuration and MP3 in an mp4a entry", async () => {
  const original = await fixture("video-h264-aac.mp4");
  const entry = original.lastIndexOf(Buffer.from("avc1"));
  const config = original.indexOf(Buffer.from("avcC"));
  const decoder = original.indexOf(Buffer.from([0x04, 0x80, 0x80, 0x80, 0x17, 0x40]));
  assert.ok(entry > 0 && config > 0 && decoder > 0);

  const avc3 = Buffer.from(original);
  avc3.write("avc3", entry, 4, "latin1");
  assert.deepEqual(inspectMovie(avc3), { container: "mp4", compatible: true });

  const noSequence = Buffer.from(original);
  noSequence[config + 9] = 0xe0;
  assert.deepEqual(inspectMovie(noSequence), { container: "mp4", compatible: false });

  const mp3 = Buffer.from(original);
  mp3[decoder + 5] = 0x69;
  assert.deepEqual(inspectMovie(mp3), { container: "mp4", compatible: false });

  const otherAudio = Buffer.from(original);
  const audioConfig = otherAudio.indexOf(Buffer.from([0x05, 0x80, 0x80, 0x80]), decoder);
  assert.ok(audioConfig > decoder);
  otherAudio[audioConfig + 5] = 8 << 3; // CELP is also an MPEG-4 Audio object type.
  assert.equal(inspectMovie(otherAudio).compatible, false);
});

test("does not recognize arbitrary, truncated or structurally invalid bytes", async () => {
  const valid = await fixture("video-h264-aac.mp4");
  for (const bytes of [
    Buffer.from("ftyp isom moov trak mdia stsd avc1 avcC mdat"),
    valid.subarray(0, 12),
    valid.subarray(0, valid.length - 7),
    Buffer.concat([Buffer.from([0xff, 0xff, 0xff, 0xff]), valid.subarray(4)]),
    valid.subarray(0, valid.indexOf(Buffer.from("moov")) - 4),
  ]) {
    assert.equal(inspectMovie(bytes), undefined);
  }
});

test("container structure and codec configuration cannot be faked with box names", () => {
  const box = (type, payload = Buffer.alloc(0)) => {
    const value = Buffer.alloc(payload.length + 8);
    value.writeUInt32BE(value.length);
    value.write(type, 4, 4, "latin1");
    payload.copy(value, 8);
    return value;
  };
  const ftyp = box("ftyp", Buffer.from("isom\0\0\0\0isom"));
  const fakeTrack = box("trak", Buffer.from("mdia hdlr vide minf stbl stsd avc1 avcC"));
  const bytes = Buffer.concat([ftyp, box("moov", fakeTrack), box("mdat", Buffer.from("payload"))]);
  assert.deepEqual(inspectMovie(bytes), { container: "mp4", compatible: false });
});
