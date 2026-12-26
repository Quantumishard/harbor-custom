import { episodeImageCandidates } from "@/lib/episode-images";

import { Check } from "lucide-react";
import { EpisodeReleaseCountdown } from "@/components/episode-release-countdown";
import { Play } from "@/components/icons/play-filled";
import { useEffect, useMemo, useState } from "react";
import { EpisodeRatingBadge } from "./episode-rating-badge";
import { Poster } from "@/components/poster";
import type { Meta } from "@/lib/cinemeta";
import { formatAirDate } from "@/lib/dates";
import { distinctAbsolute } from "@/lib/episode-absolute";
import { formatRelativeWatched } from "@/lib/episode-progress";
import type { Episode } from "@/lib/providers/tmdb";
import { useSettings } from "@/lib/settings";
import { SPOILER_TEXT_CLASS, SPOILER_THUMB_CLASS, type SpoilerMask } from "@/lib/spoilers";
import { useView } from "@/lib/view";
import { useLocalAwareSeriesPlay } from "@/lib/local-library/use-series-play";
import { useT } from "@/lib/i18n";
import { bidiIsolate } from "@/lib/bidi";
import { prefetchSegments } from "@/lib/skip-intro";
import { NewBadge, UpcomingBadge } from "./badges";
import { EpisodeDownloadButton } from "./episode-download-button";
import { EpisodeDetailsButton } from "./episode-details-button";
import { EpisodeReviewsButton } from "./episode-reviews-dialog";
import { isNewEpisode, isUpcomingEpisode } from "./helpers";

export function EpisodeRow({
  meta,
  eagerStill,
  ep,
  progress,
  cinemetaThumbnail,
  cinemetaVideos,
  seriesImdbId,
  spoiler,
  onContextMenu,
}: {
  meta: Meta;
  eagerStill?: boolean;
  ep: Episode;
  progress: { ratio: number; watched: boolean; startedAt: number };
  cinemetaThumbnail?: string;
  cinemetaVideos?: Meta["videos"];
  seriesImdbId?: string | null;
  spoiler?: SpoilerMask;
  onContextMenu?: (e: React.MouseEvent, season: number, episode: number, watched: boolean) => void;
}) {
  const t = useT();
  const { openEpisodeDetail } = useView();
  const playEpisodeLocalAware = useLocalAwareSeriesPlay();
  const { settings } = useSettings();
  const ratingValue = ep.imdbRating ?? ep.voteAverage;
  const ratingIsImdb = ep.imdbRating != null;
  const candidates = useMemo(
    () => episodeImageCandidates(ep, cinemetaThumbnail, settings.hdEpisodeImages),
    [ep.stillPath, ep.stillUrl, cinemetaThumbnail, settings.hdEpisodeImages],
  );
  const [imgIdx, setImgIdx] = useState(0);
  const candidatesKey = candidates.join("\n");
  useEffect(() => {
    // A late Cinemeta/TVDB still must retry the primary, not stay on a fallback.
    setImgIdx(0);
  }, [ep.id, candidatesKey]);
  const still = candidates[Math.min(imgIdx, Math.max(0, candidates.length - 1))];
  const watchedAgo = progress.startedAt > 0 ? formatRelativeWatched(progress.startedAt) : "";
  const absolute = distinctAbsolute(ep.absoluteNumber, ep.orderNumber ?? ep.episodeNumber);
  const resolvedImdbId = useMemo(() => {
    const v = cinemetaVideos?.find(
      (x) => x.season === ep.seasonNumber && x.episode === ep.episodeNumber,
    );
    return v?.id ?? undefined;
  }, [cinemetaVideos, ep.seasonNumber, ep.episodeNumber]);
  const playEpisode = {
    season: ep.seasonNumber,
    episode: ep.episodeNumber,
    runtime: ep.runtime ?? undefined,
    name: ep.name || undefined,
    still,
    overview: ep.overview || undefined,
    imdbId: resolvedImdbId,
  };

  return (
    <div
      data-ep={ep.episodeNumber}
      data-heatmap-season={ep.seasonNumber}
      data-heatmap-episode={ep.episodeNumber}
      data-episode-list-row
      data-no-card-ring
      style={{
        contentVisibility: "auto",
        containIntrinsicSize: "auto var(--episode-row-height, 160px)",
      }}
      onContextMenu={(e) => onContextMenu?.(e, ep.seasonNumber, ep.episodeNumber, progress.watched)}
      onMouseEnter={() => prefetchSegments(meta, playEpisode)}
      className="group flex gap-6 rounded-lg px-4 py-5 transition-colors hover:bg-elevated/30"
    >
      <button
        onClick={() =>
          playEpisodeLocalAware({
            meta,
            episode: playEpisode,
            opts: {
              autoPlay: settings.instantPlay || settings.seasonSourceLock,
              resume: !progress.watched && progress.ratio > 0.01,
            },
            imdbId: seriesImdbId,
            videos: cinemetaVideos,
          })
        }
        onFocus={() => prefetchSegments(meta, playEpisode)}
        className="flex min-w-0 flex-1 gap-6 text-start"
      >
        <div
          data-episode-list-still
          className="relative w-[200px] shrink-0 overflow-hidden rounded-lg"
        >
          <div className={spoiler?.thumb ? SPOILER_THUMB_CLASS : undefined}>
            <Poster
              src={still}
              seed={String(ep.id)}
              episodeNumber={ep.episodeNumber}
              ratio="landscape"
              lazy
              cardWidth={eagerStill ? 200 : undefined}
              onError={() => setImgIdx((i) => Math.min(i + 1, Math.max(0, candidates.length - 1)))}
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
          <span className="absolute start-2 top-2 rounded-md bg-canvas/95 px-1.5 py-0.5 text-[11px] font-semibold text-ink">
            {ep.episodeNumber}
          </span>
          {progress.watched && (
            <span className="absolute end-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-success/20 text-success backdrop-blur-sm">
              <Check size={12} strokeWidth={3} />
            </span>
          )}
          {settings.showEpisodeRating && ratingValue != null && ratingValue > 0 && (
            <div className="pointer-events-none absolute bottom-2 start-2 z-[5] flex items-center gap-1.5 rounded-md bg-black/55 px-1.5 py-0.5 drop-shadow-md backdrop-blur-sm">
              <EpisodeRatingBadge value={ratingValue} isImdb={ratingIsImdb} />
            </div>
          )}
          {progress.ratio > 0.01 && (
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/55">
              <div
                className="h-full bg-accent"
                style={{ width: `${Math.max(2, progress.ratio * 100)}%` }}
              />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h4 className="flex items-center gap-2 truncate text-[16px] font-semibold text-ink">
            <span className={`truncate ${spoiler?.title ? SPOILER_TEXT_CLASS : ""}`}>
              {ep.name || t("Episode {n}", { n: ep.orderNumber ?? ep.episodeNumber })}
            </span>
            {isUpcomingEpisode(ep) ? <UpcomingBadge /> : isNewEpisode(ep) && <NewBadge />}
          </h4>
          <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-ink-subtle">
            <span>
              {[
                `S${ep.orderSeason ?? ep.seasonNumber} E${ep.orderNumber ?? ep.episodeNumber}`,
                absolute != null ? t("Abs E{n}", { n: absolute }) : null,
                ep.runtime ? t("{n} min", { n: ep.runtime }) : null,
                formatAirDate(ep.airDate) || null,
              ]
                .filter((part): part is string => Boolean(part))
                .map(bidiIsolate)
                .join("  ·  ")}
            </span>
            {progress.watched && watchedAgo && (
              <span className="text-success/90">· {t("Watched {ago}", { ago: watchedAgo })}</span>
            )}
            {!progress.watched && progress.ratio > 0.01 && watchedAgo && (
              <span className="text-accent/85">
                · {t("{pct}% watched", { pct: Math.round(progress.ratio * 100) })} · {watchedAgo}
              </span>
            )}
          </p>
          <EpisodeReleaseCountdown date={ep.airDate} />
          {settings.showEpisodeDescription && ep.overview && (
            <p
              dir="auto"
              className={`line-clamp-2 text-[13.5px] leading-relaxed text-ink-muted ${
                spoiler?.desc ? SPOILER_TEXT_CLASS : ""
              }`}
            >
              {ep.overview}
            </p>
          )}
        </div>
      </button>
      <EpisodeReviewsButton
        meta={meta}
        seriesImdbId={seriesImdbId}
        season={ep.seasonNumber}
        episode={ep.episodeNumber}
        episodeTitle={ep.name || undefined}
      />
      <EpisodeDetailsButton
        onClick={() => openEpisodeDetail(meta.id, ep.seasonNumber, ep.episodeNumber, meta)}
      />
      <EpisodeDownloadButton meta={meta} episode={playEpisode} />
    </div>
  );
}
