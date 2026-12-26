import { usePinnedCatalogRows } from "./home/hooks/use-pinned-rows";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackToTop } from "@/components/back-to-top";
import { CatalogRows, MAX_PER_ROW } from "@/components/catalog/catalog-rows";
import { CatalogCustomizeBar } from "@/components/catalog/customize-bar";
import { CinemaHero } from "@/components/cinema-hero";
import { NothingCame } from "@/components/nothing-came";
import { ScrollRootContext } from "@/components/row";
import { TmdbNudge } from "@/components/nudge";
import { blackAndWhitePage } from "@/lib/black-and-white";
import type { Meta } from "@/lib/cinemeta";
import { loadCatalogShelves } from "@/lib/cinemeta-catalog";
import { useHideAnimeMetas } from "@/lib/anime-hide";
import { recentlyPlayed } from "@/lib/playback-history";
import { useT } from "@/lib/i18n";
import { listPager } from "@/lib/list-pager";
import {
  CATALOG_REQUEST_TIMEOUT_MS,
  upsertOrdered,
  withoutRepeats,
  withTimeout,
} from "@/lib/progressive-rows";
import {
  hasPageRowChanges,
  PAGE_HERO,
  resetPageRows,
  togglePageRowHidden,
  usePageRows,
} from "@/lib/page-rows";
import { SectionEditBar } from "@/components/catalog/section-edit-bar";
import { useTmdbPageSettings } from "@/lib/tmdb-page-settings";
import { useScrollMemory } from "@/lib/view";
import { useCollectionRowsForPage } from "@/lib/page-collection-rows";
import { buildMovieHero, HERO_POOL_TARGET, movieSpecs, rotateDaily } from "./movies/movie-specs";

// A stable array so memoizing CatalogRows is not defeated by a fresh literal on every render.
const MOVIE_RERUN_KEYS = ["coming-soon"];

type MovieRow = {
  key: string;
  title: string;
  metas: Meta[];
  limit?: number;
  page: number;
  hasMore: boolean;
  fetcher?: (page: number) => Promise<Meta[]>;
  variant?: "rank";
};

export function Movies({ active = true }: { active?: boolean }) {
  const settings = useTmdbPageSettings();
  const t = useT();
  const pageRows = usePageRows("movies");
  const [reload, setReload] = useState(0);
  const [settled, setSettled] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hero, setHero] = useState<Meta[]>([]);
  const [rows, setRows] = useState<MovieRow[]>([]);
  const rowsRef = useRef<MovieRow[]>([]);
  const loadingRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  useScrollMemory("movies", scrollRef, active, false, { rowsArriveLater: true });

  useEffect(() => {
    setHero([]);
    setRows([]);
  }, [settings.tmdbKey, settings.region]);

  useEffect(() => {
    let cancelled = false;
    setSettled(false);
    setFailed(false);
    let heroRequest: Promise<void> | undefined;
    (async () => {
      const seen = recentlyPlayed();
      if (settings.tmdbKey) {
        const specs = movieSpecs(settings.tmdbKey, settings.region);
        const order = specs.map((spec) => spec.key);
        heroRequest = withTimeout(
          buildMovieHero(settings.tmdbKey, seen),
          CATALOG_REQUEST_TIMEOUT_MS,
        )
          .then((heroPool) => {
            if (!cancelled && heroPool.length) setHero(heroPool);
          })
          .catch(() => {});
        const results = await Promise.allSettled(
          specs.map(async (spec) => {
            const metas = await withTimeout(spec.fetcher(1), CATALOG_REQUEST_TIMEOUT_MS);
            if (cancelled || metas.length === 0) return false;
            const row: MovieRow = {
              key: spec.key,
              title: spec.title,
              metas,
              page: 1,
              hasMore: !spec.noPaginate && metas.length >= 14,
              fetcher: spec.noPaginate ? undefined : spec.fetcher,
            };
            startTransition(() => setRows((current) => upsertOrdered(current, row, order)));
            // This one ships with Harbor, so it says nothing about the server.
            return spec.fetcher !== blackAndWhitePage;
          }),
        );
        if (cancelled) return;
        if (results.some((result) => result.status === "fulfilled" && result.value)) return;
      }
      const genreList = [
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
      ];
      const { top, byGenre, failed: unavailable } = await loadCatalogShelves("movie", genreList);
      if (cancelled) return;
      setFailed(unavailable);
      const slides = rotateDaily(
        top.filter((m) => m.background),
        HERO_POOL_TARGET,
        seen,
      );
      if (slides.length) setHero(slides);
      const built: MovieRow[] = [
        {
          key: "cinemeta-top",
          title: "Top Movies",
          metas: top,
          limit: MAX_PER_ROW,
          page: 1,
          hasMore: false,
          fetcher: listPager(top),
        },
      ];
      for (let i = 0; i < genreList.length; i++) {
        if (byGenre[i].length === 0) continue;
        built.push({
          key: `cinemeta-genre-${genreList[i].toLowerCase().replace(/[^a-z]/g, "")}`,
          title: `Top ${genreList[i]}`,
          metas: byGenre[i],
          limit: MAX_PER_ROW,
          page: 1,
          hasMore: false,
          fetcher: listPager(byGenre[i]),
        });
      }
      built.push({
        key: "black-and-white",
        title: "In Black and White",
        metas: await blackAndWhitePage(1),
        page: 1,
        hasMore: false,
        fetcher: blackAndWhitePage,
      });
      if (!cancelled) startTransition(() => setRows(built));
    })()
      .catch((error) => {
        console.error(error);
        if (!cancelled) setFailed(true);
      })
      .finally(async () => {
        await heroRequest;
        if (!cancelled) startTransition(() => setSettled(true));
      });
    return () => {
      cancelled = true;
    };
  }, [settings.tmdbKey, settings.region, reload]);

  const loadMore = useCallback((rowKey: string) => {
    if (loadingRef.current.has(rowKey)) return;
    const row = rowsRef.current.find((r) => r.key === rowKey);
    if (!row || !row.fetcher || !row.hasMore || row.metas.length >= MAX_PER_ROW) return;
    loadingRef.current.add(rowKey);
    const next = row.page + 1;
    return row
      .fetcher(next)
      .then((more) => {
        setRows((rs) =>
          rs.map((r) => {
            if (r.key !== rowKey) return r;
            const ids = new Set(r.metas.map((m) => m.id));
            const fresh = more.filter((m) => !ids.has(m.id));
            const combined = [...r.metas, ...fresh];
            const reachedCap = combined.length >= MAX_PER_ROW;
            return {
              ...r,
              metas: reachedCap ? combined.slice(0, MAX_PER_ROW) : combined,
              page: next,
              hasMore: !reachedCap && more.length > 0,
            };
          }),
        );
      })
      .catch(() => {})
      .finally(() => {
        loadingRef.current.delete(rowKey);
      });
  }, []);

  const shownHero = useHideAnimeMetas(hero);
  const trendingMetas = useMemo(() => rows.find((r) => r.key === "trending")?.metas ?? [], [rows]);
  const shownTrending = useHideAnimeMetas(trendingMetas);
  const top10 = useMemo(() => shownTrending.slice(0, 10), [shownTrending]);

  const restRows = useMemo(() => {
    const { custom } = pageRows;
    return withoutRepeats(
      rows.filter((r) => r.key !== "trending" || top10.length === 0),
      custom,
      custom.hidden.includes("top10") ? hero : [...hero, ...top10],
    );
  }, [rows, hero, top10, pageRows.custom]);

  const movieCollections = useCollectionRowsForPage("movies");
  const collectionRows = useMemo<MovieRow[]>(
    () =>
      movieCollections
        .filter((c) => c.items.length > 0)
        .map((c) => ({
          key: `collection-${c.id}`,
          title: c.name,
          metas: c.items.map((it) => ({
            id: it.id,
            type: it.type,
            name: it.name,
            poster: it.poster,
          })),
          page: 1,
          hasMore: false,
        })),
    [movieCollections],
  );
  const pinnedRows = usePinnedCatalogRows("movies");
  const allRestRows = useMemo(
    () => [
      ...pinnedRows.map((row) => ({ ...row, title: row.name })),
      ...collectionRows,
      ...restRows,
    ],
    [pinnedRows, collectionRows, restRows],
  );
  const catalogRows = useMemo<MovieRow[]>(() => {
    if (top10.length < 10) return allRestRows;
    const trending = rows.find((r) => r.key === "trending");
    return [
      {
        key: "top10",
        title: "Top 10 Movies Today",
        metas: top10.slice(0, 10),
        page: 1,
        hasMore: false,
        fetcher: trending?.fetcher,
        variant: "rank",
      },
      ...allRestRows,
    ];
  }, [top10, rows, allRestRows]);

  const heroHidden = pageRows.custom.hidden.includes(PAGE_HERO);
  const showHero = !heroHidden && (!settled || shownHero.length > 0);
  return (
    <main
      data-catalog-page
      ref={scrollRef}
      className="relative h-full overflow-y-auto overflow-x-hidden bg-canvas"
    >
      <ScrollRootContext.Provider value={scrollRef}>
        {showHero && <CinemaHero slides={shownHero} eyebrow={t("Featured tonight")} />}
        <div
          className={`relative flex w-full flex-col gap-12 px-12 pb-32 ${showHero ? "pt-12" : "pt-32"}`}
        >
          <CatalogCustomizeBar
            editMode={pageRows.editMode}
            hasChanges={hasPageRowChanges(pageRows.custom)}
            onToggleEdit={() => pageRows.setEditMode((v) => !v)}
            onReset={() => pageRows.persist(resetPageRows())}
          />
          {pageRows.editMode && (
            <SectionEditBar
              name={t("Featured hero")}
              hidden={heroHidden}
              onToggle={() => pageRows.persist(togglePageRowHidden(pageRows.custom, PAGE_HERO))}
            />
          )}
          {!settings.tmdbKey && <TmdbNudge />}
          {settled && failed && (
            <NothingCame
              title={t("Couldn't load movies")}
              onRetry={() => setReload((n) => n + 1)}
            />
          )}
          <CatalogRows
            rows={catalogRows}
            editMode={pageRows.editMode}
            custom={pageRows.custom}
            onPersist={pageRows.persist}
            scrollPrefix="movies"
            onLoadMore={loadMore}
            flagRerunKeys={MOVIE_RERUN_KEYS}
          />
        </div>
        <BackToTop scrollRef={scrollRef} />
      </ScrollRootContext.Provider>
    </main>
  );
}
