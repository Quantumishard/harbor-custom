import { captureSessionScope } from "@/lib/theme-auth";
import { deleteRatingRemote, fetchMyRatings, upsertRating } from "@/lib/social/ratings-api";
import { takingTurns } from "@/lib/in-turn";
import { getRating, setRatingLocal, removeRatingLocal } from "./store";
import type { MyRating, RatingTarget } from "./types";

/** Longest review a rating may carry. Shared so every review surface agrees. */
export const REVIEW_MAX = 4000;

// An answer may come after the next change of the same rating (including from different rating
// surfaces). Only the latest operation for an item may update or restore the shared optimistic
// rating cache.
const ratingWriteVersions = new Map<string, number>();
function nextRatingWrite(itemKey: string): number {
  const version = (ratingWriteVersions.get(itemKey) ?? 0) + 1;
  ratingWriteVersions.set(itemKey, version);
  return version;
}
function isLatestRatingWrite(itemKey: string, version: number): boolean {
  return ratingWriteVersions.get(itemKey) === version;
}

const turn = takingTurns();

/**
 * Changes reach the account one after the other, in the order they are made: it keeps what arrives
 * last. One that waited while somebody else signed in or was opened is not made for that account.
 */
export function inRatingTurn<T>(change: () => Promise<T>): Promise<T> {
  const isCurrent = captureSessionScope();
  return turn(async () => {
    if (!isCurrent()) throw new Error("Account changed");
    return change();
  });
}

function statusOf(e: unknown): number | undefined {
  return (e as { status?: number })?.status;
}

/** The rating after a change here, which the account has not got yet. */
export function changedRating(
  target: RatingTarget,
  score: number,
  words: { review?: string; spoiler?: boolean } | undefined,
  prev: MyRating | null | undefined,
): MyRating {
  // Words that still wait here go with the new score.
  const own = words ?? (prev?.unsent === true ? prev : undefined);
  const { review, spoiler } = own ?? prev ?? {};
  return {
    itemKey: target.itemKey,
    mediaType: target.mediaType,
    score,
    review: review?.trim() || undefined,
    spoiler: spoiler || undefined,
    title: target.title,
    poster: target.poster,
    updatedAt: Date.now(),
    unsent: own ? true : "score",
  };
}

/** `words` only when they were edited. Without them the review stays as it is in the account. */
export async function rate(
  target: RatingTarget,
  score: number,
  words?: { review?: string; spoiler?: boolean },
): Promise<void> {
  const version = nextRatingWrite(target.itemKey);
  const prev = getRating(target.itemKey);
  const mine = changedRating(target, score, words, prev);
  setRatingLocal(mine);
  try {
    const saved = await inRatingTurn(async () => {
      // It may have been written on another PC since this one asked for it.
      const held =
        mine.unsent === "score" &&
        (await fetchMyRatings()).find((r) => r.itemKey === target.itemKey);
      const { review, spoiler } = held || mine;
      return upsertRating({ ...target, score, review, spoiler });
    });
    if (isLatestRatingWrite(target.itemKey, version)) setRatingLocal(saved);
  } catch (e) {
    const status = statusOf(e);
    if (
      isLatestRatingWrite(target.itemKey, version) &&
      status &&
      status >= 400 &&
      status < 500 &&
      status !== 429
    ) {
      if (prev) setRatingLocal(prev);
      else removeRatingLocal(target.itemKey);
    }
    throw e;
  }
}

export async function unrate(itemKey: string): Promise<void> {
  const isCurrent = captureSessionScope();
  const version = nextRatingWrite(itemKey);
  const prev = getRating(itemKey);
  removeRatingLocal(itemKey);
  try {
    await inRatingTurn(() => deleteRatingRemote(itemKey));
    // The list of the account may have brought it back since.
    if (isLatestRatingWrite(itemKey, version)) removeRatingLocal(itemKey);
  } catch (e) {
    if (prev && isCurrent() && isLatestRatingWrite(itemKey, version)) setRatingLocal(prev);
    throw e;
  }
}
