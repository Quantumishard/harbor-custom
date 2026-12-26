import { useMemo } from "react";
import {
  getEpisodeProgress,
  createEpisodeProgressSnapshot,
  type EpisodeProgress,
} from "@/lib/episode-progress";
import type { KitsuEpisode } from "@/lib/providers/kitsu";
import { spoilerMaskFor, type SpoilerMask } from "@/lib/spoilers";
import { airedOnly } from "../helpers";
import { animeSeasonKey } from "./anime-season-key";
import { watchedThreshold } from "@/lib/watched-threshold";
import type { Settings } from "@/lib/settings/types";

const NO_PROGRESS: EpisodeProgress = { ratio: 0, watched: false, startedAt: 0 };

// An episode id is only unique inside its entry: rows built without Kitsu's
// episode list are numbered from 1 in every entry.
const rowKey = (ep: KitsuEpisode): string => `${ep.sourceMetaId ?? ""}|${ep.id}`;

export function useAnimeProgressMap({
  episodes,
  displayEpisodes,
  metaId,
  trackId,
  traktWatched,
  anilistWatched,
  malWatched,
  pmdbWatched,
  entrySourceId,
  entryAnilistWatched,
  entryMalWatched,
  entryAnilistBySource,
  entryMalBySource,
  simklBySource,
  mwVersion,
  pageActive,
  settings,
}: {
  episodes: KitsuEpisode[];
  displayEpisodes: KitsuEpisode[];
  metaId: string;
  trackId?: string;
  traktWatched: Set<string>;
  anilistWatched?: Set<string>;
  malWatched?: Set<string>;
  pmdbWatched?: Set<string>;
  entrySourceId?: string | null;
  entryAnilistWatched?: Set<string>;
  entryMalWatched?: Set<string>;
  entryAnilistBySource?: ReadonlyMap<string, Set<string>>;
  entryMalBySource?: ReadonlyMap<string, Set<string>>;
  /** Simkl watched keys per source entry; "" holds the page's own rows. */
  simklBySource?: ReadonlyMap<string, Set<string>>;
  mwVersion: number;
  /** The player saves the position without a signal, so it is read again when the page is back. */
  pageActive: boolean;
  settings: Parameters<typeof spoilerMaskFor>[0] &
    Pick<Settings, "animeWatchedThreshold" | "nonAnimeWatchedThreshold">;
}) {
  const watchedThresholdValue = watchedThreshold(settings, true, 85);
  const sourceByKey = useMemo(() => {
    const byKey = new Map<string, KitsuEpisode>();
    for (const ep of episodes) {
      if (!byKey.has(rowKey(ep))) byKey.set(rowKey(ep), ep);
    }
    return byKey;
  }, [episodes]);
  const progressFor = useMemo(() => {
    const local = createEpisodeProgressSnapshot();
    const progressByKey = new Map<string, EpisodeProgress>();
    const displayByKey = new Map<string, KitsuEpisode>();
    for (const ep of displayEpisodes) {
      if (!displayByKey.has(rowKey(ep))) displayByKey.set(rowKey(ep), ep);
    }
    return (episode: KitsuEpisode): EpisodeProgress => {
      const key = rowKey(episode);
      const cached = progressByKey.get(key);
      if (cached) return cached;
      // Prefer the source row's coordinates when a season view reuses its episode ID.
      const ep = sourceByKey.get(key) ?? displayByKey.get(key);
      if (!ep) return NO_PROGRESS;
      const isCurrent = ep.sourceMetaId == null;
      const isEntry = entrySourceId != null && ep.sourceMetaId === entrySourceId;
      const seasonKey = animeSeasonKey(ep);
      let prog = getEpisodeProgress(
        ep.sourceMetaId ?? metaId,
        seasonKey,
        ep.number,
        ep.length ?? null,
        ep.imdbId ?? null,
        traktWatched,
        undefined,
        isCurrent
          ? anilistWatched
          : isEntry
            ? entryAnilistWatched
            : entryAnilistBySource?.get(ep.sourceMetaId ?? ""),
        simklBySource?.get(ep.sourceMetaId ?? ""),
        isCurrent
          ? malWatched
          : isEntry
            ? entryMalWatched
            : entryMalBySource?.get(ep.sourceMetaId ?? ""),
        ep.imdbSeason,
        ep.imdbEpisode,
        pmdbWatched,
        ep.absoluteNumber,
        local,
      );
      if (
        isCurrent &&
        !prog.watched &&
        trackId &&
        trackId !== metaId &&
        local.manualWatchedState(metaId, seasonKey, ep.number) !== false
      ) {
        const alt = getEpisodeProgress(
          trackId,
          seasonKey,
          ep.number,
          ep.length ?? null,
          ep.imdbId ?? null,
          traktWatched,
          undefined,
          anilistWatched,
          simklBySource?.get(""),
          malWatched,
          ep.imdbSeason,
          ep.imdbEpisode,
          pmdbWatched,
          ep.absoluteNumber,
          local,
        );
        if (alt.watched || alt.ratio > prog.ratio) prog = alt;
      }
      progressByKey.set(key, prog);
      return prog;
    };
  }, [
    sourceByKey,
    displayEpisodes,
    metaId,
    trackId,
    traktWatched,
    anilistWatched,
    malWatched,
    pmdbWatched,
    entrySourceId,
    entryAnilistWatched,
    entryMalWatched,
    entryAnilistBySource,
    entryMalBySource,
    simklBySource,
    mwVersion,
    pageActive,
    watchedThresholdValue,
  ]);

  const nextUpEp = useMemo(() => {
    const scan = displayEpisodes.length > 0 ? displayEpisodes : episodes;
    for (const ep of scan) {
      if (!progressFor(ep).watched) return ep;
    }
    return null;
  }, [displayEpisodes, episodes, progressFor]);

  const nextUpId = nextUpEp ? nextUpEp.id : null;
  const nextUpNum = nextUpEp ? nextUpEp.number : null;

  const spoilerFor = (ep: KitsuEpisode): SpoilerMask =>
    spoilerMaskFor(settings, {
      watched: progressFor(ep).watched,
      isNextUp: ep.id === nextUpId,
    });

  const allWatched = useMemo(() => {
    const aired = airedOnly(displayEpisodes, (ep) => ep.airdate);
    return aired.length > 0 && aired.every((ep) => progressFor(ep).watched);
  }, [displayEpisodes, progressFor]);

  return { progressFor, nextUpNum, nextUpId, spoilerFor, allWatched };
}
