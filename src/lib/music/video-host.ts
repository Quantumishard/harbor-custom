import { reportMusicVideoPlayback, setMusicVideoController } from "./player";
import { musicVideoSyncCorrection } from "./video-sync";
import type { MusicVideoStream } from "./video";

export type MusicVideoHost = { video: HTMLVideoElement; audio: HTMLAudioElement };

/**
 * Parked, not removed. A media element taken out of the document is paused by the browser, so
 * the picture waits here between surfaces: still in the page, still decoding, only its audio
 * track audible. That is what lets leaving the watch page cost nothing.
 */
const PARK_CSS =
  "position:fixed;inset-block-start:0;inset-inline-start:0;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1;";
const SYNC_MS = 250;
const DECODER_READY_TIMEOUT = 15_000;
const STARTUP_RETRY_DELAYS = [400, 1200] as const;
export const MUSIC_VIDEO_TERMINAL_ERROR = "harbor-video-terminal-error";

let host: MusicVideoHost | null = null;
let park: HTMLElement | null = null;
let sourceKey = "";
let sourceStream: MusicVideoStream | null = null;
let detachTransport: (() => void) | null = null;

/**
 * mpv's internal volume is cubic while HTMLMediaElement.volume is linear.
 * Without this conversion a music video is much louder than the same song played natively.
 */
export function musicVideoElementVolume(volume: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0)) ** 3;
}

export function musicVideoHost(): MusicVideoHost | null {
  if (host) return host;
  if (typeof document === "undefined") return null;
  const video = document.createElement("video");
  video.className = "music-video-media";
  video.playsInline = true;
  video.preload = "auto";
  video.disablePictureInPicture = true;
  const audio = document.createElement("audio");
  audio.preload = "auto";
  park = document.createElement("div");
  park.setAttribute("data-music-video-park", "");
  park.style.cssText = PARK_CSS;
  document.body.appendChild(park);
  park.append(video, audio);
  host = { video, audio };
  return host;
}

export function parkMusicVideoHost(): void {
  if (!host || !park) return;
  if (host.video.parentElement !== park) park.appendChild(host.video);
  if (host.audio.parentElement !== park) park.appendChild(host.audio);
}

/**
 * A handoff is a re-parent inside the same commit, never a rebuild. The nodes go in ahead of the
 * surface's own children so the placeholder and controls keep painting over the picture.
 */
export function adoptMusicVideoHost(parent: HTMLElement): () => void {
  const nodes = musicVideoHost();
  if (!nodes) return () => {};
  if (nodes.audio.parentElement !== parent) parent.insertBefore(nodes.audio, parent.firstChild);
  if (nodes.video.parentElement !== parent) parent.insertBefore(nodes.video, parent.firstChild);
  return () => {
    if (nodes.video.parentElement === parent || nodes.audio.parentElement === parent)
      parkMusicVideoHost();
  };
}

function attachTransport(
  nodes: MusicVideoHost,
  sound: HTMLAudioElement | null,
  onTerminal?: () => void,
): void {
  detachTransport?.();
  const picture = nodes.video;
  const clock: HTMLMediaElement = sound ?? picture;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retries = 0;
  let startup = true;
  let terminal = false;
  let desiredPaused = clock.paused;
  let lastPosition = clock.currentTime;
  const ready = () => {
    if (!startup || picture.readyState < 2 || clock.readyState < 2) return;
    startup = false;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    // A decoded, paused element must not strand the dock in "resolving".
    if (clock.paused) reportMusicVideoPlayback({ phase: "paused", currentTime: clock.currentTime });
  };
  const release = setMusicVideoController({
    setPaused: (next) => {
      desiredPaused = next;
      if (next) {
        sound?.pause();
        picture.pause();
        return;
      }
      void sound?.play().catch(() => {});
      void picture.play().catch(() => {});
    },
    seek: (position) => {
      lastPosition = position;
      clock.currentTime = position;
      if (sound) picture.currentTime = position;
    },
    setVolume: (next) => {
      clock.volume = musicVideoElementVolume(next);
    },
  });
  const time = () => {
    if (retryTimer !== null || clock.readyState < 1) return;
    lastPosition = clock.currentTime;
    reportMusicVideoPlayback({
      currentTime: clock.currentTime,
      duration: Number.isFinite(clock.duration) ? clock.duration : undefined,
    });
  };
  const requestedPlay = () => {
    desiredPaused = false;
  };
  const started = () => {
    desiredPaused = false;
    reportMusicVideoPlayback({ phase: "playing", currentTime: clock.currentTime });
  };
  const stopped = () => {
    if (startup || retryTimer !== null || picture.error || clock.error) return;
    desiredPaused = true;
    reportMusicVideoPlayback({ phase: "paused", currentTime: clock.currentTime });
  };
  const finished = () => reportMusicVideoPlayback({ ended: true });
  const failed = () => {
    if (terminal || retryTimer !== null) return;
    // A freshly restored stream can receive a transient HTTP failure before its
    // first frame. Reload the same proxy source, not a second extractor request.
    if (startup && retries < STARTUP_RETRY_DELAYS.length) {
      const delay = STARTUP_RETRY_DELAYS[retries++]!;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        const position = lastPosition;
        for (const node of new Set([picture, clock])) node.load();
        seekHostTo(nodes, position);
        if (!desiredPaused) {
          void sound?.play().catch(() => {});
          void picture.play().catch(() => {});
        }
      }, delay);
      return;
    }
    terminal = true;
    if (onTerminal) {
      // Preserve the user's transport intent and the last audible position.
      // The session releases ownership and resumes the native engine.
      reportMusicVideoPlayback({
        phase: desiredPaused ? "paused" : "playing",
        currentTime: lastPosition,
      });
      onTerminal();
    } else reportMusicVideoPlayback({ error: "music.videos.playbackError" });
    picture.dispatchEvent(new Event(MUSIC_VIDEO_TERMINAL_ERROR));
  };
  clock.addEventListener("timeupdate", time);
  clock.addEventListener("durationchange", time);
  clock.addEventListener("play", requestedPlay);
  clock.addEventListener("playing", started);
  clock.addEventListener("pause", stopped);
  clock.addEventListener("ended", finished);
  clock.addEventListener("error", failed);
  if (picture !== clock) picture.addEventListener("error", failed);
  picture.addEventListener("loadeddata", ready);
  if (clock !== picture) clock.addEventListener("loadeddata", ready);
  const drift = () => {
    if (!sound) return;
    const correction = musicVideoSyncCorrection({
      audioTime: sound.currentTime,
      videoTime: picture.currentTime,
      baseRate: sound.playbackRate,
      pictureBusy: picture.seeking || picture.readyState < 2,
    });
    if (correction.seekTo !== null) picture.currentTime = correction.seekTo;
    if (picture.playbackRate !== correction.rate) picture.playbackRate = correction.rate;
  };
  const sync = sound ? setInterval(drift, SYNC_MS) : null;
  detachTransport = () => {
    detachTransport = null;
    clock.removeEventListener("timeupdate", time);
    clock.removeEventListener("durationchange", time);
    clock.removeEventListener("play", requestedPlay);
    clock.removeEventListener("playing", started);
    clock.removeEventListener("pause", stopped);
    clock.removeEventListener("ended", finished);
    clock.removeEventListener("error", failed);
    if (picture !== clock) picture.removeEventListener("error", failed);
    picture.removeEventListener("loadeddata", ready);
    if (clock !== picture) clock.removeEventListener("loadeddata", ready);
    if (retryTimer !== null) clearTimeout(retryTimer);
    if (sync !== null) clearInterval(sync);
    release();
  };
}

export function musicVideoHostSource(key: string): MusicVideoStream | null {
  return sourceKey !== "" && sourceKey === key ? sourceStream : null;
}

export function musicVideoHostLive(): MusicVideoStream | null {
  return sourceStream;
}

/** Assigning src reloads the decoder, so the same stream must never be assigned twice. */
let pendingStart: { key: string; position: number } | null = null;

function seekHostTo(nodes: MusicVideoHost, position: number): void {
  const clock: HTMLMediaElement = nodes.audio.hasAttribute("src") ? nodes.audio : nodes.video;
  const apply = () => {
    const duration = clock.duration;
    const ceiling =
      Number.isFinite(duration) && duration > 0 ? duration - 0.5 : Number.POSITIVE_INFINITY;
    const at = Math.min(position, ceiling);
    if (!(at > 0.5)) return;
    for (const node of [clock, nodes.video] as HTMLMediaElement[]) {
      if (!node.hasAttribute("src")) continue;
      if (Math.abs(node.currentTime - at) > 0.75) node.currentTime = at;
    }
  };
  if (clock.readyState >= 1) apply();
  else clock.addEventListener("loadedmetadata", apply, { once: true });
}

export function primeMusicVideoHostPosition(key: string, position: number): void {
  if (!Number.isFinite(position) || position <= 0.5) {
    pendingStart = null;
    return;
  }
  const nodes = musicVideoHost();
  if (nodes && sourceKey === key && nodes.video.hasAttribute("src")) {
    pendingStart = null;
    seekHostTo(nodes, position);
    return;
  }
  pendingStart = { key, position };
}

export function setMusicVideoHostSource(
  key: string,
  stream: MusicVideoStream,
  onTerminal?: () => void,
): MusicVideoHost | null {
  const nodes = musicVideoHost();
  if (!nodes) return null;
  detachTransport?.();
  sourceKey = key;
  sourceStream = stream;
  nodes.video.muted = !!stream.audioUrl;
  if (nodes.video.getAttribute("src") !== stream.url) nodes.video.src = stream.url;
  if (stream.audioUrl) {
    if (nodes.audio.getAttribute("src") !== stream.audioUrl) nodes.audio.src = stream.audioUrl;
  } else if (nodes.audio.hasAttribute("src")) {
    nodes.audio.pause();
    nodes.audio.removeAttribute("src");
    nodes.audio.load();
  }
  attachTransport(nodes, stream.audioUrl ? nodes.audio : null, onTerminal);
  if (pendingStart && pendingStart.key === key) {
    const at = pendingStart.position;
    pendingStart = null;
    seekHostTo(nodes, at);
  }
  return nodes;
}

/** Decode both streams before pausing the audible native engine. No media
 * element is played during preparation, so audio is never doubled. */
export function waitForMusicVideoHostReady(
  key: string,
  signal: AbortSignal,
  timeoutMs = DECODER_READY_TIMEOUT,
): Promise<void> {
  const nodes = host;
  if (!nodes || sourceKey !== key || signal.aborted)
    return Promise.reject(new Error("music.video.unavailable"));
  const media: HTMLMediaElement[] = sourceStream?.audioUrl
    ? [nodes.video, nodes.audio]
    : [nodes.video];
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", failed);
      nodes.video.removeEventListener(MUSIC_VIDEO_TERMINAL_ERROR, failed);
      for (const node of media) {
        node.removeEventListener("loadeddata", check);
        node.removeEventListener("canplay", check);
      }
      if (error) reject(error);
      else resolve();
    };
    const failed = () => finish(new Error("music.video.unavailable"));
    const check = () => {
      if (signal.aborted || sourceKey !== key) failed();
      else if (media.every((node) => node.readyState >= 2 && !node.error)) finish();
    };
    const timer = setTimeout(failed, timeoutMs);
    signal.addEventListener("abort", failed, { once: true });
    nodes.video.addEventListener(MUSIC_VIDEO_TERMINAL_ERROR, failed);
    for (const node of media) {
      node.addEventListener("loadeddata", check);
      node.addEventListener("canplay", check);
    }
    check();
  });
}

/** Only the session that acquired native audio ownership starts the decoder. */
export async function startMusicVideoHostPlayback(
  key: string,
  paused: boolean,
  volume: number,
  signal: AbortSignal,
): Promise<void> {
  const nodes = host;
  if (!nodes || sourceKey !== key || signal.aborted) throw new Error("music.video.unavailable");
  const sound = sourceStream?.audioUrl ? nodes.audio : null;
  const clock = sound ?? nodes.video;
  clock.volume = musicVideoElementVolume(volume);
  if (paused) {
    nodes.video.pause();
    sound?.pause();
    reportMusicVideoPlayback({ phase: "paused", currentTime: clock.currentTime });
    return;
  }
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", failed);
      if (error) reject(error);
      else resolve();
    };
    const failed = () => finish(new Error("music.video.unavailable"));
    const timer = setTimeout(failed, DECODER_READY_TIMEOUT);
    signal.addEventListener("abort", failed, { once: true });
    Promise.all([nodes.video.play(), ...(sound ? [sound.play()] : [])]).then(
      () => finish(),
      (error: unknown) => finish(error ?? new Error("music.video.unavailable")),
    );
  });
  if (signal.aborted || sourceKey !== key) throw new Error("music.video.unavailable");
  reportMusicVideoPlayback({ phase: "playing", currentTime: clock.currentTime });
}

/** Only the session that owns the current source may end it; a newer one has already replaced it. */
export function releaseMusicVideoHostSource(key: string): void {
  if (!host || (key !== "" && key !== sourceKey)) return;
  sourceKey = "";
  sourceStream = null;
  detachTransport?.();
  for (const node of [host.video, host.audio] as HTMLMediaElement[]) {
    node.pause();
    if (!node.hasAttribute("src")) continue;
    node.removeAttribute("src");
    node.load();
  }
  parkMusicVideoHost();
}
