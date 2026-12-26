import {
  HEATMAP_JUMP_EXPIRY_MS,
  scrollToHeatmapEpisode,
  type HeatmapJump,
} from "./episode-heatmap-jump";
import { runtimeMinutes } from "./episode-heatmap-utils";
import { getViewedSeason, setViewedSeason } from "@/lib/season-view-pref";
import type { Season } from "@/lib/providers/tmdb";
import { EpisodeReleaseCountdown } from "@/components/episode-release-countdown";
import { Check, ChevronDown } from "lucide-react";
import { Play } from "@/components/icons/play-filled";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Meta } from "@/lib/cinemeta";
import { EpisodeWatchedMenu, type WatchedMenuTarget } from "@/components/episode-watched-menu";
import {
  manualEpisodeKeys,
  manualWatchedState,
  manualWatchedVersion,
  subscribeManualWatched,
} from "@/lib/manual-watched";
import { isNuvioProviderActive } from "@/lib/active-profile-id";
import { Poster } from "@/components/poster";
import { setShownSeason } from "@/lib/season-poster-registry";
import { useSettings } from "@/lib/settings";
import {
  episodeSpoilerMasks,
  spoilerMaskFor,
  SPOILER_TEXT_CLASS,
  SPOILER_THUMB_CLASS,
  type SpoilerMask,
} from "@/lib/spoilers";
import { useLocalAwareSeriesPlay } from "@/lib/local-library/use-series-play";
import { useT } from "@/lib/i18n";
import { useView } from "@/lib/view";
import { EpisodeDownloadButton } from "./episode-download-button";
import { EpisodeDetailsButton } from "./episode-details-button";
import { EpisodeReviewsButton } from "./episode-reviews-dialog";
import {
  createEpisodeProgressSnapshot,
  getEpisodeProgress,
  resumeDefaultSeason,
} from "@/lib/episode-progress";
import { readResumeEntry } from "@/lib/resume";
import { absoluteNumberFor, distinctAbsolute, seasonOffsets } from "@/lib/episode-absolute";
import { DragStrip } from "@/components/drag-strip";
import { EpisodeGrid } from "./episode-grid";
import { EpisodeGridCard } from "./episode-grid-card";
import type { GridEpisode, Progress } from "./episode-grid-types";
import { SeasonExplorer } from "./season-explorer";
import { useSeasonExplorerView } from "./use-season-explorer";
import { effectiveTmdbLanguage } from "@/lib/providers/tmdb/tmdb-client";
import { seasonPill } from "@/lib/season-name";
import { EpisodeLayoutToggle } from "./episode-layout-toggle";
import { isUpcomingDate } from "./helpers";
import { EpisodeRatingBadge } from "./episode-rating-badge";
import { useEpisodeImdbRatings } from "./use-episode-imdb-ratings";
import { SeasonStepper } from "./season-stepper";
import { useEpisodeAutoScroll, type AutoScrollTarget } from "./use-episode-auto-scroll";
import {
  episodeNumber,
  episodeSeason,
  groupEpisodes,
  NO_SEASON,
  type CinemetaVideo,
} from "./episode-groups";

const NO_WATCHED: Set<string> = new Set();

type Translator = (key: string, vars?: Record<string, string | number>) => string;

export function CinemetaEpisodes({
  meta,
  pageActive,
  runtime,
  videos,
  stremioWatched,
  resumeSeason,
  resumeEpisode,
  imdbId,
  heatmapJump,
  tmdbTvId,
  seasonPosters,
  seasonBackdrops,
  seasons,
  seasonOverviewsBySource,
  onSeasonSynopsisSource,
  onSeasonPosters,
  synopsisOrder: synopsisOrderProp,
  scrollRef,
}: {
  meta: Meta;
  /** Whether the page lies in front; it stays standing behind the player. */
  pageActive?: boolean;
  /** The show's own episode length as the page shows it. */
  runtime?: string | number | null;
  videos: NonNullable<Meta["videos"]>;
  stremioWatched?: Set<string>;
  resumeSeason?: number;
  resumeEpisode?: number;
  imdbId?: string | null;
  /** A request from the episode heatmap to bring one episode into view. */
  heatmapJump?: HeatmapJump | null;
  tmdbTvId?: number;
  seasonPosters?: Record<number, string>;
  seasonBackdrops?: Record<number, string>;
  seasons?: Season[];
  seasonOverviewsBySource?: Record<
    string,
    { sourceName?: string; overviews: Record<number, string> }
  >;
  onSeasonSynopsisSource?: (source: string | undefined) => void;
  onSeasonPosters?: (posters: Record<number, string> | undefined) => void;
  synopsisOrder?: string[];
  scrollRef: React.RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const { settings, update } = useSettings();
  const playLocalAware = useLocalAwareSeriesPlay();
  const mwVersion = useSyncExternalStore(subscribeManualWatched, manualWatchedVersion);
  const [watchedMenu, setWatchedMenu] = useState<WatchedMenuTarget | null>(null);
  const openWatchedMenu = (
    e: React.MouseEvent,
    season: number,
    episode: number,
    watched: boolean,
  ) => {
    e.preventDefault();
    const selected = grouped
      .flatMap((group) =>
        group.episodes.map((entry, index) => ({
          entry,
          season: episodeSeason(entry),
          episode: episodeNumber(entry, index),
        })),
      )
      .find((entry) => entry.season === season && entry.episode === episode)?.entry;
    setWatchedMenu({
      x: e.clientX,
      y: e.clientY,
      season,
      episode,
      watched,
      queueTarget: selected
        ? {
            meta,
            episode: {
              season,
              episode,
              name: selected.name || selected.title || undefined,
              runtime: selected.runtime ?? undefined,
              videoId: selected.id || undefined,
              still: selected.thumbnail || undefined,
              overview: selected.overview ?? selected.description,
            },
          }
        : undefined,
      origin: e.currentTarget instanceof HTMLElement ? e.currentTarget : null,
    });
  };
  const grouped = useMemo(() => groupEpisodes(videos), [videos]);
  const combinedWatched = useMemo(() => {
    const watched = new Set(stremioWatched ?? []);
    if (resumeSeason != null && resumeEpisode != null && (resumeSeason > 1 || resumeEpisode > 1)) {
      if (!isNuvioProviderActive()) {
        for (const v of videos) {
          const s = v.season ?? 0;
          const e = v.episode ?? v.number ?? 0;
          if (s >= 1 && e >= 1) {
            if (s < resumeSeason || (s === resumeSeason && e < resumeEpisode)) {
              watched.add(`${s}:${e}`);
            }
          }
        }
      }
    }
    const manual = manualEpisodeKeys(meta.id, [imdbId]);

    for (const key of manual.watched) watched.add(key);
    for (const key of manual.unwatched) watched.delete(key);

    return watched;
  }, [meta.id, imdbId, stremioWatched, mwVersion, resumeSeason, resumeEpisode, videos]);
  // The marks alone, without the episodes ticked for coming before the last one played: a half
  // watched episode among those is still a resume.
  const markedWatched = useMemo(() => {
    const marked = new Set(stremioWatched ?? []);
    const manual = manualEpisodeKeys(meta.id, [imdbId]);
    for (const key of manual.watched) marked.add(key);
    for (const key of manual.unwatched) marked.delete(key);
    return marked;
  }, [meta.id, imdbId, stremioWatched, mwVersion]);
  const seasonStats = useMemo(
    () =>
      grouped.map((group) => ({
        seasonNumber: group.seasonNumber,
        episodeCount: group.episodes.length,
      })),
    [grouped],
  );
  const offsets = useMemo(
    () => seasonOffsets(seasonStats.map((s) => [s.seasonNumber, s.episodeCount] as const)),
    [seasonStats],
  );

  const allEpisodesOrdered = useMemo(
    () =>
      grouped.flatMap((g) =>
        g.episodes.map((ep, i) => ({
          season: ep.season ?? (g.seasonNumber || 1),
          episode: ep.episode ?? ep.number ?? (ep.season == null ? i + 1 : 1),
          released: ep.released ?? null,
        })),
      ),
    [grouped],
  );

  const [active, setActive] = useState<number>(
    () =>
      getViewedSeason(meta.id, seasonStats) ??
      resumeDefaultSeason(meta.id, seasonStats, combinedWatched, resumeSeason),
  );
  useEffect(() => {
    setShownSeason(meta.id, active);
  }, [meta.id, active]);
  const userPickedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const handledHeatmapJump = useRef(heatmapJump?.nonce ?? 0);
  const pendingHeatmapScroll = useRef<{ season: number; episode: number } | null>(null);
  const [heatmapJumpVersion, setHeatmapJumpVersion] = useState(0);

  useEffect(() => {
    userPickedRef.current = false;
  }, [meta.id]);

  useEffect(() => {
    if (userPickedRef.current) return;
    setActive(
      getViewedSeason(meta.id, seasonStats) ??
        resumeDefaultSeason(meta.id, seasonStats, combinedWatched, resumeSeason),
    );
  }, [meta.id, seasonStats, combinedWatched, resumeSeason]);

  const reviewsImdbId = imdbId ?? (/^tt\d+$/.test(meta.id) ? meta.id : null);
  const imdbRatings = useEpisodeImdbRatings(
    settings.showEpisodeRating ? reviewsImdbId : null,
    active,
    settings.omdbKey,
  );

  const activeEps = grouped.find((g) => g.seasonNumber === active)?.episodes ?? [];

  const watchedAt = (season: number, number: number): boolean => {
    const st = manualWatchedState(meta.id, season, number);
    return st === true || (st === undefined && combinedWatched.has(`${season}:${number}`));
  };
  const markedAt = (season: number, number: number): boolean => {
    const st = manualWatchedState(meta.id, season, number);
    return st === true || (st === undefined && markedWatched.has(`${season}:${number}`));
  };

  const autoScrollTarget = useMemo<AutoScrollTarget>(() => {
    const eps = grouped.find((g) => g.seasonNumber === active)?.episodes ?? [];
    const idx = eps.findIndex((ep, i) => {
      const season = episodeSeason(ep);
      const number = episodeNumber(ep, i);
      const st = manualWatchedState(meta.id, season, number);
      return !(st === true || (st === undefined && combinedWatched.has(`${season}:${number}`)));
    });
    if (idx < 0) return null;
    return { episode: episodeNumber(eps[idx], idx), first: idx === 0 };
  }, [grouped, active, meta.id, combinedWatched]);
  const markPicked = useEpisodeAutoScroll({
    scrollRef,
    scopeKey: meta.id,
    seasonKey: String(active),
    target: autoScrollTarget,
    ready: activeEps.length > 0,
  });

  const selectSeason = useCallback(
    (season: number) => {
      markPicked();
      userPickedRef.current = true;
      setViewedSeason(meta.id, season);
      setActive(season);
    },
    [markPicked, meta.id],
  );

  useEffect(() => {
    if (!heatmapJump || heatmapJump.nonce === handledHeatmapJump.current) return;
    handledHeatmapJump.current = heatmapJump.nonce;
    // A single-season show may group its episodes under "no season" or another number.
    const season =
      grouped.length === 1 && grouped[0].seasonNumber !== heatmapJump.season
        ? grouped[0].seasonNumber
        : heatmapJump.season;
    const request = { season, episode: heatmapJump.episode };
    pendingHeatmapScroll.current = request;
    // Bumps even when the season is already open, so the scroll effect below runs again.
    setHeatmapJumpVersion((version) => version + 1);
    selectSeason(season);
    // A target that never shows up must not scroll the page later, after the user moved on.
    setTimeout(() => {
      if (pendingHeatmapScroll.current === request) pendingHeatmapScroll.current = null;
    }, HEATMAP_JUMP_EXPIRY_MS);
  }, [grouped, heatmapJump, selectSeason]);

  useEffect(() => {
    const pending = pendingHeatmapScroll.current;
    if (!pending || active !== pending.season || activeEps.length === 0) return;
    const attempt = () => scrollToHeatmapEpisode(rootRef.current, pending.season, pending.episode);
    if (attempt()) {
      pendingHeatmapScroll.current = null;
      return;
    }
    // The row may not be painted yet: retry once on the next frame and keep the request alive.
    const frame = requestAnimationFrame(() => {
      if (attempt()) pendingHeatmapScroll.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [active, activeEps, heatmapJumpVersion]);
  const explorerItems = useMemo(() => {
    const tmdbByNumber = new Map((seasons ?? []).map((season) => [season.seasonNumber, season]));
    return grouped.map((group) => {
      const tmdb = tmdbByNumber.get(group.seasonNumber);
      const name =
        tmdb?.name ??
        (group.seasonNumber === NO_SEASON
          ? t("No Season")
          : group.seasonNumber === 0
            ? t("Specials")
            : t("Season {n}", { n: group.seasonNumber }));
      return {
        key: String(group.seasonNumber),
        seasonNumber: group.seasonNumber >= 0 ? group.seasonNumber : undefined,
        name,
        nameLanguage: tmdb?.nameLanguage,
        isGenericName: tmdb?.isGenericName,
        overview: tmdb?.overview,
        overviewLanguage: tmdb?.overviewLanguage,
        poster: seasonPosters?.[group.seasonNumber],
        count: group.episodes.length,
        year: group.episodes[0]?.released?.slice(0, 4),
      };
    });
  }, [grouped, seasons, seasonPosters, t]);

  // Addons rarely give an episode its own length, so the show's stands in.
  const showRuntime = runtimeMinutes(runtime ?? meta.runtime);
  // Saving a position sends no signal, so the way back from the player reads them again.
  const local = useMemo(createEpisodeProgressSnapshot, [mwVersion, pageActive]);
  const progressOf = (season: number, number: number, runtime?: number | null): Progress => {
    const { ratio, startedAt } = getEpisodeProgress(
      meta.id,
      season,
      number,
      runtime || showRuntime,
      imdbId ?? null,
      NO_WATCHED,
      combinedWatched,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      local,
    );
    return { ratio, watched: watchedAt(season, number), startedAt };
  };
  const progressFor = (g: GridEpisode) => progressOf(g.season, g.number, g.runtime);

  // The grid and the strip read the same model; only the list walks the raw videos, because it
  // shows a description the card layouts would clip away.
  const gridEpisodes = useMemo<GridEpisode[]>(
    () =>
      activeEps.map((ep, i) => {
        const season = episodeSeason(ep);
        const number = episodeNumber(ep, i);
        const stills = ep.thumbnail ? [ep.thumbnail] : [];
        const overview = ep.overview ?? ep.description;
        const airDate = ep.released ?? null;
        const runtime = ep.runtime ?? null;
        return {
          key: `${meta.id}:${season}:${number}`,
          number,
          season,
          heatmapSeason: season,
          heatmapEpisode: number,
          title: ep.name || ep.title || t("Episode {n}", { n: number }),
          stills,
          runtime,
          airDate,
          absoluteNumber: absoluteNumberFor(offsets, season, number),
          overview,
          upcoming: isUpcomingDate(airDate),
          rating: imdbRatings.get(`${season}:${number}`),
          ratingIsImdb: true,
          reviews: reviewsImdbId ? { imdbId: reviewsImdbId, season, episode: number } : undefined,
          play: (opts) =>
            playLocalAware({
              meta,
              episode: {
                season,
                episode: number,
                videoId: ep.id || undefined,
                runtime: runtime ?? undefined,
                name: ep.name || ep.title || undefined,
                still: stills[0],
                overview,
              },
              opts: {
                autoPlay: settings.instantPlay || settings.seasonSourceLock,
                resume:
                  opts?.resume || startedEpisode(meta.id, season, number, markedAt(season, number)),
              },
            }),
        };
      }),
    [
      activeEps,
      imdbRatings,
      reviewsImdbId,
      meta,
      t,
      playLocalAware,
      settings.instantPlay,
      settings.seasonSourceLock,
      offsets,
      markedWatched,
    ],
  );

  const masks = episodeSpoilerMasks(settings, gridEpisodes, (g) => progressFor(g).watched);
  const spoilerFor = (g: GridEpisode) =>
    masks.get(g) ?? spoilerMaskFor(settings, { watched: progressFor(g).watched, isNextUp: false });

  // Without any metadata source the shelf can only render placeholders.
  const hasSeasonMetadata =
    !!settings.tvdbKey ||
    !!settings.tmdbKey ||
    !!seasons?.length ||
    !!Object.keys(seasonPosters ?? {}).length;
  const showExplorer =
    settings.tvdbSeasonExplorer !== false &&
    hasSeasonMetadata &&
    grouped.some((group) => group.seasonNumber >= 1);
  const synopsisOrder = synopsisOrderProp ?? settings.metadataSources?.seasonSynopsis;
  const firstSynopsisSource = synopsisOrder?.[0];
  const explorer = useSeasonExplorerView({
    metaId: meta.id,
    imdbId,
    tvdbKey: settings.tvdbKey,
    tmdbKey: settings.tmdbKey,
    tmdbTvId,
    seasonPosters,
    titlePoster: meta.poster,
    seasonType: "official",
    lang: effectiveTmdbLanguage(),
    preferFallbackSynopsis: !firstSynopsisSource || firstSynopsisSource.startsWith("addon:"),
    synopsisOrder,
    addonSeasonOverviews: seasonOverviewsBySource,
    fallbackSourceName: meta.addonOrigin?.name ?? "Addon",
    items: explorerItems,
    activeKey: String(active),
    enabled: showExplorer,
    allowProxy: false,
  });
  useEffect(() => {
    onSeasonSynopsisSource?.(explorer.details.get(active)?.source);
  }, [active, explorer.details, onSeasonSynopsisSource]);
  if (grouped.length === 0) return null;

  return (
    <div ref={rootRef} data-episodes className="flex scroll-mt-24 flex-col gap-6">
      {showExplorer && (
        <SeasonExplorer
          key={meta.id}
          data={explorer}
          background={seasonBackdrops?.[active] ?? meta.background}
          activeKey={String(active)}
          onSelect={(key) => selectSeason(Number(key))}
          onSeasonPosters={onSeasonPosters}
        />
      )}
      <div
        data-scroll-anchor="detail-episodes"
        data-episodes-toolbar
        className="flex items-end justify-between gap-6"
      >
        <h3 className="text-[22px] font-medium tracking-tight text-ink">{t("Episodes")}</h3>
        <div className="flex items-center gap-3">
          {grouped.length > 1 && (
            <SeasonStepper
              keys={grouped.filter((g) => g.seasonNumber > 0).map((g) => String(g.seasonNumber))}
              activeKey={String(active)}
              onSelect={(key) => selectSeason(Number(key))}
            >
              <SeasonDropdown
                seasons={grouped.map((g) => g.seasonNumber)}
                items={explorer.items}
                active={active}
                onChange={selectSeason}
              />
            </SeasonStepper>
          )}
          <EpisodeLayoutToggle
            value={settings.episodeLayout}
            onChange={(v) => update({ episodeLayout: v })}
          />
        </div>
      </div>
      <p className="text-[13px] text-ink-subtle">
        {activeEps.length === 1
          ? t("{n} episode", { n: activeEps.length })
          : t("{n} episodes", { n: activeEps.length })}
      </p>
      <div key={settings.episodeLayout} className="animate-fade-in">
        {settings.episodeLayout === "grid" ? (
          <EpisodeGrid
            meta={meta}
            episodes={gridEpisodes}
            progressFor={progressFor}
            spoilerFor={spoilerFor}
            onContextMenu={openWatchedMenu}
          />
        ) : settings.episodeLayout === "strip" ? (
          <DragStrip itemCount={gridEpisodes.length}>
            {gridEpisodes.map((g) => (
              <div
                key={g.key}
                className="shrink-0"
                style={{ width: Math.round(244 * (settings.episodeCardScale || 1)) }}
              >
                <EpisodeGridCard
                  meta={meta}
                  g={g}
                  progress={progressFor(g)}
                  spoiler={spoilerFor(g)}
                  onContextMenu={openWatchedMenu}
                />
              </div>
            ))}
          </DragStrip>
        ) : (
          <div className="flex flex-col gap-1">
            {activeEps.map((ep, i) => {
              const season = episodeSeason(ep);
              const epNumber = episodeNumber(ep, i);
              return (
                <CinemetaEpisodeRow
                  key={ep.id ?? `${ep.season ?? "x"}-${ep.episode ?? i}`}
                  meta={meta}
                  ep={ep}
                  imdbRating={imdbRatings.get(`${season}:${epNumber}`)}
                  absoluteNumber={absoluteNumberFor(offsets, season, epNumber)}
                  reviewsImdbId={reviewsImdbId}
                  flatIndex={ep.season == null ? i + 1 : undefined}
                  watched={watchedAt(season, epNumber)}
                  ratio={progressOf(season, epNumber, ep.runtime).ratio}
                  markedWatched={markedAt(season, epNumber)}
                  spoiler={spoilerFor(gridEpisodes[i])}
                  onContextMenu={openWatchedMenu}
                />
              );
            })}
          </div>
        )}
      </div>
      {watchedMenu && (
        <EpisodeWatchedMenu
          metaId={meta.id}
          meta={{
            type: "series",
            name: meta.name,
            poster: meta.poster,
            background: meta.background,
          }}
          target={watchedMenu}
          imdbId={imdbId}
          allEpisodes={allEpisodesOrdered}
          onClose={() => setWatchedMenu(null)}
        />
      )}
    </div>
  );
}

export function CinemetaEpisodeRow({
  meta,
  ep,
  flatIndex,
  imdbRating,
  absoluteNumber,
  reviewsImdbId,
  watched = false,
  ratio = 0,
  markedWatched = watched,
  spoiler,
  onContextMenu,
}: {
  meta: Meta;
  ep: CinemetaVideo;
  flatIndex?: number;
  imdbRating?: number;
  absoluteNumber?: number;
  reviewsImdbId?: string | null;
  watched?: boolean;
  /** How much of the episode was seen, 0 to 1. */
  ratio?: number;
  /** Watched by a mark, not only for coming before the last episode played. */
  markedWatched?: boolean;
  spoiler: SpoilerMask;
  onContextMenu?: (e: React.MouseEvent, season: number, episode: number, watched: boolean) => void;
}) {
  const t = useT();
  const playLocalAware = useLocalAwareSeriesPlay();
  const { settings } = useSettings();
  const { openEpisodeDetail } = useView();
  const aired = ep.released ?? ep.firstAired ?? null;
  const epNumber = ep.episode ?? ep.number ?? flatIndex ?? 1;
  const season = ep.season ?? 0;
  const runtime = ep.runtime ?? null;
  const absolute = distinctAbsolute(absoluteNumber, epNumber);
  const playEpisode = {
    season: ep.season ?? 0,
    episode: epNumber,
    runtime: runtime ?? undefined,
    name: ep.name || ep.title || undefined,
    videoId: ep.id || undefined,
    still: ep.thumbnail || undefined,
    overview: ep.overview ?? ep.description,
  };
  return (
    <div
      data-ep={epNumber}
      data-heatmap-season={season}
      data-heatmap-episode={epNumber}
      data-no-card-ring
      data-episode-list-row
      onContextMenu={onContextMenu ? (e) => onContextMenu(e, season, epNumber, watched) : undefined}
      className="group flex items-center gap-4 rounded-lg px-4 py-5 transition-colors hover:bg-elevated/30"
    >
      <button
        onClick={() =>
          playLocalAware({
            meta,
            episode: playEpisode,
            opts: {
              autoPlay: settings.instantPlay || settings.seasonSourceLock,
              resume: startedEpisode(meta.id, season, epNumber, markedWatched),
            },
          })
        }
        className="flex min-w-0 flex-1 gap-6 text-start"
      >
        <div
          data-episode-list-still
          className="relative w-[200px] shrink-0 overflow-hidden rounded-lg"
        >
          <div className={spoiler.thumb ? SPOILER_THUMB_CLASS : undefined}>
            <Poster
              src={ep.thumbnail}
              seed={ep.id ?? `${meta.id}-${ep.season}-${epNumber}`}
              episodeNumber={epNumber}
              ratio="landscape"
              lazy
            />
          </div>
          <div
            data-episode-list-play
            className="absolute inset-0 flex items-center justify-center bg-canvas/40 opacity-0 transition-opacity group-hover:opacity-100"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-canvas">
              <Play size={18} fill="currentColor" />
            </div>
          </div>
          {ep.season != null && (
            <span className="absolute start-2 top-2 rounded-md bg-canvas/95 px-1.5 py-0.5 text-[11px] font-semibold text-ink">
              {epNumber}
            </span>
          )}
          {settings.showEpisodeRating && imdbRating != null && imdbRating > 0 && (
            <span className="absolute bottom-2 start-2 flex items-center gap-1.5 rounded-md bg-black/80 px-2 py-1">
              <EpisodeRatingBadge value={imdbRating} isImdb />
            </span>
          )}
          {watched && (
            <span className="absolute end-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-canvas shadow-[0_2px_8px_rgba(0,0,0,0.4)]">
              <Check size={13} strokeWidth={3} />
            </span>
          )}
          {!watched && ratio > 0.01 && (
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/55">
              <div
                data-episode-progress
                className="h-full bg-accent"
                style={{ width: `${Math.max(2, ratio * 100)}%` }}
              />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h4
            className={`truncate text-[16px] font-semibold text-ink ${spoiler.title ? SPOILER_TEXT_CLASS : ""}`}
          >
            {ep.name || ep.title || formatAired(aired) || t("Episode {n}", { n: epNumber })}
          </h4>
          <p className="text-[12px] text-ink-subtle">
            {[
              ep.season != null ? `S${ep.season} E${epNumber}` : null,
              absolute != null ? t("Abs E{n}", { n: absolute }) : null,
              runtime ? t("{n} min", { n: runtime }) : null,
              formatAired(aired),
            ]
              .filter(Boolean)
              .join("  ·  ")}
          </p>
          <EpisodeReleaseCountdown date={aired} />
          {(ep.overview ?? ep.description) && (
            <p
              className={`line-clamp-2 text-[13.5px] leading-relaxed text-ink-muted ${spoiler.desc ? SPOILER_TEXT_CLASS : ""}`}
            >
              {ep.overview ?? ep.description}
            </p>
          )}
        </div>
      </button>
      {ep.season != null && reviewsImdbId && (
        <EpisodeReviewsButton
          meta={meta}
          seriesImdbId={reviewsImdbId}
          season={season}
          episode={epNumber}
          episodeTitle={ep.name || ep.title || undefined}
        />
      )}
      {ep.season != null && (
        <EpisodeDetailsButton
          mobileOnly
          onClick={() =>
            openEpisodeDetail(meta.id, season, epNumber, meta, { meta, episode: playEpisode })
          }
        />
      )}
      <EpisodeDownloadButton meta={meta} episode={playEpisode} />
    </div>
  );
}

function SeasonDropdown({
  seasons,
  items,
  active,
  onChange,
}: {
  seasons: number[];
  items: { key: string; name: string; seasonNumber?: number; isGenericName?: boolean }[];
  active: number;
  onChange: (n: number) => void;
}) {
  const t = useT();
  const [menu, setMenu] = useState<{
    right: number;
    top?: number;
    bottom?: number;
    maxH: number;
  } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const open = menu != null;

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      close();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  const openMenu = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const margin = 16;
    const below = window.innerHeight - r.bottom - margin;
    const above = r.top - margin;
    const up = below < 240 && above > below;
    const maxH = Math.max(160, Math.min(0.6 * window.innerHeight, up ? above : below));
    const right = Math.max(margin, window.innerWidth - r.right);
    setMenu(
      up
        ? { right, bottom: window.innerHeight - r.top + 8, maxH }
        : { right, top: r.bottom + 8, maxH },
    );
  };

  const activeItem = items.find((item) => item.key === String(active));
  const activePill = activeItem ? seasonPill(activeItem, t) : null;

  return (
    <>
      <button
        ref={btnRef}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => (menu ? setMenu(null) : openMenu())}
        className="flex h-10 items-center gap-2 rounded-full bg-white/[0.06] ps-4 pe-3 text-[13.5px] font-medium text-ink transition-colors hover:bg-white/[0.10]"
      >
        <span className="max-w-[220px] truncate">{activeItem?.name ?? seasonLabel(t, active)}</span>
        {activePill && (
          <span className="shrink-0 rounded bg-ink/10 px-1.5 py-px text-[10.5px] font-semibold text-ink-muted">
            {activePill}
          </span>
        )}
        <ChevronDown
          size={15}
          className={`text-ink-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {menu &&
        createPortal(
          <div
            data-back-layer
            ref={menuRef}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              right: `min(${menu.right}px, calc(100vw - 18rem - 16px))`,
              top: menu.top,
              bottom: menu.bottom,
              maxHeight: menu.maxH,
            }}
            className="animate-fade-in fixed z-[200] flex w-72 flex-col overflow-hidden rounded-lg border border-edge bg-elevated py-1.5 shadow-[0_18px_44px_-12px_rgba(0,0,0,0.6)]"
          >
            <div className="min-h-0 overflow-y-auto">
              {seasons.map((s) => {
                const isActive = s === active;
                const item = items.find((entry) => entry.key === String(s));
                const pill = item ? seasonPill(item, t) : null;
                return (
                  <button
                    key={s}
                    onClick={() => {
                      onChange(s);
                      setMenu(null);
                    }}
                    className={`flex w-full items-center px-4 py-2.5 text-start text-[13.5px] transition-colors ${
                      isActive
                        ? "bg-ink/10 text-ink"
                        : "text-ink-muted hover:bg-raised hover:text-ink"
                    }`}
                  >
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="truncate">{item?.name ?? seasonLabel(t, s)}</span>
                      {pill && (
                        <span className="w-fit rounded bg-ink/10 px-1.5 py-px text-[10.5px] font-semibold text-ink-muted">
                          {pill}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

// A saved position on an episode not marked watched makes a click a resume. The TMDB and anime
// lists pass the same flag; without it the season lock counts the start against the kept source.
function startedEpisode(metaId: string, season: number, episode: number, watched: boolean) {
  return !watched && readResumeEntry(metaId, season, episode) != null;
}

function seasonLabel(t: Translator, n: number): string {
  if (n === 0) return t("Specials");
  if (n === NO_SEASON) return t("No Season");
  return t("Season {n}", { n });
}

function formatAired(date: string | null | undefined): string | null {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
