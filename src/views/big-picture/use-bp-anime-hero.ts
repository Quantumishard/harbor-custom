import { useMemo } from "react";
import type { AnimeFilterOpts } from "@/lib/anime-filter";
import type { HostedHeroItem } from "@/lib/anime-hosted-hero";
import type { Meta } from "@/lib/cinemeta";
import { useAnimeHeroSlides } from "@/views/anime/use-anime-hero-slides";
import { useSettings } from "@/lib/settings";
import type { LibraryItem } from "@/lib/stremio";
import { useAnimeTopPicks } from "@/lib/use-anime-top-picks";
import { useWatchHistoryRecommendations } from "@/lib/use-watch-history-recs";
import type { RowState } from "@/views/anime/anime-rows";
import { useAnimeHeroSelection } from "@/views/anime/use-anime-hero-selection";
import { useVisibleAnimePicks } from "@/views/anime/use-visible-anime-picks";

const HERO_TRENDING = 30;

export type BpAnimeHero = {
  metas: Meta[];
  slides: Meta[];
  hosted: HostedHeroItem[] | null;
  anilistTrending: Meta[];
};

export function useBpAnimeHero(
  rowsByKey: Record<string, RowState>,
  filterOpts: AnimeFilterOpts,
  dormant: boolean,
  anilistTrendingAll: Meta[],
): BpAnimeHero {
  const { settings } = useSettings();
  const anilistTrending = useMemo(
    () => anilistTrendingAll.slice(0, HERO_TRENDING),
    [anilistTrendingAll],
  );
  const { hero, hosted } = useAnimeHeroSelection(
    rowsByKey,
    anilistTrending,
    filterOpts,
    settings.tmdbKey,
  );

  const slides = useAnimeHeroSlides(hero.metas, filterOpts, !dormant, {
    hasHostedBackground: !!hosted?.some((m) => !!m.background),
  });
  return { metas: hero.metas, slides, hosted, anilistTrending };
}

export function useBpAnimeTopPicks(params: {
  libItems: LibraryItem[];
  continueWatching: LibraryItem[];
  heroMetas: Meta[];
  hosted: HostedHeroItem[] | null;
  filterOpts: AnimeFilterOpts;
}): Meta[] {
  const { libItems, continueWatching, heroMetas, hosted, filterOpts } = params;
  const { settings } = useSettings();
  const watchHistoryRecs = useWatchHistoryRecommendations(continueWatching);
  const { picks: raw } = useAnimeTopPicks({
    libItems,
    continueWatching,
    heroMetas,
    watchHistoryRecs,
    favoriteGenres: settings.animeFavoriteGenres,
  });
  return useVisibleAnimePicks(raw, heroMetas, hosted, filterOpts);
}
