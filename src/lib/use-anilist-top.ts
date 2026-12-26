import { useCallback, useEffect, useState } from "react";
import { fetchAnilistTopAnime, fetchAnilistTrendingAnime } from "@/lib/anilist/browse";
import { createBrowseCache, type BrowseKey } from "@/lib/anilist/browse-cache";
import type { Meta } from "@/lib/cinemeta";

const browse = createBrowseCache((key) =>
  key === "top" ? fetchAnilistTopAnime(100) : fetchAnilistTrendingAnime(40),
);

function initialBrowseState(key: BrowseKey) {
  const hit = browse.fresh(key);
  return { metas: hit ?? browse.peek(key), loading: !hit, error: false };
}

export function useAnilistBrowseState(key: BrowseKey, active = true) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const [state, setState] = useState(() => initialBrowseState(key));
  useEffect(() => {
    if (!active) return;
    const next = initialBrowseState(key);
    setState((previous) =>
      !previous.error &&
      previous.loading === next.loading &&
      (previous.metas === next.metas || (!previous.metas.length && !next.metas.length))
        ? previous
        : next,
    );
    if (!next.loading) return;
    let cancelled = false;
    browse
      .load(key)
      .then((metas) => {
        if (!cancelled) setState({ metas, loading: false, error: false });
      })
      .catch(() => {
        if (!cancelled) setState((previous) => ({ ...previous, loading: false, error: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [key, active, attempt]);
  return { ...state, retry };
}

export function useAnilistTop(): Meta[] {
  return useAnilistBrowseState("top").metas;
}
export function useAnilistTrending(): Meta[] {
  return useAnilistBrowseState("trending").metas;
}
