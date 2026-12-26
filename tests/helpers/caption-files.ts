import { deflateSync } from "node:zlib";

const bytes = (...parts: (Buffer | string)[]) => Buffer.concat(parts.map((p) => Buffer.from(p)));

function num(n: number, width = 4) {
  const buf = Buffer.alloc(width);
  buf.writeUIntBE(n, 0, width);
  return buf;
}

function el(id: number, ...parts: (Buffer | string)[]) {
  const body = bytes(...parts);
  return bytes(num(id, Math.ceil(Math.log2(id + 1) / 8)), num(0x10000000 + body.length), body);
}

export function mkv(
  options: {
    codec?: string;
    webm?: boolean;
    compression?: number;
    indexed?: boolean;
    padding?: number;
    videoBytes?: number;
    forced?: boolean;
  } = {},
) {
  const { codec = "UTF8", compression, indexed = true, padding = 70000, forced } = options;
  const header = el(0x1a45dfa3, el(0x4282, options.webm ? "webm" : "matroska"));
  const encoding =
    compression == null
      ? ""
      : el(0x6d80, el(0x6240, el(0x5034, el(0x4254, num(compression)), el(0x4255, "Hello "))));
  const tracks = el(
    0x1654ae6b,
    el(
      0xae,
      el(0xd7, num(3)),
      el(0x83, num(17)),
      el(0x86, "S_" + (codec === "VOBSUB" ? codec : "TEXT/" + codec)),
      el(0x22b59c, "eng"),
      el(0x22b59d, "en-GB"),
      el(0x536e, "Dialogue"),
      el(0x88, num(1)),
      el(0x55aa, num(forced ? 1 : 0)),
      encoding,
    ),
  );
  const info = el(0x1549a966, el(0x2ad7b1, num(2000000)));
  const seek = (offset: number) =>
    el(0x114d9b74, el(0x4dbb, el(0x53ab, num(0x1c53bb6b)), el(0x53ac, num(offset))));
  const pad = el(0xec, Buffer.alloc(padding));
  const start = seek(0).length + info.length + tracks.length + pad.length;
  const timestamp = bytes(el(0xe7, num(500)), el(0xec, Buffer.alloc(options.videoBytes ?? 0)));
  const blocks = [2, 42, 60].map((time) => {
    const prefix = /ASS|SSA/.test(codec) ? "0,0,Default,,0,0,0,,{\\i1}" : "";
    const text = bytes(prefix, compression === 3 ? "" : "Hello ", String(time));
    const payload = compression === 0 ? deflateSync(text) : text;
    const block = el(0xa1, num(131, 1), num(time * 500 - 500, 2), num(0, 1), payload);
    return el(0xa0, block, el(0x9b, num(1250)));
  });
  const cluster = el(0x1f43b675, timestamp, ...blocks);
  let relative = timestamp.length;
  const cues = el(
    0x1c53bb6b,
    ...blocks.map((b, i) => {
      const position = el(
        0xb7,
        el(0xf7, num(indexed ? 3 : 1)),
        el(0xf1, num(start)),
        el(0xf0, num(relative)),
      );
      relative += b.length;
      return el(0xbb, el(0xb3, num([2, 42, 60][i] * 500)), position);
    }),
  );
  const segment = el(0x18538067, seek(start + cluster.length), info, tracks, pad, cluster, cues);
  return bytes(header, segment);
}

function box(type: string, ...parts: (Buffer | string)[]) {
  const body = bytes(...parts);
  return bytes(num(body.length + 8), type, body);
}

export function mp4(codec: "tx3g" | "wvtt") {
  const header = box("ftyp", "isom", num(0));
  const padding = Buffer.alloc(70000);
  const offset = header.length + 8 + padding.length;
  const empty = codec === "tx3g" ? num(0, 2) : box("vtte");
  const sample =
    codec === "tx3g" ? bytes(num(5, 2), "Hello") : box("vttc", box("payl", "<b>Hello</b>"));
  const stbl = box(
    "stbl",
    box("stsd", num(0), num(1), box(codec, Buffer.alloc(38))),
    box("stts", num(0), num(2), num(1), num(2000), num(1), num(3500)),
    box("stsz", num(0), num(0), num(2), num(empty.length), num(sample.length)),
    box("stsc", num(0), num(1), num(1), num(2), num(1)),
    codec === "tx3g"
      ? box("stco", num(0), num(1), num(offset))
      : box("co64", num(0), num(1), num(0), num(offset)),
  );
  const mdia = box(
    "mdia",
    box("mdhd", Buffer.alloc(12), num(1000), num(5500), num(0x15c7, 2), num(0, 2)),
    box("hdlr", Buffer.alloc(24), "English\0"),
    box("minf", stbl),
  );
  const trak = box("trak", box("tkhd", num(1), Buffer.alloc(8), num(3)), mdia);
  return bytes(header, box("mdat", padding, empty, sample), box("moov", trak));
}

export function rangeServer(
  file: Buffer,
  onRead?: (start: number, end: number, init: RequestInit) => void,
) {
  return async (_url: unknown, init: RequestInit = {}) => {
    const [, lo, hi] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init.headers).get("range")!)!;
    const start = Number(lo);
    const end = Math.min(file.length, Number(hi) + 1);
    onRead?.(start, end, init);
    return new Response(file.subarray(start, end), {
      status: 206,
      headers: { "Content-Range": "bytes " + start + "-" + (end - 1) + "/" + file.length },
    });
  };
}
