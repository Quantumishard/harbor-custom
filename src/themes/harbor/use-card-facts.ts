import type { RefObject } from "react";
import { useClassicAwardWin } from "@/components/card-award";
import { useAnimeCardIds } from "@/components/pick-card/use-anime-card-ids";
import { useCardScoreState } from "@/components/use-card-score-state";
import { useCardSharedState } from "@/components/use-card-shared-state";
import { findTopAward, parseAwardYear } from "@/lib/anime-awards";
import { isCardAnimeId } from "@/lib/card-anime";
import type { Meta } from "@/lib/cinemeta";
import { useTmdbImdbId } from "@/lib/providers/tmdb";
import { useSettings } from "@/lib/settings";
import { posterFactsFrom, type PosterFactsProps } from "./poster-facts";

/**
 * The facts and state marks of a Harbor chart or spotlight card, read through the hooks and the
 * lookup a poster card uses, so the "anime rating" setting (MAL or IMDb) is followed here too.
 */
export function useHarborCardFacts(
  meta: Meta,
  cardRef: RefObject<HTMLElement | null>,
  awardLookupName?: string,
): {
  facts: PosterFactsProps;
  marks: { watched: boolean; inWatchlist: boolean; inLocalLibrary: boolean };
} {
  const { settings } = useSettings();
  const isAnime = isCardAnimeId(meta.id);
  const imdbId = useTmdbImdbId(meta.id) ?? undefined;
  const shared = useCardSharedState({ meta, settings, imdbId, cardRef });
  // These cards draw their poster through usePosterChain, so only the rating needs the IMDb id.
  const { animeImdb } = useAnimeCardIds(meta.id, isAnime && settings.animeCardRating === "imdb");
  const { cardBadges, ratingPending, ratingMissing } = useCardScoreState({
    meta,
    settings,
    imdbId,
    animeImdbId: animeImdb,
    animeRating: isAnime && settings.showMalBadge ? meta.imdbRating : undefined,
    cardRef,
  });
  const awardsOn = settings.cardAwardDisplay !== "none";
  const classicWin = useClassicAwardWin(meta, !isAnime && awardsOn ? imdbId : undefined, cardRef);
  const year = parseAwardYear(meta.releaseInfo);
  const animeWin =
    isAnime && awardsOn
      ? (findTopAward(awardLookupName ?? meta.name, year) ?? findTopAward(meta.name, year))
      : null;
  return {
    facts: posterFactsFrom({
      badges: cardBadges,
      ratingPending,
      ratingMissing,
      isNew: !!shared.newBadge,
      rerun: shared.rerun,
      inCinema: shared.inCinema && !shared.rerun,
      year: meta.releaseInfo,
      showCardBadges: settings.showCardBadges,
      hasDub: shared.hasDub,
      awardDisplay: settings.cardAwardDisplay,
      animeWin,
      classicWin: isAnime ? null : classicWin,
    }),
    marks: {
      watched: shared.watched,
      inWatchlist: shared.inWatchlist,
      inLocalLibrary: shared.inLocalLibrary,
    },
  };
}
