import type { LibraryItem } from "@/lib/stremio";

/** What was played of a title, without what its account knows about it. */
export type Play = {
  id: string;
  name: string;
  poster: string | null;
  isAnime: boolean;
  isSeries: boolean;
  isEpisode: boolean;
  videoId: string;
  /** When it had come so far, as in a record. */
  at: string;
  positionMs: number;
  durationMs: number;
  failed: boolean;
  /** Played to where the account counts it as watched. */
  isOver: boolean;
  /** The end of the last episode, after which there is no place to go on from. */
  isFinale: boolean;
};

type StremioBehaviorHints = {
  defaultVideoId: string | null;
  featuredVideoId: string | null;
  hasScheduledVideos: boolean;
  [extra: string]: unknown;
};

type StremioLibraryItemState = {
  lastWatched: string | null;
  timeWatched: number;
  timeOffset: number;
  overallTimeWatched: number;
  timesWatched: number;
  flaggedWatched: number;
  duration: number;
  video_id: string | null;
  watched: string | null;
  lastVidReleased: string | null;
  noNotif: boolean;
};

type StremioLibraryItem = {
  _id: string;
  name: string;
  type: string;
  poster: string | null;
  posterShape: "square" | "landscape" | "poster";
  removed: boolean;
  temp: boolean;
  _ctime: string | null;
  _mtime: string;
  state: StremioLibraryItemState;
  behaviorHints: StremioBehaviorHints;
};

function pickPosterShape(value: unknown): "square" | "landscape" | "poster" {
  if (value === "square" || value === "landscape" || value === "poster") return value;
  return "poster";
}

/** The record of a title after `play`, made from the one its account has, if there is one. */
export function recordAfter(play: Play, base: LibraryItem | null): LibraryItem | null {
  const baseName = typeof base?.name === "string" ? base.name.trim() : "";
  const name = play.isAnime ? baseName || play.name : play.name || baseName;
  if (!name) return null;

  const { at, videoId, positionMs, durationMs } = play;
  const baseRecord = base as unknown as Record<string, unknown> | null;
  const baseState = (baseRecord?.state ?? {}) as Record<string, unknown>;
  const prevVideoId = typeof baseState.video_id === "string" ? baseState.video_id : null;
  const videoChanged = prevVideoId !== null && prevVideoId !== videoId;
  const prevTimesWatched = typeof baseState.timesWatched === "number" ? baseState.timesWatched : 0;
  const prevTimeWatched = typeof baseState.timeWatched === "number" ? baseState.timeWatched : 0;
  const prevOverall =
    typeof baseState.overallTimeWatched === "number" ? baseState.overallTimeWatched : 0;
  const prevWatched =
    typeof baseState.watched === "string" && baseState.watched.length > 0
      ? baseState.watched
      : null;
  const prevLastVidReleased =
    typeof baseState.lastVidReleased === "string" ? baseState.lastVidReleased : null;
  const prevFlagged = typeof baseState.flaggedWatched === "number" ? baseState.flaggedWatched : 0;
  const priorDuration = typeof baseState.duration === "number" ? baseState.duration : 0;
  const durationShrunk =
    !play.isEpisode && priorDuration > 0 && durationMs > 0 && durationMs < priorDuration * 0.7;
  const playedReal = !play.failed && !durationShrunk;
  const nowFlagged = play.isOver && playedReal;
  const meaningfulResume = playedReal && durationMs > 0 && positionMs >= 45000 && !play.isOver;
  const effPrevFlagged = videoChanged || meaningfulResume ? 0 : prevFlagged;
  const timesWatched = nowFlagged && effPrevFlagged === 0 ? prevTimesWatched + 1 : prevTimesWatched;

  const baseBehaviorHints =
    (baseRecord?.behaviorHints as StremioBehaviorHints | null | undefined) ?? null;
  const basePoster =
    typeof base?.poster === "string" && base.poster.length > 0 ? base.poster : null;
  const baseType = base?.type === "series" || base?.type === "movie" ? base.type : null;
  // Playing a title neither puts it into the library nor takes it out.
  const removed = !base || base.removed === true || (base.temp === true && timesWatched === 0);

  const record: StremioLibraryItem = {
    _id: play.id,
    name,
    type: play.isEpisode ? "series" : (baseType ?? (play.isSeries ? "series" : "movie")),
    poster: play.poster ?? basePoster,
    posterShape: pickPosterShape(baseRecord?.posterShape),
    removed,
    temp: removed || base?.temp === true,
    _ctime: typeof baseRecord?._ctime === "string" ? baseRecord._ctime : at,
    _mtime: at,
    state: {
      lastWatched: at,
      timeWatched: positionMs,
      timeOffset: play.isFinale ? 0 : positionMs,
      overallTimeWatched: prevOverall + (videoChanged ? prevTimeWatched : 0),
      timesWatched,
      flaggedWatched: nowFlagged ? 1 : effPrevFlagged,
      duration: durationMs,
      video_id: videoId,
      watched: prevWatched,
      lastVidReleased: prevLastVidReleased,
      noNotif: baseState.noNotif === true,
    },
    behaviorHints: {
      defaultVideoId: baseBehaviorHints?.defaultVideoId ?? null,
      featuredVideoId: baseBehaviorHints?.featuredVideoId ?? null,
      hasScheduledVideos: baseBehaviorHints?.hasScheduledVideos ?? false,
    },
  };
  return record as unknown as LibraryItem;
}
