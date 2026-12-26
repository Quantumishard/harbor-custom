import { bpTmdbScope, recentBpHomeRows } from "./use-bp-catalog";
import { sceneHomeEnabled } from "@/lib/scene/scene-page";
import { usePinnedCatalogRows } from "@/views/home/hooks/use-pinned-rows";
import { useCallback, useEffect, useMemo, useState } from "react";
import { topMovies, topSeries, type Meta } from "@/lib/cinemeta";
import type { HomeRow } from "@/views/home/home-types";
import type { BpTileShape } from "./bp-tile";
import { useHideAnimeMetas, useHideAnimeRows } from "@/lib/anime-hide";
import { listPager } from "@/lib/list-pager";
import { useCollectionRowsForPage } from "@/lib/page-collection-rows";
import { applyPageRows, loadPageRows, orderedRowKeys } from "@/lib/page-rows";
import {
  CATALOG_REQUEST_TIMEOUT_MS,
  upsertOrdered,
  withoutRepeats,
  withTimeout,
} from "@/lib/progressive-rows";
import { recentFailures } from "@/lib/recent-failures";
import { useSettings } from "@/lib/settings";
import { useBpTop10Feed } from "./bp-top10-feed";
import { showSpecs } from "@/views/shows/show-specs";
import { movieSpecs } from "@/views/movies/movie-specs";

export type BpCatalogKind = "shows" | "movies";
export type BpCatalogPage = {
  rows: HomeRow[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
};

export type BpShowsPage = BpCatalogPage & {
  runtimeTitleKeys: ReadonlySet<string>;
};

export const BP_TOP10_ROW_KEY = "bp-top10";

const FALLBACK_ROW_CAP = 30;
const PAGINATE_THRESHOLD = 14;

type PageSpec = {
  key: string;
  title: string;
  fetcher: (page: number) => Promise<Meta[]>;
  noPaginate?: boolean;
};

type PageRow = HomeRow & { limit?: number };

const EMPTY: PageRow[] = [];
const NO_METAS: Meta[] = [];
/** The keys of pages that miss something, for as long as they are kept before a new try. */
const partial = recentFailures();
/**
 * A page that is not `whole` is drawn once more while the missing rows are asked for. `standIn` is
 * a page from Cinemeta in place of TMDB's.
 */
type Kept = { rows: PageRow[]; whole: boolean; standIn: boolean };
const cache = new Map<string, Kept>();

const FALLBACK_GENRES: Record<BpCatalogKind, string[]> = {
  shows: [
    "Drama",
    "Comedy",
    "Crime",
    "Sci-Fi",
    "Thriller",
    "Mystery",
    "Action",
    "Animation",
    "Adventure",
    "Fantasy",
    "Documentary",
    "Romance",
    "Horror",
  ],
  movies: [
    "Action",
    "Drama",
    "Comedy",
    "Sci-Fi",
    "Thriller",
    "Horror",
    "Romance",
    "Animation",
    "Adventure",
    "Crime",
    "Mystery",
    "Fantasy",
    "Documentary",
  ],
};

function metaType(kind: BpCatalogKind): "movie" | "series" {
  return kind === "shows" ? "series" : "movie";
}

function specsFor(kind: BpCatalogKind, key: string, region: string): PageSpec[] {
  return kind === "shows" ? showSpecs(key) : movieSpecs(key, region);
}

function specRow(kind: BpCatalogKind, spec: PageSpec, metas: Meta[]): HomeRow {
  return {
    key: spec.key,
    type: metaType(kind),
    name: spec.title,
    metas,
    page: 1,
    hasMore: !spec.noPaginate && metas.length >= PAGINATE_THRESHOLD,
    fetcher: spec.noPaginate ? undefined : spec.fetcher,
  };
}

async function buildFallback(kind: BpCatalogKind): Promise<PageRow[]> {
  const fetchTop = kind === "shows" ? topSeries : topMovies;
  const genres = FALLBACK_GENRES[kind];
  const [top, ...byGenre] = await Promise.all([
    withTimeout(fetchTop(), CATALOG_REQUEST_TIMEOUT_MS).catch(() => [] as Meta[]),
    ...genres.map((g) =>
      withTimeout(fetchTop(g), CATALOG_REQUEST_TIMEOUT_MS).catch(() => [] as Meta[]),
    ),
  ]);
  const type = metaType(kind);
  const paged = (list: Meta[]) => (kind === "movies" ? listPager(list) : undefined);
  const rows: PageRow[] = [];
  if (top.length > 0) {
    rows.push({
      key: "cinemeta-top",
      type,
      name: kind === "shows" ? "Top Series" : "Top Movies",
      metas: top,
      limit: FALLBACK_ROW_CAP,
      page: 1,
      hasMore: false,
      fetcher: paged(top),
    });
  }
  for (let i = 0; i < genres.length; i++) {
    if (byGenre[i].length === 0) continue;
    rows.push({
      key: `cinemeta-genre-${genres[i].toLowerCase().replace(/[^a-z]/g, "")}`,
      type,
      name: `Top ${genres[i]}`,
      metas: byGenre[i],
      limit: FALLBACK_ROW_CAP,
      page: 1,
      hasMore: false,
      fetcher: paged(byGenre[i]),
    });
  }
  return rows;
}

function useBuiltCatalog(kind: BpCatalogKind): {
  built: PageRow[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
} {
  const { settings } = useSettings();
  const tmdbKey = settings.tmdbKey;
  const region = settings.region;
  const batch = sceneHomeEnabled();
  const scope = batch && tmdbKey ? bpTmdbScope(settings) : "";
  const cacheKey = scope ? kind + scope : `${kind}:${tmdbKey}:${kind === "movies" ? region : ""}`;
  const primed = cache.get(cacheKey)?.rows ?? null;
  // Only these two live, unfiltered Home feeds match the tab requests.
  // Keep tab titles, pagination, deduplication and viewer filters downstream.
  const start = useMemo<HomeRow[]>(() => {
    if (!scope || cache.has(cacheKey)) return EMPTY;
    const home = recentBpHomeRows(scope);
    const ids =
      kind === "movies"
        ? ["tmdb-trending-movies", "tmdb-now-playing"]
        : ["tmdb-trending-tv", "tmdb-on-the-air"];
    const first = home.find((r) => r.key === ids[0]);
    const second = home.find((r) => r.key === ids[1]);
    if (!first?.metas.length || !second?.metas.length) return EMPTY;
    const specs = specsFor(kind, tmdbKey, region);
    if (
      specs[0]?.key !== "trending" ||
      specs[1]?.key !== (kind === "movies" ? "in-theaters" : "on-the-air")
    )
      return EMPTY;
    return [first, second].map((r, i) => specRow(kind, specs[i], structuredClone(r.metas)));
  }, [cacheKey, scope, kind, tmdbKey, region]);
  const [built, setBuilt] = useState<PageRow[]>(primed ?? start);
  const [loading, setLoading] = useState(!primed);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const hit = cache.get(cacheKey);
    setBuilt(hit?.rows ?? start);
    setLoading(!hit);
    setFailed(false);
    if (hit && (hit.whole || partial.has(cacheKey))) return;
    let cancelled = false;
    let acc: PageRow[] = hit && !hit.standIn ? hit.rows : start;

    const keep = (rows: PageRow[], whole: boolean, standIn = false) => {
      if (whole) partial.answered(cacheKey);
      else partial.add(cacheKey);
      cache.set(cacheKey, { rows, whole, standIn });
    };
    let deferred = 0;
    let publishTimer = 0;
    let published = acc.length;
    function publish() {
      window.clearTimeout(publishTimer);
      publishTimer = 0;
      published = acc.length;
      setBuilt(acc);
    }
    const commit = (next: PageRow[], leadingPair = false) => {
      acc = next;
      // The first two specs fill the viewport. A later genre can arrive
      // first, so allow a short grace period before painting it in their
      // place. A slow or unavailable provider must not delay the page.
      if (!batch || (!published && leadingPair)) publish();
      else if (!publishTimer && next.length) {
        // A cached opening pair can be navigable before a slower source
        // returns. Give the next two shelves time to fetch their posters.
        const delay = !published ? 180 : published < 4 ? 80 : 450;
        publishTimer = window.setTimeout(publish, delay);
      }
    };

    async function load() {
      if (tmdbKey) {
        const specs = specsFor(kind, tmdbKey, region);
        const order = specs.map((spec) => spec.key);
        // Give the first few Down presses the network slots, even when
        // Home supplied the first two rows. Keep the provider order for
        // deduplication and apply the viewer's ordering only for priority.
        const custom = batch ? loadPageRows(kind) : null;
        const opening = custom
          ? new Set([
              ...order.slice(0, 2),
              ...orderedRowKeys(order, custom)
                .filter((key) => !custom.hidden.includes(key))
                .slice(0, 6),
            ])
          : null;
        const later =
          opening && specs.length > opening.size
            ? new Promise<void>((resolve) => {
                deferred = window.setTimeout(resolve, 650);
              })
            : null;
        const there = new Set(acc.map((row) => row.key));
        const missing = specs.filter((spec) => !there.has(spec.key));
        let remaining = missing.filter((spec) => opening?.has(spec.key)).length;
        await Promise.allSettled(
          missing.map(async (spec) => {
            const near = opening?.has(spec.key);
            if (later && !near) {
              await later;
              if (cancelled) return;
            }
            try {
              const metas = await withTimeout(spec.fetcher(1), CATALOG_REQUEST_TIMEOUT_MS);
              if (cancelled || metas.length === 0) return;
              const rows = upsertOrdered(acc, specRow(kind, spec, metas), order);
              commit(rows, rows[0]?.key === order[0] && rows[1]?.key === order[1]);
            } finally {
              if (near && --remaining === 0 && !cancelled && publishTimer) publish();
            }
          }),
        );
        if (cancelled) return;
        if (acc.length > 0) {
          if (publishTimer) publish();
          keep(acc, acc.length === specs.length);
          setLoading(false);
          return;
        }
      }
      const fallback = await buildFallback(kind);
      if (cancelled) return;
      setLoading(false);
      // A build with nothing in it is not an answer. Caching it would pin the
      // failure screen for the rest of the session.
      if (fallback.length === 0) {
        if (hit) keep(hit.rows, false, hit.standIn);
        setFailed(!hit);
        return;
      }
      const whole = !tmdbKey && fallback.length === FALLBACK_GENRES[kind].length + 1;
      keep(fallback, whole, !!tmdbKey);
      setBuilt(fallback);
    }
    void load().catch(() => {
      if (cancelled) return;
      setFailed(true);
      setLoading(false);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(deferred);
      window.clearTimeout(publishTimer);
    };
  }, [cacheKey, kind, tmdbKey, region, attempt, start, batch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { built, loading, failed, retry };
}

export function useBpCatalogPage(kind: BpCatalogKind): BpCatalogPage {
  const { built, loading, failed, retry } = useBuiltCatalog(kind);
  const collections = useCollectionRowsForPage(kind);
  const pinnedRows = usePinnedCatalogRows(kind);
  const custom = useMemo(() => loadPageRows(kind), [kind]);
  const trending = useMemo(() => built.find((r) => r.key === "trending")?.metas ?? [], [built]);
  const trendingShown = useHideAnimeMetas(trending);
  const ranked = useMemo(() => {
    const top = trendingShown.slice(0, 10);
    return top.length >= 10 ? top : NO_METAS;
  }, [trendingShown]);
  useBpTop10Feed(ranked);

  const collectionRows = useMemo<HomeRow[]>(
    () =>
      collections
        .filter((c) => c.items.length > 0)
        .map((c) => ({
          key: `collection-${c.id}`,
          type: metaType(kind),
          name: c.name,
          metas: c.items.map((it) => ({
            id: it.id,
            type: it.type,
            name: it.name,
            poster: it.poster,
          })),
          page: 1,
          hasMore: false,
        })),
    [collections, kind],
  );

  // The spotlight follows the first visible item until focus moves. A
  // separate carousel would fetch and publish titles outside these rows.
  const rows = useMemo(() => {
    const specRows = withoutRepeats(
      built.filter((row) => row.key !== "trending" || ranked.length === 0),
      custom,
      ranked,
    );
    const titled = [...pinnedRows, ...collectionRows, ...specRows].map((r) => ({
      ...r,
      title: r.name,
    }));
    const ordered = applyPageRows(titled, custom, false).map(({ title, ...rest }) => ({
      ...rest,
      name: title,
    }));
    if (ranked.length === 0) return ordered;
    const top: HomeRow = {
      key: BP_TOP10_ROW_KEY,
      type: metaType(kind),
      name: kind === "shows" ? "Top 10 Series Today" : "Top 10 Movies Today",
      metas: ranked,
      page: 1,
      hasMore: false,
    };
    return [top, ...ordered];
  }, [built, ranked, pinnedRows, collectionRows, custom, kind]);

  return { rows: useHideAnimeRows(rows), loading, failed, retry };
}

export function useBpShows(): BpShowsPage {
  const page = useBpCatalogPage("shows");
  const custom = useMemo(() => loadPageRows("shows"), []);
  const runtimeTitleKeys = useMemo(
    () =>
      new Set(
        page.rows
          .filter(
            (row) =>
              row.key.startsWith("collection-") ||
              row.sourceRow != null ||
              custom.renamed[row.key] != null,
          )
          .map((row) => row.key),
      ),
    [page.rows, custom],
  );

  return { ...page, runtimeTitleKeys };
}

/**
 * The ranked row is ranked by STRUCTURE, not by preference.
 *
 * bp-row's bpRowShape answers "rank" only for a row key the user put in
 * settings.homeRows.numerals, and the only UI that writes that set is desktop's
 * home row edit mode. Big Picture exposes nothing for it, so on a television the
 * numbered row could never appear however the page was built. This row is built
 * by useBpCatalogPage, is always exactly ten, and is titled Top 10, so it does
 * not ask.
 *
 * Do NOT "fix" the general case by teaching Big Picture to write
 * settings.homeRows.numerals. That set is desktop's per-row opt-in and a TV
 * write syncs back and reshapes the user's desktop home.
 */
export function bpCatalogShape(row: HomeRow): BpTileShape {
  return row.key === BP_TOP10_ROW_KEY ? "rank" : "poster";
}
