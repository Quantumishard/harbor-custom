import {
  Input,
  MP4,
  CustomSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
  Output,
  Mp4OutputFormat,
  NullTarget,
  type EncodedPacket,
} from "mediabunny";
import { movieIndex, type Mp4Slice } from "./mp4-range";

type Read = (start: number, end: number) => Promise<Mp4Slice>;
const mib = 1024 * 1024;
const fail = () => {
  throw Error("Use native MP4 playback");
};

export type Mp4Fragment = {
  mime: string;
  duration: number;
  start: number;
  end: number | null;
  parts: Uint8Array[];
};

// The demuxer exposes audio and video only. Count the track boxes as well
// so a file with embedded captions or chapters stays with the native player.
function trackCount(moov: Uint8Array) {
  const data = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  let tracks = 0;
  for (let i = 8; i < data.byteLength;) {
    const length = data.getUint32(i),
      type = data.getUint32(i + 4);
    if (length < 8 || i + length > data.byteLength) fail();
    if (type === 0x7472616b) tracks++; // trak
    if (type === 0x6d766578 || type === 0x70737368) fail(); // mvex or pssh
    i += length;
  }
  return tracks;
}

async function movieSource(read: Read) {
  const { bytes: head, size } = await read(0, 65536);
  // The audio and video cursors alternate across the same bytes. Share
  // pending reads and cap lookahead even on a long, high bitrate stream.
  const pageSize = mib / 2;
  const pages = new Map<number, Promise<Mp4Slice>>();
  const range = async (start: number, end: number, index = false) => {
    if (end - start > 8 * mib || end > size) throw Error("Oversized MP4 box");
    if (end <= head.length) return head.subarray(start, end);
    if (index && end - start <= pageSize) {
      const part = await read(start, end);
      if (part.size !== size) fail();
      return part.bytes;
    }
    const bytes = new Uint8Array(end - start);
    for (let offset = Math.floor(start / pageSize) * pageSize; offset < end; offset += pageSize) {
      let page = pages.get(offset);
      if (!page) {
        if (pages.size >= 4) pages.delete(pages.keys().next().value!);
        page = read(offset, Math.min(size, offset + pageSize));
        pages.set(offset, page);
      }
      const part = await page;
      if (part.size !== size) fail();
      const from = Math.max(0, start - offset);
      bytes.set(part.bytes.subarray(from, end - offset), offset + from - start);
    }
    return bytes;
  };
  const { moov, offset, n } = await movieIndex(size, range);
  const count = trackCount(moov);
  if (count < 1 || count > 2) fail();
  const source = new CustomSource({
    getSize: () => size,
    maxCacheSize: pageSize,
    prefetchProfile: "none",
    read: (s, e) =>
      s >= offset && e <= offset + n ? moov.subarray(s - offset, e - offset) : range(s, e),
  });
  return { source, count };
}

export async function openMp4(read: Read) {
  const { source, count } = await movieSource(read);
  const input = new Input({ formats: [MP4], source });
  try {
    const tracks = await input.getTracks(),
      video = await input.getPrimaryVideoTrack(),
      audio = await input.getPrimaryAudioTrack();
    if (
      !video ||
      tracks.length !== count ||
      count !== (audio ? 2 : 1) ||
      (await video.getCodec()) !== "avc" ||
      (await video.hasHighDynamicRange()) ||
      (await video.getRotation()) !== 0 ||
      (await video.getFlip()) ||
      (audio && (await audio.getCodec()) !== "aac")
    )
      throw Error("Native tracks required");
    const vc = await video.getDecoderConfig(),
      ac = await audio?.getDecoderConfig();
    if (!vc || !vc.codec.startsWith("avc1.") || (audio && !ac))
      throw Error("Missing MP4 decoder configuration");
    const mime = 'video/mp4; codecs="' + vc.codec + (ac ? "," + ac.codec : "") + '"';
    const duration = await input.getDurationFromMetadata();
    if (!duration || !Number.isFinite(duration)) throw Error("No MP4 duration");
    const videoSink = new EncodedPacketSink(video),
      audioSink = audio && new EncodedPacketSink(audio);
    const lang = await audio?.getLanguageCode();
    let initialized = false;
    const fragment = async (at: number): Promise<Mp4Fragment> => {
      const first = (await videoSink.getKeyPacket(at)) ?? (await videoSink.getFirstKeyPacket());
      if (!first) throw Error("No MP4 keyframes");
      // Only the boundary timestamp and sequence number are needed. Reading
      // its payload opens another range ahead of the interleaved audio.
      const next = await videoSink.getNextKeyPacket(first, { metadataOnly: true });
      const start = first.timestamp,
        end = next?.timestamp ?? null;
      if ((end ?? duration) - start > 20 || start < 0 || (end != null && end <= start)) fail();
      const parts: Uint8Array[] = [];
      const put = (data: Uint8Array) => {
        parts.push(data);
      };
      const init = initialized ? undefined : put;
      const out = new Output({
        format: new Mp4OutputFormat({
          fastStart: "fragmented",
          onFtyp: init,
          onMoov: init,
          onMoof: put,
          onMdat: put,
        }),
        target: new NullTarget(),
      });
      const v = new EncodedVideoPacketSource("avc");
      out.addVideoTrack(v);
      const a = audioSink && new EncodedAudioPacketSource("aac");
      if (a) out.addAudioTrack(a, { languageCode: lang });
      await out.start();
      let remaining = 12 * mib;
      function check(packet: EncodedPacket) {
        remaining -= packet.byteLength;
        if (remaining < 0) fail();
      }
      const addVideo = async () => {
        for await (const p of videoSink.packets(first, next ?? undefined)) {
          check(p);
          await v.add(p, { decoderConfig: vc });
        }
        v.close();
      };
      async function addAudio() {
        if (!audioSink || !a || !ac) return;
        const from = await audioSink.getPacket(start),
          to = end == null ? null : await audioSink.getPacket(end, { metadataOnly: true });
        for await (const p of audioSink.packets(from ?? undefined, to ?? undefined)) {
          check(p);
          await a.add(p, { decoderConfig: ac });
        }
        a.close();
      }
      await Promise.all([addVideo(), addAudio()]);
      await out.finalize();
      initialized = true;
      return { mime, duration, start, end, parts };
    };
    return { fragment, close: () => input.dispose() };
  } catch (e) {
    input.dispose();
    throw e;
  }
}
