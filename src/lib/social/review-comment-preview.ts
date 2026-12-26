import { captureSessionScope, currentAuthor } from "@/lib/theme-auth";
import { loadReviewCommentPage, type ReviewCommentPage } from "./review-comment-api";

const pages = new Map<string, { at: number; task: Promise<ReviewCommentPage> }>();
let active = 0;
const waiting: Array<() => void> = [];

export function loadCommentPreviewPage(reviewId: string, version: number, cursor?: string) {
  const key = JSON.stringify([currentAuthor()?.id, reviewId, version, cursor]);
  const hit = pages.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.task;
  const isCurrent = captureSessionScope();
  const task = (async () => {
    if (active >= 4) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      if (!isCurrent()) throw new Error("Account changed");
      const page = await loadReviewCommentPage(reviewId, cursor, AbortSignal.timeout(10_000));
      if (!isCurrent()) throw new Error("Account changed");
      return page;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  })().catch((error) => {
    if (pages.get(key)?.task === task) pages.delete(key);
    throw error;
  });
  if (pages.size >= 100) pages.delete(pages.keys().next().value!);
  pages.set(key, { at: Date.now(), task });
  return task;
}
