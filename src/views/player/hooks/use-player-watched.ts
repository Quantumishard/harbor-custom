import { useEffect, useState, useSyncExternalStore } from "react";
import type { Meta } from "@/lib/cinemeta";
import { getEpisodeProgress } from "@/lib/episode-progress";
import { manualWatchedVersion, subscribeManualWatched } from "@/lib/manual-watched";
import { loadSimklWatchedMap, simklWatchedForId } from "@/lib/simkl/list-status";
import { useSimkl } from "@/lib/simkl/provider";
import { resolveMeta } from "@/lib/meta-resource";
import { libraryGetOne } from "@/lib/stremio";
import { decodeWatchedEpisodes } from "@/lib/stremio-watched";
import { fetchWatchedKeySet } from "@/lib/trakt/history";
import { useTrakt } from "@/lib/trakt/provider";
import { fetchPmdbWatchedKeySet } from "@/lib/publicmetadb/history";
import { stremioIdToPmdbTarget } from "@/lib/publicmetadb/ids";
import { usePublicMetaDb } from "@/lib/publicmetadb/provider";
import type { PlayEpisode } from "@/lib/view";
import { getNuvioAccountId, isNuvioProviderActive } from "@/lib/nuvio/nuvio-client";
import { readCachedWatchProgress, resolveNuvioProfileIndex } from "@/lib/nuvio/nuvio-sync";
import { useSettings } from "@/lib/settings";
import { isAnimePlayback, watchedThreshold } from "@/lib/watched-threshold";
import { useStateOf } from "@/lib/use-state-of";

/** What a Nuvio profile has seen changes with each of them, and so does whose it is. */
const NUVIO_CHANGES = [
  "harbor:nuvio-profile-changed",
  "harbor:nuvio-progress-pushed",
  "harbor:nuvio-progress-reconciled",
  "harbor:nuvio-progress-deleted",
];

export function usePlayerWatched(params: {
  meta: Meta;
  authKey: string | null;
  imdbId: string | null;
  enabled: boolean;
}): {
  watchedFor: (
    ep: PlayEpisode,
    entryId?: string,
    entryImdbId?: string | null,
    allowAlias?: boolean,
  ) => boolean;
} {
  const { meta, authKey, imdbId, enabled } = params;
  const { isConnected: traktConnected } = useTrakt();
  const { isConnected: simklConnected } = useSimkl();
  const { isConnected: pmdbConnected } = usePublicMetaDb();
  const { settings } = useSettings();
  const watchedThresholdRatio =
    watchedThreshold(
      settings,
      meta.type === "anime" || /^(?:kitsu|mal|anilist|anidb):/.test(meta.id),
      85,
    ) / 100;
  useSyncExternalStore(subscribeManualWatched, manualWatchedVersion);
  const [traktWatched, setTraktWatched] = useState<Set<string>>(() => new Set());
  const [simklWatched, setSimklWatched] = useState<Set<string>>(() => new Set());
  const [pmdbWatched, setPmdbWatched] = useState<Set<string>>(() => new Set());
  const [stremioWatched, setStremioWatched] = useStateOf<Set<string>>(authKey, new Set());
  const [nuvioWatched, setNuvioWatched] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!enabled || !traktConnected) return;
    let cancelled = false;
    fetchWatchedKeySet()
      .then((s) => {
        if (!cancelled) setTraktWatched(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, traktConnected, meta.id]);

  useEffect(() => {
    if (!enabled || !simklConnected) return;
    let cancelled = false;
    loadSimklWatchedMap()
      .then((m) => {
        if (!cancelled) setSimklWatched(simklWatchedForId(m, imdbId, meta.id));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, simklConnected, imdbId, meta.id]);

  useEffect(() => {
    if (!enabled || !pmdbConnected) {
      setPmdbWatched(new Set());
      return;
    }
    let cancelled = false;
    const target = stremioIdToPmdbTarget(meta.id, undefined, "series");
    fetchPmdbWatchedKeySet(target ?? undefined)
      .then((s) => {
        if (!cancelled) setPmdbWatched(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, pmdbConnected, meta.id]);

  useEffect(() => {
    if (!enabled || !getNuvioAccountId() || !isNuvioProviderActive()) {
      setNuvioWatched(new Set());
      return;
    }
    const updateNuvio = () => {
      const slot = resolveNuvioProfileIndex();
      const records = readCachedWatchProgress(slot);
      const set = new Set<string>();
      for (const r of records) {
        const matches = r.content_id === meta.id || (imdbId && r.content_id === imdbId);
        if (matches && r.season != null && r.episode != null) {
          const ratio =
            r.progress_seconds && r.duration_seconds ? r.progress_seconds / r.duration_seconds : 0;
          if (ratio >= watchedThresholdRatio) {
            set.add(`${r.season}:${r.episode}`);
          }
        }
      }
      setNuvioWatched(set);
    };
    updateNuvio();
    for (const change of NUVIO_CHANGES) window.addEventListener(change, updateNuvio);
    return () => {
      for (const change of NUVIO_CHANGES) window.removeEventListener(change, updateNuvio);
    };
  }, [enabled, meta.id, imdbId, watchedThresholdRatio]);

  useEffect(() => {
    if (!enabled || !authKey || isNuvioProviderActive()) return;
    let cancelled = false;
    void (async () => {
      const item = await libraryGetOne(authKey, meta.id).catch(() => null);
      const watched = item?.state?.watched;
      if (!watched || cancelled) return;
      const full = await resolveMeta(authKey, "series", meta.id).catch(() => null);
      const keys = await decodeWatchedEpisodes(watched, full?.videos);
      if (!cancelled) setStremioWatched(keys);
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, authKey, meta.id]);

  const imdbKey = meta.id.startsWith("tt") ? meta.id : imdbId;
  const isNuvio = isNuvioProviderActive();
  const watchedFor = (
    ep: PlayEpisode,
    entryId: string = meta.id,
    entryImdbId: string | null = null,
    allowAlias = true,
  ): boolean => {
    const animePlayback = isAnimePlayback({
      meta: { id: entryId, type: meta.type },
      isAnime: meta.type === "anime",
      episode: { kitsuStreamId: ep.kitsuStreamId },
    });
    const sameEntry = entryId === meta.id;
    const entryImdb = entryImdbId ?? (sameEntry ? imdbKey : null);
    const read = (id: string, imdbId: string | null, entrySets: boolean) =>
      getEpisodeProgress(
        id,
        ep.season,
        ep.episode,
        null,
        imdbId,
        traktWatched,
        entrySets ? (isNuvio ? nuvioWatched : stremioWatched) : undefined,
        undefined,
        entrySets ? simklWatched : undefined,
        undefined,
        ep.imdbSeason,
        ep.imdbEpisode,
        entrySets ? pmdbWatched : undefined,
        ep.absoluteNumber,
        undefined,
        animePlayback,
      ).watched;
    if (isNuvio && sameEntry && nuvioWatched.has(`${ep.season}:${ep.episode}`)) {
      return true;
    }
    if (read(entryId, entryImdb, sameEntry)) return true;
    return allowAlias && !sameEntry ? read(meta.id, imdbKey, true) : false;
  };

  return { watchedFor };
}
