// A strict fast path for common ISO Base Media files. An unrecognized sample
// description must go through ffprobe before it can be saved as normalized.
const MP4_BRANDS = new Set([
  "avc1", "iso2", "iso3", "iso4", "iso5", "iso6", "isom", "M4V ", "mp41", "mp42",
]);

export function inspectMovie(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 24) return undefined;
  const top = boxes(bytes, 0, bytes.length);
  if (!top) return undefined;
  const ftyp = one(top, "ftyp");
  if (!ftyp) return undefined;
  const size = ftyp.dataEnd - ftyp.dataStart;
  if (size < 8 || size > 4096 || size % 4 !== 0) return undefined;
  const major = text(bytes, ftyp.dataStart, 4);
  let container = major === "qt  " ? "mov" : MP4_BRANDS.has(major) ? "mp4" : undefined;
  for (let offset = ftyp.dataStart + 8; !container && offset < ftyp.dataEnd; offset += 4) {
    if (MP4_BRANDS.has(text(bytes, offset, 4))) container = "mp4";
  }
  if (!container) return undefined;

  const moov = one(top, "moov");
  const media = top.filter(({ type }) => type === "mdat");
  if (!moov || media.length === 0 || media.every((box) => box.dataEnd === box.dataStart)) {
    return undefined;
  }
  const moovChildren = boxes(bytes, moov.dataStart, moov.dataEnd);
  if (!moovChildren) return undefined;
  const tracks = moovChildren.filter(({ type }) => type === "trak");
  if (tracks.length === 0) return { container, compatible: false };

  let videos = 0;
  for (const track of tracks) {
    const codec = trackCodec(bytes, track);
    if (!codec) return { container, compatible: false };
    if (codec.kind === "video") {
      videos++;
      if (!codec.h264) return { container, compatible: false };
    }
    if (codec.kind === "audio" && !codec.aac) return { container, compatible: false };
  }
  return { container, compatible: videos > 0 };
}

function trackCodec(bytes, track) {
  const trackChildren = boxes(bytes, track.dataStart, track.dataEnd);
  const mdia = trackChildren && one(trackChildren, "mdia");
  const mdiaChildren = mdia && boxes(bytes, mdia.dataStart, mdia.dataEnd);
  const hdlr = mdiaChildren && one(mdiaChildren, "hdlr");
  if (!hdlr || hdlr.dataStart + 12 > hdlr.dataEnd) return undefined;
  const handler = text(bytes, hdlr.dataStart + 8, 4);
  if (handler !== "vide" && handler !== "soun") return { kind: "other" };

  const minf = one(mdiaChildren, "minf");
  const minfChildren = minf && boxes(bytes, minf.dataStart, minf.dataEnd);
  const stbl = minfChildren && one(minfChildren, "stbl");
  const stblChildren = stbl && boxes(bytes, stbl.dataStart, stbl.dataEnd);
  const stsd = stblChildren && one(stblChildren, "stsd");
  const entries = stsd && sampleEntries(bytes, stsd);
  if (!entries?.length) return undefined;
  if (handler === "vide") {
    return { kind: "video", h264: entries.every((entry) => isH264(bytes, entry)) };
  }
  return { kind: "audio", aac: entries.every((entry) => isAac(bytes, entry)) };
}

function sampleEntries(bytes, stsd) {
  if (stsd.dataStart + 8 > stsd.dataEnd || bytes[stsd.dataStart] !== 0) return undefined;
  const count = bytes.readUInt32BE(stsd.dataStart + 4);
  if (count === 0 || count > 256) return undefined;
  const entries = boxes(bytes, stsd.dataStart + 8, stsd.dataEnd);
  return entries?.length === count ? entries : undefined;
}

function isH264(bytes, entry) {
  if (entry.type !== "avc1" && entry.type !== "avc3") return false;
  const childrenStart = entry.dataStart + 78;
  if (childrenStart > entry.dataEnd) return false;
  const children = boxes(bytes, childrenStart, entry.dataEnd);
  const avcC = children && one(children, "avcC");
  return Boolean(avcC && validAvcConfig(bytes, avcC.dataStart, avcC.dataEnd));
}

function validAvcConfig(bytes, start, end) {
  if (end - start < 7 || bytes[start] !== 1) return false;
  let offset = start + 6;
  // Sequence and picture parameter sets are length-prefixed H.264 NAL units.
  for (const nalType of [7, 8]) {
    const count = nalType === 7 ? bytes[start + 5] & 0x1f : bytes[offset++];
    if (!count) return false;
    for (let i = 0; i < count; i++) {
      if (offset + 2 > end) return false;
      const length = bytes.readUInt16BE(offset);
      offset += 2;
      if (!length || offset + length > end || (bytes[offset] & 0x1f) !== nalType) return false;
      offset += length;
    }
    if (nalType === 7 && offset >= end) return false;
  }
  return true;
}

function isAac(bytes, entry) {
  if (entry.type !== "mp4a" || entry.dataStart + 28 > entry.dataEnd) return false;
  const version = bytes.readUInt16BE(entry.dataStart + 8);
  const header = version === 0 ? 28 : version === 1 ? 44 : undefined;
  if (!header || entry.dataStart + header > entry.dataEnd) return false;
  const children = boxes(bytes, entry.dataStart + header, entry.dataEnd);
  const wave = children && one(children, "wave");
  const waveChildren = wave && boxes(bytes, wave.dataStart, wave.dataEnd);
  const esds = children && (one(children, "esds") ?? (waveChildren && one(waveChildren, "esds")));
  if (!esds || esds.dataStart + 5 > esds.dataEnd || bytes[esds.dataStart] !== 0) return false;
  // mp4a also carries non-AAC audio. Require the ES, DecoderConfig and
  // AudioSpecificConfig descriptors instead of inferring AAC from its tag.
  const es = readDescriptor(bytes, esds.dataStart + 4, esds.dataEnd);
  if (es?.tag !== 0x03 || es.contentStart + 3 > es.end) return false;
  const flags = bytes[es.contentStart + 2];
  let offset = es.contentStart + 3;
  if (flags & 0x80) offset += 2;
  if (flags & 0x40) {
    if (offset >= es.end) return false;
    offset += 1 + bytes[offset];
  }
  if (flags & 0x20) offset += 2;
  const decoder = readDescriptor(bytes, offset, es.end);
  if (decoder?.tag !== 0x04 || decoder.contentStart + 13 > decoder.end ||
      bytes[decoder.contentStart] !== 0x40) return false;
  const config = readDescriptor(bytes, decoder.contentStart + 13, decoder.end);
  if (config?.tag !== 0x05 || config.contentStart + 2 > config.end) return false;
  const audioObjectType = bytes[config.contentStart] >> 3;
  return [1, 2, 3, 4, 5, 6, 17, 19, 20, 23, 29].includes(audioObjectType);
}

function readDescriptor(bytes, start, end) {
  if (start >= end) return undefined;
  const tag = bytes[start];
  let length = 0;
  let offset = start + 1;
  let complete = false;
  for (let index = 0; index < 4 && offset < end; index++) {
    const value = bytes[offset++];
    length = (length << 7) | (value & 0x7f);
    if (!(value & 0x80)) {
      complete = true;
      break;
    }
  }
  if (!complete || length < 0 || offset + length > end) return undefined;
  return { tag, contentStart: offset, end: offset + length };
}

function boxes(bytes, start, end) {
  const result = [];
  let offset = start;
  while (offset < end) {
    if (offset + 8 > end || result.length >= 65536) return undefined;
    let size = bytes.readUInt32BE(offset);
    const type = text(bytes, offset + 4, 4);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) return undefined;
      const large = bytes.readBigUInt64BE(offset + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) return undefined;
      size = Number(large);
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) return undefined;
    result.push({ type, dataStart: offset + header, dataEnd: offset + size });
    offset += size;
  }
  return offset === end ? result : undefined;
}

function one(boxList, type) {
  const matches = boxList.filter((box) => box.type === type);
  return matches.length === 1 ? matches[0] : undefined;
}

function text(bytes, start, length) {
  return bytes.toString("latin1", start, start + length);
}
