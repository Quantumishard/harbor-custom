import { safeFetch } from "@/lib/safe-fetch";
import { fetchMp4Range } from "./mp4-range";
import type { Mp4Request, Mp4Response } from "./mp4.worker";

// Direct MP4 on LG can report a successful seek, then resume at the
// previous keyframe. MSE can decode forward to the requested timestamp.
export function attachWebOsMp4(
  video: HTMLVideoElement,
  url: string,
  resume: number,
  fallback: (at: number, playing: boolean) => void,
) {
  if (
    !/^https?:\/\/[^?#]+\.mp4(?:\?[^#]*)?$/i.test(url) ||
    typeof Worker === "undefined" ||
    typeof MediaSource === "undefined" ||
    !MediaSource.isTypeSupported('video/mp4; codecs="avc1.64001f"')
  )
    return;
  const media = new MediaSource();
  const blob = URL.createObjectURL(media);
  let worker: Worker;
  try {
    worker = new Worker(new URL("./mp4.worker.ts", import.meta.url));
  } catch {
    URL.revokeObjectURL(blob);
    return;
  }
  const controller = new AbortController();
  const { signal } = controller;
  let buffer: SourceBuffer | undefined;
  let busy = false,
    first = true;
  let next: number | null = null;
  let timer = 0;
  const initial = resume > 5 ? resume : 0;
  function release() {
    if (signal.aborted) return;
    controller.abort();
    clearTimeout(timer);
    worker.terminate();
    buffer?.removeEventListener("error", fail);
    media.removeEventListener("sourceopen", pump);
    video.removeEventListener("seeking", pump);
    video.removeEventListener("timeupdate", pump);
    video.removeEventListener("playing", pump);
    video.removeEventListener("error", fail, true);
    URL.revokeObjectURL(blob);
  }
  function fail() {
    if (signal.aborted) return;
    const at = first ? initial : video.currentTime;
    const playing = !video.paused;
    release();
    fallback(at, playing);
  }
  function send(request: Mp4Request, transfer: Transferable[] = []) {
    worker.postMessage(request, transfer);
  }
  function pump() {
    if (signal.aborted || busy || media.readyState === "closed") return;
    try {
      const at = first ? initial : video.currentTime;
      let request = at,
        trim = 0;
      if (buffer) {
        const ranges = buffer.buffered;
        const lo = ranges.length ? ranges.start(0) : Infinity;
        const hi = ranges.length ? ranges.end(ranges.length - 1) : -Infinity;
        if (at >= lo - 0.05 && at <= hi + 0.05) {
          if (next == null || video.paused || hi - at > 10) return;
          request = next;
          if (at - lo > 30) trim = at - 12;
        } else if (ranges.length) {
          // Drop the old interval before requesting a non-contiguous seek.
          trim = media.duration;
        }
      }
      busy = true;
      clearTimeout(timer);
      timer = window.setTimeout(fail, 12000);
      const pull = () => {
        if (!signal.aborted) send({ at: request });
      };
      if (trim > 0 && buffer) {
        buffer.addEventListener("updateend", pull, { once: true });
        buffer.remove(0, trim);
      } else pull();
    } catch {
      fail();
    }
  }

  worker.onerror = fail;
  worker.onmessageerror = fail;
  worker.onmessage = async ({ data }: MessageEvent<Mp4Response>) => {
    if (signal.aborted) return;
    try {
      if ("fallback" in data) return fail();
      if ("id" in data) {
        const result = await fetchMp4Range(safeFetch, url, data.start, data.end, signal);
        if (!signal.aborted) send({ id: data.id, result }, [result.bytes.buffer]);
        return;
      }
      const { parts, mime, duration, end } = data.group;
      if (!buffer) {
        if (!MediaSource.isTypeSupported(mime) || (initial >= duration - 5 && initial > 0))
          return fail();
        buffer = media.addSourceBuffer(mime);
        buffer.addEventListener("error", fail);
        media.duration = duration;
      }
      const source = buffer;
      let i = 0;
      function append() {
        if (signal.aborted) return;
        try {
          if (i < parts.length) {
            source.addEventListener("updateend", append, { once: true });
            source.appendBuffer(parts[i++]);
            return;
          }
          clearTimeout(timer);
          next = end;
          if (first && initial && video.currentTime === 0) video.currentTime = initial;
          first = false;
          busy = false;
          if (next === null && media.readyState === "open") media.endOfStream();
          pump();
        } catch {
          fail();
        }
      }
      append();
    } catch {
      fail();
    }
  };
  media.addEventListener("sourceopen", pump, { once: true });
  video.addEventListener("timeupdate", pump);
  video.addEventListener("seeking", pump);
  video.addEventListener("playing", pump);
  video.addEventListener("error", fail, true);
  try {
    timer = window.setTimeout(fail, 12000);
    video.src = blob;
  } catch {
    release();
    return;
  }
  return release;
}
