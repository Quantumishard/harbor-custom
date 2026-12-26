import type { TraktEpisodeRef } from "./ids";
import type { TraktTarget } from "./types";
import { getSession } from "./session";
import { watchedThresholdForId } from "@/lib/watched-threshold";

const KEY = "harbor.trakt.pendingstops.v1";
import { activeProfileId } from "@/lib/active-profile-id";
import { sendingInTurn } from "@/lib/send-waiting";
import { setItemWithRecovery } from "@/lib/storage-recovery";

function storageKey(): string {
  return `${KEY}.${activeProfileId()}`;
}
// Room for weeks without a connection; past that the oldest go.
const MAX = 500;
const DEFAULT_WATCHED_PCT = 70;

export type PendingStop = {
  metaId: string;
  episode?: TraktEpisodeRef;
  progress: number;
  watchedThresholdPct?: number;
  verifiedTarget?: TraktTarget;
  at: number;
  /** Who watched it, null when the service did not say the name. */
  account?: string | null;
};

export type ScrobbleStopOutcome = "recorded" | "already-recorded" | "not-found" | "failed";

export type FlushDeps = {
  hasSession: () => boolean;
  /** Whether Trakt has asked for fewer requests just now. */
  isSlowedDown?: () => boolean;
  resolveTarget: (metaId: string, episode?: TraktEpisodeRef) => TraktTarget | null;
  commit: (
    target: TraktTarget,
    metaId: string,
    progress: number,
    watchedThresholdPct?: number,
    verifiedOnly?: boolean,
  ) => Promise<ScrobbleStopOutcome>;
};

function keyOf(p: Pick<PendingStop, "metaId" | "episode" | "verifiedTarget">): string {
  const t = p.verifiedTarget;
  if (t?.kind === "episode") {
    const ids = (value: object) =>
      JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    return t.episodeIds && Object.keys(t.episodeIds).length
      ? `verified:episode:${ids(t.episodeIds)}`
      : `verified:show:${ids(t.show.ids)}:${t.season}:${t.number}`;
  }
  if (t?.kind === "movie")
    return `verified:movie:${JSON.stringify(Object.entries(t.ids).sort(([a], [b]) => a.localeCompare(b)))}`;
  const e = p.episode;
  return `${p.metaId}|${e?.season ?? ""}|${e?.episode ?? ""}`;
}

function stored(): PendingStop[] {
  try {
    const raw = localStorage.getItem(storageKey());
    const parsed = raw ? (JSON.parse(raw) as PendingStop[]) : [];
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.metaId === "string") : [];
  } catch {
    return [];
  }
}

/** Whose titles count now: the name of the account, null when the service did not say it, undefined
 *  when nobody is signed in. */
function accountNow(): string | null | undefined {
  const session = getSession();
  return session ? (session.username ?? null) : undefined;
}

function load(): PendingStop[] {
  const list = stored();
  const account = accountNow();
  if (account === undefined || list.every((p) => p.account !== undefined)) return list;
  // From before titles knew their account. Every new sign-in dropped them then, so they are from this one.
  const owned = list.map((p) => (p.account === undefined ? { ...p, account } : p));
  save(owned);
  return owned;
}

/** A sign-in can end by itself, so titles outlast it. They go to nobody but who watched them. */
function loadOwn(): PendingStop[] {
  const account = accountNow();
  return load().filter((p) => p.account === account);
}

function save(list: PendingStop[]): void {
  try {
    setItemWithRecovery(storageKey(), JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* ignore */
  }
}

/** Somebody signs in anew. Titles of a sign-in without a name could be another person's. */
export function forgetUnnamedStops(): void {
  const list = load();
  const named = list.filter((p) => p.account != null);
  if (named.length < list.length) save(named);
}

export function listPendingStops(): PendingStop[] {
  return load();
}

export function recordPendingStop(
  metaId: string,
  episode: TraktEpisodeRef | undefined,
  progress: number,
  watchedThresholdPct = DEFAULT_WATCHED_PCT,
  verifiedTarget?: TraktTarget,
): PendingStop | undefined {
  if (
    !metaId ||
    !Number.isFinite(progress) ||
    progress < watchedThresholdPct ||
    verifiedTarget?.kind === "show"
  )
    return;
  const next: PendingStop = {
    metaId,
    episode,
    progress: Math.max(0, Math.min(100, progress)),
    watchedThresholdPct,
    ...(verifiedTarget ? { verifiedTarget } : {}),
    at: Date.now(),
    account: accountNow(),
  };
  const previous = load();
  const isSame = (p: PendingStop) => p.account === next.account && keyOf(p) === keyOf(next);
  const same = previous.find(isSame);
  if (same) next.at = Math.max(next.at, same.at + 1);
  save([next, ...previous.filter((p) => !isSame(p))]);
  scheduleRetry();
  return next;
}

function clearPending(pending: PendingStop): void {
  // A newer completion can have arrived while this request was in flight.
  save(
    load().filter(
      (p) => keyOf(p) !== keyOf(pending) || p.at !== pending.at || p.account !== pending.account,
    ),
  );
}

// In-process live writes own their exact pending row until they settle. If the
// process exits before acknowledgement, the durable row survives for replay.
const liveWrites = new Map<string, PendingStop>();
function liveKey(owner: string, p: PendingStop): string {
  return `${owner}|${p.account}|${keyOf(p)}`;
}

export function beginPendingStop(
  ...args: Parameters<typeof recordPendingStop>
): (outcome: ScrobbleStopOutcome) => void {
  const owner = storageKey();
  const pending = recordPendingStop(...args);
  if (!pending) return () => {};
  const key = liveKey(owner, pending);
  liveWrites.set(key, pending);
  return (outcome) => {
    if (liveWrites.get(key) === pending) liveWrites.delete(key);
    if (owner !== storageKey()) return;
    if (outcome !== "failed") clearPending(pending);
    else scheduleRetry();
  };
}

let flushDeps: FlushDeps | null = null;

type FlushResult = { flushed: number; remaining: number };
let flushing: Promise<FlushResult> | null = null;
const RETRY_SOON_MS = 20_000;
const RETRY_INTERVAL_MS = 60_000;
let soonTimer: number | null = null;

function attemptFlush(): void {
  if (
    !flushDeps?.hasSession() ||
    !loadOwn().length ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  )
    return;
  void flushPendingStops().catch(() => {});
}

function scheduleRetry(): void {
  if (typeof window === "undefined" || !flushDeps || soonTimer !== null) return;
  soonTimer = window.setTimeout(() => {
    soonTimer = null;
    attemptFlush();
  }, RETRY_SOON_MS);
}

export function flushPendingStops(deps?: FlushDeps): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = replayPendingStops(deps).finally(() => {
    flushing = null;
  });
  return flushing;
}

const sendWaiting = sendingInTurn<PendingStop>(keyOf);

async function replayPendingStops(deps?: FlushDeps): Promise<FlushResult> {
  const d = deps ?? flushDeps;
  if (!d || !d.hasSession()) return { flushed: 0, remaining: load().length };
  const owner = storageKey();
  const account = accountNow();
  const stillOwned = () => owner === storageKey() && account === accountNow() && d.hasSession();
  const flushed = await sendWaiting(loadOwn(), async (p) => {
    if (!stillOwned() || d.isSlowedDown?.()) return "stop";
    if (liveWrites.has(liveKey(owner, p))) return "skipped";
    const target = p.verifiedTarget ?? d.resolveTarget(p.metaId, p.episode);
    if (!target) return "skipped";
    let outcome: ScrobbleStopOutcome = "failed";
    const thresholdPct =
      p.watchedThresholdPct ?? watchedThresholdForId(p.metaId, undefined, DEFAULT_WATCHED_PCT);
    try {
      outcome = await d.commit(
        target,
        p.metaId,
        p.progress >= thresholdPct ? 100 : p.progress,
        thresholdPct,
        Boolean(p.verifiedTarget),
      );
    } catch {
      outcome = "failed";
    }
    if (!stillOwned()) return "stop";
    if (outcome === "failed") return "failed";
    // not-found is terminal: the episode is absent from the catalog, so retrying is pointless.
    clearPending(p);
    return "done";
  });
  return { flushed, remaining: load().length };
}

export function armOnlineFlush(deps?: FlushDeps): () => void {
  flushDeps = deps ?? null;
  if (typeof window === "undefined") return () => {};
  const onOnline = () => attemptFlush();
  window.addEventListener("online", onOnline);
  const interval = window.setInterval(attemptFlush, RETRY_INTERVAL_MS);
  scheduleRetry();
  return () => {
    window.removeEventListener("online", onOnline);
    window.clearInterval(interval);
    if (soonTimer !== null) window.clearTimeout(soonTimer);
    soonTimer = null;
    if (flushDeps === deps) flushDeps = null;
  };
}
