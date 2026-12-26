import { t } from "@/lib/i18n";
import { changedRating, inRatingTurn } from "@/lib/ratings/actions";
import {
  markRatingsSent,
  mergeServerRatings,
  putBackRatings,
  readRatings,
  setRatingsLocalBulk,
  stillUnsent,
} from "@/lib/ratings/store";
import { socialPost } from "@/lib/social/client";
import { fetchMyRatings, RATING_REQUEST_MS, upsertRating } from "@/lib/social/ratings-api";
import { captureSessionScope } from "@/lib/theme-auth";
import type { MyRating, RatingMediaType, RatingTarget } from "@/lib/ratings/types";

export type BulkRatingItem = RatingTarget & { score: number; review?: string };
export type BulkProgress = (written: number, failed: number, note?: string) => void;

const MAX_CHUNK = 200;
const MIN_CHUNK = 25;
const SINGLE_GAP_MS = 1100;
const RETRY_WAIT_MS = 3000;
const SLOW_DOWN_WAIT_MS = 6000;
const ITEM_KEY_CAP = 200;
const TITLE_CAP = 300;
const REVIEW_CAP = 4000;
const POSTER_CAP = 600;
const DEAD_CHUNKS = 3;
const DEAD_ITEMS = 6;
const POSTER_RE = /^https:\/\/[^\s<>"']+$/i;
const MEDIA_TYPES = new Set<string>(["movie", "series", "anime", "manga"]);
const NOT_DEPLOYED = new Set([404, 405, 501]);

type Wire = {
  itemKey: string;
  mediaType: RatingMediaType;
  score: number;
  review?: string;
  spoiler?: boolean;
  title: string;
  poster?: string;
};

type BulkReply = { written?: number; failed?: Array<{ itemKey?: string; error?: string }> };

type Acc = { written: number; failed: number; note?: string };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function statusOf(e: unknown): number {
  return (e as { status?: number })?.status ?? 0;
}

function addNote(acc: Acc, note: string): void {
  acc.note = acc.note ? `${acc.note} ${note}` : note;
}

function cleanPoster(raw: string | undefined): string | undefined {
  const s = raw?.trim();
  return s && s.length <= POSTER_CAP && POSTER_RE.test(s) ? s : undefined;
}

function toWire(item: BulkRatingItem): Wire | null {
  const itemKey = item.itemKey?.trim() ?? "";
  if (!itemKey || itemKey.length > ITEM_KEY_CAP) return null;
  if (!MEDIA_TYPES.has(item.mediaType)) return null;
  const score = Math.round(item.score);
  if (!Number.isFinite(score) || score < 1 || score > 10) return null;
  const review = item.review?.trim().slice(0, REVIEW_CAP);
  return {
    itemKey,
    mediaType: item.mediaType,
    score,
    review: review || undefined,
    title: (item.title ?? "").replace(/\s+/g, " ").trim().slice(0, TITLE_CAP),
    poster: cleanPoster(item.poster),
  };
}

function prepare(items: BulkRatingItem[]): { wire: Wire[]; rejected: number } {
  const byKey = new Map<string, Wire>();
  let rejected = 0;
  for (const item of items) {
    const w = toWire(item);
    if (!w) {
      rejected += 1;
      continue;
    }
    byKey.set(w.itemKey, w);
  }
  return { wire: [...byKey.values()], rejected };
}

function bodyOf(r: MyRating): Wire {
  const { itemKey, mediaType, score, review, spoiler, title } = r;
  return { itemKey, mediaType, score, review, spoiler, title, poster: cleanPoster(r.poster) };
}

async function sendChunk(chunk: MyRating[], acc: Acc): Promise<void> {
  const list = stillUnsent(chunk);
  let written = 0;
  if (list.length > 0) {
    const reply = await socialPost<BulkReply>(
      "/social/ratings/bulk",
      { items: list.map(bodyOf) },
      AbortSignal.timeout(RATING_REQUEST_MS),
    );
    written = Math.max(0, Math.min(list.length, Number(reply.written) || 0));
    const rejects = Array.isArray(reply.failed) ? reply.failed : [];
    if (rejects.length > 0) console.warn("[ratings-import] server rejected", rejects.slice(0, 5));
    const refused = new Set(rejects.map((r) => r.itemKey));
    const taken = list.filter((r) => !refused.has(r.itemKey));
    if (taken.length === written) markRatingsSent(taken);
  }
  // What was changed here in the meantime is sent with that change.
  acc.written += chunk.length - list.length + written;
  acc.failed += list.length - written;
}

async function bulkPhase(
  list: MyRating[],
  acc: Acc,
  report: () => void,
  stopped: () => boolean,
): Promise<{ next: number; fallback: boolean }> {
  let i = 0;
  let size = MAX_CHUNK;
  let tries = 0;
  let dead = 0;
  while (i < list.length) {
    if (stopped()) return { next: list.length, fallback: false };
    const chunk = list.slice(i, i + size);
    try {
      await inRatingTurn(() => sendChunk(chunk, acc));
      i += chunk.length;
      tries = 0;
      dead = 0;
      report();
      continue;
    } catch (e) {
      const status = statusOf(e);
      if (NOT_DEPLOYED.has(status)) return { next: i, fallback: true };
      if (status === 401 || status === 403) {
        acc.failed += list.length - i;
        report();
        return { next: list.length, fallback: false };
      }
      if (status === 413 && size > MIN_CHUNK) {
        size = Math.max(MIN_CHUNK, Math.floor(size / 2));
        tries = 0;
        continue;
      }
      tries += 1;
      if (tries <= (status === 429 ? 5 : 2)) {
        await sleep(status === 429 ? SLOW_DOWN_WAIT_MS : RETRY_WAIT_MS);
        continue;
      }
      acc.failed += chunk.length;
      i += chunk.length;
      tries = 0;
      dead += 1;
      report();
      if (dead >= DEAD_CHUNKS) {
        acc.failed += list.length - i;
        addNote(acc, t("The server stopped responding, the rest stayed on this device."));
        report();
        return { next: list.length, fallback: false };
      }
    }
  }
  return { next: list.length, fallback: false };
}

async function sendOne(
  r: MyRating,
  stopped: () => boolean,
): Promise<"ok" | "rejected" | "unreachable"> {
  for (let tries = 0; tries < 3 && !stopped(); tries += 1) {
    try {
      await inRatingTurn(async () => {
        if (stillUnsent([r]).length === 0) return;
        await upsertRating(r);
        markRatingsSent([r]);
      });
      return "ok";
    } catch (e) {
      const status = statusOf(e);
      if (status === 429) {
        await sleep(SLOW_DOWN_WAIT_MS);
        continue;
      }
      if (status >= 400 && status < 500) return "rejected";
      await sleep(RETRY_WAIT_MS);
    }
  }
  return "unreachable";
}

async function singlePhase(
  list: MyRating[],
  acc: Acc,
  report: () => void,
  stopped: () => boolean,
): Promise<void> {
  let dead = 0;
  for (let i = 0; i < list.length; i += 1) {
    if (stopped()) return;
    const outcome = await sendOne(list[i], stopped);
    if (outcome === "ok") acc.written += 1;
    else acc.failed += 1;
    dead = outcome === "unreachable" ? dead + 1 : 0;
    report();
    if (dead >= DEAD_ITEMS) {
      acc.failed += list.length - i - 1;
      addNote(acc, t("The server stopped responding, the rest stayed on this device."));
      report();
      return;
    }
    if (i < list.length - 1) await sleep(SINGLE_GAP_MS);
  }
}

/**
 * Of many ratings at once the account takes all, and leaves out a review it refuses without a word.
 * So the reviews that are `written` in Harbor go one by one: a refused one stays where it is.
 */
async function send(
  list: MyRating[],
  written: (r: MyRating) => boolean,
  acc: Acc,
  report: () => void,
  stopped: () => boolean,
): Promise<void> {
  const many = list.filter((r) => !written(r));
  const phase = await bulkPhase(many, acc, report, stopped);
  if (phase.fallback) {
    addNote(acc, t("Bulk upload is not live yet, sending one rating per second."));
    report();
  }
  const singles = phase.fallback ? many.slice(phase.next) : [];
  await singlePhase([...singles, ...list.filter(written)], acc, report, stopped);
}

/** Brings the ratings of the account and of this PC together. */
export function matchRatings(): Promise<{ toSend: MyRating[] }> {
  return inRatingTurn(async () => mergeServerRatings(await fetchMyRatings()));
}

export function sendRatings(list: MyRating[], stopped: () => boolean): Promise<void> {
  const acc = { written: 0, failed: 0 };
  return send(
    list,
    (r) => !!r.review,
    acc,
    () => {},
    stopped,
  );
}

async function reachAccount(stopped: () => boolean): Promise<boolean> {
  for (let tries = 0; tries < 3 && !stopped(); tries += 1) {
    if (tries > 0) await sleep(RETRY_WAIT_MS);
    try {
      await matchRatings();
      return true;
    } catch {
      /* A short trouble on the way does not end the import. */
    }
  }
  return false;
}

export async function importRatingsBulk(
  items: Array<RatingTarget & { score: number; review?: string }>,
  onProgress: BulkProgress,
  signal?: AbortSignal,
): Promise<{ written: number; failed: number }> {
  const { wire, rejected } = prepare(items);
  const acc: Acc = { written: 0, failed: rejected };
  const report = () => onProgress(acc.written, acc.failed, acc.note);
  if (wire.length === 0) {
    report();
    return { written: acc.written, failed: acc.failed };
  }

  const isCurrent = captureSessionScope();
  const stopped = () => !!signal?.aborted || !isCurrent();
  // A list from elsewhere seldom brings reviews: those of the account stay with the new scores.
  const reached = await reachAccount(stopped);
  if (stopped()) return { written: acc.written, failed: acc.failed };
  const before = new Map(readRatings().map((r) => [r.itemKey, r]));
  const brought = new Set(wire.filter((w) => w.review).map((w) => w.itemKey));
  const list = wire.map((w) =>
    changedRating(w, w.score, w.review ? { review: w.review } : undefined, before.get(w.itemKey)),
  );
  const persisted = setRatingsLocalBulk(list);
  if (!persisted)
    addNote(acc, t("Local storage is full, these ratings live on your account only."));
  report();

  if (!reached) {
    acc.failed += list.length;
    addNote(acc, t("The server stopped responding, the rest stayed on this device."));
    report();
    return { written: acc.written, failed: acc.failed };
  }
  await send(list, (r) => !!r.review && !brought.has(r.itemKey), acc, report, stopped);
  // Cancelled: the next start would send the rest.
  if (signal?.aborted) putBackRatings(stillUnsent(list), before);
  return { written: acc.written, failed: acc.failed };
}
