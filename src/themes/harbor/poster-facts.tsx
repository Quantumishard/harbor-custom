import { Star, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import { labelFor as classicAwardLabel, type ClassicWin } from "@/components/card-award";
import type { CardBadge } from "@/components/card-score-stack";
import { awardSourceMeta, type AwardWin } from "@/lib/anime-awards";
import { t as translate, useT } from "@/lib/i18n";
import { FACTS_BOX_STYLE, FACTS_LINE_STYLE } from "./card-caption";

export type PosterFactsProps = {
  score?: string;
  /** The score is still looked up: its place is kept, so the other facts stay where they are. */
  scorePending?: boolean;
  /** None was found: beside other facts a dash stands in its place, for the same reason. */
  scoreMissing?: boolean;
  isNew?: boolean;
  /** A film's own mark: a rerun (with its year) or in cinemas. Never together with New. */
  status?: "rerun" | "cinema";
  statusYear?: string;
  dub?: boolean;
  awardYear?: string;
  awardTitle?: string;
  /** Plain facts after the score, such as the year on the spotlight card. */
  details?: readonly string[];
};

const shownDetails = (details?: readonly string[]) =>
  details?.filter((d) => d.trim().length > 0) ?? [];

const hasFactsBesideScore = (facts: PosterFactsProps) =>
  !!(facts.isNew || facts.status || facts.dub || facts.awardYear) ||
  shownDetails(facts.details).length > 0;

/** Whether the facts line has a fact to show, or keeps a place for one. */
export function hasPosterFacts(facts: PosterFactsProps): boolean {
  return !!(facts.score || facts.scorePending) || hasFactsBesideScore(facts);
}

/**
 * The facts line under a poster's title: what Harbor rows no longer lay on the poster. It takes
 * the caption's sizes and leaves out what does not fit beside the rest, the last fact first;
 * with a `className` it has a card's own sizes and as many lines as it needs. `end` is the
 * line's last item and always shown.
 * With an `end` and no fact the line has no gap above it, so an `end` that shows nothing costs
 * no height, and the item keeps its place in the tree when the facts arrive.
 */
export function PosterFacts({
  score,
  scorePending,
  scoreMissing,
  isNew,
  status,
  statusYear,
  dub,
  awardYear,
  awardTitle,
  details,
  className,
  end,
}: PosterFactsProps & { className?: string; end?: ReactNode }) {
  const t = useT();
  const more = shownDetails(details);
  const beside = hasFactsBesideScore({ isNew, status, dub, awardYear, details });
  const noScore = !!scoreMissing && !score && !scorePending && beside;
  const any = !!(score || scorePending) || beside;
  if (!any && !end) return null;
  const facts = (
    <>
      {(score || scorePending || noScore) && (
        <span
          dir="ltr"
          title={noScore ? t("Not rated") : undefined}
          className={`inline-flex items-center gap-1 font-semibold tabular-nums ${noScore ? "" : score ? "text-ink-muted" : "invisible"}`}
        >
          <Star size={11} strokeWidth={0} fill="currentColor" aria-hidden />
          {noScore ? (
            <span className="relative">
              <span className="invisible">0.0</span>
              <span className="absolute inset-0">–</span>
            </span>
          ) : (
            score || "0.0"
          )}
        </span>
      )}
      {more.map((d, i) => (
        <span key={`${d}-${i}`}>{d}</span>
      ))}
      {isNew && (
        <span className="font-semibold text-[color:var(--harbor-page-accent,var(--color-ink))]">
          {t("New")}
        </span>
      )}
      {status && (
        <span className="font-semibold text-ink-muted">
          {status === "rerun" ? t("Rerun") : t("In Cinema")}
          {status === "rerun" && statusYear ? ` · ${statusYear}` : ""}
        </span>
      )}
      {dub && <span>{t("Dub")}</span>}
      {awardYear && (
        <span title={awardTitle} className="inline-flex items-center gap-1 text-[#d9b96a]">
          <Trophy size={11} strokeWidth={2.4} aria-hidden />
          <span dir="ltr">{awardYear}</span>
        </span>
      )}
    </>
  );
  if (className !== undefined) {
    return (
      <div
        data-poster-facts
        className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 leading-snug ${className}`}
      >
        {facts}
        {end}
      </div>
    );
  }
  return (
    <div
      data-poster-facts
      className="flex min-w-0 items-center gap-x-3 text-ink-subtle"
      style={any ? FACTS_LINE_STYLE : undefined}
    >
      {any && (
        <div
          className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 overflow-hidden"
          style={FACTS_BOX_STYLE}
        >
          {facts}
        </div>
      )}
      {end}
    </div>
  );
}

/**
 * The value a rating pill shows for its first badge, without the source's logo. Simkl's keeps the
 * decimal its pill drops: here it stands where other cards have IMDb's.
 */
export function cardBadgeText(badge: CardBadge): string {
  switch (badge.kind) {
    case "rating":
      return badge.value;
    case "rt":
      return `${badge.value}%`;
    case "audience":
    case "trakt":
      return `${Math.round(badge.value)}%`;
    case "letterboxd":
      return (badge.value / 2).toFixed(1);
    case "simkl":
      return badge.value.toFixed(1);
    case "metacritic":
    case "mdblist":
      return String(Math.round(badge.value));
  }
}

/**
 * The facts from the state a card already holds for its overlays. The user's settings that
 * hide a badge hide its fact: rating sources (no badge, no score), `showCardBadges` (New, rerun,
 * in cinemas), `showDubBadge` (folded into `hasDub`), `cardAwardDisplay: "none"` (award).
 */
export function posterFactsFrom(state: {
  badges: readonly CardBadge[];
  /** The rating that will lead the badges is not known yet: only its place is kept. */
  ratingPending: boolean;
  ratingMissing: boolean;
  isNew: boolean;
  rerun: boolean;
  inCinema: boolean;
  /** The release year a rerun badge names. */
  year?: string;
  showCardBadges: boolean;
  hasDub: boolean;
  awardDisplay: string;
  animeWin?: AwardWin | null;
  classicWin?: ClassicWin | null;
}): PosterFactsProps {
  const first = state.ratingPending ? undefined : state.badges[0];
  const award =
    state.awardDisplay === "none"
      ? null
      : state.animeWin
        ? {
            awardYear: String(state.animeWin.year),
            awardTitle: `${awardSourceMeta(state.animeWin.source).name} · ${state.animeWin.categoryName} (${state.animeWin.year})`,
          }
        : state.classicWin
          ? {
              awardYear: classicAwardLabel(state.classicWin, translate),
              awardTitle: classicAwardLabel(state.classicWin, translate),
            }
          : null;
  // As on the poster: a rerun wins over "in cinemas", and either one replaces New.
  const status = !state.showCardBadges
    ? null
    : state.rerun
      ? { status: "rerun" as const, ...(state.year ? { statusYear: state.year } : {}) }
      : state.inCinema
        ? { status: "cinema" as const }
        : null;
  return {
    score: first ? cardBadgeText(first) : undefined,
    scorePending: state.ratingPending,
    scoreMissing: state.ratingMissing,
    isNew: state.showCardBadges && state.isNew,
    ...status,
    dub: state.hasDub,
    ...award,
  };
}
