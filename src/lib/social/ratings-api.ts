import { socialGet, socialPost } from "./client";
import type { MyRating, PublicRating, RatingCounts, RatingTarget } from "@/lib/ratings/types";

/** Changes wait for each other, so none may wait for ever. */
export const RATING_REQUEST_MS = 30_000;

export type RatingInput = RatingTarget & { score: number; review?: string; spoiler?: boolean };

export type UserRatingsPage = {
  items: PublicRating[];
  nextCursor?: string;
  counts: RatingCounts;
  avg: number;
};

/** A network that wants a sign-in first puts its own page in place of every answer. */
function confirmed(answered: boolean): void {
  if (!answered) throw new Error("The account did not answer.");
}

function toMyRating(r: PublicRating): MyRating {
  const parsed = Date.parse(r.at);
  return {
    itemKey: r.itemKey,
    mediaType: r.mediaType,
    score: r.score,
    review: r.review || undefined,
    spoiler: r.spoiler || undefined,
    title: r.title || "",
    poster: r.posterUrl || undefined,
    updatedAt: Number.isFinite(parsed) ? parsed : Date.now(),
  };
}

export async function upsertRating(input: RatingInput): Promise<MyRating> {
  const r = await socialPost<PublicRating>(
    "/social/ratings",
    {
      itemKey: input.itemKey,
      mediaType: input.mediaType,
      score: input.score,
      review: input.review ?? "",
      spoiler: input.spoiler ?? false,
      title: input.title,
      poster: input.poster,
    },
    AbortSignal.timeout(RATING_REQUEST_MS),
  );
  confirmed(typeof r.itemKey === "string");
  return toMyRating(r);
}

export async function deleteRatingRemote(itemKey: string): Promise<void> {
  const limit = AbortSignal.timeout(RATING_REQUEST_MS);
  await socialPost("/social/ratings/delete", { itemKey }, limit);
}

export async function fetchMyRatings(): Promise<MyRating[]> {
  const limit = AbortSignal.timeout(RATING_REQUEST_MS);
  const { ratings } = await socialGet<{ ratings: PublicRating[] }>("/social/ratings/me", limit);
  confirmed(Array.isArray(ratings));
  return ratings.map(toMyRating);
}

export async function fetchUserRatings(
  handle: string,
  opts: { type?: string; cursor?: string } = {},
  signal?: AbortSignal,
): Promise<UserRatingsPage> {
  const q = new URLSearchParams();
  if (opts.type && opts.type !== "all") q.set("type", opts.type);
  if (opts.cursor) q.set("cursor", opts.cursor);
  const qs = q.toString();
  return socialGet<UserRatingsPage>(
    `/social/u/${encodeURIComponent(handle)}/ratings${qs ? `?${qs}` : ""}`,
    signal,
  );
}
