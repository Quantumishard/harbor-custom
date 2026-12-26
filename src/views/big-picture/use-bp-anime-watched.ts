import { useCallback, useEffect, useMemo, useState } from "react";
import { useAnilist } from "@/lib/anilist/provider";
import { loadAnilistWatchedMap } from "@/lib/anilist/watched-map";
import {
  loadSimklStatusMap,
  loadSimklWatchedMap,
  simklWatchedForId,
  statusForId,
  type WatchlistStatus,
} from "@/lib/simkl/list-status";
import { useSimkl } from "@/lib/simkl/provider";

const ANIME_ID = /^(kitsu|mal|anilist):/;

const NO_IDS: string[] = [];

export type BpAnimeWatched = {
  simklWatched: Map<string, Set<string>>;
  simklStatus: Map<string, WatchlistStatus>;
  anilistWatched: Map<string, Set<string>>;
  isAnimeWatched: (id: string) => boolean;
  simklConnected: boolean;
};

export function useBpAnimeWatched(ids: string[]): BpAnimeWatched {
  const { isConnected: simklConnected } = useSimkl();
  const [simklWatched, setSimklWatched] = useState<Map<string, Set<string>>>(() => new Map());
  const [simklStatus, setSimklStatus] = useState<Map<string, WatchlistStatus>>(() => new Map());
  const { isConnected, session } = useAnilist();
  const userId = isConnected ? session?.userId : undefined;
  const empty = useMemo(() => new Map<string, Set<string>>(), []);
  const [history, setHistory] = useState<{
    userId: number;
    entries: Map<string, Set<string>>;
  } | null>(null);

  useEffect(() => {
    if (!simklConnected) {
      setSimklWatched((prev) => (prev.size ? new Map() : prev));
      setSimklStatus((prev) => (prev.size ? new Map() : prev));
      return;
    }
    let cancelled = false;
    loadSimklWatchedMap()
      .then((m) => {
        if (!cancelled) setSimklWatched(m);
      })
      .catch(() => {});
    loadSimklStatusMap()
      .then((m) => {
        if (!cancelled) setSimklStatus(m);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [simklConnected]);

  // The caller grows this list as hero, picks and trending land, and most of
  // those passes add no anime id at all. Keying on the joined anime subset keeps
  // `wanted` identical across them, so the map is not rewalked for nothing.
  const wantedKey = useMemo(() => {
    if (userId == null) return "";
    const out = new Set<string>();
    for (const id of ids) if (ANIME_ID.test(id)) out.add(id);
    return [...out].sort().join("|");
  }, [userId, userId == null ? "" : ids.join("|")]);

  const wanted = useMemo(() => (wantedKey === "" ? NO_IDS : wantedKey.split("|")), [wantedKey]);

  useEffect(() => {
    if (userId == null || !wanted.length) {
      setHistory(null);
      return;
    }
    let cancelled = false;
    loadAnilistWatchedMap(wanted)
      .then((m) => {
        if (!cancelled) setHistory(m.size ? { userId, entries: m } : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, wanted]);

  // A new account must never inherit the previous account's watched filters.
  const anilistWatched =
    history && history.userId === userId && wanted.length ? history.entries : empty;

  const isAnimeWatched = useCallback(
    (id: string): boolean =>
      statusForId(simklStatus, id) === "completed" ||
      simklWatchedForId(simklWatched, id).size > 0 ||
      (anilistWatched.get(id)?.size ?? 0) > 0,
    [simklStatus, simklWatched, anilistWatched],
  );

  return { simklWatched, simklStatus, anilistWatched, isAnimeWatched, simklConnected };
}
