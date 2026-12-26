import { ChevronDown, Crown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { durableSetItem } from "@/lib/durable-store";
import { useT, useUiLanguage } from "@/lib/i18n";
import { imdbapiEpisodeRuntimes } from "@/lib/providers/imdbapi/imdbapi-details";
import { tmdbSeasonEpisodes } from "@/lib/providers/tmdb/tmdb-details";
import { EpisodeReviewsDialog } from "./episode-reviews-dialog";
import {
  firstKnownRuntime,
  formatRating,
  formatReleaseDate,
  formatRuntime,
  isolateLtr,
  meetsRatingFilter,
  parseRatings,
  ratingThresholds,
  type HeatmapEpisode,
  type RatingFilter,
} from "./episode-heatmap-utils";
import {
  hasRenderedSeasonRuntimes,
  rememberRenderedEpisodeRuntimes,
  renderedEpisodeRuntime,
  subscribeRenderedEpisodeRuntimes,
} from "./episode-runtime-registry";

const OPEN_MODE_KEY = "harbor.episodeHeatmap.openMode";
const SCROLL_TO_EPISODE_KEY = "harbor.episodeHeatmap.scrollToEpisode";
const SORT_KEY = "harbor.episodeHeatmap.sort";
const TMDB_RUNTIME_CONCURRENCY = 3;
const NO_RUNTIMES: ReadonlyMap<string, number> = new Map();

type HeatmapSort = "episode" | "highest" | "lowest";
type CellValue = "episode" | "rating";
type OpenMode = "closed" | "watched" | "always" | "watchedEpisodes";

export type EpisodeHeatmapEpisodeInfo = {
  title?: string;
  thumbnail?: string | null;
  fallbackThumbnail?: string | null;
  released?: string | null;
  runtime?: number | string | null;
};

function readScrollToEpisode(): boolean {
  try {
    return localStorage.getItem(SCROLL_TO_EPISODE_KEY) === "true";
  } catch {
    return false;
  }
}

function readOpenMode(): OpenMode {
  try {
    const saved = localStorage.getItem(OPEN_MODE_KEY);
    if (saved === "watched" || saved === "always" || saved === "watchedEpisodes") return saved;
  } catch {
    // Storage can be unavailable; the section simply starts closed.
  }
  return "closed";
}

function readSort(): HeatmapSort {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return saved === "highest" || saved === "lowest" ? saved : "episode";
  } catch {
    return "episode";
  }
}

function ratingClass(rating: number): string {
  if (rating >= 8.5) return "bg-emerald-400/95 text-emerald-950";
  if (rating >= 7.5) return "bg-emerald-500/65 text-emerald-50";
  if (rating >= 6.5) return "bg-lime-500/55 text-lime-50";
  if (rating >= 5.5) return "bg-amber-400/65 text-amber-950";
  if (rating >= 4.5) return "bg-orange-500/65 text-orange-50";
  return "bg-rose-500/70 text-rose-50";
}

/** Only the hovered or focused cell renders this, so a long show never loads one thumbnail per episode. */
function EpisodeTooltip({
  info,
  title,
  ratingText,
  releaseDate,
  runtime,
}: {
  info: EpisodeHeatmapEpisodeInfo | undefined;
  title: string;
  /** Null hides the rating badge, e.g. for an episode outside the watched-only view. */
  ratingText: string | null;
  releaseDate: string | null;
  runtime: string | null;
}) {
  const t = useT();
  const image = info?.thumbnail ?? info?.fallbackThumbnail;
  return (
    <span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 block w-48 -translate-x-1/2 overflow-hidden rounded-lg border border-edge-soft bg-elevated text-start text-ink shadow-xl">
      <span className="relative block aspect-video bg-canvas/70">
        {image ? (
          <img
            src={image}
            alt=""
            className="h-full w-full object-cover"
            onError={(event) => {
              const fallback = info?.fallbackThumbnail;
              if (fallback && event.currentTarget.src !== fallback) {
                event.currentTarget.src = fallback;
              } else {
                event.currentTarget.style.display = "none";
              }
            }}
          />
        ) : (
          <span className="flex h-full items-center justify-center text-[11px] text-ink-subtle">
            {t("No episode image")}
          </span>
        )}
        {ratingText && (
          <span
            dir="ltr"
            className="absolute bottom-1 end-1 rounded bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold text-amber-950 shadow"
          >
            {ratingText}/10
          </span>
        )}
      </span>
      <span className="block p-2">
        <span dir="auto" className="block truncate text-[11px] font-semibold">
          {title}
        </span>
        <span
          dir="ltr"
          className="-mt-0.5 flex h-4 w-full items-center justify-between gap-2 text-[11px] font-medium text-ink-muted"
        >
          {releaseDate && <span>{releaseDate}</span>}
          {runtime && <span className="me-3">{runtime}</span>}
        </span>
      </span>
    </span>
  );
}

export function EpisodeHeatmap({
  ratings,
  imdbId,
  showTitle,
  episodeInfo,
  watchedComplete,
  watchedEpisodes,
  tmdbKey,
  tvId,
  useTmdbRuntime,
  runtimeScope,
  onScrollToEpisode,
}: {
  ratings: ReadonlyMap<string, number>;
  imdbId: string | null;
  showTitle: string;
  episodeInfo?: ReadonlyMap<string, EpisodeHeatmapEpisodeInfo>;
  watchedComplete: boolean;
  /** Watched episodes in IMDb numbering, the numbering of the heatmap cells. */
  watchedEpisodes?: ReadonlySet<string>;
  tmdbKey?: string;
  tvId?: number;
  /** TMDB coordinates are only safe when the active episode order is also TMDB-based. */
  useTmdbRuntime?: boolean;
  runtimeScope?: string;
  onScrollToEpisode?: (season: number, episode: number) => void;
}) {
  const t = useT();
  const language = useUiLanguage();
  const rate = (value: number) => formatRating(value, language);
  const [openMode, setOpenMode] = useState(readOpenMode);
  const [expanded, setExpanded] = useState(() => {
    const mode = readOpenMode();
    return mode === "always" || mode === "watchedEpisodes";
  });
  const [reviewTarget, setReviewTarget] = useState<{ season: number; episode: number } | null>(
    null,
  );
  const [sort, setSort] = useState<HeatmapSort>(readSort);
  const [cellValue, setCellValue] = useState<CellValue>("episode");
  const [threshold, setThreshold] = useState<RatingFilter>("all");
  const [imdbRuntimes, setImdbRuntimes] = useState<{
    id: string;
    runtimes: ReadonlyMap<string, number>;
  } | null>(null);
  const [scrollToEpisode, setScrollToEpisode] = useState(readScrollToEpisode);
  const [contextTarget, setContextTarget] = useState<{ season: number; episode: number } | null>(
    null,
  );
  const [hoveredCell, setHoveredCell] = useState<string | null>(null);
  const [, setRuntimeVersion] = useState(0);

  useEffect(
    () =>
      runtimeScope
        ? subscribeRenderedEpisodeRuntimes(runtimeScope, () =>
            setRuntimeVersion((version) => version + 1),
          )
        : undefined,
    [runtimeScope],
  );

  const seasons = useMemo(() => {
    const bySeason = new Map<number, HeatmapEpisode[]>();
    for (const entry of parseRatings(ratings)) {
      const episodes = bySeason.get(entry.season) ?? [];
      episodes.push(entry);
      bySeason.set(entry.season, episodes);
    }
    return [...bySeason.entries()];
  }, [ratings]);

  useEffect(() => {
    try {
      durableSetItem(OPEN_MODE_KEY, openMode);
    } catch {
      void 0;
    }
    if (
      openMode === "always" ||
      openMode === "watchedEpisodes" ||
      (openMode === "watched" && watchedComplete)
    ) {
      setExpanded(true);
    }
  }, [openMode, watchedComplete]);

  useEffect(() => {
    try {
      durableSetItem(SORT_KEY, sort);
    } catch {
      void 0;
    }
  }, [sort]);

  useEffect(() => {
    try {
      durableSetItem(SCROLL_TO_EPISODE_KEY, String(scrollToEpisode));
    } catch {
      void 0;
    }
  }, [scrollToEpisode]);

  useEffect(() => {
    if (!contextTarget) return;
    const close = () => setContextTarget(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [contextTarget]);

  const watchedOnly = openMode === "watchedEpisodes";
  const isWatchedCell = (season: number, episode: number) =>
    watchedEpisodes?.has(`${season}:${episode}`) ?? false;

  const stats = useMemo(() => {
    const averageOf = (list: readonly HeatmapEpisode[]) =>
      list.length === 0
        ? null
        : list.reduce((total, entry) => total + entry.rating, 0) / list.length;
    const shown = (season: number, list: readonly HeatmapEpisode[]) =>
      watchedOnly
        ? list.filter((entry) => watchedEpisodes?.has(`${season}:${entry.episode}`))
        : list;
    const counted = seasons.flatMap(([season, list]) => shown(season, list));
    return {
      episodeCount: seasons.reduce((total, [, list]) => total + list.length, 0),
      displayedCount: counted.length,
      displayedAverage: averageOf(counted),
      seasonAverages: new Map(
        seasons.map(([season, list]) => [season, averageOf(shown(season, list))] as const),
      ),
    };
  }, [seasons, watchedEpisodes, watchedOnly]);

  const displayedSeasons = useMemo(
    () =>
      seasons.map(([season, list]) => ({
        season,
        average: stats.seasonAverages.get(season) ?? null,
        episodes: [...list].sort((a, b) => {
          if (sort === "highest") return b.rating - a.rating || a.episode - b.episode;
          if (sort === "lowest") return a.rating - b.rating || a.episode - b.episode;
          return a.episode - b.episode;
        }),
      })),
    [seasons, sort, stats],
  );

  const thresholds = useMemo(
    () => ratingThresholds(seasons.flatMap(([, list]) => list.map((entry) => entry.rating))),
    [seasons],
  );

  const seriesBest = useMemo(
    () =>
      seasons
        .flatMap(([, list]) => list)
        .sort((a, b) => b.rating - a.rating || a.season - b.season || a.episode - b.episode)[0] ??
      null,
    [seasons],
  );

  // Seasons already requested, so a season without runtimes is not refetched on every expand.
  const requestedSeasons = useRef(new Set<string>());

  // TMDB runtimes go into the shared registry, so the episode list and the heatmap reuse each other's data.
  useEffect(() => {
    if (!expanded || !useTmdbRuntime || !tmdbKey || !tvId || !runtimeScope) return;
    const pending = [...new Set(seasons.map(([season]) => season))].filter(
      (season) =>
        !hasRenderedSeasonRuntimes(runtimeScope, season) &&
        !requestedSeasons.current.has(`${runtimeScope}:${season}`),
    );
    if (pending.length === 0) return;
    let cancelled = false;
    let cursor = 0;
    const worker = async () => {
      while (!cancelled && cursor < pending.length) {
        const season = pending[cursor++];
        requestedSeasons.current.add(`${runtimeScope}:${season}`);
        try {
          rememberRenderedEpisodeRuntimes(
            runtimeScope,
            await tmdbSeasonEpisodes(tmdbKey, tvId, season),
          );
        } catch {
          // Runtimes are optional; the heatmap works without them.
        }
      }
    };
    void Promise.all(
      Array.from({ length: Math.min(TMDB_RUNTIME_CONCURRENCY, pending.length) }, worker),
    );
    return () => {
      cancelled = true;
    };
  }, [expanded, runtimeScope, seasons, tmdbKey, tvId, useTmdbRuntime]);

  useEffect(() => {
    if (!expanded || !imdbId) return;
    let cancelled = false;
    void imdbapiEpisodeRuntimes(imdbId)
      .catch(() => new Map<string, number>())
      .then((runtimes) => {
        if (!cancelled) setImdbRuntimes({ id: imdbId, runtimes });
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, imdbId]);
  const imdbEpisodeRuntimes = imdbRuntimes?.id === imdbId ? imdbRuntimes.runtimes : NO_RUNTIMES;

  const filters: Array<{ label: string; value: RatingFilter }> = [
    { label: t("All"), value: "all" },
    { label: `${t("High ratings")} ${isolateLtr(`${rate(thresholds.high)}+`)}`, value: "high" },
    { label: `${t("Low ratings")} ${isolateLtr(`${rate(thresholds.low)}-`)}`, value: "low" },
  ];

  return (
    <section
      aria-labelledby="episode-heatmap-title"
      className="rounded-xl border border-edge-soft bg-elevated/35"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="episode-heatmap-content"
        onClick={() => setExpanded((value) => (openMode === "always" ? true : !value))}
        className="flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-raised/50"
      >
        <span className="min-w-0 flex-1">
          <span id="episode-heatmap-title" className="block text-sm font-semibold text-ink">
            {t("Episode Heatmap")}
          </span>
          <span className="block text-xs text-ink-muted">
            {stats.episodeCount > 0 && stats.displayedAverage ? (
              <span dir="ltr">
                {t("{count} episodes / {rating}/10", {
                  count: stats.displayedCount,
                  rating: rate(stats.displayedAverage),
                })}
              </span>
            ) : (
              t("IMDb ratings")
            )}
          </span>
        </span>
        <ChevronDown
          size={17}
          className={`shrink-0 text-ink-muted transition-transform ${expanded ? "rotate-180" : ""}`}
        />
      </button>
      {expanded && (
        <div id="episode-heatmap-content" className="border-t border-edge-soft px-4 pb-4 pt-3">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as HeatmapSort)}
              aria-label={t("Sort episodes")}
              className="rounded-md border border-edge-soft bg-canvas/60 px-2 py-1 text-[11px] text-ink-muted outline-none transition-colors hover:text-ink focus:border-ink-muted"
            >
              <option value="episode">{t("Episode order")}</option>
              <option value="highest">{t("Highest rated")}</option>
              <option value="lowest">{t("Lowest rated")}</option>
            </select>
            <button
              type="button"
              aria-pressed={cellValue === "rating"}
              onClick={() => setCellValue((value) => (value === "episode" ? "rating" : "episode"))}
              className="rounded-md bg-canvas/60 px-2 py-1 text-[11px] font-semibold text-ink-muted transition-colors hover:bg-raised hover:text-ink"
            >
              {cellValue === "episode" ? t("Show ratings") : t("Show episode numbers")}
            </button>
            <select
              value={openMode}
              onChange={(event) => setOpenMode(event.target.value as OpenMode)}
              aria-label={t("Section opening")}
              className="ms-auto rounded-md border border-edge-soft bg-canvas/60 px-2 py-1 text-[11px] text-ink-muted outline-none transition-colors hover:text-ink focus:border-ink-muted"
            >
              <option value="closed">{t("Keep closed")}</option>
              <option value="watched">{t("Open for watched-complete titles")}</option>
              <option value="always">{t("Keep this section open")}</option>
              <option value="watchedEpisodes">{t("Show watched episodes")}</option>
            </select>
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-ink-subtle">{t("Highlight")}</span>
            {filters.map(({ label, value }) => (
              <button
                key={value}
                type="button"
                aria-pressed={threshold === value}
                onClick={() => setThreshold(value)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                  threshold === value
                    ? "bg-ink text-canvas"
                    : "bg-canvas/60 text-ink-muted hover:bg-raised hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
            <label className="ms-auto flex w-fit cursor-pointer items-center gap-2 text-xs text-ink-muted">
              <input
                type="checkbox"
                checked={scrollToEpisode}
                onChange={(event) => setScrollToEpisode(event.target.checked)}
                className="h-3.5 w-3.5 rounded border-edge accent-ink"
              />
              {t("Jump to episode on click")}
            </label>
          </div>
          {seasons.length === 0 ? (
            <p className="rounded-lg bg-canvas/40 px-3 py-3 text-xs text-ink-muted">
              {t("Episode ratings are not available yet.")}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {displayedSeasons.map(({ season, episodes, average }) => (
                <div key={season} className="flex items-start gap-3">
                  <span className="w-14 shrink-0 pt-1 text-center tabular-nums">
                    <span className="block text-[13px] font-bold text-ink-muted">
                      {season === 0 ? t("Specials") : t("Season {n}", { n: season })}
                    </span>
                    <span
                      dir="ltr"
                      className="mt-1 block text-[13px] font-semibold text-ink-subtle"
                    >
                      {average == null ? "—" : rate(average)}
                    </span>
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {episodes.map(({ episode, rating }) => {
                      const cellKey = `${season}:${episode}`;
                      const isWatched = isWatchedCell(season, episode);
                      const hidden = watchedOnly && !isWatched;
                      const isSeriesBest =
                        !hidden && seriesBest?.season === season && seriesBest.episode === episode;
                      const dimmed = !meetsRatingFilter(rating, threshold, thresholds);
                      const openEpisode = () => {
                        if (scrollToEpisode && onScrollToEpisode) {
                          onScrollToEpisode(season, episode);
                        } else {
                          setReviewTarget({ season, episode });
                        }
                      };
                      const stopHover = () =>
                        setHoveredCell((current) => (current === cellKey ? null : current));
                      return (
                        <div key={episode} className="relative">
                          <button
                            type="button"
                            disabled={!imdbId}
                            onClick={openEpisode}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              setContextTarget({ season, episode });
                            }}
                            onPointerEnter={() => setHoveredCell(cellKey)}
                            onPointerLeave={stopHover}
                            onFocus={() => setHoveredCell(cellKey)}
                            onBlur={stopHover}
                            aria-label={
                              hidden
                                ? t("Season {season}, Episode {episode}", { season, episode })
                                : t("Season {season}, Episode {episode}: {rating}/10", {
                                    season,
                                    episode,
                                    rating: rate(rating),
                                  })
                            }
                            className={`relative flex h-10 min-w-10 items-center justify-center rounded-md px-1 text-[11px] font-bold tabular-nums transition-all hover:z-50 hover:scale-105 focus-visible:z-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink disabled:cursor-default ${
                              dimmed
                                ? "after:absolute after:inset-0 after:z-10 after:rounded-md after:bg-canvas/65"
                                : ""
                            } ${hidden ? "bg-ink-muted/20 text-ink-subtle" : ratingClass(rating)}`}
                          >
                            <span dir="ltr" className="relative z-20">
                              {cellValue === "episode" || hidden ? episode : rate(rating)}
                            </span>
                            {isSeriesBest && (
                              <Crown
                                size={14}
                                strokeWidth={2.5}
                                aria-label={t("Highest rated episode")}
                                className="absolute -end-1.5 -top-1.5 z-20 fill-amber-300 text-amber-500 drop-shadow"
                              />
                            )}
                            {hoveredCell === cellKey && (
                              <EpisodeTooltip
                                info={episodeInfo?.get(cellKey)}
                                title={
                                  episodeInfo?.get(cellKey)?.title ||
                                  t("Episode {n}", { n: episode })
                                }
                                ratingText={hidden ? null : rate(rating)}
                                releaseDate={isolateLtr(
                                  formatReleaseDate(episodeInfo?.get(cellKey)?.released, language),
                                )}
                                runtime={formatRuntime(
                                  firstKnownRuntime(
                                    episodeInfo?.get(cellKey)?.runtime,
                                    runtimeScope
                                      ? renderedEpisodeRuntime(runtimeScope, season, episode)
                                      : null,
                                    imdbEpisodeRuntimes.get(cellKey),
                                  ),
                                  language,
                                )}
                              />
                            )}
                          </button>
                          {contextTarget?.season === season &&
                            contextTarget.episode === episode && (
                              <button
                                type="button"
                                dir="auto"
                                onPointerDown={(event) => {
                                  if (event.button !== 0) return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  if (scrollToEpisode && onScrollToEpisode) {
                                    setReviewTarget({ season, episode });
                                  } else {
                                    onScrollToEpisode?.(season, episode);
                                  }
                                  setContextTarget(null);
                                }}
                                onClick={(event) => event.preventDefault()}
                                className="absolute start-full top-1/2 z-[70] ms-2 -translate-y-1/2 whitespace-nowrap rounded-lg border border-edge bg-elevated px-3 py-2 text-[12px] font-semibold text-ink shadow-xl transition-colors hover:bg-canvas"
                              >
                                {scrollToEpisode && onScrollToEpisode
                                  ? t("Show comments")
                                  : t("Go to episode")}
                              </button>
                            )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {reviewTarget && imdbId && (
        <EpisodeReviewsDialog
          seriesImdbId={imdbId}
          season={reviewTarget.season}
          episode={reviewTarget.episode}
          showTitle={showTitle}
          onClose={() => setReviewTarget(null)}
        />
      )}
    </section>
  );
}
