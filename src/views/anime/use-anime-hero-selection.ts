import { useEffect, useRef, useState } from "react";
import type { AnimeFilterOpts } from "@/lib/anime-filter";
import { fetchHostedHero, peekHostedHero, type HostedHeroItem } from "@/lib/anime-hosted-hero";
import type { Meta } from "@/lib/cinemeta";
import { SPECS, type RowState } from "./anime-rows";
import {
  buildHeroSelection,
  buildHostedHero,
  cacheHero,
  isHeroCacheFresh,
  readCachedHero,
  resolveHeroSlides,
  upgradeHeroArtFromStatic,
  type HeroBuilt,
} from "./hero-build";

function randomSeed() {
  return Math.floor(Math.random() * 0x7fffffff);
}

function pickHosted(items: HostedHeroItem[] | null, seed: number, filters: AnimeFilterOpts) {
  if (!items || items.length < 3) return null;
  const pick = buildHostedHero(items, seed, filters);
  return pick.metas.length >= 3 ? pick : null;
}

function emptyHero(): HeroBuilt {
  return { metas: [], trending: {} };
}

// Standard reshuffles on each activation. Big Picture keeps its billboard
// until the cached selection expires. Both can use hosted art on first paint.
// `missing`: every list has answered, and none of them could fill the hero. A new `attempt` asks again.
export function useAnimeHeroSelection(
  rows: Record<string, RowState>,
  trending: Meta[],
  filters: AnimeFilterOpts,
  tmdbKey: string,
  refreshOnActive?: boolean,
  { attempt = 0, trendingLoading = false }: { attempt?: number; trendingLoading?: boolean } = {},
) {
  const active = refreshOnActive !== false;
  const signature = `${filters.excludeOrigins.join(",")}|${filters.hideWatched}`;
  const [hosted, setHosted] = useState(peekHostedHero);
  const [initial] = useState(() => {
    const seed = randomSeed();
    const cached = readCachedHero(signature);
    const fresh = !!cached && isHeroCacheFresh(signature);
    const pick = refreshOnActive || !fresh ? pickHosted(hosted, seed, filters) : null;
    return { seed, pick, fresh, hero: pick ?? cached ?? emptyHero() };
  });
  const [hero, setHero] = useState(initial.hero);
  const request = useRef<{
    signature: string;
    seed: number;
    tried: HostedHeroItem[] | null;
    resolved: boolean;
    loading: boolean;
  } | null>(null);
  const wasActive = useRef(false);
  const [missing, setMissing] = useState(false);
  const [hostedAsked, setHostedAsked] = useState(-1);
  const listsIn =
    hostedAsked === attempt && !trendingLoading && SPECS.every((s) => rows[s.key]?.ready);
  const listsInRef = useRef(listsIn);
  listsInRef.current = listsIn;

  useEffect(() => setMissing(false), [attempt]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void fetchHostedHero()
      .then((items) => {
        if (!cancelled && items) setHosted(items);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setHostedAsked(attempt);
      });
    return () => {
      cancelled = true;
    };
  }, [active, attempt]);

  useEffect(
    () => () => {
      request.current = null;
    },
    [],
  );

  useEffect(() => {
    const previous = request.current;
    const changed = previous && previous.signature !== signature;
    const refresh = previous && refreshOnActive && !wasActive.current;
    wasActive.current = active;
    if (!previous || changed || refresh) {
      request.current = {
        signature,
        seed: previous ? randomSeed() : initial.seed,
        tried: null,
        resolved: !previous && initial.fresh && !initial.pick,
        loading: false,
      };
    }
    const current = request.current!;
    if (current.resolved) return;
    function publish(next: HeroBuilt) {
      if (request.current !== current) return;
      current.resolved = true;
      setHero(next);
      cacheHero(next, signature);
    }
    if (hosted && current.tried !== hosted) {
      current.tried = hosted;
      const pick = previous ? pickHosted(hosted, current.seed, filters) : initial.pick;
      if (pick) {
        // A hosted response supersedes any provider fallback in progress.
        current.loading = false;
        publish(pick);
        void upgradeHeroArtFromStatic(pick).then((upgraded) => {
          if (upgraded !== pick) publish(upgraded);
        });
        return;
      }
    }
    if (changed) {
      setHero(emptyHero());
      setMissing(false);
    }
    if (current.loading || (!trending.length && SPECS.filter((s) => rows[s.key]?.ready).length < 2))
      return;
    const built = buildHeroSelection(rows, current.seed, filters, trending);
    if (built.metas.length < 3) {
      if (listsIn) setMissing(true);
      return;
    }
    current.loading = true;
    void resolveHeroSlides(tmdbKey, built, filters, (resolved) => {
      if (current.loading && resolved.metas.length) publish(resolved);
    })
      .catch(() => {})
      .finally(() => {
        current.loading = false;
        if (request.current === current && !current.resolved && listsInRef.current)
          setMissing(true);
      });
  }, [
    active,
    refreshOnActive,
    signature,
    initial,
    hosted,
    filters,
    rows,
    trending,
    tmdbKey,
    listsIn,
  ]);

  return { hero, hosted, missing };
}
