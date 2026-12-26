import { safeFetchStream } from "@/lib/safe-fetch";
import type { SubCue } from "@/lib/subtitles/parser";
import { fetchMp4Range } from "./mp4-range";
import { matroskaCaptions } from "./matroska-captions";
import { mp4Captions } from "./mp4-captions";

export type ReadBytes = (start: number, length: number, signal: AbortSignal) => Promise<Uint8Array>;

export type CaptionSample = {
  start: number;
  read: (signal: AbortSignal) => Promise<SubCue | null>;
};

export type EmbeddedCaption = {
  id: string;
  lang?: string;
  title?: string;
  default?: boolean;
  forced?: boolean;
  codec: string;
  samples: CaptionSample[];
};

export async function discoverCaptions(url: string, signal: AbortSignal, load = safeFetchStream) {
  const { bytes, size } = await fetchMp4Range(load, url, 0, 65536, signal);
  const read: ReadBytes = async (start, length, signal) => {
    if (signal.aborted || !Number.isSafeInteger(start) || start < 0 || start >= size)
      throw Error("Invalid caption range");
    const end = Math.min(size, start + length);
    if (end <= bytes.length) return bytes.subarray(start, end);
    const part = await fetchMp4Range(load, url, start, end, signal);
    if (part.size !== size || signal.aborted) throw Error("Caption source changed");
    return part.bytes;
  };
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (head.getUint32(0) === 0x1a45dfa3) return matroskaCaptions(read, size, signal);
  if (head.getUint32(4) === 0x66747970)
    return { tracks: await mp4Captions(read, size, signal), pictures: false };
  return { tracks: [], pictures: false };
}

// One sliding window per selected track. Publish each line as it arrives, so
// a slow request for a future caption cannot delay the current one.
export class CaptionWindow {
  private controller?: AbortController;
  private from = Infinity;
  private until = -Infinity;
  private loaded = new Map<CaptionSample, SubCue | null>();
  private pending = Promise.resolve(false);
  private samples: CaptionSample[];
  private publish: (cues: SubCue[]) => void;

  constructor(samples: CaptionSample[], publish: (cues: SubCue[]) => void) {
    this.samples = samples;
    this.publish = publish;
  }

  stop() {
    this.controller?.abort();
    this.controller = undefined;
    this.loaded.clear();
    this.from = Infinity;
  }

  update(time: number): Promise<boolean> {
    if (time >= this.from && time < this.until) return this.pending;
    this.controller?.abort();
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.from = time - 2;
    this.until = time + 12;
    let lo = 0;
    let hi = this.samples.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.samples[mid].start <= time) lo = mid + 1;
      else hi = mid;
    }
    const first = Math.max(0, lo - 3);
    const window = this.samples.slice(first, first + 48).filter((s) => s.start <= time + 32);
    for (const key of this.loaded.keys()) {
      if (!window.includes(key)) this.loaded.delete(key);
    }
    const emit = () => this.publish(window.flatMap((s) => this.loaded.get(s) ?? []));
    emit();
    const queue = window.filter((s) => !this.loaded.has(s));
    const current = queue.indexOf(this.samples[lo - 1]);
    if (current > 0) queue.unshift(...queue.splice(current, 1));
    let ready: (ok: boolean) => void;
    this.pending = new Promise((resolve) => {
      ready = resolve;
      if (!window.length || this.loaded.size) resolve(true);
    });
    const pull = async () => {
      while (!signal.aborted) {
        const sample = queue.shift();
        if (!sample) break;
        try {
          const cue = await sample.read(signal);
          if (signal.aborted) break;
          this.loaded.set(sample, cue);
          ready(true);
          emit();
        } catch {
          if (signal.aborted) break;
        }
      }
    };
    const controller = this.controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    void Promise.all([pull(), pull()]).then(() => {
      clearTimeout(timeout);
      ready(false);
    });
    return this.pending;
  }
}
