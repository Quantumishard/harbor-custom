import { safeFetchLocal } from "@/lib/safe-fetch";

export function supportsProcessedVideo(codecs: string) {
  return (
    typeof MediaSource !== "undefined" &&
    typeof MediaSource.isTypeSupported === "function" &&
    MediaSource.isTypeSupported(`video/mp4; codecs="${codecs}"`)
  );
}

// A live playlist may advertise a seekable interval including evicted fragments.
// For short skips, let a running processor render ahead instead of reopening mpv.
export function processorSeekMode(buffered: TimeRanges, local: number, canAdvance: boolean) {
  for (let i = 0; i < buffered.length; i++) {
    if (local >= buffered.start(i) && local < buffered.end(i)) return "local";
  }
  if (canAdvance && buffered.length) {
    const gap = local - buffered.end(buffered.length - 1);
    if (gap >= 0 && gap <= 10) return "advance";
  }
  return "restart";
}

// Native webOS HLS requires a large lead before it will leave buffering.
// Feed completed fMP4 fragments straight to MSE so the renderer can stay
// close to the playhead without waiting for a playlist refresh.
export function attachProcessorMedia(
  video: HTMLVideoElement,
  playlist: string,
  codecs: string,
  fallback: () => void,
) {
  const media = new MediaSource();
  const url = URL.createObjectURL(media);
  const stop = new AbortController();
  const { signal } = stop;
  // At 4K the TV needs enough time to fetch a large keyframe and
  // queue the next half-second fragment while the decoder is running.
  let extra = 0;
  let began = false;
  let advancing = false;
  let pauses = 0;
  function paused() {
    pauses++;
  }
  function playing() {
    began = true;
  }
  function waiting() {
    if (began && !video.paused && !video.seeking) {
      extra = Math.min(3.25, extra + 0.75);
    }
  }
  function release() {
    if (signal.aborted) return;
    stop.abort();
    video.removeEventListener("pause", paused);
    video.removeEventListener("playing", playing);
    video.removeEventListener("waiting", waiting);
    video.removeEventListener("error", fail);
    URL.revokeObjectURL(url);
  }
  function fail() {
    if (signal.aborted) return;
    release();
    fallback();
  }

  async function load() {
    const buffer = media.addSourceBuffer(`video/mp4; codecs="${codecs}"`);
    const change = (work: () => void) =>
      new Promise<void>((resolve, reject) => {
        function finish(event: Event) {
          buffer.removeEventListener("updateend", finish);
          buffer.removeEventListener("error", finish);
          signal.removeEventListener("abort", finish);
          if (event.type === "updateend") resolve();
          else reject(Error("append"));
        }
        buffer.addEventListener("updateend", finish);
        buffer.addEventListener("error", finish);
        signal.addEventListener("abort", finish);
        work();
      });
    let trimAt = 18;
    let retries = 0;
    let index = -1;
    while (!signal.aborted) {
      while (!signal.aborted && !advancing && video.paused && video.readyState >= 3) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      if (signal.aborted) return;
      const name = index < 0 ? "init.mp4" : "seg" + String(index).padStart(5, "0") + ".m4s";
      const previousPauses = pauses;
      let bytes: ArrayBuffer;
      try {
        const response = await safeFetchLocal(new URL(name, playlist).href, {
          signal,
          cache: "no-store",
          redirect: "error",
          credentials: "omit",
        });
        if (signal.aborted) return;
        if (!response.ok) throw Error("fragment");
        if (response.status === 204) {
          media.endOfStream();
          return;
        }
        bytes = await response.arrayBuffer();
      } catch (error) {
        // A long pause can outlast the processor's pending fragment request.
        if (signal.aborted) return;
        if (pauses === previousPauses) {
          if (retries++ >= 1) throw error;
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        continue;
      }
      retries = 0;
      if (signal.aborted) return;
      if (video.currentTime > trimAt) {
        await change(() => buffer.remove(0, video.currentTime - 12));
        trimAt = video.currentTime + 4;
      }
      if (signal.aborted) return;
      await change(() => buffer.appendBuffer(bytes));
      index++;
    }
  }
  media.addEventListener(
    "sourceopen",
    () => {
      if (!signal.aborted) void load().catch(fail);
    },
    { once: true },
  );
  video.addEventListener("pause", paused);
  video.addEventListener("playing", playing);
  video.addEventListener("waiting", waiting);
  video.addEventListener("error", fail);
  video.src = url;
  function lead(burnEmbedded = false) {
    // mpv can reread several seconds of packets when selecting a track.
    const steady = burnEmbedded ? 4 : 2.75;
    return Math.min(6, steady + (began ? extra : 0.75)) * Math.max(1, video.playbackRate);
  }
  return {
    release,
    lead,
    setAdvancing(value: boolean) {
      advancing = value;
    },
  };
}
