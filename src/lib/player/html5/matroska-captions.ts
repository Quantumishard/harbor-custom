import { unzlibSync } from "fflate";
import { cleanInline, stripAssTags } from "@/lib/subtitles/parser";
import type { EmbeddedCaption, ReadBytes } from "./embedded-captions";

const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const CUES = 0x1c53bb6b;
const SEEK = 0x114d9b74;
const CLUSTER = 0x1f43b675;
const MAX_BLOCK = 65536;
const SCAN_LIMIT = 1024 * 1024;
const utf8 = new TextDecoder();

function vint(bytes: Uint8Array, offset: number, id = false) {
  const first = bytes[offset];
  if (!first) throw Error("Invalid EBML integer");
  const width = Math.clz32(first) - 23;
  if (offset + width > bytes.length || (id && width > 4)) throw Error("Short EBML header");
  const mask = 256 >> width;
  let value = id ? first : first - mask;
  let unknown = !id && value === mask - 1;
  for (let i = 1; i < width; i++) {
    value = value * 256 + bytes[offset + i];
    unknown = unknown && bytes[offset + i] === 255;
  }
  if (!unknown && !Number.isSafeInteger(value)) throw Error("Invalid EBML size");
  return { value: unknown ? Infinity : value, next: offset + width };
}

function header(bytes: Uint8Array, offset = 0) {
  const id = vint(bytes, offset, true);
  const size = vint(bytes, id.next);
  return { id: id.value, start: size.next, end: size.next + size.value };
}

function* children(bytes: Uint8Array) {
  for (let i = 0; i < bytes.length;) {
    const { id, start, end } = header(bytes, i);
    if (end > bytes.length) throw Error("Truncated EBML element");
    yield { id, bytes: bytes.subarray(start, end), offset: i, end };
    i = end;
  }
}

function child(bytes: Uint8Array, wanted: number) {
  for (const field of children(bytes)) if (field.id === wanted) return field.bytes;
  return undefined;
}

function uint(bytes: Uint8Array, id: number, fallback = 0) {
  const field = child(bytes, id);
  if (!field) return fallback;
  let n = 0;
  for (const byte of field) n = n * 256 + byte;
  if (!Number.isSafeInteger(n)) throw Error("Invalid EBML offset");
  return n;
}

function string(bytes: Uint8Array, id: number) {
  const field = child(bytes, id);
  return field && utf8.decode(field.subarray(0, 512)).replace(/\0+$/, "");
}

function compression(entry: Uint8Array) {
  const steps: { algo: number; order: number; prefix?: Uint8Array }[] = [];
  for (const field of children(child(entry, 0x6d80) ?? new Uint8Array())) {
    if (field.id !== 0x6240 || !(uint(field.bytes, 0x5032, 1) & 1)) continue;
    const data = child(field.bytes, 0x5034);
    if (!data || uint(field.bytes, 0x5033) || steps.length >= 4) return;
    const algo = uint(data, 0x4254);
    if (algo !== 0 && algo !== 3) return;
    steps.push({ algo, order: uint(field.bytes, 0x5031), prefix: child(data, 0x4255) });
  }
  steps.sort((a, b) => b.order - a.order);
  return (bytes: Uint8Array) => {
    for (const { algo, prefix } of steps) {
      if (algo === 0) {
        bytes = unzlibSync(bytes, { out: new Uint8Array(MAX_BLOCK + 1) });
        if (bytes.length > MAX_BLOCK) throw Error("Oversized subtitle");
      } else if (prefix) {
        if (prefix.length + bytes.length > MAX_BLOCK) throw Error("Oversized subtitle");
        const joined = new Uint8Array(prefix.length + bytes.length);
        joined.set(prefix);
        joined.set(bytes, prefix.length);
        bytes = joined;
      }
    }
    return utf8.decode(bytes);
  };
}

function block(bytes: Uint8Array, id: number) {
  const data = id === 0xa0 ? child(bytes, 0xa1) : id === 0xa3 ? bytes : undefined;
  if (!data) return;
  const { value: number, next } = vint(data, 0);
  if (next + 3 >= data.length || data[next + 2] & 6) return;
  const relative = new DataView(data.buffer, data.byteOffset).getInt16(next);
  return {
    number,
    relative,
    payload: data.subarray(next + 3),
    duration: id === 0xa0 ? uint(bytes, 0x9b) : 0,
  };
}

export async function matroskaCaptions(read: ReadBytes, size: number, signal: AbortSignal) {
  const head = await read(0, 65536, signal);
  const ebml = header(head);
  const doc = string(head.subarray(ebml.start, ebml.end), 0x4282);
  if (ebml.id !== 0x1a45dfa3 || (doc !== "matroska" && doc !== "webm"))
    throw Error("Invalid Matroska header");
  const segment = header(head, ebml.end);
  if (segment.id !== 0x18538067) throw Error("Missing segment");
  const base = segment.start;
  const end = Math.min(size, segment.end);
  const offsets = new Map<number, number>();
  let firstCluster = 0;
  async function element(at: number, id: number) {
    const h = header(await read(at, 12, signal));
    if (h.id !== id || h.end > 2 * SCAN_LIMIT || at + h.end > end)
      throw Error("Invalid Matroska index");
    return read(at + h.start, h.end - h.start, signal);
  }
  for (let at = base, i = 0; at < end && i < 32; i++) {
    const h = header(await read(at, 12, signal));
    if (h.id === CLUSTER) {
      firstCluster ||= at;
      if (offsets.has(CUES) || end - at <= SCAN_LIMIT) break;
    } else if (h.id === SEEK) {
      for (const entry of children(await element(at, SEEK))) {
        if (entry.id === 0x4dbb)
          offsets.set(uint(entry.bytes, 0x53ab), base + uint(entry.bytes, 0x53ac));
      }
    } else offsets.set(h.id, at);
    at += h.end;
  }
  const tracks: EmbeddedCaption[] = [];
  let pictures = false;
  if (!offsets.has(TRACKS)) return { tracks, pictures };
  const scale = offsets.has(INFO)
    ? uint(await element(offsets.get(INFO)!, INFO), 0x2ad7b1, 1000000) / 1e9
    : 0.001;
  const byNumber = new Map<
    number,
    { track: EmbeddedCaption; decode: (bytes: Uint8Array) => string; duration: number }
  >();
  for (const { id, bytes } of children(await element(offsets.get(TRACKS)!, TRACKS))) {
    if (id !== 0xae || uint(bytes, 0x83) !== 17) continue;
    const codec = string(bytes, 0x86) ?? "";
    if (/^S_(HDMV\/PGS|VOBSUB|DVBSUB)$/.test(codec)) pictures = true;
    if (!/^S_TEXT\/(UTF8|ASS|SSA|WEBVTT)$/.test(codec) || byNumber.size >= 64) continue;
    const decode = compression(bytes);
    const number = uint(bytes, 0xd7);
    if (!decode || !number) continue;
    const track: EmbeddedCaption = {
      id: "mkv-" + number,
      codec: codec === "S_TEXT/UTF8" ? "srt" : codec.slice(7).toLowerCase(),
      title: string(bytes, 0x536e),
      lang: string(bytes, 0x22b59d) || string(bytes, 0x22b59c) || "eng",
      default: !!uint(bytes, 0x88, 1),
      forced: !!uint(bytes, 0x55aa),
      samples: [],
    };
    byNumber.set(number, { track, decode, duration: uint(bytes, 0x23e383) / 1e9 });
  }
  if (!byNumber.size) return { tracks, pictures };

  let remaining = 50000;
  function add(
    number: number,
    start: number,
    duration: number,
    at: (s: AbortSignal) => Promise<Uint8Array>,
  ) {
    const entry = byNumber.get(number);
    if (!entry || --remaining < 0) return;
    const { track, decode } = entry;
    track.samples.push({
      start,
      async read(s) {
        const bytes = await at(s);
        const h = header(bytes);
        if (h.end > bytes.length || h.end > MAX_BLOCK) throw Error("Invalid subtitle block");
        const data = block(bytes.subarray(h.start, h.end), h.id);
        if (!data || data.number !== number) throw Error("Wrong subtitle track");
        let text = decode(data.payload);
        if (track.codec === "ass" || track.codec === "ssa")
          text = stripAssTags(text.replace(/^(?:[^,]*,){8}/, ""));
        else text = cleanInline(text);
        const length = (data.duration || duration) * scale || entry.duration || 4;
        return { start, end: start + length, text };
      },
    });
  }

  const clusters = new Map<number, ReturnType<typeof header>>();
  if (offsets.has(CUES)) {
    for (const point of children(await element(offsets.get(CUES)!, CUES))) {
      if (point.id !== 0xbb) continue;
      const time = uint(point.bytes, 0xb3) * scale;
      for (const pos of children(point.bytes)) {
        if (pos.id !== 0xb7) continue;
        const number = uint(pos.bytes, 0xf7);
        const cluster = base + uint(pos.bytes, 0xf1);
        const relative = uint(pos.bytes, 0xf0, -1);
        if (relative < 0 || cluster + relative >= end) continue;
        add(number, time, uint(pos.bytes, 0xb2), async (s) => {
          let h = clusters.get(cluster);
          if (!h) {
            h = header(await read(cluster, 12, s));
            if (clusters.size >= 48) clusters.delete(clusters.keys().next().value!);
            clusters.set(cluster, h);
          }
          if (h.id !== CLUSTER || h.start + relative >= h.end) throw Error("Invalid cluster");
          const at = cluster + h.start + relative;
          const bytes = await read(at, 2048, s);
          const n = header(bytes).end;
          return n > bytes.length && n <= MAX_BLOCK ? read(at, n, s) : bytes;
        });
      }
    }
  }

  // Without a byte index, scanning the video payload is only safe for small files.
  const missing = new Set([...byNumber].filter(([, v]) => !v.track.samples.length).map(([n]) => n));
  if (missing.size && firstCluster && end - firstCluster <= SCAN_LIMIT) {
    const tail = await read(firstCluster, end - firstCluster, signal);
    for (const cluster of children(tail)) {
      if (cluster.id !== CLUSTER) continue;
      const time = uint(cluster.bytes, 0xe7);
      for (const field of children(cluster.bytes)) {
        const data = block(field.bytes, field.id);
        if (!data || !missing.has(data.number) || field.bytes.length > MAX_BLOCK) continue;
        const start = (time + data.relative) * scale;
        add(data.number, start, data.duration, async () =>
          cluster.bytes.subarray(field.offset, field.end),
        );
      }
    }
  }
  for (const { track } of byNumber.values()) {
    if (track.samples.length) {
      track.samples.sort((a, b) => a.start - b.start);
      tracks.push(track);
    }
  }
  return { tracks, pictures };
}
