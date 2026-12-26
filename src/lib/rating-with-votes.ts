import type { TmdbDetail } from "@/lib/providers/tmdb/tmdb-details";

type TranslateVotes = (key: string, vars: { n: number }) => string;

export function voteLabel(n: number, t: TranslateVotes): string {
  // Plural selection needs the number before we add the local digit grouping.
  return t("{n} votes", { n }).replace(String(n), n.toLocaleString());
}

/** "8.4 · 1,204 votes"; just the rating when its source gives no votes. */
export function ratingWithVotes(
  { rating, voteCount }: Pick<TmdbDetail, "rating" | "voteCount">,
  t: TranslateVotes,
): string | undefined {
  if (!rating || voteCount <= 0) return rating;
  return `${rating} · ${voteLabel(voteCount, t)}`;
}
