import { useEffect, useMemo, useRef } from "react";
import { markAnimeWatching, syncAnimeProgress } from "@/lib/anilist/sync";
import { markMalWatching, syncMalProgress } from "@/lib/mal/sync";
import { getSession as getAnilistSession } from "@/lib/anilist/session";
import { getSession as getMalSession } from "@/lib/mal/session";
import { sameMalSession } from "@/lib/mal/session-owner";
import {
  activeProfileId,
  activeProfileIsPrimary,
  activeScopedProfileId,
} from "@/lib/active-profile-id";
import { refractEnabled, refractPlaybackReached } from "@/lib/refract/client";
import { parseRefractHistoryId, refractMappedEpisodes } from "@/lib/refract/identity";
import { animeIdentityEligible, resolveAnimeIdentity } from "@/lib/streams/anime-identity";
import { resolveTrackerAnimeEntry } from "@/lib/anime-tracker-entry";
import type { LiveScrobbleResolution } from "@/lib/identity/use-live-scrobble";
import { nativeLiveProgressTargets } from "@/lib/identity/live-scrobble";
import {
  isForeignSplitSeason,
  splitFranchiseDisplaySeason,
} from "@/lib/streams/anime-identity-core";
import { isSplitFranchiseKitsu } from "@/lib/providers/anime-franchise-root";
import { parseKitsuId } from "@/lib/providers/kitsu";
import { profileFromMeta } from "@/lib/discover/profile";
import { trackEvent } from "@/lib/discover/store";
import { isExternalPlaylistId } from "@/lib/iptv/vod";
import { clearLocalCw, localCwEntry, saveLocalCw } from "@/lib/local-cw";
import { recordWatchEvent, recordRefractWatch } from "@/lib/watch-events";
import { isLocalUrl } from "@/lib/player/local-url";
import { isManuallyWatched, recordManualWatchedMeta, setManualWatched } from "@/lib/manual-watched";
import { savePlayback } from "@/lib/playback-history";
import { clearResume, saveResumeMs } from "@/lib/resume";
import { isMovieWatchedLocal, setMovieWatchedLocal } from "@/lib/movie-watched";
import { setViewedSeason } from "@/lib/season-view-pref";
import { animeTrackerTarget } from "@/lib/tracker-progress";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import { getPlaybackPosition, subscribePlaybackClock } from "@/lib/player/playback-clock";
import { useSettings } from "@/lib/settings";
import { useProfiles } from "@/lib/profiles";
import type { PlayerSrc, PlayEpisode } from "@/lib/view";
import { ANIME_CLOUD_ID, CLOUD_OK } from "@/lib/stremio";
import { syncSeriesWatchedToStremio } from "@/lib/stremio-episode-watched";
import { PLAYBACK_FINISH_RATIO, isPlaybackFinished } from "@/lib/player/playback-end";
import { configuredWatchedThreshold, isAnimePlayback } from "@/lib/watched-threshold";
import { useJustCame } from "@/lib/player/just-came";
import { playerLoadIdentity } from "@/lib/player/load-identity";

const TICK_MS = 4000;
const MIN_POSITION_SEC = 5;
const TASTE_MIN_SEC = 90;
const REWATCH_RESUME_SEC = 45;
const SYNC_RATIO = 0.7;
const STUB_MAX_SEC = 150;

const isAnimeId = (id: string) =>
  id.startsWith("kitsu:") || id.startsWith("mal:") || id.startsWith("anilist:");

// Per-season sync resolution that also applies when a kitsu stream id is set.
// Off the split-franchise allowlist this defers to stock eligibility.
const animeIdentityEligibleForSync = (
  metaId: string,
  episode: PlayEpisode | undefined | null,
): boolean => {
  if (typeof episode?.imdbSeason !== "number" || episode.imdbSeason < 1) return false;
  if (!(isAnimeId(metaId) || metaId.startsWith("tt") || metaId.startsWith("tmdb:tv:")))
    return false;
  const kid = parseKitsuId(metaId) ?? parseKitsuId(episode?.kitsuStreamId ?? "");
  if (!isSplitFranchiseKitsu(kid)) return animeIdentityEligible(metaId, episode);
  return true;
};

type ResumeAutosaveParams = {
  src: PlayerSrc;
  snap: PlayerSnapshot;
  season: number | undefined;
  episode: number | undefined;
  resolvedImdbId: string | null;
  resolvedImdbVerified: boolean;
  liveScrobble?: LiveScrobbleResolution;
};

type ResumeSession = {
  source: string;
  ownerId: string | undefined;
  /** Whose the stores were when this began. */
  person: string;
  justCame: boolean;
  latest: ResumeAutosaveParams | null;
  ready: boolean;
  position: number;
  lastSaved: number;
  refractViewing: { completed: boolean };
  stremioTold?: boolean;
};

function getNuvioOwnerId(): string | undefined {
  try {
    const explicit =
      typeof localStorage !== "undefined" ? localStorage.getItem("harbor.account-provider") : null;
    let isNuvio = explicit === "nuvio";
    if (!isNuvio && explicit !== "stremio" && typeof localStorage !== "undefined") {
      for (const key of ["harbor.settings.shared", "harbor.settings", "harbor.settings.v1"]) {
        const raw = localStorage.getItem(key);
        if (raw) {
          try {
            if (JSON.parse(raw).accountProvider === "nuvio") {
              isNuvio = true;
              break;
            }
          } catch {}
        }
      }
    }
    if (isNuvio && typeof localStorage !== "undefined") {
      const stateRaw =
        localStorage.getItem("harbor.nuvio.state.v1") || localStorage.getItem("harbor.nuvio.state");
      const slot = stateRaw ? (JSON.parse(stateRaw).activeProfileIndex ?? 1) : 1;
      return `nuvio-${slot}`;
    }
  } catch {}
  return undefined;
}

export function useResumeAutosave(params: ResumeAutosaveParams) {
  const { src, snap, season, episode } = params;
  const { settings } = useSettings();
  const thresholdPct = configuredWatchedThreshold(settings, isAnimePlayback(src));
  const watchedThresholdPctRef = useRef(thresholdPct);
  watchedThresholdPctRef.current = thresholdPct;
  const { activeProfile } = useProfiles();
  const ownerId = getNuvioOwnerId() ?? activeProfile?.id;
  const taughtRef = useRef<Set<string>>(new Set());
  const anilistAutoSyncRef = useRef(settings.anilistAutoSync);
  anilistAutoSyncRef.current = settings.anilistAutoSync;
  const malAutoSyncRef = useRef(settings.malAutoSync);
  malAutoSyncRef.current = settings.malAutoSync;
  const anilistCountRewatchesRef = useRef(settings.anilistCountRewatches);
  anilistCountRewatchesRef.current = settings.anilistCountRewatches;
  const malCountRewatchesRef = useRef(settings.malCountRewatches);
  malCountRewatchesRef.current = settings.malCountRewatches;
  // Cleanup must retain the outgoing source, duration and position together.
  // A new episode can render before the bridge publishes its loading reset.
  const sourceIdentity = playerLoadIdentity(src, src.url, season, episode);
  // Share completion across source retries; retain the outgoing viewing during cleanup.
  const refractViewing = useMemo(
    () => ({ completed: false }),
    [ownerId, src.meta.id, season, episode],
  );
  const activeSessionRef = useRef<ResumeSession>(null!);
  const session = useMemo<ResumeSession>(() => {
    const previous = activeSessionRef.current as ResumeSession | null;
    return {
      source: sourceIdentity,
      latest: null,
      // Somebody else goes on with what is playing: it does not load again before that.
      ready: previous?.source === sourceIdentity && previous.ready,
      position: 0,
      lastSaved: 0,
      ownerId,
      person: activeScopedProfileId(),
      justCame: false,
      refractViewing,
    };
  }, [sourceIdentity, ownerId, refractViewing]);
  activeSessionRef.current = session;
  const watchedRatio = thresholdPct == null ? PLAYBACK_FINISH_RATIO : thresholdPct / 100;
  session.justCame = useJustCame(sourceIdentity, ownerId, snap.durationSec * watchedRatio);
  useEffect(() => {
    if (
      snap.status === "loading" ||
      snap.status === "idle" ||
      (snap.positionSec === 0 && snap.durationSec === 0)
    ) {
      session.ready = true;
      return;
    }
    if (!session.ready) return;
    // Keep the last usable duration through the bridge's teardown/reset event.
    if (snap.durationSec > 0 || !session.latest) session.latest = params;
    // Position-only events update the playback clock, not this React snapshot.
    // A subtitle/settings rerender must not replace that newer clock position.
    if (session.position === 0 && snap.positionSec >= MIN_POSITION_SEC)
      session.position = snap.positionSec;
  });

  useEffect(
    () =>
      subscribePlaybackClock(() => {
        if (!session.ready) return;
        const pos = getPlaybackPosition();
        if (pos >= MIN_POSITION_SEC) session.position = pos;
      }, true),
    [session],
  );

  const canonSeason = (s: PlayerSrc, se?: number): number | undefined =>
    s.episode?.imdbSeason != null && s.episode.imdbSeason >= 1 ? s.episode.imdbSeason : se;

  const splitKitsuId = (s: PlayerSrc): number | null =>
    parseKitsuId(s.meta.id) ?? parseKitsuId(s.episode?.kitsuStreamId ?? "");

  const displaySeasonFor = (
    s: PlayerSrc,
    se: number | undefined,
    cs: number | undefined,
    foreign: boolean,
  ): number | undefined => splitFranchiseDisplaySeason(splitKitsuId(s)) ?? (foreign ? se : cs);

  const splitSeasonForeign = (s: PlayerSrc, se?: number): boolean => {
    if (!isSplitFranchiseKitsu(splitKitsuId(s))) return false;
    return isForeignSplitSeason(true, se, s.episode?.imdbSeason);
  };

  const record = (current: ResumeSession, writeSource = true): void => {
    if (!current.ready || !current.latest || current.justCame) return;
    const {
      src: s,
      snap: sn,
      season: se,
      episode: ep,
      resolvedImdbId: rid,
      resolvedImdbVerified: rv,
    } = current.latest;
    const id = s.meta.id;
    if (!id || id.startsWith("iptv:")) return;
    if (sn.durationSec > 0 && sn.durationSec < STUB_MAX_SEC) return;
    const pos = current.position;
    if (pos < MIN_POSITION_SEC) return;
    const seasonForeign = splitSeasonForeign(s, se);
    const cs = seasonForeign ? se : canonSeason(s, se);
    const thresholdPct = watchedThresholdPctRef.current;
    const finishRatio = thresholdPct == null ? PLAYBACK_FINISH_RATIO : thresholdPct / 100;
    const syncRatio = thresholdPct == null ? SYNC_RATIO : thresholdPct / 100;
    const finished = isPlaybackFinished(sn, pos, finishRatio);
    // Somebody else may be open by now. The place and the card are told whose they are, but all
    // else, and with it that it is finished, would go to them.
    const isOpen = activeScopedProfileId() === current.person;
    if (!isOpen && finished) return;
    current.lastSaved = pos * 1000;
    const covered =
      s.episodeSpan && cs === s.episodeSpan.season
        ? Array.from(
            { length: s.episodeSpan.episodeEnd - s.episodeSpan.episode + 1 },
            (_, index) => s.episodeSpan!.episode + index,
          )
        : typeof ep === "number"
          ? [ep]
          : [];
    if (finished) {
      if (covered.length) {
        for (const coveredEpisode of covered) clearResume(id, se, coveredEpisode, current.ownerId);
      } else clearResume(id, se, ep, current.ownerId);
    } else if (covered.length) {
      for (const coveredEpisode of covered)
        saveResumeMs(
          id,
          pos * 1000,
          se,
          coveredEpisode,
          displaySeasonFor(s, se, cs, seasonForeign),
          undefined,
          undefined,
          current.ownerId,
        );
    } else {
      saveResumeMs(
        id,
        pos * 1000,
        se,
        ep,
        displaySeasonFor(s, se, cs, seasonForeign),
        undefined,
        undefined,
        current.ownerId,
      );
    }
    if (typeof cs === "number") setViewedSeason(id, cs);
    if (isExternalPlaylistId(id)) return;
    // Playback history is keyed by the raw season, like the picker, switcher and exit hook that read and clear it.
    if (writeSource && isOpen) {
      if (s.streamRef) {
        savePlayback(
          id,
          { ...s.streamRef, url: s.historyUrl ?? s.url, title: s.meta.name },
          se,
          ep,
        );
      } else {
        savePlayback(id, { title: s.meta.name, parsedTitle: s.meta.name }, se, ep);
      }
    }
    const seriesFinished =
      (s.meta.type === "series" || s.meta.type === "anime" || isAnimeId(id)) &&
      typeof cs === "number" &&
      typeof ep === "number" &&
      finished;
    // An anime entry's page reads its rows at the entry's own season, which is not the
    // provider season when the entry is a later season or part of the show.
    const watchedSeasons = !seriesFinished
      ? []
      : isAnimeId(id) && typeof se === "number" && se !== cs
        ? [cs, se]
        : [cs];
    if (seriesFinished && watchedSeasons.some((season) => !isManuallyWatched(id, season, ep))) {
      recordManualWatchedMeta(id, {
        type: "series",
        name: s.meta.name,
        poster: s.meta.poster,
        background: s.meta.background,
      });
      for (const coveredEpisode of covered.length ? covered : [ep])
        for (const season of watchedSeasons) setManualWatched(id, season, coveredEpisode, true);
    }
    // Once is enough: what does not get there waits, and is sent again later.
    if (seriesFinished && !current.stremioTold && isManuallyWatched(id, cs, ep)) {
      current.stremioTold = true;
      void syncSeriesWatchedToStremio(s.meta, rv ? rid : null);
    }
    // Another page can have the film under the id that Stremio gives it.
    const otherId = rv && rid !== id ? rid : null;
    if (s.meta.type === "movie" && finished) {
      setMovieWatchedLocal(id, true);
      clearLocalCw(id, current.ownerId);
      if (otherId) setMovieWatchedLocal(otherId, true);
    }
    if (finished) {
      recordWatchEvent({
        id,
        type: s.meta.type === "movie" ? "movie" : "series",
        name: s.meta.name,
        poster: s.meta.poster,
        season: cs,
        episode: ep,
        at: Date.now(),
      });
    }
    // Refract's optional early threshold must not alter Harbor's activity or watched state.
    const refractKind = s.meta.type === "movie" ? "movie" : "episode";
    const externalId = rv && rid && parseRefractHistoryId(rid, refractKind) ? rid : undefined;
    const nativeNumbering = ANIME_CLOUD_ID.test(id) || !!s.episode?.kitsuStreamId;
    const mapped = refractMappedEpisodes(s.episode ? [s.episode] : []);
    if (
      !current.refractViewing.completed &&
      !!parseRefractHistoryId(externalId ?? id, refractKind) &&
      (refractKind === "movie" || !nativeNumbering || (!!externalId && !!mapped)) &&
      activeScopedProfileId() === (current.ownerId ?? "default") &&
      activeProfileIsPrimary() &&
      refractEnabled() &&
      (finished || refractPlaybackReached(pos, sn.durationSec))
    ) {
      current.refractViewing.completed = true;
      recordRefractWatch(
        {
          id,
          type: s.meta.type === "movie" ? "movie" : "series",
          name: s.meta.name,
          poster: s.meta.poster,
          season: cs,
          episode: ep,
          at: Date.now(),
        },
        {
          externalId,
          episodes:
            s.meta.type === "movie"
              ? undefined
              : (covered.length ? covered : [ep])
                  .filter(
                    (value): value is number =>
                      typeof value === "number" && Number.isInteger(value),
                  )
                  .map((value) => ({
                    season: rv && s.episode?.imdbSeason != null ? s.episode.imdbSeason : (cs ?? -1),
                    episode:
                      rv && s.episode?.imdbEpisode != null && typeof ep === "number"
                        ? s.episode.imdbEpisode + value - ep
                        : value,
                  })),
        },
      );
    }
    const animeLocal = ANIME_CLOUD_ID.test(id);
    const ttAnimeUnmapped =
      id.startsWith("tt") &&
      !!s.episode?.kitsuStreamId &&
      (s.episode.imdbSeason == null || s.episode.imdbEpisode == null);
    // Rewatching an already-finished movie (resumed past 45s, still below the finish ratio)
    // must put it back in Continue Watching even when the Stremio cloud write is skipped (e.g.
    // signed out). Clearing the local watched marker and tracking it locally yields an in-progress
    // item with flaggedWatched=0 that isCwMember accepts, independent of authKey.
    const movieWasWatched = isOpen && s.meta.type === "movie" && isMovieWatchedLocal(id, [otherId]);
    const rewatchMovie =
      s.meta.type === "movie" &&
      sn.durationSec > 0 &&
      pos >= REWATCH_RESUME_SEC &&
      pos / sn.durationSec < finishRatio &&
      (movieWasWatched || localCwEntry(id, true, current.ownerId) !== null);
    if (rewatchMovie && movieWasWatched) {
      setMovieWatchedLocal(id, false);
      if (otherId) setMovieWatchedLocal(otherId, false);
    }
    if (
      (s.meta.type === "series" ||
        s.meta.type === "movie" ||
        s.meta.type === "anime" ||
        animeLocal) &&
      !(s.meta.type === "movie" && finished)
    ) {
      saveLocalCw(
        {
          id,
          type: s.meta.type === "movie" ? "movie" : "series",
          name: s.meta.name,
          poster: s.meta.poster,
          background: s.meta.background,
          isAnime:
            animeLocal || s.meta.type === "anime" || !!s.isAnime || !!s.episode?.kitsuStreamId,
          source: CLOUD_OK.test(id) && !isLocalUrl(s.url) ? "library" : "local",
          season: cs,
          episode: ep,
          videoId: s.episode?.videoId ?? s.episode?.kitsuStreamId,
          positionMs: Math.floor(pos * 1000),
          durationMs: Math.max(0, Math.floor(sn.durationSec * 1000)),
          t: Date.now(),
        },
        current.ownerId,
        !CLOUD_OK.test(id) || isLocalUrl(s.url) || animeLocal || ttAnimeUnmapped || rewatchMovie,
      );
    }
    if (pos < TASTE_MIN_SEC) return;
    const track = animeTrackerTarget(id, s.episode, ep);
    const profile = activeProfileId();
    const anilistSession = getAnilistSession();
    const malSession = getMalSession();
    const syncReady = finished || (sn.durationSec > 0 && pos / sn.durationSec >= syncRatio);
    const fireTrackers = (
      tid: string,
      tep: number | undefined,
      aliases?: { anilist?: string; mal?: string },
    ): void => {
      // Resolution may finish after a profile switch or tracker reconnect.
      if (activeProfileId() !== profile || activeSessionRef.current.ownerId !== current.ownerId)
        return;
      if (anilistAutoSyncRef.current && getAnilistSession() === anilistSession) {
        if (syncReady)
          void syncAnimeProgress(
            aliases?.anilist ?? tid,
            tep,
            s.meta.name,
            cs,
            anilistCountRewatchesRef.current,
          );
        else void markAnimeWatching(aliases?.anilist ?? tid, s.meta.name);
      }
      if (malAutoSyncRef.current && sameMalSession(malSession, getMalSession())) {
        if (syncReady)
          void syncMalProgress(
            aliases?.mal ?? tid,
            tep,
            s.meta.name,
            cs,
            malCountRewatchesRef.current,
          );
        else void markMalWatching(aliases?.mal ?? tid, s.meta.name);
      }
    };
    const useIdentity =
      (anilistAutoSyncRef.current || malAutoSyncRef.current) &&
      animeIdentityEligibleForSync(id, s.episode);
    // A row can resolve to the season that aired an earlier cour: a Kitsu-based
    // row or a catalog row mapped to its parent entry keeps provider season 2
    // under the season-1 entry. Walk the franchise to the cour that aired the
    // requested season, while keeping the row's own track id as the priority
    // whenever the walk does not name a later cour.
    const pickTracker = (
      resolved: Awaited<ReturnType<typeof resolveTrackerAnimeEntry>>,
    ): { id: string; episode: number | undefined } | null => {
      if (!resolved) return track ? { id: track.id, episode: track.episode } : null;
      // A stream-scoped cour (not the row's parent entry) owns its own number.
      if (track && resolved.id !== track.id && track.id !== resolved.baseId) {
        return { id: track.id, episode: track.episode };
      }
      if (track && resolved.id === track.id) {
        return { id: track.id, episode: track.episode };
      }
      return { id: resolved.id, episode: resolved.episode };
    };
    const syncAnime = (): void => {
      if (!anilistAutoSyncRef.current && !malAutoSyncRef.current) return;
      void resolveTrackerAnimeEntry(id, {
        season: cs,
        episode: ep,
        imdbSeason: s.episode?.imdbSeason,
        imdbEpisode: s.episode?.imdbEpisode,
      })
        .then((resolved) => {
          const pick = pickTracker(resolved);
          if (pick) fireTrackers(pick.id, pick.episode);
        })
        .catch(() => {
          if (track) fireTrackers(track.id, track.episode);
        });
    };
    const live = current.latest.liveScrobble;
    if (live?.phase === "resolving") {
      // Playback history is still saved above; live tracker writes are held
      // until the shared proof finishes or explicitly falls back.
    } else if (live?.proof) {
      // Native entry progress and service aliases come from the same local
      // verified episode, never the parent/franchise catalog row.
      const targets = nativeLiveProgressTargets(live.proof);
      fireTrackers(targets.source, targets.episode, {
        anilist: targets.anilist,
        mal: targets.mal,
      });
    } else if (track && !useIdentity) {
      // Preserve stock behavior when the opt-in resolver is disabled or
      // cannot prove an unambiguous episode owner.
      fireTrackers(track.id, track.episode);
    } else if (useIdentity) {
      void resolveAnimeIdentity(id, rid, {
        season: cs,
        episode: ep,
        imdbSeason: s.episode?.imdbSeason,
        imdbEpisode: s.episode?.imdbEpisode,
      })
        .then((identity) => {
          // Prefer the season-scoped entry so multi-season franchises sync to
          // the correct per-season AniList/MAL media, not the season-1 entry.
          if (identity) fireTrackers(`kitsu:${identity.kitsuId}`, identity.number);
          else syncAnime();
        })
        .catch(() => {
          if (track) fireTrackers(track.id, track.episode);
          else syncAnime();
        });
    } else {
      syncAnime();
    }
    const kind = finished ? "watched" : "play";
    const key = `${id}|${kind}`;
    if (taughtRef.current.has(key)) return;
    taughtRef.current.add(key);
    trackEvent(id, kind, profileFromMeta(s.meta));
  };

  const persistNow = (force: boolean): void => {
    const current = activeSessionRef.current;
    if (!current.ready || !current.latest || current.latest.src.meta.id?.startsWith("iptv:"))
      return;
    const pos = getPlaybackPosition() || current.position;
    if (pos < MIN_POSITION_SEC) return;
    const ms = pos * 1000;
    if (!force && Math.abs(ms - current.lastSaved) < 1500) return;
    current.position = pos;
    record(current);
  };

  useEffect(() => {
    if (snap.status !== "playing") return;
    const id = window.setInterval(() => persistNow(false), TICK_MS);
    return () => window.clearInterval(id);
  }, [snap.status]);

  useEffect(() => {
    if (
      snap.status === "playing" ||
      snap.status === "loading" ||
      snap.status === "idle" ||
      snap.status === "ready"
    )
      return;
    persistNow(true);
  }, [snap.status]);

  useEffect(() => {
    return () => {
      // A source switch creates a new session. The outgoing session must still
      // flush progress, but it must not write its old streamRef over the source
      // the user just switched to. On unmount this is still the active session,
      // so the source is written.
      record(session, activeSessionRef.current === session);
    };
  }, [session]);

  useEffect(() => {
    const onUnload = () => persistNow(true);
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
}
