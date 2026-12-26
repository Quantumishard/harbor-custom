import { activeProfileId } from "@/lib/active-profile-id";
import { harborAccountOf, subscribeAuthor } from "@/lib/theme-auth";
import { queueChangedSections, rateLimitRemaining, runPull, runPush } from "./engine";
import { syncIdFor } from "./id-map";
import { clearParked, readParked } from "./parked";
import { enqueueClear, enqueueDirty, queueSize, queuedSince } from "./queue";
import { boundAccount, lastPullAt } from "./revs";
import { subscribeSyncEnabled, syncEnabled } from "./preference";
import { registerRosterSection } from "./roster-section";
import { docKey, isAccountSection, sectionAdapter } from "./sections";
import { patchSyncStatus } from "./status";
import { ACCOUNT_SCOPE, type SectionKey } from "./types";

/**
 * 2500ms is chosen against three real numbers rather than taste: a row drag emits one
 * mutation per step, nginx sits at 6r/m on some routes, and the existing ratings push
 * already self throttles at 1100ms.
 */
const DEBOUNCE_MS = 2500;
const PUSH_FLOOR_MS = 5000;
const PUSH_RETRY_MS = 30_000;
const PULL_INTERVAL_MS = 15 * 60000;
/** How often a device on screen asks whether another one changed something. */
const CHECK_INTERVAL_MS = 2 * 60000;
const FOREGROUND_STALE_MS = 60000;
/** Most stores do not report their changes, so they are compared with what was last sent. */
const SCAN_INTERVAL_MS = 45_000;
/** The system reports a connection a moment before names resolve on it. */
const ONLINE_SETTLE_MS = 2000;
const PULL_BACKOFF_MS = [8000, 30000, 120000, 600000];

let started = false;
let busy = false;
let flushTimer = 0;
let pullTimer = 0;
let scanTimer = 0;
let lastPushAt = 0;
let pullFailures = 0;
let lastFullPull = 0;
const cleanups: Array<() => void> = [];

function refreshQueueStatus(): void {
  patchSyncStatus({ queued: queueSize(), queuedSince: queuedSince() });
}

export function scheduleFlush(delay = DEBOUNCE_MS): void {
  if (!started) return;
  const now = Date.now();
  const floor = Math.max(0, lastPushAt + PUSH_FLOOR_MS - now);
  const wait = Math.max(delay, floor, rateLimitRemaining(now));
  window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(() => void flush(), wait);
}

async function flush(): Promise<void> {
  if (!started) return;
  if (busy) {
    scheduleFlush(1000);
    return;
  }
  busy = true;
  try {
    const outcome = await runPush();
    if (!outcome.ok) {
      if (outcome.reason === "network") scheduleFlush(PUSH_RETRY_MS);
      // Waits out the pause the server asked for, then sends what it did not refuse.
      else if (outcome.reason !== "auth" && queueSize() > 0) scheduleFlush();
    } else {
      lastPushAt = Date.now();
      // One request holds only so much, and a merge after a conflict still has to go up.
      if (outcome.accepted + outcome.rejected > 0 && queueSize() > 0) scheduleFlush();
    }
  } catch (error) {
    console.warn("[sync] push failed", error);
    scheduleFlush(PUSH_RETRY_MS);
  } finally {
    busy = false;
    refreshQueueStatus();
  }
}

/**
 * A flush on pagehide cannot be awaited, so the request may die with the process. That is
 * why the queue is persisted: the write is not lost, it goes up on next launch.
 */
export function flushSyncNow(): void {
  window.clearTimeout(flushTimer);
  if (!started) return;
  queueChangedSections();
  if (rateLimitRemaining(Date.now()) > 0) return;
  void flush();
}

function schedulePull(delay: number, quick = false): void {
  if (!started) return;
  window.clearTimeout(pullTimer);
  pullTimer = window.setTimeout(() => void pull(quick), delay);
}

async function pull(quick: boolean): Promise<void> {
  if (!started) return;
  if (busy) {
    schedulePull(2000, quick);
    return;
  }
  const full = !quick || Date.now() - lastFullPull >= PULL_INTERVAL_MS;
  if (!full && document.visibilityState === "hidden") {
    schedulePull(CHECK_INTERVAL_MS, true);
    return;
  }
  busy = true;
  let ok = false;
  let reason: string | null = null;
  try {
    const outcome = await runPull(undefined, !full);
    ok = outcome.ok;
    if (!outcome.ok) reason = outcome.reason ?? "network";
  } catch (error) {
    // Without this one unexpected error would leave no next pull scheduled.
    console.warn("[sync] pull failed", error);
  } finally {
    busy = false;
  }
  if (ok) {
    pullFailures = 0;
    if (full) lastFullPull = Date.now();
    // A6 reconnect order: pull first, then push only what still differs.
    queueChangedSections();
    if (queueSize() > 0) scheduleFlush(0);
    schedulePull(CHECK_INTERVAL_MS, true);
    return;
  }
  if (reason === "auth") {
    schedulePull(PULL_INTERVAL_MS);
    return;
  }
  const step = Math.min(pullFailures, PULL_BACKOFF_MS.length - 1);
  pullFailures += 1;
  schedulePull(PULL_BACKOFF_MS[step]);
}

function scan(): void {
  if (queueChangedSections()) {
    refreshQueueStatus();
    scheduleFlush();
  }
}

export function requestSyncPull(): void {
  schedulePull(0);
}

function scopeFor(section: SectionKey, profileId?: string): string | null {
  if (isAccountSection(section)) return ACCOUNT_SCOPE;
  const local = profileId || activeProfileId();
  if (!local || local === "default") return null;
  return syncIdFor(local);
}

/** What waits is sent to one Harbor account. Somebody else may have another one. */
function waitsElsewhere(profileId?: string): boolean {
  if (!profileId || profileId === activeProfileId()) return false;
  const account = harborAccountOf(profileId);
  return account !== null && account !== boundAccount();
}

/**
 * A profile with no syncId yet has nothing to push to, and silently dropping the mark is
 * correct: the roster push issues the syncId, and the section goes up on the next
 * mutation after that.
 */
export function markSectionDirty(section: SectionKey, profileId?: string): void {
  const scope = scopeFor(section, profileId);
  if (!scope || waitsElsewhere(profileId)) return;
  enqueueDirty(docKey(section, scope));
  refreshQueueStatus();
  scheduleFlush();
}

export function markSectionCleared(section: SectionKey, profileId?: string): void {
  const scope = scopeFor(section, profileId);
  if (!scope) return;
  enqueueClear(docKey(section, scope));
  refreshQueueStatus();
  scheduleFlush();
}

/**
 * A3 step 3. The parked value is written back locally so the screen changes at once, then
 * queued at the fresh baseRev the rejection taught us, so this time it wins cleanly.
 */
export function restoreParkedSection(section: SectionKey, profileId?: string): boolean {
  const scope = scopeFor(section, profileId);
  if (!scope) return false;
  const key = docKey(section, scope);
  const parked = readParked(key);
  const adapter = sectionAdapter(section);
  if (!parked || !adapter) return false;
  try {
    adapter.write(profileId || activeProfileId(), parked.value);
  } catch {
    return false;
  }
  clearParked(key);
  enqueueDirty(key);
  refreshQueueStatus();
  scheduleFlush(0);
  return true;
}

export function startProfileSync(): () => void {
  if (started) return stopProfileSync;
  started = true;
  registerRosterSection();
  refreshQueueStatus();

  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      flushSyncNow();
      return;
    }
    if (Date.now() - lastPullAt() > FOREGROUND_STALE_MS) schedulePull(0, true);
  };
  const onHide = () => flushSyncNow();
  const onOnline = () => {
    pullFailures = 0;
    schedulePull(ONLINE_SETTLE_MS);
  };
  const onProfileChanged = () => schedulePull(0);
  const offAuthor = subscribeAuthor(() => schedulePull(0));

  window.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("online", onOnline);
  window.addEventListener("harbor:active-profile-changed", onProfileChanged);
  cleanups.push(
    () => window.removeEventListener("visibilitychange", onVisibility),
    () => window.removeEventListener("pagehide", onHide),
    () => window.removeEventListener("online", onOnline),
    () => window.removeEventListener("harbor:active-profile-changed", onProfileChanged),
    offAuthor,
  );

  scanTimer = window.setInterval(scan, SCAN_INTERVAL_MS);
  schedulePull(0);
  return stopProfileSync;
}

export function stopProfileSync(): void {
  if (!started) return;
  started = false;
  window.clearTimeout(flushTimer);
  window.clearTimeout(pullTimer);
  window.clearInterval(scanTimer);
  for (const fn of cleanups.splice(0)) fn();
}

/** Runs sync while it is switched on for this device, and reports it off otherwise. */
export function runProfileSync(): () => void {
  const apply = () => {
    if (syncEnabled()) {
      startProfileSync();
      return;
    }
    stopProfileSync();
    patchSyncStatus({ phase: "off", armed: false });
  };
  apply();
  const off = subscribeSyncEnabled(apply);
  return () => {
    off();
    stopProfileSync();
  };
}
