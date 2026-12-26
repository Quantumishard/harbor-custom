import {
  libraryGetOneStrict,
  libraryPut,
  resolvedEpisodeCoords,
  StremioRefusal,
  type LibraryItem,
} from "@/lib/stremio";
import { isNuvioProviderActive } from "./active-profile-id";
import { withItemLock } from "./stremio-item-lock";
import { recordAfter, type Play } from "./stremio-play-record";
import { isMadeUpAccount, stremioSignIns } from "./stremio-session";
import { setItemOrThrow } from "./storage-recovery";

const KEY = "harbor.stremio.write-queue.v1";

/** A card that was put away, and the episode it stood at. */
type PutAway = { id: string; at: string; stoodAt: { season: number; episode: number } | null };

/** What waits of one title: a change of its record, and then what was done with it, in that order. */
type Pending = {
  authKey: string;
  /** Whose account it is, or the profile when nobody knows. The next sign-in brings another key. */
  user?: string;
  item?: LibraryItem;
  /** The episode ticks the account had before this change. Missing in entries of older versions. */
  ticksBefore?: string | null;
  plays?: (Play | PutAway)[];
};

type PutOptions = {
  acknowledged?: boolean;
  /** For a change of the episode ticks: what the account had. Left out, the ticks are only a copy. */
  ticksBefore?: string | null;
};

const queue = new Map<string, Pending>();
const activeWrites = new Map<string, symbol>();
let loaded = false;
let started = false;

function queueKey(authKey: string, id: string): string {
  return JSON.stringify([authKey, id]);
}

function idOf({ item, plays }: Pending): string | undefined {
  return item?._id ?? plays?.[0]?.id;
}

function isPutAway(play: Play | PutAway): play is PutAway {
  return "stoodAt" in play;
}

/** Whose a key was, also after another sign-in has taken its place. */
const owners = new Map<string, string>();
/** Somebody whose account is not known: whoever is next in that profile. */
const inProfile = (id: string) => `profile:${id}`;

function mtimeMs(item: Pick<LibraryItem, "_mtime"> | null | undefined): number {
  const m = item?._mtime as unknown;
  if (typeof m === "number" && Number.isFinite(m)) return m;
  const parsed = Date.parse(String(m ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function readStored(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(raw)) {
      for (const p of raw) {
        const id = p && idOf(p);
        if (typeof id === "string" && typeof p.authKey === "string") {
          // Entries of older versions do not say whose they are.
          queue.set(queueKey(p.authKey, id), { ...p, user: owners.get(p.authKey) ?? p.user });
        }
      }
    }
  } catch {}
}

/** What waits under a key that nobody has any more goes over to the new one of the same account. */
function followSignIns(signIns: ReturnType<typeof stremioSignIns>): void {
  for (const [key, pending] of queue) {
    const { authKey, user } = pending;
    if (!user || signIns.some((one) => one.authKey === authKey)) continue;
    const next = signIns.find((one) => [one.user, inProfile(one.profileId)].includes(user));
    if (!next) continue;
    const nextKey = queueKey(next.authKey, idOf(pending)!);
    const since = queue.get(nextKey);
    // A change of the record that waits there is sent first.
    if (since?.item) continue;
    const plays = [...(pending.plays ?? []), ...(since?.plays ?? [])].sort(
      (one, other) => Date.parse(one.at) - Date.parse(other.at),
    );
    queue.delete(key);
    const now = { authKey: next.authKey, user: owners.get(next.authKey) };
    queue.set(nextKey, { ...pending, ...now, ...(plays.length > 0 && { plays }) });
  }
}

function load(): void {
  const signIns = stremioSignIns();
  // Also while nothing waits: a film that runs notes its place under the sign-in it began with.
  for (const { authKey, user, profileId } of signIns)
    owners.set(authKey, user && !isMadeUpAccount(user) ? user : inProfile(profileId));
  readStored();
  followSignIns(signIns);
}

function persist(acknowledged = false): void {
  try {
    setItemOrThrow(KEY, JSON.stringify([...queue.values()]));
  } catch (error) {
    if (acknowledged) throw error;
  }
}

function ticksOf(item: LibraryItem | null | undefined): string | null {
  return item?.state?.watched || null;
}

function enqueue(key: string, change: Pending, acknowledged = false): void {
  const existing = queue.get(key);
  change.user = owners.get(change.authKey) ?? change.user;
  // It carries on a tick that already waits, so it also keeps what that tick started from.
  if (change.item && change.ticksBefore === undefined) {
    change.ticksBefore = existing?.item ? existing.ticksBefore : ticksOf(change.item);
  }
  queue.set(key, change);
  try {
    persist(acknowledged);
  } catch (error) {
    if (existing) queue.set(key, existing);
    else queue.delete(key);
    throw error;
  }
}

/** The title without its place, null when that is a later one than the card stood at. */
function withoutPlace(title: LibraryItem | null, { at, stoodAt }: PutAway): LibraryItem | null {
  if (!title?.state) return null;
  const now = resolvedEpisodeCoords(title);
  if (now && stoodAt && (now.season - stoodAt.season || now.episode - stoodAt.episode) > 0)
    return null;
  return { ...title, state: { ...title.state, timeOffset: 0 }, _mtime: at };
}

/** The ticks after a waiting change: another device may have ticked episodes in the meantime. */
function ticksAfter(pending: Pending, remote: LibraryItem | null): string | null {
  const here = ticksOf(pending.item);
  const there = ticksOf(remote);
  if (!there || pending.ticksBefore === undefined) return here;
  return there === pending.ticksBefore ? here : there;
}

/** The title as the account has it now with a waiting change, null for nothing. */
function changed(pending: Pending, remote: LibraryItem | null): LibraryItem | null {
  const { item } = pending;
  if (!item) return null;
  // Queued playback progress must preserve the current explicit bookmark state.
  const removed = remote ? remote.removed === true : true;
  const temp = removed || (remote ? remote.temp === true : true);
  const state = { ...item.state, watched: ticksAfter(pending, remote) } as LibraryItem["state"];
  return { ...item, state, removed, temp };
}

/**
 * What all that waits makes of the title as the account has it now, null for nothing. What came into
 * the account later stays, but what was done last counts while it `isNow`, whatever the clocks say.
 */
function applied(pending: Pending, remote: LibraryItem | null, isNow = false): LibraryItem | null {
  const { item, plays = [] } = pending;
  const seconds = (at: string | undefined) => Math.floor(mtimeMs({ _mtime: at ?? "" }) / 1000);
  const isLater = (at: string) => seconds(at) > seconds(remote?._mtime);
  let record = item && isLater(item._mtime) ? changed(pending, remote) : null;
  for (const play of plays) {
    if (!isLater(play.at) && !(isNow && play === plays.at(-1))) continue;
    const base = record ?? remote;
    record = (isPutAway(play) ? withoutPlace(base, play) : recordAfter(play, base)) ?? record;
  }
  return record;
}

export type CloudLibraryPutResult = { ok: boolean; sealed: boolean };

/**
 * Detailed result for callers that must distinguish an intentional Nuvio seal
 * from a successful Stremio write or a queued failure.
 */
export async function cloudLibraryPutDetailed(
  authKey: string,
  item: LibraryItem,
  options: PutOptions = {},
): Promise<CloudLibraryPutResult> {
  if (isNuvioProviderActive()) return { ok: true, sealed: true };
  load();
  const key = queueKey(authKey, item._id);
  const queuedAtStart = queue.get(key);
  const write = Symbol();
  activeWrites.set(key, write);
  try {
    await libraryPut(authKey, item);
    const queued = queue.get(key);
    if (
      queued?.item &&
      queued === queuedAtStart &&
      activeWrites.get(key) === write &&
      mtimeMs(queued.item) <= mtimeMs(item)
    ) {
      // What was played meanwhile is not in it.
      if (queued.plays) queue.set(key, { ...queued, item: undefined, ticksBefore: undefined });
      else queue.delete(key);
      persist();
    }
    return { ok: true, sealed: false };
  } catch {
    if (activeWrites.get(key) !== write) {
      if (options.acknowledged)
        throw new Error("A newer library change replaced this pending write.");
      return { ok: false, sealed: false };
    }
    const existing = queue.get(key);
    if (mtimeMs(item) >= mtimeMs(existing?.item)) {
      const change = { authKey, item, ticksBefore: options.ticksBefore, plays: existing?.plays };
      enqueue(key, change, options.acknowledged);
    }
    return { ok: false, sealed: false };
  } finally {
    if (activeWrites.get(key) === write) activeWrites.delete(key);
  }
}

export async function cloudLibraryPut(
  authKey: string,
  item: LibraryItem,
  options: PutOptions = {},
): Promise<boolean> {
  return (await cloudLibraryPutDetailed(authKey, item, options)).ok;
}

/**
 * Notes what was played, to be sent with `flushTitle`: Harbor can be closed before the account has
 * answered. What it makes of the record is only worked out then, so nothing is undone that came
 * into the account meanwhile.
 */
export function notePlay(authKey: string, play: Play): void {
  if (isNuvioProviderActive()) return;
  load();
  const key = queueKey(authKey, play.id);
  const waiting = queue.get(key);
  const before = waiting?.plays ?? [];
  const last = before.at(-1);
  // What begins once more after its end was watched all the same.
  const goesOn =
    !!last && !isPutAway(last) && last.videoId === play.videoId && (play.isOver || !last.isOver);
  const plays = [...(goesOn ? before.slice(0, -1) : before), play];
  enqueue(key, { ...waiting, authKey, plays });
}

/**
 * Takes the resume point of a removed card out of the account. The card itself is never written: a
 * page can show an old copy, and the episodes that were ticked since then would go with it.
 */
export async function cloudClearPosition(
  authKey: string,
  card: LibraryItem,
  at: string,
  options: { acknowledged?: boolean } = {},
): Promise<boolean> {
  if (isNuvioProviderActive()) return true;
  load();
  const key = queueKey(authKey, card._id);
  const waiting = queue.get(key);
  // Noted like a play, before the account is asked: Harbor can be closed until it answers.
  const putAway = { id: card._id, at, stoodAt: resolvedEpisodeCoords(card) };
  enqueue(key, { ...waiting, authKey, plays: [...(waiting?.plays ?? []), putAway] });
  const isSent = await withItemLock(card._id, () => flushTitle(authKey, card._id, true));
  // The storage may have had no room for it, and then it would not wait.
  if (!isSent) persist(options.acknowledged);
  return isSent;
}

export async function flushWriteQueue(): Promise<void> {
  // Nuvio mode seals Stremio writes, but the queue must survive so unsynced
  // changes replay when the Stremio provider is active again.
  if (isNuvioProviderActive()) return;
  load();
  if (queue.size === 0) return;
  // Whoever does not answer, or has ended that sign-in, is not asked again for every other title.
  const silent = new Set<string>();
  // Snapshot this pass: writes queued during an awaited request belong to the next pass.
  // eslint-disable-next-line unicorn/no-useless-spread
  for (const [key, pending] of [...queue.entries()]) {
    if (silent.has(pending.authKey)) continue;
    const isAnswered = await withItemLock(idOf(pending)!, () => send(key, pending)).catch(
      () => true,
    );
    if (isAnswered) continue;
    silent.add(pending.authKey);
    if (queue.get(key) !== pending) continue;
    // It may be the only one that cannot be asked for: the next pass begins with another.
    queue.delete(key);
    queue.set(key, pending);
  }
  persist();
}

/** Sends what waits of one title, for whoever has its lock. False when something still does. */
export async function flushTitle(authKey: string, id: string, isNow = false): Promise<boolean> {
  load();
  const key = queueKey(authKey, id);
  const pending = queue.get(key);
  if (!pending) return true;
  await send(key, pending, isNow).catch(() => {});
  persist();
  return !queue.has(key);
}

/**
 * Sends what waits of one title before a newer change of it, which would make it too old. False when
 * the account is silent. What it refuses does not wait for ever in the way of the newer change.
 */
export async function sendOlder(authKey: string, id: string): Promise<boolean> {
  load();
  const key = queueKey(authKey, id);
  let sent: Pending | undefined;
  let isAnswered = true;
  // What is noted meanwhile is older too.
  for (let next = queue.get(key); isAnswered && next && next !== sent; next = queue.get(key)) {
    sent = next;
    isAnswered = await send(key, next).catch(() => true);
  }
  persist();
  return isAnswered;
}

/** Resolves false when the account does not answer, and fails when it says no to the change. */
async function send(key: string, pending: Pending, isNow = false): Promise<boolean> {
  // It was sent while this waited for its turn, or there is more to send by now.
  if (queue.get(key) !== pending) return true;
  const { authKey } = pending;
  const remote = await libraryGetOneStrict(authKey, idOf(pending)!).catch(() => undefined);
  if (remote === undefined) return false;
  // Nothing is written to Stremio while Nuvio is in use, so it waits on.
  if (queue.get(key) !== pending || isNuvioProviderActive()) return true;
  const item = applied(pending, remote, isNow);
  try {
    if (item) await libraryPut(authKey, item);
  } catch (error) {
    if (error instanceof StremioRefusal) throw error;
    return false;
  }
  if (queue.get(key) === pending) queue.delete(key);
  return true;
}

export function startWriteQueueFlusher(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  load();
  window.addEventListener("online", () => {
    if (!isNuvioProviderActive()) void flushWriteQueue();
  });
  window.setInterval(() => {
    if (!isNuvioProviderActive()) void flushWriteQueue();
  }, 60000);
  window.addEventListener("harbor:account-provider-changed", (e) => {
    const detail = (e as CustomEvent)?.detail;
    if (detail?.provider === "stremio" || !isNuvioProviderActive()) {
      void flushWriteQueue();
    }
  });
  if (!isNuvioProviderActive() && queue.size > 0) void flushWriteQueue();
}
