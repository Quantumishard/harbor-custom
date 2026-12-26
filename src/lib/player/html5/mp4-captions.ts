import { cleanInline } from "@/lib/subtitles/parser";
import { movieIndex } from "./mp4-range";
import type { EmbeddedCaption, ReadBytes } from "./embedded-captions";

const utf8 = new TextDecoder();

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
}

function* boxes(bytes: Uint8Array) {
  const data = view(bytes);
  for (let i = 0; i < bytes.length;) {
    const n = data.getUint32(i);
    if (n < 8 || i + n > bytes.length) throw Error("Invalid caption box");
    const type = utf8.decode(bytes.subarray(i + 4, i + 8));
    yield { type, bytes: bytes.subarray(i + 8, i + n) };
    i += n;
  }
}

function box(bytes: Uint8Array, type: string) {
  for (const item of boxes(bytes)) if (item.type === type) return item.bytes;
  return new Uint8Array();
}

function sampleText(bytes: Uint8Array, codec: string) {
  if (codec === "tx3g") {
    const n = view(bytes).getUint16(0);
    if (n > bytes.length - 2) throw Error("Short tx3g sample");
    const data = bytes.subarray(2, 2 + n);
    if (data[0] === 254 && data[1] === 255) return new TextDecoder("utf-16be").decode(data);
    if (data[0] === 255 && data[1] === 254) return new TextDecoder("utf-16le").decode(data);
    return utf8.decode(data);
  }
  const lines = [];
  for (const item of boxes(bytes)) {
    if (item.type === "vttc") lines.push(utf8.decode(box(item.bytes, "payl")));
  }
  return lines.join("\n");
}

function editOffset(trak: Uint8Array, scale: number, movieScale: number) {
  const edits = view(box(box(trak, "edts"), "elst"));
  if (!edits.byteLength) return 0;
  const wide = edits.getUint8(0) === 1;
  let offset = 0;
  for (let i = 0; i < edits.getUint32(4); i++) {
    const at = 8 + i * (wide ? 20 : 12);
    const start = wide ? Number(edits.getBigInt64(at + 8)) : edits.getInt32(at + 4);
    if (start >= 0) return offset - start / scale;
    offset += (wide ? Number(edits.getBigUint64(at)) : edits.getUint32(at)) / movieScale;
  }
  return offset;
}

function captionTrack(
  trak: Uint8Array,
  movieScale: number,
  size: number,
  read: ReadBytes,
  limit: number,
) {
  const mdia = box(trak, "mdia");
  const stbl = box(box(mdia, "minf"), "stbl");
  const stsd = box(stbl, "stsd");
  const codec = utf8.decode(stsd.subarray(12, 16));
  if (codec !== "tx3g" && codec !== "wvtt") return;
  const tkhd = view(box(trak, "tkhd"));
  const mdhd = view(box(mdia, "mdhd"));
  const wide = mdhd.getUint8(0) === 1;
  const scale = mdhd.getUint32(wide ? 20 : 12);
  const lang = mdhd.getUint16(wide ? 32 : 20);
  const title = utf8.decode(box(mdia, "hdlr").subarray(24, 536)).replace(/\0+$/, "");
  const track: EmbeddedCaption = {
    id: "mp4-" + tkhd.getUint32(tkhd.getUint8(0) === 1 ? 20 : 12),
    lang: [10, 5, 0].map((shift) => String.fromCharCode(96 + ((lang >> shift) & 31))).join(""),
    // Tools write their own name here when the track has none.
    title: /handler$/i.test(title) ? undefined : title || undefined,
    default: !!(tkhd.getUint32(0) & 1),
    codec,
    samples: [],
  };

  const sizes = view(box(stbl, "stsz"));
  const times = view(box(stbl, "stts"));
  const chunks = view(box(stbl, "stsc"));
  const co64 = box(stbl, "co64");
  const offsets = view(co64.length ? co64 : box(stbl, "stco"));
  const count = sizes.getUint32(8);
  const fixed = sizes.getUint32(4);
  if (!scale || !count || count > limit || chunks.getUint32(8) !== 1) return;
  const shift = editOffset(trak, scale, movieScale);
  let sample = 0;
  let chunkRun = 0;
  let timeRun = 0;
  let remaining = 0;
  let duration = 0;
  let time = 0;
  for (let i = 0; i < offsets.getUint32(4); i++) {
    if (chunkRun + 1 < chunks.getUint32(4) && chunks.getUint32(20 + 12 * chunkRun) === i + 1)
      chunkRun++;
    const perChunk = chunks.getUint32(12 + 12 * chunkRun);
    if (!perChunk || perChunk > count - sample || chunks.getUint32(16 + 12 * chunkRun) !== 1)
      return;
    let offset = co64.length
      ? Number(offsets.getBigUint64(8 + i * 8))
      : offsets.getUint32(8 + i * 4);
    for (let j = 0; j < perChunk; j++, sample++) {
      if (!remaining) {
        if (timeRun >= times.getUint32(4)) return;
        remaining = times.getUint32(8 + 8 * timeRun);
        duration = times.getUint32(12 + 8 * timeRun++);
        if (!remaining) return;
      }
      const length = fixed || sizes.getUint32(12 + sample * 4);
      const at = offset;
      const start = shift + time / scale;
      const end = start + duration / scale;
      if (offset + length > size || length > 65536 || !Number.isFinite(start)) return;
      if (duration && length > (codec === "tx3g" ? 2 : 8)) {
        track.samples.push({
          start,
          async read(signal) {
            const text = cleanInline(sampleText(await read(at, length, signal), codec));
            return text ? { start, end, text } : null;
          },
        });
      }
      offset += length;
      remaining--;
      time += duration;
    }
  }
  if (sample === count && track.samples.length) return track;
}

export async function mp4Captions(read: ReadBytes, size: number, signal: AbortSignal) {
  const { moov } = await movieIndex(size, async (start, end) => {
    if (end - start > 8 * 1024 * 1024) throw Error("Oversized MP4 index");
    const bytes = new Uint8Array(end - start);
    for (let at = start; at < end; at += 512 * 1024) {
      bytes.set(await read(at, Math.min(end - at, 512 * 1024), signal), at - start);
    }
    return bytes;
  });
  const movie = moov.subarray(8);
  const mvhd = view(box(movie, "mvhd"));
  const scale = mvhd.byteLength ? mvhd.getUint32(mvhd.getUint8(0) === 1 ? 20 : 12) : 0;
  const tracks = [];
  let limit = 50000;
  for (const item of boxes(movie)) {
    if (item.type !== "trak" || tracks.length >= 64) continue;
    try {
      const track = captionTrack(item.bytes, scale, size, read, limit);
      if (track) {
        limit -= track.samples.length;
        tracks.push(track);
      }
    } catch {
      // An unsupported sample table does not invalidate the other tracks.
    }
  }
  return tracks;
}
