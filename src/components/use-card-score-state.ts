import { startTransition, useEffect, useState, type RefObject } from "react";
import type { Meta } from "@/lib/cinemeta";
import type { Settings } from "@/lib/settings/types";
import { useOmdbScores, omdbPrefetch } from "@/lib/providers/omdb";
import { useCinemetaRating, cinemetaRatingPrefetch } from "@/lib/providers/cinemeta-rating";
import { useMdblistCardScores, mdblistCardPrefetch } from "@/lib/providers/mdblist-batch";
import { tmdbIdFromImdb, tmdbImdbId, tmdbImdbPending, useTmdbVote } from "@/lib/providers/tmdb";
import { needsImdbForPoster, needsTmdbForPoster } from "@/lib/providers/rpdb";
import { useSimklCardScores, useSimklCardScoresByAnimeId } from "@/lib/simkl/ratings";
import type { CardBadge } from "@/components/card-score-stack";
import { harborImdbTitle, harborImdbTitleCached } from "@/lib/providers/harbor-imdb";
import { isCardAnimeId } from "@/lib/card-anime";
import { observe, observeSettled } from "@/lib/visibility";
import { useProfiledEffect } from "@/components/profiled";
import { createRequestScheduler } from "@/lib/request-scheduler";
import { runAfterScroll } from "@/lib/scroll-activity";

// A row can reveal a dozen cards in one frame. The Harbor title endpoint is
// useful but not urgent, so keep its bursts serialized instead of firing one
// request per card at once.
const ratingLookups = createRequestScheduler({ concurrency: 4 });

/** How many cards want a title's rating: a look-up whose cards are gone is not made any more. */
const wanted = new Map<string, number>();

function countWanted(tt: string, change: 1 | -1): void {
  const count = (wanted.get(tt) ?? 0) + change;
  if (count > 0) wanted.set(tt, count);
  else wanted.delete(tt);
}

/** Harbor's own rating: undefined until its look-up has answered, null when it has none. */
type HarborRating = string | null | undefined;

const ratingText = (rating: number | null) => rating?.toFixed(1) ?? null;

/** What an earlier look-up answered, so a card that comes back does not wait for it again. */
function knownRating(tt: string | undefined): HarborRating {
  const known = tt ? harborImdbTitleCached(tt) : undefined;
  return known === undefined ? undefined : ratingText(known);
}

export function useCardScoreState<T extends HTMLElement>({
  meta,
  settings,
  imdbId,
  animeImdbId,
  animeRating,
  cardRef,
  prefetchPosterIds = false,
}: {
  meta: Meta;
  settings: Settings;
  imdbId?: string;
  animeImdbId?: string;
  animeRating?: string;
  cardRef: RefObject<T | null>;
  prefetchPosterIds?: boolean;
}) {
  const isAnime = isCardAnimeId(meta.id);
  const mediaKind = meta.type === "series" ? "show" : "movie";
  const hasInlineImdb = meta.id.startsWith("tt") && !!meta.imdbRating;
  const wantCinemetaRating = settings.showImdbBadge && !isAnime && !hasInlineImdb;
  const wantAnimeImdb =
    isAnime && settings.showMalBadge && settings.animeCardRating === "imdb" && !!animeImdbId;
  // A Cinemeta card (`tt` id) displays its own inline rating, so the Harbor
  // request adds nothing. A TMDB/addon card can carry an imdbRating it cannot
  // display; skipping the fallback there left the IMDb badge empty.
  const wantHarborRating = isAnime ? wantAnimeImdb : settings.showImdbBadge && !hasInlineImdb;
  const lookupId = isAnime ? animeImdbId : imdbId;
  const ratingTt = wantHarborRating && lookupId?.startsWith("tt") ? lookupId : undefined;
  const [answer, setAnswer] = useState(() => knownRating(ratingTt));
  // The card hears of an answer after the scroll in which it came; one drawn before that has it too.
  const harborRating = answer === undefined ? knownRating(ratingTt) : answer;
  const wantBatchScores =
    settings.showPopcornBadge ||
    settings.showMetacriticBadge ||
    settings.showLetterboxdBadge ||
    settings.showMdblistBadge ||
    settings.showTraktBadge ||
    settings.showSimklBadge;
  const wantsOmdb = !!settings.omdbKey && (settings.showImdbBadge || settings.showRtBadge);
  const wantsMdblist = !!settings.mdblistKey && wantBatchScores;

  const omdb = useOmdbScores(imdbId);
  const cinemetaRating = useCinemetaRating(wantCinemetaRating ? imdbId : undefined);
  const animeOmdb = useOmdbScores(wantAnimeImdb ? animeImdbId : undefined);
  const animeCinemeta = useCinemetaRating(wantAnimeImdb ? animeImdbId : undefined);
  const tmdbVote = useTmdbVote(
    settings.showTmdbBadge && !isAnime ? meta.id : undefined,
    meta.type === "series" ? "series" : "movie",
    settings.tmdbKey,
  );
  const cardScores = useMdblistCardScores(wantBatchScores ? imdbId : undefined, mediaKind);
  const simklScore = useSimklCardScores(settings.showSimklBadge && !isAnime ? imdbId : undefined);
  const simklAnimeScore = useSimklCardScoresByAnimeId(
    settings.showSimklBadge && isAnime ? meta.id : undefined,
  );
  const simklValue = (isAnime ? simklAnimeScore : simklScore).score ?? cardScores?.simkl ?? null;

  useProfiledEffect(
    "card.rating",
    () => {
      setAnswer(knownRating(ratingTt));
      if (!ratingTt || harborImdbTitleCached(ratingTt) !== undefined) return;
      const element = cardRef.current;
      if (!element) return;
      let cancelled = false;
      let counted = false;
      const off = observeSettled(element, () => {
        counted = true;
        countWanted(ratingTt, 1);
        ratingLookups
          .schedule(ratingTt, async () => (wanted.has(ratingTt) ? harborImdbTitle(ratingTt) : null))
          .catch(() => null)
          .then((rating) => {
            if (cancelled) return;
            runAfterScroll(() => {
              if (!cancelled) startTransition(() => setAnswer(ratingText(rating)));
            });
          });
      });
      return () => {
        cancelled = true;
        off();
        if (counted) countWanted(ratingTt, -1);
      };
    },
    [ratingTt, cardRef],
  );

  useEffect(() => {
    const wantTmdbPoster =
      prefetchPosterIds && needsTmdbForPoster(settings.rpdbKey, meta.id, settings.posterBaseUrl);
    const wantImdbForPoster =
      prefetchPosterIds && needsImdbForPoster(settings.rpdbKey, meta.id, settings.posterBaseUrl);
    if (
      !wantsOmdb &&
      !wantsMdblist &&
      !wantCinemetaRating &&
      !wantAnimeImdb &&
      !wantTmdbPoster &&
      !wantImdbForPoster
    )
      return;
    const element = cardRef.current;
    if (!element) return;
    const kind = meta.type === "series" ? "series" : "movie";
    const offArtwork =
      wantTmdbPoster || wantImdbForPoster
        ? observe(element, (visible) => {
            if (!visible) return;
            offArtwork?.();
            if (wantTmdbPoster) void tmdbIdFromImdb(settings.tmdbKey, meta.id, kind);
            if (wantImdbForPoster) void tmdbImdbId(settings.tmdbKey, meta.id);
          })
        : undefined;
    const needsScoreId = wantsOmdb || wantsMdblist || wantCinemetaRating || wantAnimeImdb;
    let cancelled = false;
    const offScores = needsScoreId
      ? observeSettled(element, async () => {
          const id = imdbId ?? (await tmdbImdbId(settings.tmdbKey, meta.id));
          if (cancelled) return;
          if (id) {
            if (wantsOmdb) void omdbPrefetch(settings.omdbKey, id);
            if (wantsMdblist) mdblistCardPrefetch(id, mediaKind);
            if (wantCinemetaRating) cinemetaRatingPrefetch(id, kind);
          }
          if (wantAnimeImdb && animeImdbId) {
            if (settings.omdbKey) void omdbPrefetch(settings.omdbKey, animeImdbId);
            cinemetaRatingPrefetch(animeImdbId, kind);
          }
        })
      : undefined;
    return () => {
      cancelled = true;
      offArtwork?.();
      offScores?.();
    };
  }, [
    cardRef,
    imdbId,
    animeImdbId,
    meta.id,
    meta.type,
    mediaKind,
    settings.tmdbKey,
    settings.omdbKey,
    settings.mdblistKey,
    settings.rpdbKey,
    settings.posterBaseUrl,
    settings.showImdbBadge,
    settings.showRtBadge,
    wantsOmdb,
    wantsMdblist,
    wantBatchScores,
    wantCinemetaRating,
    wantAnimeImdb,
    prefetchPosterIds,
  ]);

  const cardImdbValue = isAnime
    ? undefined
    : (harborRating ??
      omdb?.imdbRating ??
      cinemetaRating ??
      (meta.id.startsWith("tt") ? meta.imdbRating : undefined));
  const resolvedAnimeRating = wantAnimeImdb
    ? (harborRating ?? animeOmdb?.imdbRating ?? animeCinemeta ?? meta.imdbRating)
    : animeRating;
  const resolvedAnimeSource: "imdb" | "mal" =
    wantAnimeImdb && (harborRating || animeOmdb?.imdbRating || animeCinemeta) ? "imdb" : "mal";
  // Another source's number leads the badges until the IMDb rating is there, Harbor's own or
  // Cinemeta's. A TMDB title's look-up has to wait for its IMDb id, which is asked for when the
  // card comes to rest.
  const wantsRating = !isAnime && wantHarborRating;
  const ratingPending =
    wantsRating &&
    !cardImdbValue &&
    (ratingTt
      ? harborRating === undefined || cinemetaRating === undefined
      : tmdbImdbPending(settings.tmdbKey, meta.id));
  const cardRating = isAnime
    ? settings.showMalBadge
      ? resolvedAnimeRating
      : undefined
    : settings.showImdbBadge && cardImdbValue
      ? cardImdbValue
      : settings.showTmdbBadge && tmdbVote
        ? tmdbVote
        : undefined;

  const cardBadges: CardBadge[] = [];
  if (isAnime) {
    if (settings.showMalBadge && resolvedAnimeRating)
      cardBadges.push({ kind: "rating", source: resolvedAnimeSource, value: resolvedAnimeRating });
  } else {
    if (settings.showImdbBadge && cardImdbValue)
      cardBadges.push({ kind: "rating", source: "imdb", value: cardImdbValue });
    if (settings.showTmdbBadge && tmdbVote)
      cardBadges.push({ kind: "rating", source: "tmdb", value: tmdbVote });
  }
  if (settings.showSimklBadge && simklValue != null)
    cardBadges.push({ kind: "simkl", value: simklValue });
  if (settings.showRtBadge && omdb?.rtCritics != null)
    cardBadges.push({ kind: "rt", value: omdb.rtCritics });
  if (settings.showPopcornBadge && cardScores?.rtAudience != null)
    cardBadges.push({ kind: "audience", value: cardScores.rtAudience });
  if (settings.showMetacriticBadge && cardScores?.metacritic != null)
    cardBadges.push({ kind: "metacritic", value: cardScores.metacritic });
  if (settings.showLetterboxdBadge && cardScores?.letterboxd != null)
    cardBadges.push({ kind: "letterboxd", value: cardScores.letterboxd });
  if (settings.showMdblistBadge && cardScores?.score != null)
    cardBadges.push({ kind: "mdblist", value: cardScores.score });
  if (settings.showTraktBadge && cardScores?.trakt != null)
    cardBadges.push({ kind: "trakt", value: cardScores.trakt });

  /** The IMDb rating was looked for, and neither it nor another source's number is there. */
  const ratingMissing = wantsRating && !ratingPending && cardBadges.length === 0;

  return { cardRating, cardBadges, ratingPending, ratingMissing };
}
