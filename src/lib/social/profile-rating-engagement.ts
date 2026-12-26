import { socialGet } from "./client";
import { captureSessionScope } from "@/lib/theme-auth";
import type { QuickReview } from "./quick-reviews";

export type RatingEngagement = Map<string, { likes: number; comments: number }>;

/** Read counters in pages, rather than making a separate request for every rating. */
export async function loadProfileRatingEngagement(
  handle: string,
  signal: AbortSignal,
): Promise<RatingEngagement> {
  const isCurrent = captureSessionScope();
  const result: RatingEngagement = new Map();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    signal.throwIfAborted();
    if (!isCurrent()) throw new Error("Account changed");
    const query = new URLSearchParams({ limit: "50" });
    if (cursor) query.set("cursor", cursor);
    const page = await socialGet<{ items: QuickReview[]; nextCursor?: string }>(
      `/social/u/${encodeURIComponent(handle)}/reviews?${query}`,
      signal,
    );
    signal.throwIfAborted();
    if (!isCurrent()) throw new Error("Account changed");
    for (const row of page.items) {
      result.set(`${row.contentType}:${row.contentId}`, {
        likes: row.reactions.count,
        comments: row.comments.count,
      });
    }
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error("Repeated ratings cursor");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return result;
}
