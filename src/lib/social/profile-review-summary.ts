import { captureSessionScope, currentAuthor } from "@/lib/theme-auth";
import { socialGet } from "./client";
import type { PublicRating } from "@/lib/ratings/types";
import type { QuickReview } from "./quick-reviews";

const cache = new Map<string, { at: number; task: Promise<QuickReview> }>();
let active = 0;
const waiting: Array<() => void> = [];

/** Visible profile ratings share bounded reads of their existing canonical reviews. */
export function loadProfileReviewSummary(
  handle: string,
  rating: Pick<PublicRating, "id" | "reviewId" | "itemKey" | "mediaType">,
): Promise<QuickReview> {
  const key = JSON.stringify([
    currentAuthor()?.id,
    handle,
    rating.mediaType,
    rating.itemKey,
    rating.reviewId ?? rating.id,
  ]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.task;
  const isCurrent = captureSessionScope();
  const task = (async () => {
    if (active >= 4) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      if (!isCurrent()) throw new Error("Account changed");
      const id = rating.reviewId ?? rating.id;
      const signal = AbortSignal.timeout(10_000);
      const query = new URLSearchParams({
        contentType: rating.mediaType,
        contentId: rating.itemKey,
        limit: "1",
      });
      const review = id
        ? await socialGet<QuickReview>(`/social/reviews/${encodeURIComponent(id)}`, signal)
        : (
            await socialGet<{ items: QuickReview[] }>(
              `/social/u/${encodeURIComponent(handle)}/reviews?${query}`,
              signal,
            )
          ).items.find(
            (row) => row.contentType === rating.mediaType && row.contentId === rating.itemKey,
          );
      if (!isCurrent()) throw new Error("Account changed");
      if (
        !review?.id ||
        review.contentType !== rating.mediaType ||
        review.contentId !== rating.itemKey
      )
        throw new Error("Review unavailable");
      return review;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  })().catch((error) => {
    if (cache.get(key)?.task === task) cache.delete(key);
    throw error;
  });
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), task });
  return task;
}
