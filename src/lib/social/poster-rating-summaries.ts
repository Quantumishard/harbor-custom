import { captureSessionScope, currentAuthor } from "@/lib/theme-auth";
import { socialPost } from "./client";
import { rememberTitleHoverSummary, type FriendReviewMark } from "./friend-review-index";

type Author = { handle: string; displayName?: string; avatarUrl?: string };
type Summary = {
  contentType: string;
  contentId: string;
  averageScore: number | null;
  totalVisible: number;
  friendsCount: number;
  friends: Author[];
  ratersCount?: number;
  recentRaters?: Author[];
};
type Entry = {
  key: string;
  contentType: string;
  contentId: string;
  users: number;
  sent: boolean;
  isCurrent: () => boolean;
};
const pending = new Map<string, Entry>();
const nextRead = new Map<string, number>();
let timer: ReturnType<typeof setTimeout> | undefined;
let active = 0;

function marks(authors: Author[], count: number): FriendReviewMark[] {
  return authors
    .filter((author) => author?.handle)
    .map((author) => ({
      handle: author.handle,
      alias: author.displayName || author.handle,
      avatarUrl: author.avatarUrl,
      at: 0,
      totalCount: count,
    }));
}
function rememberRead(key: string, delay: number) {
  if (nextRead.size >= 500) nextRead.delete(nextRead.keys().next().value!);
  nextRead.set(key, Date.now() + delay);
}
function flush() {
  timer = undefined;
  if (active >= 2) return;
  const entries: Entry[] = [];
  for (const entry of pending.values()) {
    if (entry.sent) continue;
    if (!entry.users || !entry.isCurrent()) {
      pending.delete(entry.key);
      continue;
    }
    entries.push(entry);
    if (entries.length === 50) break;
  }
  if (!entries.length) return;
  for (const entry of entries) entry.sent = true;
  active++;
  void socialPost<{ items: Summary[] }>(
    "/social/reviews/summaries",
    {
      items: entries.map(({ contentType, contentId }) => ({ contentType, contentId })),
    },
    AbortSignal.timeout(10_000),
  )
    .then(({ items }) => {
      const summaries = new Map(
        items.map((item) => [JSON.stringify([item.contentType, item.contentId]), item]),
      );
      for (const entry of entries) {
        if (!entry.isCurrent()) continue;
        const item = summaries.get(JSON.stringify([entry.contentType, entry.contentId]));
        if (!item || !Array.isArray(item.friends) || !Number.isFinite(item.friendsCount)) continue;
        rememberTitleHoverSummary(entry.contentType, entry.contentId, {
          averageScore:
            typeof item.averageScore === "number" && Number.isFinite(item.averageScore)
              ? item.averageScore
              : null,
          total: item.totalVisible,
          friends: marks(item.friends, item.friendsCount),
          community: marks(item.recentRaters ?? [], item.ratersCount ?? item.totalVisible),
        });
        rememberRead(entry.key, 60_000);
      }
    })
    .catch(() => {
      // Posters never fall back to expensive per-person history scans.
      for (const entry of entries) if (entry.isCurrent()) rememberRead(entry.key, 15_000);
    })
    .finally(() => {
      for (const entry of entries) if (pending.get(entry.key) === entry) pending.delete(entry.key);
      active--;
      flush();
    });
  if (active < 2) flush();
}

/** Coalesce visible posters into shared reads; leaving the viewport cancels unsent work. */
export function queuePosterRatingSummary(contentType: string, contentId: string): () => void {
  const author = currentAuthor();
  if (!author?.id) return () => {};
  const key = JSON.stringify([author.id, contentType, contentId]);
  if ((nextRead.get(key) ?? 0) > Date.now()) return () => {};
  let entry = pending.get(key);
  if (entry && !entry.isCurrent()) {
    pending.delete(key);
    entry = undefined;
  }
  if (!entry) {
    entry = {
      key,
      contentType,
      contentId,
      users: 0,
      sent: false,
      isCurrent: captureSessionScope(),
    };
    pending.set(key, entry);
  }
  entry.users++;
  const own = entry;
  if (!timer) timer = setTimeout(flush, 24);
  let cancelled = false;
  return () => {
    if (cancelled) return;
    cancelled = true;
    own.users--;
    if (!own.users && !own.sent && pending.get(key) === own) pending.delete(key);
  };
}
