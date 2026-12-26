import { useEffect, useMemo, useRef } from "react";
import { cloudWriteId, libraryGetOne, type LibraryItem } from "@/lib/stremio";
import { isNuvioProviderActive } from "@/lib/nuvio/nuvio-client";
import type { Play } from "@/lib/stremio-play-record";
import { flushTitle, flushWriteQueue, notePlay } from "@/lib/stremio-write-queue";
import { withItemLock } from "@/lib/stremio-item-lock";
import { noteUnsent } from "@/lib/stremio-unsent-marks";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import { getPlaybackPosition, subscribePlaybackClock } from "@/lib/player/playback-clock";
import { useProfiles } from "@/lib/profiles";
import { recordWatchedBy } from "@/lib/watched-by";
import { recordAnimePlayId } from "@/lib/anime-cw-ids";
import type { PlayerSrc } from "@/lib/view";
import { resumeLibraryGetOne } from "@/lib/player/resume-start";
import { useJustCame } from "@/lib/player/just-came";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import { isAnimePlayback, watchedThresholdForId } from "@/lib/watched-threshold";

const ANIME_SCHEME = /^(kitsu|mal|anilist|anidb):/;

const TICK_MS = 30000;
const BASE_REFRESH_MS = 30000;
const MIN_POSITION_SEC = 6;

export function isFinaleEpisode(
  videos: { season?: number | null; episode?: number | null }[] | null | undefined,
  cur: { season: number; episode: number },
): boolean {
  const vids = (videos ?? []).filter((v) => typeof v.episode === "number" && (v.season ?? 0) >= 1);
  if (vids.length === 0) return false;
  const key = (s: number, e: number) => s * 100000 + e;
  const covered = vids.some((v) => (v.season ?? 1) === cur.season && v.episode === cur.episode);
  if (!covered) return false;
  const maxKey = vids.reduce((m, v) => Math.max(m, key(v.season ?? 1, v.episode ?? 0)), 0);
  return key(cur.season, cur.episode) >= maxKey;
}
const STUB_MAX_SEC = 150;

let activeFlusher: (() => Promise<void>) | null = null;

export async function flushCloudSync(): Promise<void> {
  if (activeFlusher) await activeFlusher().catch(() => {});
  await flushWriteQueue().catch(() => {});
}

export function useStremioSync(params: {
  src: PlayerSrc;
  snap: PlayerSnapshot;
  authKey: string | null;
  resolvedImdbId: string | null;
  resolvedImdbVerified: boolean;
  resolutionSettled: boolean;
  castActiveRef?: { current: boolean };
}) {
  const {
    src,
    snap,
    authKey: rawAuthKey,
    resolvedImdbId,
    resolvedImdbVerified,
    resolutionSettled,
    castActiveRef,
  } = params;
  const isNuvio = isNuvioProviderActive();
  const canonicalId = src.suppressCloudSync
    ? null
    : cloudWriteId(src.meta.id, resolvedImdbId, resolvedImdbVerified);
  const watcherProfileId = useProfiles().activeProfile?.id ?? null;
  const sourceIdentity = playerLoadIdentity(
    src,
    src.url,
    src.episode?.season,
    src.episode?.episode,
  );
  // Where this PC counts it as watched, which is before the account does.
  const watchedRatio =
    watchedThresholdForId(canonicalId ?? src.meta.id, isAnimePlayback(src), 85) / 100;
  const justCame = useJustCame(sourceIdentity, watcherProfileId, snap.durationSec * watchedRatio);
  const authKey = isNuvio || justCame ? null : rawAuthKey;
  useEffect(() => {
    if (!resolutionSettled || justCame) return;
    const watchedId = src.suppressCloudSync ? null : (canonicalId ?? src.meta.id);
    if (watchedId) recordWatchedBy(watchedId, watcherProfileId);
  }, [
    resolutionSettled,
    justCame,
    canonicalId,
    src.meta.id,
    src.suppressCloudSync,
    watcherProfileId,
  ]);
  useEffect(() => {
    if (
      ANIME_SCHEME.test(src.meta.id) &&
      resolvedImdbVerified &&
      resolvedImdbId?.startsWith("tt")
    ) {
      recordAnimePlayId(resolvedImdbId, src.meta.id);
    }
  }, [resolvedImdbId, resolvedImdbVerified, src.meta.id]);
  const sessionStartRef = useRef<number>(Date.now());
  const lastSyncedRef = useRef(0);
  const baseItemRef = useRef<LibraryItem | null>(null);
  const lastWrittenMtimesRef = useRef<Set<string>>(new Set());
  const sessionCidRef = useRef<string | null>(null);
  const wroteOnceRef = useRef(false);
  const loadResetSeenRef = useRef(true);
  const latestRef = useRef({ src, snap, authKey, canonicalId, resolutionSettled });
  latestRef.current = { src, snap, authKey, canonicalId, resolutionSettled };

  const ourVideoId = videoIdFor(src, canonicalId);
  // Preserve the outgoing playback's data through effect cleanup. latestRef
  // already describes the incoming episode, or person, by the time that cleanup runs.
  const progress = useMemo(
    () => ({ latest: null as typeof latestRef.current | null, position: 0, savedAt: 0 }),
    [sourceIdentity, authKey],
  );
  const progressRef = useRef(progress);
  progressRef.current = progress;

  useEffect(() => {
    const vid = ourVideoId;
    if (vid && baseItemRef.current) {
      const { src: s, snap: sn, authKey: ak } = latestRef.current;
      const cid = sessionCidRef.current ?? latestRef.current.canonicalId;
      const base = baseItemRef.current?._id === cid ? baseItemRef.current : null;
      const seeded = base?.state as { video_id?: string; timeOffset?: number } | undefined;
      const alreadyResumed =
        seeded?.video_id === vid && (seeded?.timeOffset ?? 0) > MIN_POSITION_SEC * 1000;
      if (ak && cid && base && !alreadyResumed) {
        void writeLibraryItem(ak, s, sn, cid, 0.001, false, vid).then((mt) => {
          if (mt) lastWrittenMtimesRef.current.add(mt);
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ourVideoId, src.url]);

  useEffect(() => {
    return () => {
      const saved = progress.latest;
      if (!saved) return;
      const { src: s, snap: sn, authKey: ak, canonicalId: cid } = saved;
      const vid = videoIdFor(s, cid);
      if (!ak || !cid || !vid) return;
      const pos = progress.position;
      if (pos < MIN_POSITION_SEC) return;
      progress.savedAt = Date.now();
      void writeLibraryItem(ak, s, sn, cid, pos, false, vid).then((mt) => {
        if (mt) lastWrittenMtimesRef.current.add(mt);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress]);

  useEffect(() => {
    sessionStartRef.current = Date.now();
    lastSyncedRef.current = 0;
  }, [progress]);

  useEffect(() => {
    loadResetSeenRef.current = false;
  }, [sourceIdentity]);

  useEffect(() => {
    if (loadResetSeenRef.current) return;
    if (snap.status === "loading" || (snap.positionSec === 0 && snap.durationSec === 0)) {
      loadResetSeenRef.current = true;
    }
  }, [progress, snap.status, snap.positionSec, snap.durationSec]);

  useEffect(() => {
    if (!loadResetSeenRef.current || snap.status === "loading" || snap.status === "idle") return;
    if (snap.durationSec > 0) progress.latest = latestRef.current;
    // The clock below is newer than a snapshot that is only drawn again.
    if (progress.position === 0 && snap.positionSec >= MIN_POSITION_SEC)
      progress.position = snap.positionSec;
  });

  useEffect(() => {
    sessionCidRef.current = null;
    wroteOnceRef.current = false;
  }, [src.meta.id]);

  useEffect(
    () =>
      subscribePlaybackClock(() => {
        const current = progressRef.current;
        if (!current.latest) return;
        const pos = getPlaybackPosition();
        if (pos >= MIN_POSITION_SEC) current.position = pos;
      }),
    [],
  );

  useEffect(() => {
    baseItemRef.current = null;
    if (!authKey || !canonicalId) return;
    let cancelled = false;
    const take = (item: LibraryItem | null) => {
      if (item && !cancelled) baseItemRef.current = item;
    };
    void resumeLibraryGetOne(authKey, canonicalId).then(take);
    const id = window.setInterval(() => {
      void libraryGetOne(authKey, canonicalId).then(take);
    }, BASE_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [authKey, canonicalId]);

  const writeWithFreshBase = async (isTerminal: boolean, withGet: boolean) => {
    const current = progressRef.current;
    if (!current.latest) return;
    const {
      src: s,
      snap: sn,
      authKey: ak,
      canonicalId: liveCid,
      resolutionSettled: settled,
    } = current.latest;
    if (!ak || !settled || !loadResetSeenRef.current) return;
    const cid = sessionCidRef.current ?? liveCid;
    if (!cid) return;
    const pos = getPlaybackPosition() || current.position;
    if (pos < MIN_POSITION_SEC || sn.durationSec <= 0) return;
    const vid = videoIdFor(s, cid);
    const at = Date.now();
    const fresh =
      withGet || !wroteOnceRef.current ? await libraryGetOne(ak, cid).catch(() => null) : null;
    // A later place was saved while the account was asked.
    if (current !== progressRef.current || at < current.savedAt) return;
    if (fresh) baseItemRef.current = fresh;
    const base = fresh ?? (baseItemRef.current?._id === cid ? baseItemRef.current : null);
    const remoteMs = (base?.state?.timeOffset ?? 0) as number;
    const remoteMtimeStr = String((base as { _mtime?: string } | null)?._mtime ?? "");
    const remoteMtime = /^\d+$/.test(remoteMtimeStr)
      ? Number(remoteMtimeStr)
      : Date.parse(remoteMtimeStr);
    const remoteVid =
      ((base?.state as Record<string, unknown> | undefined)?.video_id as string | undefined) ?? cid;
    const ourMs = Math.floor(pos * 1000);
    if (
      !lastWrittenMtimesRef.current.has(remoteMtimeStr) &&
      remoteVid === vid &&
      Number.isFinite(remoteMtime) &&
      remoteMtime > sessionStartRef.current &&
      remoteMs > ourMs + 60_000
    ) {
      return;
    }
    lastSyncedRef.current = ourMs;
    current.savedAt = at;
    const wroteMtime = await writeLibraryItem(ak, s, sn, cid, pos, isTerminal);
    if (wroteMtime && current === progressRef.current) {
      lastWrittenMtimesRef.current.add(wroteMtime);
      sessionCidRef.current = cid;
      wroteOnceRef.current = true;
    }
  };

  const writeFlushFast = (): Promise<void> => {
    const current = progressRef.current;
    if (!current.latest) return Promise.resolve();
    const {
      src: s,
      snap: sn,
      authKey: ak,
      canonicalId: liveCid,
      resolutionSettled: settled,
    } = current.latest;
    if (!ak || !settled || !loadResetSeenRef.current) return Promise.resolve();
    const cid = sessionCidRef.current ?? liveCid;
    if (!cid) return Promise.resolve();
    const pos = getPlaybackPosition() || current.position;
    if (pos < MIN_POSITION_SEC || sn.durationSec <= 0) return Promise.resolve();
    current.savedAt = Date.now();
    return writeLibraryItem(ak, s, sn, cid, pos, true).then((mt) => {
      if (mt) lastWrittenMtimesRef.current.add(mt);
    });
  };
  const writeFlushFastRef = useRef(writeFlushFast);
  writeFlushFastRef.current = writeFlushFast;

  useEffect(() => {
    const flusher = () => writeFlushFastRef.current();
    activeFlusher = flusher;
    return () => {
      if (activeFlusher === flusher) activeFlusher = null;
    };
  }, []);

  useEffect(() => {
    if (!authKey) return;
    const id = window.setInterval(() => {
      const { snap: sn } = latestRef.current;
      const active = sn.status === "playing" || castActiveRef?.current === true;
      if (!active || !loadResetSeenRef.current) return;
      const pos = getPlaybackPosition();
      if (pos < MIN_POSITION_SEC || sn.durationSec <= 0) return;
      if (
        import.meta.env.DEV &&
        Date.now() - sessionStartRef.current > 30000 &&
        !wroteOnceRef.current
      ) {
        console.warn("[stremio-sync] playing >30s with zero successful cloud writes");
      }
      const ms = pos * 1000;
      if (Math.abs(ms - lastSyncedRef.current) < 4000) return;
      void writeWithFreshBase(false, false);
    }, TICK_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authKey]);

  useEffect(() => {
    if (snap.status === "paused") void writeWithFreshBase(false, true);
    if (snap.status === "ended" || snap.status === "error") void writeWithFreshBase(true, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.status]);

  useEffect(() => {
    return () => {
      void writeWithFreshBase(true, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onHide = () => {
      void writeFlushFastRef.current();
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
    };
  }, []);
}

export function videoIdFor(s: PlayerSrc, cid: string | null): string | null {
  if (!cid) return null;
  const isSeries = s.meta.type === "series" || !!s.episode;
  if (!isSeries || !s.episode) return cid;
  const threaded = s.episode.videoId ?? s.episode.kitsuStreamId;
  if (threaded && threaded.split(":")[0] === cid.split(":")[0]) return threaded;
  if (cid.startsWith("tt") && s.episode.imdbSeason != null && s.episode.imdbEpisode != null) {
    return `${cid}:${s.episode.imdbSeason}:${s.episode.imdbEpisode}`;
  }
  if (cid.startsWith("tt") && threaded && ANIME_SCHEME.test(threaded)) return null;
  return `${cid}:${s.episode.season}:${s.episode.episode}`;
}

/** What this play means for the account's record of the title, null when nothing. */
function playOf(
  src: PlayerSrc,
  snap: PlayerSnapshot,
  canonicalId: string,
  positionSec: number,
  isTerminal: boolean,
  vidOverride?: string,
): Play | null {
  if (snap.durationSec > 0 && snap.durationSec < STUB_MAX_SEC) return null;
  const isEpisode = !!src.episode;
  const isSeries = src.meta.type === "series" || isEpisode;
  const derivedVid = vidOverride ?? videoIdFor(src, canonicalId);
  if (isEpisode && !derivedVid) return null;
  const failed = snap.status === "error";
  const watchedFrom = watchedThresholdForId(canonicalId, isAnimePlayback(src), 90) / 100;
  const durationMs = Math.max(0, Math.floor(snap.durationSec * 1000));
  const isOver =
    !failed && durationMs > 0 && positionSec / Math.max(1, snap.durationSec) >= watchedFrom;
  let isFinale = false;
  if (isTerminal && isOver && src.episode) {
    const metaIsTt = src.meta.id.startsWith("tt");
    isFinale = isFinaleEpisode(src.meta.videos, {
      season: metaIsTt ? (src.episode.imdbSeason ?? src.episode.season) : src.episode.season,
      episode: metaIsTt ? (src.episode.imdbEpisode ?? src.episode.episode) : src.episode.episode,
    });
  }
  return {
    id: canonicalId,
    name: (src.meta.name ?? "").trim(),
    poster: src.meta.poster || null,
    isAnime: ANIME_SCHEME.test(canonicalId) || src.meta.type === "anime",
    isSeries,
    isEpisode,
    videoId: derivedVid ?? canonicalId,
    at: new Date().toISOString(),
    positionMs: Math.max(0, Math.floor(positionSec * 1000)),
    durationMs,
    failed,
    isOver,
    isFinale,
  };
}

/** Resolves when the account has it, with the time of its record, and null when it waits. */
async function writeLibraryItem(
  authKey: string,
  src: PlayerSrc,
  snap: PlayerSnapshot,
  canonicalId: string,
  positionSec: number,
  isTerminal: boolean,
  vidOverride?: string,
): Promise<string | null> {
  const play = playOf(src, snap, canonicalId, positionSec, isTerminal, vidOverride);
  if (!play) return null;
  notePlay(authKey, play);
  if (await withItemLock(canonicalId, () => flushTitle(authKey, canonicalId, true))) return play.at;
  // That a film was watched is sent on its own as well: its place gives way to a newer one.
  if (play.isOver && !play.isSeries) noteUnsent(authKey, src.meta, canonicalId, true);
  return null;
}
