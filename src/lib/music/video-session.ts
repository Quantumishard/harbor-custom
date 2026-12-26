import {
  activateMusicVideo,
  getMusicState,
  isMusicVideoActive,
  subscribeMusic,
  waitForMusicAudioReady,
} from "./player";
import {
  musicVideoStream,
  musicVideoStreamKey,
  prefetchMusicVideoStreams,
  setMusicVideoTargetResolver,
} from "./video";
import {
  primeMusicVideoHostPosition,
  releaseMusicVideoHostSource,
  setMusicVideoHostSource,
  waitForMusicVideoHostReady,
  startMusicVideoHostPlayback,
} from "./video-host";
import { createMusicVideoSurfaces, type HoldVideo } from "./video-surfaces";
import { searchMusicVideoPage } from "./video-pages";
import { clearMusicVideoSessionQuality } from "./video-quality";
import { queuedVideoStreamTrack } from "./video-queue";
import type { MusicTrack } from "./types";

/**
 * A queued song's own id is an audio upload; its "video" is a square art track. Video mode
 * resolves the official video for it instead, warmed while the previous song plays.
 */
setMusicVideoTargetResolver(async (track) => {
  // An explicitly picked video is already its exact upload. A queued song
  // searches for its video, including songs from other audio providers.
  if (track.videoSearch === false || (track.connectorId !== "youtube" && !track.videoSearch))
    return null;
  // Ask YouTube for a recording-specific video rather than related songs by the act.
  const page = await searchMusicVideoPage(
    `${track.artist} ${track.title} music video`,
    false,
  ).catch((error: unknown) => {
    if (track.videoSearch === true) throw error;
    return null;
  });
  // Only the stream resolver receives YouTube's upload identity. The player
  // keeps the original queue entry (ID, credits and playlist association).
  return queuedVideoStreamTrack(track, page?.tracks ?? []);
});

/**
 * Leaving the watch page unmounts every surface, but the picture is a parked media element
 * rather than anything a screen owns, so the song simply keeps playing. Nothing bounds the gap:
 * the session ends when the music player stops treating this video as what is playing, which is
 * the only moment the picture has stopped being the thing the listener is hearing.
 */
const holdMusicVideo: HoldVideo = (release) => {
  const unsubscribe = subscribeMusic(() => {
    if (!isMusicVideoActive()) release();
  });
  if (!isMusicVideoActive()) release();
  return unsubscribe;
};

/** A picture the native side can resolve on its own. A catalog id has no provider to ask. */
function resolvableVideo(track: MusicTrack | null | undefined): track is MusicTrack {
  if (!track?.connectorId || track.connectorId === "catalog") return false;
  // YouTube audio tracks still have a video behind them, so warming those too makes opening the
  // picture pane a cache hit instead of another extractor run.
  return track.connectorId === "youtube"
    ? !!track.sourceId || !!track.id
    : track.mediaKind === "video";
}

/**
 * Resolution runs yt-dlp and costs seconds, and the song is audible for every one of them
 * because the engine loads with no pause set. Starting it when the track becomes current puts
 * the whole resolve alongside the audio load: playMusic publishes the new track before it
 * loads anything, so by the time a surface asks for the stream it is usually already cached.
 */
let warmedKey = "";
let warmedTrackKey = "";
function warmMusicVideoStream(track: MusicTrack | null | undefined): void {
  if (!resolvableVideo(track)) return;
  const key = musicVideoStreamKey(track);
  if (key === warmedKey) return;
  warmedKey = key;
  void musicVideoStream(track).catch(() => {});
}

/** Warm the next entry once per listening position rather than on every clock tick. */
let warmedNextKey = "";
function warmQueuedVideos(): void {
  const state = getMusicState();
  const next = state.queue
    .slice(state.queueIndex + 1, state.queueIndex + 2)
    .filter((track) => track.mediaKind === "video");
  const key = next[0] ? musicVideoStreamKey(next[0]) : "";
  if (key === warmedNextKey) return;
  warmedNextKey = key;
  if (next.length > 0) prefetchMusicVideoStreams(next, next.length);
}

subscribeMusic(() => {
  const state = getMusicState();
  const key = state.current ? `${state.current.connectorId}:${state.current.id}` : "";
  if (key !== warmedTrackKey) {
    warmedTrackKey = key;
    warmedNextKey = "";
    // A quality chosen for one video lasts only for that video.
    clearMusicVideoSessionQuality();
  }
  // Do not extract an unused video while an audio-only track is loading.
  if (state.current?.mediaKind === "video" || isMusicVideoActive()) {
    warmMusicVideoStream(state.current);
    if (state.phase === "playing") warmQueuedVideos();
  }
});

// A retry of the same song must wait for the old session to hand native
// audio back before acquiring it again.
let closingSession: Promise<void> = Promise.resolve();
export const musicVideoSurfaces = createMusicVideoSurfaces(async (track, signal, failed) => {
  let activation: ReturnType<typeof activateMusicVideo> | undefined;
  let closing: Promise<void> | undefined;
  let assigned = false;
  const close = () => {
    if (closing) return closing;
    if (assigned) releaseMusicVideoHostSource(musicVideoStreamKey(track));
    closing = (async () => {
      const controls = await activation;
      await controls?.release();
    })().catch(() => {});
    closingSession = closing;
    return closing;
  };
  const previous = closingSession;
  signal.addEventListener("abort", close, { once: true });
  try {
    await previous;
    if (signal.aborted) return;
    const primed = waitForMusicAudioReady(track);
    const stream = await musicVideoStream(track);
    if (signal.aborted) return;
    if (!(await primed)) throw new Error("Music source did not become ready");
    if (signal.aborted) return;
    assigned = true;
    if (!setMusicVideoHostSource(musicVideoStreamKey(track), stream, failed))
      throw new Error("music.video.unavailable");
    await waitForMusicVideoHostReady(musicVideoStreamKey(track), signal);
    if (signal.aborted) return;
    if (!(await waitForMusicAudioReady(track))) throw new Error("Music source changed");
    if (signal.aborted) return;
    activation = activateMusicVideo(track.id);
    const controls = await activation;
    if (signal.aborted) return;
    primeMusicVideoHostPosition(musicVideoStreamKey(track), controls.position);
    await startMusicVideoHostPlayback(
      musicVideoStreamKey(track),
      controls.paused,
      controls.volume,
      signal,
    );
  } catch (error) {
    await close();
    throw error;
  }
}, holdMusicVideo);
