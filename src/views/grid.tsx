import { rankingProgress, catalogSorts } from "@/lib/catalog-ranking";
import { browseFetcher } from "@/lib/catalog-browse";
import { CatalogTitleSearch } from "@/components/catalog-title-search";
import { catalogGenres, genreChoices } from "@/lib/catalog-genres";
import { useMemo, useEffect, useRef, useState } from "react";
import { ArrowLeft, ListFilter } from "lucide-react";
import { Dropdown } from "@/components/dropdown";
import { BackToTop } from "@/components/back-to-top";
import { PickCard } from "@/components/pick-card";
import { TV_CARD_MIN } from "@/components/row";
import type { Meta } from "@/lib/cinemeta";
import { useT } from "@/lib/i18n";
import { layoutHasGlobalBack } from "@/lib/theme";
import { useSettings } from "@/lib/settings";
import { useScrollMemory, useView, type GridSpec } from "@/lib/view";

const PAGE_CAP = 40;

export function GridView({ grid, active = true }: { grid: GridSpec; active?: boolean }) {
  const { goBack } = useView();
  const { settings } = useSettings();
  const t = useT();
  const scrollRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [metas, setMetas] = useState<Meta[]>(grid.initial ?? []);
  const [filterValue, setFilterValue] = useState(grid.filter?.initialValue ?? "");

  const [genre, setGenre] = useState("");
  const choices = useMemo(() => genreChoices(metas), [metas]);
  const visible = useMemo(
    () =>
      genre
        ? metas.filter((meta) =>
            catalogGenres(meta).some((label) => label.toLowerCase() === genre.toLowerCase()),
          )
        : metas,
    [metas, genre],
  );
  const filterOption = grid.filter?.options.find((option) => option.value === filterValue);
  const [naturalFetcher, setNaturalFetcher] = useState<GridSpec["fetcher"] | null>(null);

  const [sort, setSort] = useState("");
  const catalog = grid.naturalCatalog;
  const sortable = catalog?.id.startsWith("tmdb.");
  const [activeSort, setActiveSort] = useState("");
  const [checked, setChecked] = useState(0);
  const [sortFailed, setSortFailed] = useState(false);
  const [sortRetry, setSortRetry] = useState(0);
  const preparing = sort !== activeSort;
  const sortedFetcher = useMemo(
    () =>
      activeSort && catalog ? browseFetcher(catalog, filterValue || null, activeSort) : undefined,
    [catalog, filterValue, activeSort],
  );
  const fetcher = naturalFetcher ?? sortedFetcher ?? filterOption?.fetcher ?? grid.fetcher;
  const selection = catalogSorts.find((option) => option.value === sort);
  const pageLimit = grid.pageLimit ?? (naturalFetcher || sortable ? 1000 : PAGE_CAP);

  const initialPage =
    filterOption?.initialPage ??
    grid.initialPage ??
    ((filterOption?.initial ?? grid.initial)?.length ? 1 : 0);

  const [page, setPage] = useState(initialPage);
  const [done, setDone] = useState(initialPage >= pageLimit);

  // Preview seeds are not complete pages. Provider offsets count raw results,
  // including duplicates, rather than the number of visible cards.
  const loadedRef = useRef(
    initialPage === 0 ? 0 : ((filterOption?.initial ?? grid.initial)?.length ?? 0),
  );
  const loadingRef = useRef(false);
  const [loadError, setLoadError] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);

  const changeFilter = (value: string, nextSort = sort) => {
    setSort(nextSort);
    setActiveSort("");
    setChecked(0);
    setSortFailed(false);
    const option = grid.filter?.options.find((candidate) => candidate.value === value);
    const initial = nextSort ? [] : (option?.initial ?? []);
    const nextInitialPage = nextSort ? 0 : (option?.initialPage ?? (initial.length > 0 ? 1 : 0));

    loadingRef.current = false;
    loadedRef.current = nextInitialPage === 0 ? 0 : initial.length;

    setNaturalFetcher(null);
    setFilterValue(value);
    setMetas(initial);
    setPage(nextInitialPage);
    setDone(nextInitialPage >= pageLimit);
    setLoadError(false);

    scrollRef.current?.scrollTo({ top: 0 });
  };
  useScrollMemory(`grid:${grid.title}`, scrollRef, active);

  // Keep the current grid browsable while the server prepares the first
  // ordered page. Replace it atomically and continue at its actual offset.
  useEffect(() => {
    if (!active || !preparing || !sort || !catalog) return;
    let cancelled = false;
    let timer: number | undefined;
    const load = browseFetcher(catalog, filterValue || null, sort);
    const first = async () => {
      try {
        const batch = await load(1, 0);
        if (cancelled) return;
        setNaturalFetcher(null);
        setMetas(batch);
        setActiveSort(sort);
        setPage(1);
        loadedRef.current = batch.length;
        loadingRef.current = false;
        setDone(!batch.length);
        setLoadError(false);
        setSortFailed(false);
        scrollRef.current?.scrollTo({ top: 0 });
      } catch (error) {
        if (cancelled) return;
        const count = rankingProgress(error);
        if (count === undefined) {
          setSortFailed(true);
          return;
        }
        setChecked(count);
        timer = window.setTimeout(first, 1800);
      }
    };
    void first();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, preparing, catalog, filterValue, sort, sortRetry]);

  useEffect(() => {
    if (done || loadError || !active) return;
    loadingRef.current = false;
    const el = sentinelRef.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || loadingRef.current) return;
        loadingRef.current = true;
        const next = page + 1;
        const loadPage = async () => {
          for (let attempt = 0; ; attempt++) {
            try {
              return await fetcher(next, loadedRef.current);
            } catch (error) {
              if (cancelled) throw error;
              if (rankingProgress(error) !== undefined) {
                await new Promise((resolve) => window.setTimeout(resolve, 1800));
                if (cancelled) throw error;
                attempt--;
                continue;
              }
              if (attempt >= 2) throw error;
              await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
              if (cancelled) throw error;
            }
          }
        };
        loadPage()
          .then((batch) => {
            if (cancelled) return;
            setPage(next);
            loadedRef.current += batch.length;
            if (batch.length === 0 || next >= pageLimit) setDone(true);
            const seen = new Set(metas.map((m) => m.id));
            const fresh = batch.filter((m) => {
              if (seen.has(m.id)) return false;
              seen.add(m.id);
              return true;
            });
            if (sortable && !fresh.length && page > 0) setDone(true);
            if (fresh.length > 0) setMetas((prev) => [...prev, ...fresh]);
          })
          .catch(() => {
            if (!cancelled) setLoadError(true);
          })
          .finally(() => {
            if (!cancelled) loadingRef.current = false;
          });
      },
      { rootMargin: "900px 0px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [fetcher, page, pageLimit, sortable, done, metas, loadError, retryVersion, active]);

  const hero = grid.kidsHero;
  const bgArt = metas.find((m) => m.background)?.background?.replace("/t/p/w780/", "/t/p/w1280/");

  const gridTemplateColumns = `repeat(auto-fill, minmax(${
    settings.rowCardStyle === "tv" && !hero ? TV_CARD_MIN : 150
  }px, 1fr))`;
  const gridClass = "grid gap-x-4 gap-y-8";
  const body = (
    <>
      <div data-mobile-grid-posters className={gridClass} style={{ gridTemplateColumns }}>
        {visible.map((m, i) => (
          <PickCard key={`${m.id}-${i}`} meta={m} kids={!!hero} />
        ))}
      </div>
      {!done && (
        <div ref={sentinelRef} className="h-24 text-center text-ink-subtle">
          {!loadError && (genre ? "Looking for more matches…" : sort ? "Loading titles…" : null)}
        </div>
      )}
      {loadError && (
        <button
          type="button"
          onClick={() => {
            setLoadError(false);
            setRetryVersion((n) => n + 1);
          }}
          className="self-center rounded-full bg-elevated px-5 py-2 text-ink"
        >
          {t("Retry")}
        </button>
      )}
      {done &&
        visible.length === 0 &&
        (hero ? (
          <div className="flex flex-col items-center gap-3 py-24 text-center">
            <img
              src="/kids/doodles/lilpurpocto.png"
              alt=""
              draggable={false}
              className="h-20 w-auto opacity-80"
            />
            <p className="font-display text-[24px] font-bold text-[#0e3a43]">
              {t("Nothing here yet!")}
            </p>
          </div>
        ) : (
          <p className="py-20 text-center text-[14px] text-ink-subtle">{t("Nothing here yet.")}</p>
        ))}
    </>
  );

  return (
    <main ref={scrollRef} className="absolute inset-0 z-30 overflow-y-auto bg-canvas">
      {hero ? (
        <>
          <section className="relative h-[66vh] min-h-[460px] w-full overflow-hidden">
            {bgArt ? (
              <img
                src={bgArt}
                alt=""
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div className={`absolute inset-0 bg-gradient-to-br ${hero.grad}`} />
            )}
            <div
              className={`pointer-events-none absolute inset-0 bg-gradient-to-tr ${hero.grad} opacity-25 mix-blend-overlay`}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-canvas via-canvas/35 to-transparent" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/45 via-black/10 to-transparent" />
            <img
              src={hero.art}
              alt=""
              draggable={false}
              className="pointer-events-none absolute bottom-0 end-0 h-[56%] w-auto max-w-[30%] object-contain object-bottom drop-shadow-[0_14px_28px_rgba(0,0,0,0.4)]"
            />
            <div className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-2 px-12 pb-9">
              <h1 className="max-w-[62%] font-display text-[clamp(46px,7vw,88px)] font-extrabold leading-[0.92] tracking-tight text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.7)]">
                {hero.name}
              </h1>
              <p className="text-[18px] font-extrabold text-white/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]">
                {visible.length} {visible.length === 1 ? t("title") : t("titles")}
              </p>
            </div>
          </section>
          <div className="flex w-full flex-col gap-8 px-12 pb-24 pt-6">{body}</div>
        </>
      ) : (
        <div data-mobile-grid-content className="flex w-full flex-col gap-8 px-12 pb-24 pt-24">
          <div className="flex items-center gap-4">
            {!layoutHasGlobalBack() && (
              <button
                onClick={goBack}
                aria-label={t("Back")}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-elevated text-ink-muted transition-colors hover:text-ink"
              >
                <ArrowLeft size={18} strokeWidth={2.2} />
              </button>
            )}
            <h1 className="font-display text-[30px] font-medium leading-none tracking-tight text-ink">
              {grid.title}
            </h1>
            <span className="text-[14px] text-ink-subtle">
              {visible.length} {visible.length === 1 ? t("title") : t("titles")}
            </span>
            {grid.filter && grid.filter.options.length > 1 && (
              <>
                <Dropdown
                  value={filterValue}
                  options={grid.filter.options.map((option) => ({
                    value: option.value,
                    label:
                      option.value === "" && grid.naturalCatalog?.id === "tmdb.language"
                        ? "All languages"
                        : option.label,
                    left: <ListFilter size={15} className="shrink-0 text-ink-subtle" />,
                  }))}
                  onChange={(value) => changeFilter(value)}
                  ariaLabel={grid.filter.label}
                  size="sm"
                  className="ms-auto min-w-44 max-w-80 [&>button]:h-10 [&>button]:rounded-full [&>button]:border [&>button]:border-edge-soft [&>button]:bg-elevated/40 [&>button]:font-semibold [&>button:hover]:bg-elevated"
                  menuClassName="border border-edge-soft"
                />
                <Dropdown
                  value={sort || genre}
                  selectionLabel={
                    selection ? [genre, selection.label].filter(Boolean).join(" · ") : undefined
                  }
                  selectedValues={sortable ? [sort || "default", genre] : undefined}
                  options={[
                    ...(sortable
                      ? [{ value: "default", label: "Default order" }, ...catalogSorts]
                      : []),
                    { value: "", label: t("All genres") },
                    ...choices.map((value) => ({ value, label: value })),
                  ]}
                  onChange={(value) => {
                    if (
                      sortable &&
                      (value === "default" || catalogSorts.some((o) => o.value === value))
                    ) {
                      const next = value === "default" ? "" : value;
                      if (next === sort) return;
                      if (!next) changeFilter(filterValue, "");
                      else {
                        setSortFailed(false);
                        setChecked(0);
                        setSort(next);
                      }
                      return;
                    }
                    setGenre(value);
                    scrollRef.current?.scrollTo({ top: 0 });
                  }}
                  ariaLabel={sortable ? "Sort and genre" : t("Genre")}
                  size="sm"
                  className="min-w-40 max-w-96 [&>button]:h-10 [&>button]:rounded-full [&>button]:border [&>button]:border-edge-soft [&>button]:bg-elevated/40 [&>button]:font-semibold [&>button:hover]:bg-elevated"
                  menuClassName="border border-edge-soft"
                />
              </>
            )}
          </div>
          {grid.naturalCatalog && (
            <CatalogTitleSearch
              key={JSON.stringify([filterValue, activeSort])}
              sortedFetcher={sortedFetcher}
              catalog={grid.naturalCatalog}
              genre={filterValue || null}
              onApply={(nextFetcher) => {
                setNaturalFetcher(() => nextFetcher);
                loadingRef.current = false;
                loadedRef.current = 0;
                setMetas([]);
                setPage(0);
                setDone(false);
                setLoadError(false);
              }}
            />
          )}
          {preparing && (
            <div role="status" className="flex items-center gap-3 py-2 text-sm text-ink-muted">
              {sortFailed ? (
                <>
                  Couldn’t load this order.
                  <button
                    className="text-ink underline"
                    onClick={() => {
                      setSortFailed(false);
                      setSortRetry((n) => n + 1);
                    }}
                  >
                    Retry
                  </button>
                </>
              ) : (
                <span>
                  Preparing {selection?.label}…{" "}
                  {checked ? checked.toLocaleString() + " titles checked. " : ""}You can keep
                  browsing the current order.
                </span>
              )}
              <button className="text-ink underline" onClick={() => setSort(activeSort)}>
                Cancel
              </button>
            </div>
          )}
          {body}
        </div>
      )}
      <BackToTop scrollRef={scrollRef} />
    </main>
  );
}
