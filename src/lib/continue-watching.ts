import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth";
import { anyProfileSharesStremioWith, useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import {
  listLocalCwMerged,
  localCwSourceEnabled,
  subscribeLocalCw,
  type LocalCwEntry,
} from "@/lib/local-cw";
import { animeCwIdsVersion, subscribeAnimeCwIds } from "@/lib/anime-cw-ids";
import { dedupeAnimeCw, warmCwAnimeIdentities } from "@/lib/cw-anime-identity";
import { sortCwFinal } from "@/lib/cw-order";
import {
  reconcileCompletedMovies,
  movieCompletionAliasWarmRows,
  isCompletedMovieCheckpoint,
} from "@/lib/cw-movie-completion";
import { isCwDismissed, useCwDismissVersion } from "@/lib/cw-dismiss";
import { setExternalCwSources } from "@/lib/feed/external-cw";
import { useExternalCw } from "@/lib/feed/external-cw";
import { watchedThresholdForId } from "@/lib/watched-threshold";
import { useStateOf } from "@/lib/use-state-of";
import {
  ANIME_CLOUD_ID,
  cwMemberViaResume,
  cwSortKey,
  episodeFromVideoId,
  isCwMember,
  isFinishedSeriesCheckpoint,
  library,
  resumeSourceForItem,
  type ExternalCwSource,
  type LibraryItem,
} from "@/lib/stremio";

export type CwCard = {
  id: string;
  type: "movie" | "series";
  name: string;
  poster?: string;
  background?: string;
  season?: number;
  episode?: number;
  videoId?: string;
  progress: number;
  at: number;
  cwMembers?: LibraryItem[];
  altIds?: string[];
  isAnime?: boolean;
  upNext?: boolean;
  caughtUp?: boolean;
};

export function localToLibraryItem(e: LocalCwEntry): LibraryItem {
  return {
    _id: e.id,
    type: e.type,
    name: e.name,
    poster: e.poster,
    background: e.background,
    isAnime: e.isAnime,
    external: (e as any).external,
    upNext: e.type === "series" && e.positionMs === 0,
    state: {
      timeOffset: e.positionMs,
      duration: e.durationMs,
      season: e.season,
      episode: e.episode,
      video_id:
        e.videoId ??
        (e.season != null && e.episode != null ? `${e.id}:${e.season}:${e.episode}` : undefined),
      flaggedWatched:
        e.durationMs > 0 &&
        e.positionMs / e.durationMs >= watchedThresholdForId(e.id, e.isAnime, 90) / 100
          ? 1
          : 0,
      lastWatched: new Date(e.t).toISOString(),
    },
    removed: false,
    temp: false,
    _ctime: new Date(e.t).toISOString(),
    _mtime: new Date(e.t).toISOString(),
    local: true,
  };
}

function episodeOf(i: LibraryItem): { season: number; episode: number } | null {
  const season = i.state?.season;
  const episode = i.state?.episode;
  if (season && episode) return { season, episode };
  const vid = i.state?.video_id ?? "";
  if (/^(kitsu|mal|anilist|anidb):/.test(i._id) && vid.split(":").length === 3) {
    const ep = Number(vid.split(":")[2]);
    return Number.isFinite(ep) && ep > 0 ? { season: 1, episode: ep } : null;
  }
  const parsed = episodeFromVideoId(vid);
  return parsed && parsed.episode > 0 ? parsed : null;
}

function watchedAt(i: LibraryItem): number {
  const lw = i.state?.lastWatched ? Date.parse(i.state.lastWatched) : NaN;
  if (Number.isFinite(lw)) return lw;
  const m = i._mtime ? Date.parse(i._mtime) : NaN;
  return Number.isFinite(m) ? m : 0;
}

function toCard(i: LibraryItem): CwCard {
  const ep = i.type === "movie" ? null : episodeOf(i);
  const duration = i.state?.duration ?? 0;
  const offset = i.state?.timeOffset ?? 0;
  return {
    id: i._id,
    type: i.type === "movie" ? "movie" : "series",
    name: i.name,
    poster: i.poster,
    background: i.background,
    season: ep?.season,
    episode: ep?.episode,
    videoId: i.state?.video_id,
    progress: duration > 0 ? Math.min(1, offset / duration) : 0,
    at: watchedAt(i),
    cwMembers: i.cwMembers,
    altIds: i.altIds,
    isAnime: i.isAnime,
    upNext: i.upNext,
    caughtUp: i.caughtUp,
  };
}

const CW_RETRY_DELAYS_MS = [1000, 4000, 10000];
let cwCacheKey: string | null = null;
let cwCacheItems: LibraryItem[] = [];

export function clearCwCache(): void {
  cwCacheKey = null;
  cwCacheItems = [];
}

export function useContinueWatching(excludeId?: string, limit = 12): CwCard[] {
  const { authKey } = useAuth();
  const { settings } = useSettings();
  const { activeProfile, profiles } = useProfiles();
  const isNuvioProvider = settings.accountProvider === "nuvio";
  const hideSharedCw =
    !isNuvioProvider &&
    settings.cwPerProfile &&
    anyProfileSharesStremioWith(activeProfile, profiles);
  const cwSources = settings.cwSources;
  useEffect(() => {
    setExternalCwSources({
      trakt: cwSources.trakt,
      simkl: cwSources.simkl,
      publicmetadb: cwSources.publicmetadb,
      ...(isNuvioProvider ? { nuvio: true } : {}),
    });
  }, [cwSources.trakt, cwSources.simkl, cwSources.publicmetadb, isNuvioProvider]);
  const externalCw = useExternalCw(
    Boolean(
      isNuvioProvider ||
      (!hideSharedCw && (cwSources.trakt || cwSources.simkl || cwSources.publicmetadb)),
    ),
  );
  const [items, setItems] = useStateOf(authKey, cwCacheKey === authKey ? cwCacheItems : []);
  const [localVersion, setLocalVersion] = useState(0);
  const animeIdsVersion = useSyncExternalStore(subscribeAnimeCwIds, animeCwIdsVersion);
  const dismissVersion = useCwDismissVersion();

  useEffect(() => {
    if (!authKey) return;
    let cancelled = false;
    let timer: number | null = null;
    let attempt = 0;
    const load = () => {
      library(authKey)
        .then((li) => {
          cwCacheKey = authKey;
          cwCacheItems = li;
          attempt = 0;
          if (!cancelled) setItems(li);
        })
        .catch(() => {
          if (cancelled || attempt >= CW_RETRY_DELAYS_MS.length) return;
          const wait = CW_RETRY_DELAYS_MS[attempt];
          attempt += 1;
          timer = window.setTimeout(load, wait);
        });
    };
    load();
    const retryNow = () => {
      if (cancelled || cwCacheKey === authKey) return;
      if (timer != null) {
        window.clearTimeout(timer);
        timer = null;
      }
      attempt = 0;
      load();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") retryNow();
    };
    window.addEventListener("online", retryNow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
      window.removeEventListener("online", retryNow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [authKey]);

  useEffect(() => subscribeLocalCw(() => setLocalVersion((v) => v + 1)), []);

  useEffect(() => {
    if (isNuvioProvider) return;
    const libraryMovies =
      !hideSharedCw && cwSources.library ? items.filter((i) => !ANIME_CLOUD_ID.test(i._id)) : [];
    const localMovies = listLocalCwMerged(hideSharedCw)
      .filter((entry) => localCwSourceEnabled(entry, cwSources))
      .map(localToLibraryItem);
    // Include only enabled, privacy-allowed external checkpoints. A newer
    // tracker completion may be the ONLY proof that an older local movie was
    // finished, and warmed aliases are needed for IMDb/TMDB cross-ID pairs.
    const trackerMovies = hideSharedCw
      ? []
      : externalCw.filter((row) =>
          row.external === "trakt"
            ? cwSources.trakt
            : row.external === "simkl"
              ? cwSources.simkl
              : row.external === "publicmetadb"
                ? cwSources.publicmetadb
                : false,
        );
    const candidates = movieCompletionAliasWarmRows([
      ...libraryMovies,
      ...localMovies,
      ...trackerMovies,
    ]);
    if (candidates.length > 0)
      void warmCwAnimeIdentities(candidates, { tmdbKey: settings.tmdbKey }).catch(() => {});
  }, [
    items,
    externalCw,
    localVersion,
    hideSharedCw,
    isNuvioProvider,
    cwSources,
    settings.tmdbKey,
    activeProfile?.id,
  ]);

  const cards = useMemo(() => {
    void localVersion;
    void animeIdsVersion;
    void dismissVersion;
    const isNuvio = settings.accountProvider === "nuvio";
    const disabledSources = new Set<ExternalCwSource>();
    if (!cwSources.simkl) disabledSources.add("simkl");
    if (!cwSources.trakt) disabledSources.add("trakt");
    if (!cwSources.publicmetadb) disabledSources.add("publicmetadb");

    const externalAllowed = externalCw.filter((i) => {
      if (!i.external) return false;
      if (i.external === "nuvio") return true;
      if (disabledSources.has(i.external)) return false;
      if (hideSharedCw) return false;
      if (i.external === "simkl" || i.external === "trakt" || i.external === "publicmetadb") {
        if (i.upNext || i.waitingForAir || i.caughtUp) return true;
        // Completion evidence from an enabled tracker must remain in the pool
        // until the older local/IMDb/TMDB checkpoint is reconciled.
        if (isCompletedMovieCheckpoint(i)) return true;
        const offset = i.state?.timeOffset ?? 0;
        const dur = i.state?.duration ?? 0;
        if (offset <= 0 || (i.state?.flaggedWatched ?? 0) > 0) return false;
        if (dur > 0 && offset / dur >= watchedThresholdForId(i._id, i.isAnime, 90) / 100)
          return false;
      }
      return true;
    });

    const base = isNuvio
      ? externalAllowed
      : hideSharedCw
        ? []
        : [
            ...(cwSources.library ? items.filter((i) => !ANIME_CLOUD_ID.test(i._id)) : []),
            ...externalAllowed.filter((i) => i.external !== "nuvio"),
          ];
    const local = listLocalCwMerged(hideSharedCw).filter((e) =>
      isNuvio ? false : localCwSourceEnabled(e, cwSources),
    );
    const pool = isNuvio ? base : [...base, ...local.map(localToLibraryItem)];
    const merged = reconcileCompletedMovies(pool)
      .rows.filter((i) => {
        if ((i.type as string) === "other" || i._id.startsWith("iptv:")) return false;
        if (!isCwMember(i)) return false;
        // Cast and social suggestions play these coordinates directly; only the advancement pipeline may name a successor for a finished card.
        if (i.caughtUp || i.waitingForAir) return false;
        if (isFinishedSeriesCheckpoint(i)) return false;
        if (isCwDismissed(i)) return false;
        // A disabled source's backfilled resume entry must not resurrect library cards.
        if (disabledSources.size > 0 && cwMemberViaResume(i)) {
          const src = resumeSourceForItem(i);
          if (src && disabledSources.has(src)) return false;
        }
        return true;
      })
      .map((i) => ({ i, k: cwSortKey(i) }))
      .sort((a, b) => b.k - a.k)
      .map((e) => e.i);
    return sortCwFinal(dedupeAnimeCw(merged.filter((i) => i._id !== excludeId)))
      .slice(0, limit)
      .map(toCard);
  }, [
    items,
    externalCw,
    localVersion,
    animeIdsVersion,
    dismissVersion,
    excludeId,
    limit,
    hideSharedCw,
    cwSources,
    activeProfile?.id,
  ]);
  useEffect(() => {
    void warmCwAnimeIdentities(cards, { tmdbKey: settings.tmdbKey });
  }, [cards, settings.tmdbKey]);
  return cards;
}
