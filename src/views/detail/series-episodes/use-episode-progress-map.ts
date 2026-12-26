import { useMemo } from "react";
import { getEpisodeProgress, createEpisodeProgressSnapshot } from "@/lib/episode-progress";
import { episodeSpoilerMasks, spoilerMaskFor, type SpoilerMask } from "@/lib/spoilers";
import type { Episode } from "@/lib/providers/tmdb";
import { airedOnly } from "../helpers";
import { watchedThreshold } from "@/lib/watched-threshold";
import type { Settings } from "@/lib/settings/types";

export function useEpisodeProgressMap({
  episodes,
  metaId,
  traktKey,
  traktWatched,
  stremioWatched,
  simklWatched,
  pmdbWatched,
  mwVersion,
  pageActive,
  settings,
}: {
  episodes: Episode[];
  metaId: string;
  traktKey: string;
  traktWatched: Set<string>;
  stremioWatched?: Set<string>;
  simklWatched?: Set<string>;
  pmdbWatched?: Set<string>;
  mwVersion: number;
  /** The player saves the position without a signal, so it is read again when the page is back. */
  pageActive: boolean;
  settings: Parameters<typeof spoilerMaskFor>[0] &
    Pick<Settings, "animeWatchedThreshold" | "nonAnimeWatchedThreshold">;
}) {
  const watchedThresholdValue = watchedThreshold(settings, false, 85);
  const progressByEp = useMemo(() => {
    const local = createEpisodeProgressSnapshot();
    const m = new Map<number, ReturnType<typeof getEpisodeProgress>>();
    for (const ep of episodes) {
      m.set(
        ep.episodeNumber,
        getEpisodeProgress(
          metaId,
          ep.seasonNumber,
          ep.episodeNumber,
          ep.runtime,
          traktKey,
          traktWatched,
          stremioWatched,
          undefined,
          simklWatched,
          undefined,
          undefined,
          undefined,
          pmdbWatched,
          undefined,
          local,
        ),
      );
    }
    return m;
  }, [
    episodes,
    metaId,
    traktKey,
    traktWatched,
    stremioWatched,
    simklWatched,
    pmdbWatched,
    mwVersion,
    pageActive,
    watchedThresholdValue,
  ]);

  const nextUpEp = useMemo(() => {
    for (const ep of episodes) {
      if (!progressByEp.get(ep.episodeNumber)?.watched) return ep.episodeNumber;
    }
    return null;
  }, [episodes, progressByEp]);

  const masks = episodeSpoilerMasks(
    settings,
    episodes.map((ep) => ep.episodeNumber),
    (epNumber) => progressByEp.get(epNumber)?.watched ?? false,
  );
  const spoilerFor = (epNumber: number): SpoilerMask =>
    masks.get(epNumber) ?? spoilerMaskFor(settings, { watched: false, isNextUp: false });

  const airedEps = airedOnly(episodes, (ep) => ep.airDate);
  const allWatched =
    airedEps.length > 0 && airedEps.every((ep) => progressByEp.get(ep.episodeNumber)?.watched);

  return { progressByEp, nextUpEp, spoilerFor, allWatched };
}
