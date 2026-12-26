import { invoke } from "@tauri-apps/api/core";
import {
  musicVideoMaxHeight,
  musicVideoQuality,
  type MusicVideoQuality,
  defaultMusicVideoQuality,
} from "./video-quality";
import type { MusicTrack } from "./types";

export type MusicVideoStream = {
  url: string;
  audioUrl: string | null;
  httpHeaders?: Record<string, string>;
  /** Heights the upload offers, so the picker only lists what it can serve. */
  availableHeights?: number[];
};

const STREAM_TTL = 30 * 60_000;
const STREAM_LIMIT = 12;
/** Stop trusting a signed URL well before it lapses, so a start never races the expiry. */
const STREAM_MARGIN = 30_000;
const EXPIRE_PATTERNS = [/[?&]expire=(\d{10,})/, /\/expire\/(\d{10,})[/?&]/];
const PREFETCH_LIMIT = 2;
const PREFETCH_QUEUE_LIMIT = 4;
const PREFETCH_FAILURE_TTL = 2 * 60_000;
const PREFETCH_FAILURE_LIMIT = 64;

const MUSIC_VIDEO_UNAVAILABLE = "music.video.unavailable";
const MUSIC_VIDEO_RESOLVE_TIMEOUT = 30_000;

type CachedStream = { expires: number; stream: MusicVideoStream; sessions: string[] };
const streamCache = new Map<string, CachedStream>();
const streamRequests = new Map<string, Promise<MusicVideoStream>>();
const prefetchQueue: MusicTrack[] = [];
// Playback publishes frequently. A failed warmup must not turn every tick
// into another search/extraction. Explicit foreground requests stay retryable.
const prefetchFailures = new Map<string, number>();
let prefetchKey = "";

/**
 * A queued song resolves to the audio upload the provider gave the queue, whose "video" is a
 * square art track. Video mode needs the official video instead, so the session layer
 * registers the lookup that swaps the identity before the native resolve.
 */
let videoTargetResolver: ((track: MusicTrack) => Promise<MusicTrack | null>) | null = null;
export function setMusicVideoTargetResolver(
  resolver: ((track: MusicTrack) => Promise<MusicTrack | null>) | null,
): void {
  videoTargetResolver = resolver;
}

export type MusicVideoIdentity = Pick<MusicTrack, "id" | "connectorId" | "sourceId">;

/** The identity the native side resolves from: its connector plus that connector's own id. */
export function musicVideoStreamKey(track: MusicVideoIdentity): string {
  return `${track.connectorId ?? ""}:${track.sourceId ?? track.id}`;
}

/**
 * When a resolved stream stops being usable. Provider URLs are signed with their own lapse
 * time, so the cache follows that rather than a guess, and never holds one longer than the TTL.
 */
export function streamExpiry(stream: MusicVideoStream, now = Date.now()): number {
  let signed = Number.POSITIVE_INFINITY;
  for (const url of [stream.url, stream.audioUrl]) {
    if (!url) continue;
    for (const pattern of EXPIRE_PATTERNS) {
      const found = pattern.exec(url);
      if (found) signed = Math.min(signed, Number(found[1]) * 1000);
    }
  }
  const ceiling = now + STREAM_TTL;
  return Number.isFinite(signed) ? Math.min(ceiling, signed - STREAM_MARGIN) : ceiling;
}

/**
 * Media elements cannot send the resolver's headers, and a proxy makes the bytes come from the
 * same network path as the audio, so googlevideo does not reject the picture on its own.
 */
async function proxied(
  stream: MusicVideoStream,
): Promise<{ stream: MusicVideoStream; sessions: string[] }> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return { stream, sessions: [] };
  }
  const sessions: string[] = [];
  let release: ((session: string) => void) | null = null;
  try {
    const proxy = await import("@/lib/stream-proxy");
    release = proxy.releaseStreamProxy;
    const video = await proxy.registerStreamProxy(stream.url, stream.httpHeaders, {
      prebufferBytes: 1_000_000,
    });
    sessions.push(video.sessionId);
    let audioUrl = stream.audioUrl;
    if (audioUrl) {
      const audio = await proxy.registerStreamProxy(audioUrl, stream.httpHeaders, {
        prebufferBytes: 256_000,
      });
      sessions.push(audio.sessionId);
      audioUrl = audio.url;
    }
    return { stream: { ...stream, url: video.url, audioUrl }, sessions };
  } catch {
    for (const session of sessions) release?.(session);
    return { stream, sessions: [] };
  }
}

function releaseSessions(sessions: string[]): void {
  if (sessions.length === 0) return;
  void import("@/lib/stream-proxy")
    .then(({ releaseStreamProxy }) => {
      for (const session of sessions) releaseStreamProxy(session);
    })
    .catch(() => {});
}

function dropCached(key: string): void {
  const cached = streamCache.get(key);
  if (!cached) return;
  streamCache.delete(key);
  releaseSessions(cached.sessions);
}

function boundedResolve(
  track: MusicTrack,
  timeoutMs: number,
  quality: MusicVideoQuality,
): Promise<MusicVideoStream> {
  const work = (async () => {
    const resolved = videoTargetResolver ? await videoTargetResolver(track) : null;
    // A catalog ID is metadata, not an upload. For an explicit video lookup,
    // no match means audio-only playback, not an attempt to decode that ID.
    const target = resolved ?? track;
    if (
      (!resolved && track.videoSearch === true) ||
      !target.connectorId ||
      target.connectorId === "catalog"
    )
      throw new Error(MUSIC_VIDEO_UNAVAILABLE);
    return invoke<MusicVideoStream>("music_video_stream", {
      track: target,
      maxHeight: musicVideoMaxHeight(quality),
    });
  })();
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return work;
  return new Promise<MusicVideoStream>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(MUSIC_VIDEO_UNAVAILABLE)), timeoutMs);
    work.then(
      (stream) => {
        clearTimeout(timer);
        resolve(stream);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Resolution runs yt-dlp on the native side and costs seconds, so the answer is held for as
 * long as its URLs stay valid. Replaying a video, moving it between surfaces and playing one
 * the hero already previewed then cost nothing.
 */
export function musicVideoStream(
  track: MusicTrack,
  refresh = false,
  timeoutMs = MUSIC_VIDEO_RESOLVE_TIMEOUT,
  quality = musicVideoQuality(),
): Promise<MusicVideoStream> {
  const key = `${musicVideoStreamKey(track)}|${quality}`;
  if (!refresh) {
    const hit = streamCache.get(key);
    // Reinsert on a hit. Eviction takes the oldest entry, and without this the video being
    // watched is the oldest one of all, so a few warmed neighbours would push it out.
    if (hit && hit.expires > Date.now()) {
      streamCache.delete(key);
      streamCache.set(key, hit);
      return Promise.resolve(hit.stream);
    }
    const running = streamRequests.get(key);
    if (running) return running;
  }
  forgetMusicVideoStreamKey(key);
  const request: Promise<MusicVideoStream> = boundedResolve(track, timeoutMs, quality)
    .then(async (stream) => {
      const expires = streamExpiry(stream);
      const next = await proxied(stream);
      if (expires > Date.now()) {
        streamCache.set(key, { expires, stream: next.stream, sessions: next.sessions });
        while (streamCache.size > STREAM_LIMIT) dropCached(streamCache.keys().next().value!);
      } else {
        releaseSessions(next.sessions);
      }
      if (streamRequests.get(key) === request) prefetchFailures.delete(key);
      return next.stream;
    })
    .catch((error: unknown) => {
      if (streamRequests.get(key) === request) {
        prefetchFailures.delete(key);
        prefetchFailures.set(key, Date.now() + PREFETCH_FAILURE_TTL);
        while (prefetchFailures.size > PREFETCH_FAILURE_LIMIT)
          prefetchFailures.delete(prefetchFailures.keys().next().value!);
      }
      throw error;
    })
    .finally(() => {
      if (streamRequests.get(key) === request) streamRequests.delete(key);
      runPrefetch();
    });
  streamRequests.set(key, request);
  return request;
}

/** A resolution somebody is waiting on. A warmed neighbour must never compete with one. */
function foregroundResolving(): boolean {
  for (const key of streamRequests.keys()) if (key !== prefetchKey) return true;
  return false;
}

function runPrefetch(): void {
  if (prefetchKey || foregroundResolving()) return;
  const quality = defaultMusicVideoQuality();
  let next = prefetchQueue.shift();
  // A queued warmup may have become cached or failed while a foreground
  // request was resolving. Recheck before invoking the provider.
  while (next && !canPrefetch(next, quality)) next = prefetchQueue.shift();
  if (!next) return;
  prefetchKey = `${musicVideoStreamKey(next)}|${quality}`;
  void musicVideoStream(next, false, undefined, quality)
    .catch(() => {})
    .finally(() => {
      prefetchKey = "";
      runPrefetch();
    });
}

/**
 * Warm what the viewer is most likely to open next, so that click costs no resolution at all.
 * Each one spawns yt-dlp natively, so they run one at a time, never alongside a resolution the
 * viewer is already waiting on, and only a couple deep so the bounded cache keeps what is playing.
 */
function canPrefetch(track: MusicTrack, quality: MusicVideoQuality): boolean {
  if ((!track.connectorId || track.connectorId === "catalog") && track.videoSearch !== true)
    return false;
  const key = `${musicVideoStreamKey(track)}|${quality}`;
  const until = prefetchFailures.get(key);
  if (until !== undefined) {
    if (until > Date.now()) return false;
    prefetchFailures.delete(key);
  }
  const hit = streamCache.get(key);
  return !(hit && hit.expires > Date.now()) && !streamRequests.has(key);
}

export function prefetchMusicVideoStreams(tracks: MusicTrack[], limit = PREFETCH_LIMIT): void {
  const quality = defaultMusicVideoQuality();
  for (const track of tracks.slice(0, Math.max(0, limit))) {
    if (prefetchQueue.length >= PREFETCH_QUEUE_LIMIT) break;
    const base = musicVideoStreamKey(track);
    if (!canPrefetch(track, quality)) continue;
    if (prefetchQueue.some((queued) => musicVideoStreamKey(queued) === base)) continue;
    prefetchQueue.push(track);
  }
  runPrefetch();
}

/**
 * Drop everything a retry would otherwise short circuit on: the cached answer and the promise
 * of a resolution already running. A timed-out resolution leaves its request behind, and
 * without this a retry would simply attach to the same wedged call and hang again.
 */
function forgetMusicVideoStreamKey(key: string): void {
  dropCached(key);
  streamRequests.delete(key);
}
