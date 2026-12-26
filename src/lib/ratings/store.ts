import { useEffect, useMemo, useState } from "react";
import { durableRemoveItem } from "@/lib/durable-store";
import { setItemWithRecovery } from "@/lib/storage-recovery";
import { accountScope, accountsHere, subscribeAuthor } from "@/lib/theme-auth";
import type { MyRating } from "./types";

// Ratings are published under the name of a Harbor account, so each account has a list of its own.
const LIST_PREFIX = "harbor.ratings.of.";
const OLD_KEY = "harbor.ratings.v1";
const PROFILES_KEY = "harbor.profiles.v1";
const subs = new Set<() => void>();

type RatingMap = Record<string, MyRating>;

/** Lists that the storage did not take, by name. */
const memoryFallback = new Map<string, RatingMap>();

function listKey(): string | null {
  const scope = accountScope();
  return scope && LIST_PREFIX + scope;
}

/** The old list of the open profile, when it has settings of its own and so its own list. */
function ownOldListKey(): string | null {
  try {
    const s = JSON.parse(localStorage.getItem(PROFILES_KEY) ?? "{}") as {
      profiles?: Array<{ id: string; settingsLinked?: boolean }>;
      activeId?: string | null;
    };
    const p = s.profiles?.find((x) => x.id === s.activeId);
    const own = `harbor.ratings.${p?.id}`;
    return p?.settingsLinked === false && localStorage.getItem(own) !== null ? own : null;
  } catch {
    return null;
  }
}

const oldListKey = () => ownOldListKey() ?? OLD_KEY;

/**
 * The old list was common to everybody who shares their settings, and it does not say whose a rating
 * is. So only the first account may take it over, and only while there is no other one here. A list
 * of the profile's own goes to the first account of that profile, whoever else is here.
 */
function mayTakeOldList(): boolean {
  if (ownOldListKey()) return true;
  for (let i = 0; i < localStorage.length; i += 1) {
    if (localStorage.key(i)?.startsWith(LIST_PREFIX)) return false;
  }
  return accountsHere() === 1;
}

subscribeAuthor(() => {
  for (const s of subs) s();
});

function coerce(raw: unknown): MyRating | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.itemKey !== "string" || typeof e.score !== "number") return null;
  const mt = e.mediaType;
  const mediaType =
    mt === "movie" || mt === "series" || mt === "anime" || mt === "manga" ? mt : "movie";
  return {
    itemKey: e.itemKey,
    mediaType,
    score: e.score,
    review: typeof e.review === "string" && e.review ? e.review : undefined,
    spoiler: e.spoiler === true || undefined,
    title: typeof e.title === "string" ? e.title : "",
    poster: typeof e.poster === "string" ? e.poster : undefined,
    updatedAt: typeof e.updatedAt === "number" ? e.updatedAt : 0,
    unsent: e.unsent === true || e.unsent === "score" ? e.unsent : undefined,
  };
}

/** Ratings are of a Harbor account, whose id the name of the list holds: it still has to get these. */
export function holdsUnsentRatings(name: string): boolean {
  if (!name.startsWith(LIST_PREFIX)) return false;
  try {
    const list = JSON.parse(localStorage.getItem(name) ?? "{}") as Record<string, MyRating | null>;
    return Object.values(list).some((rating) => rating?.unsent);
  } catch {
    return false;
  }
}

function read(): RatingMap {
  const key = listKey();
  if (!key) return {};
  const held = memoryFallback.get(key);
  if (held) return { ...held };
  try {
    const own = localStorage.getItem(key);
    const raw = own ?? (mayTakeOldList() ? localStorage.getItem(oldListKey()) : null);
    if (!raw) return {};
    const obj = JSON.parse(raw) as unknown;
    if (!obj || typeof obj !== "object") return {};
    const out: RatingMap = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const r = coerce(v);
      // The old list does not say what the account has got.
      if (r) out[k] = own === null ? { ...r, unsent: r.unsent ?? true } : r;
    }
    return out;
  } catch {
    return {};
  }
}

function write(map: RatingMap): boolean {
  const key = listKey();
  if (!key) return true;
  const taken = mayTakeOldList() ? oldListKey() : null;
  const payload = JSON.stringify(map);
  const persisted = setItemWithRecovery(key, payload);
  if (persisted) {
    memoryFallback.delete(key);
    if (taken) durableRemoveItem(taken);
  } else {
    memoryFallback.set(key, map);
    console.warn("[ratings] localStorage exhausted, holding ratings in memory only");
  }
  for (const s of subs) s();
  return persisted;
}

function slimmed(map: RatingMap, dropReviews: boolean): RatingMap {
  const out: RatingMap = {};
  for (const [k, v] of Object.entries(map)) {
    // The account keeps the other reviews.
    const keep = !dropReviews || v.unsent === true;
    out[k] = { ...v, poster: undefined, review: keep ? v.review : undefined };
  }
  return out;
}

export function subscribeRatings(fn: () => void): () => void {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

export function readRatings(): MyRating[] {
  return Object.values(read()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getRating(itemKey: string): MyRating | null {
  return read()[itemKey] ?? null;
}

export function setRatingLocal(r: MyRating): void {
  const map = read();
  map[r.itemKey] = r;
  write(map);
}

export function setRatingsLocalBulk(list: MyRating[]): boolean {
  if (list.length === 0) return true;
  const map = read();
  for (const r of list) map[r.itemKey] = r;
  if (write(map)) return true;
  if (write(slimmed(map, false))) return true;
  if (write(slimmed(map, true))) return true;
  const key = listKey();
  if (key) memoryFallback.set(key, map);
  for (const s of subs) s();
  return false;
}

/** Those of the list that the account has not got yet, and that are here as they are in the list. */
export function stillUnsent(list: MyRating[]): MyRating[] {
  const map = read();
  return list.filter((r) => map[r.itemKey]?.unsent && map[r.itemKey].updatedAt === r.updatedAt);
}

export function markRatingsSent(list: MyRating[]): void {
  const map = read();
  for (const r of stillUnsent(list)) map[r.itemKey] = { ...map[r.itemKey], unsent: undefined };
  write(map);
}

/** Takes back a change of these: they are as they were before it, or gone. */
export function putBackRatings(list: MyRating[], before: Map<string, MyRating>): void {
  const map = read();
  for (const { itemKey } of list) {
    const was = before.get(itemKey);
    if (was) map[itemKey] = was;
    else delete map[itemKey];
  }
  write(map);
}

export function removeRatingLocal(itemKey: string): void {
  const map = read();
  if (!(itemKey in map)) return;
  delete map[itemKey];
  write(map);
}

/**
 * The account's copy wins, except over a later change of this PC that it has not got yet. What the
 * account had and has no more was removed on another device, unless it lost everything at once.
 */
export function mergeServerRatings(list: MyRating[]): { toSend: MyRating[] } {
  const local = read();
  const server = new Map(list.map((r) => [r.itemKey, r]));
  const toSend: MyRating[] = [];
  const known = Object.values(local).filter((r) => !r.unsent);
  const lost = list.length === 0 && known.length > 1;
  for (const mine of Object.values(local)) {
    const theirs = server.get(mine.itemKey);
    if (!theirs && !mine.unsent && !lost) continue;
    if (theirs && !(mine.unsent && mine.updatedAt > theirs.updatedAt)) continue;
    const { review, spoiler } = (mine.unsent === "score" && theirs) || mine;
    toSend.push({ ...mine, review, spoiler, unsent: mine.unsent ?? true });
  }
  const next: RatingMap = {};
  for (const r of [...list, ...toSend]) next[r.itemKey] = r;
  write(next);
  return { toSend };
}

export function useMyRatings(): MyRating[] {
  const [list, setList] = useState<MyRating[]>(readRatings);
  useEffect(() => {
    const tick = () => setList(readRatings());
    subs.add(tick);
    return () => {
      subs.delete(tick);
    };
  }, []);
  return list;
}

export function useRating(itemKey: string | undefined): MyRating | null {
  const list = useMyRatings();
  return useMemo(
    () => (itemKey ? (list.find((r) => r.itemKey === itemKey) ?? null) : null),
    [list, itemKey],
  );
}
