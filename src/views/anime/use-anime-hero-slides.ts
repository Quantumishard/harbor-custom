import { useEffect, useMemo, useState } from "react";
import { animeFilter, type AnimeFilterOpts } from "@/lib/anime-filter";
import { peekHostedHero } from "@/lib/anime-hosted-hero";
import type { Meta } from "@/lib/cinemeta";
import { fetchMalHeroList, type MalHeroItem } from "@/lib/mal-hero";
import { isTvBuild } from "@/lib/platform";
import { animeFranchiseKey } from "@/lib/providers/jikan";
import {
  ensureStaticHeroArt,
  peekStaticHeroArt,
  staticHeroPool,
} from "@/lib/providers/anime-hero-art-static";

function frontSlides(metas: Meta[], opts: AnimeFilterOpts): Meta[] {
  const isWatched = opts.isWatched;
  if (!opts.hideWatched || !isWatched) return metas;
  const unwatched = metas.filter((m) => !isWatched(m.id));
  return unwatched.length > 0 ? unwatched : metas;
}

function malHeroMeta(it: MalHeroItem): Meta | null {
  const art = peekStaticHeroArt(it.id, it.format === "MOVIE" ? "movie" : "tv");
  if (!art?.bg) return null;
  return {
    id: it.id,
    type: it.format === "MOVIE" ? "movie" : "series",
    name: it.name,
    description: it.description,
    background: art.bg,
    logo: art.logo ?? undefined,
    poster: it.poster,
    releaseInfo: it.year,
    imdbRating: it.rating,
    animeFormat: it.format,
    source: "MyAnimeList",
  } as Meta;
}

// MAL titles are spread through the static pool rather than appended, so the
// rotation does not open with a long unbroken run from one source.
function interleave(bulk: Meta[], mal: Meta[]): Meta[] {
  if (mal.length === 0) return bulk;
  const step = Math.max(3, Math.floor(bulk.length / mal.length));
  const out: Meta[] = [];
  let at = 0;
  for (let i = 0; i < bulk.length; i += 1) {
    out.push(bulk[i]);
    if (at < mal.length && (i + 1) % step === 0) out.push(mal[at++]);
  }
  while (at < mal.length) out.push(mal[at++]);
  return out;
}

function* extendSlides(
  front: Meta[],
  filterOpts: AnimeFilterOpts,
  malExtra: MalHeroItem[],
): Generator<void, Meta[]> {
  const seenBg = new Set(front.map((m) => m.background));
  const seenFr = new Set(front.filter((m) => m.name).map((m) => animeFranchiseKey(m.name)));
  const keep = animeFilter(filterOpts);
  const consider = (m: Meta): boolean => {
    if (seenBg.has(m.background) || !keep(m)) return false;
    const fr = m.name ? animeFranchiseKey(m.name) : "";
    if (fr && seenFr.has(fr)) return false;
    seenBg.add(m.background);
    if (fr) seenFr.add(fr);
    return true;
  };
  const malPool: Meta[] = [];
  for (const m of peekHostedHero() ?? []) {
    yield;
    if (m.source === "MyAnimeList" && consider(m)) malPool.push(m);
  }
  for (const it of malExtra) {
    yield;
    const m = malHeroMeta(it);
    if (m && consider(m)) malPool.push(m);
  }
  const bulk: Meta[] = [];
  for (const m of yield* staticHeroPool()) {
    yield;
    if (consider(m)) bulk.push(m);
  }
  return [...front, ...interleave(bulk, malPool)];
}

// Standard rotates the full pool. Big Picture only needs the first usable
// backdrop, preferring a logo, before focus takes over.
export function useAnimeHeroSlides(
  metas: Meta[],
  opts: AnimeFilterOpts,
  active: boolean,
  lead?: { hasHostedBackground: boolean },
) {
  const single = !!lead;
  const defer = isTvBuild();
  const [malExtra, setMalExtra] = useState<MalHeroItem[]>([]);
  const [poolReady, setPoolReady] = useState(false);
  const prepareArt = active || single;
  useEffect(() => {
    if (!prepareArt || poolReady) return;
    let cancelled = false;
    void ensureStaticHeroArt().then(() => {
      if (!cancelled) setPoolReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [prepareArt, poolReady]);

  useEffect(() => {
    if (!active || malExtra.length) return;
    let cancelled = false;
    const supplement = () => {
      void fetchMalHeroList()
        .then((items) => {
          if (!cancelled && items.length) setMalExtra(items);
        })
        .catch(() => {});
    };
    // A cache miss crawls eleven MAL pages. Leave the bridge to visible
    // artwork first, then fill the rotation before its first automatic step.
    let timer: number | undefined;
    if (single || defer) timer = window.setTimeout(supplement, 10000);
    else supplement();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [active, malExtra.length, single, defer]);
  const hasHostedLead = lead?.hasHostedBackground;
  const front = useMemo(() => frontSlides(metas, opts), [metas, opts]);
  const request = useMemo(() => {
    if (!front.length || hasHostedLead || (single && front.some((m) => m.background && m.logo)))
      return null;
    return { front, opts, malExtra, poolReady };
  }, [front, opts, malExtra, poolReady, hasHostedLead, single]);
  const immediate = useMemo(() => {
    if (!request || defer) return front;
    const work = extendSlides(request.front, request.opts, request.malExtra);
    let result = work.next();
    while (!result.done) result = work.next();
    return result.value;
  }, [request, defer, front]);
  const [completed, setCompleted] = useState<{ request: typeof request; slides: Meta[] } | null>(
    null,
  );
  useEffect(() => {
    if (!defer || !request) return;
    const work = extendSlides(request.front, request.opts, request.malExtra);
    let handle: number;
    const idle = typeof requestIdleCallback === "function";
    function advance(deadline?: IdleDeadline) {
      const end = performance.now() + 3;
      do {
        const step = work.next();
        if (step.done) {
          setCompleted({ request, slides: step.value });
          return;
        }
      } while (performance.now() < end && (!deadline || deadline.timeRemaining() > 1));
      schedule();
    }
    function schedule() {
      handle = idle
        ? requestIdleCallback(advance, { timeout: 120 })
        : window.setTimeout(advance, 8);
    }
    schedule();
    return () => {
      if (idle) cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [request, defer]);
  return completed && request === completed.request ? completed.slides : immediate;
}
