import { useSyncExternalStore } from "react";
import { activeProfileId, stremioProfileId } from "@/lib/active-profile-id";
import { readProfileSession } from "@/lib/auth";
import { confirmAction } from "@/lib/confirm-action";
import { t } from "@/lib/i18n";
import { syncIdFor } from "@/lib/profile-sync/id-map";
import { subscribeSyncEnabled } from "@/lib/profile-sync/preference";
import { tombstones } from "@/lib/profile-sync/roster-section";
import { readLocalRoster } from "@/lib/profile-sync/roster-store";
import { getSyncStatus, subscribeSyncStatus } from "@/lib/profile-sync/status";
import { keysArePrivate } from "@/lib/settings-sync/synced-keys";
import { subscribeAuthor } from "@/lib/theme-auth";
import { rememberPaidOwner, syncPaidKeys, type PaidProfile } from "./paid-keys";
import {
  accountHere,
  accountScope,
  postSecret,
  SecretRequestError,
  type Scope,
} from "./secret-api";
import { readNote, secretsReadable, signInOwner, writeNote, type SignIn } from "./secret-edits";
import { syncStremio, type StremioRow } from "./stremio-sessions";
import {
  readTracker,
  startTrackerSync,
  syncTracker,
  trackers,
  type TrackerRow,
} from "./tracker-sessions";

type Switch = "signIns" | "paid";
type Switches = Record<Switch, boolean | null>;
type Restore = "asking" | "restored" | "empty";
const hidden: Switches = { signIns: null, paid: null };
const listeners = new Set<() => void>();
let display = hidden;
let checking = false;
let account = "";
let wake: (() => void) | undefined;
const pending = new Map<Switch, boolean>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function notify() {
  for (const fn of listeners) fn();
}

export function useStremioSessionRestore(waitForTrackers = false): Restore {
  return useSyncExternalStore(subscribe, (): Restore => {
    if (!accountHere() || keysArePrivate(activeProfileId())) return "empty";
    if (waitForTrackers && checking) return "asking";
    const note = readNote<SignIn>(stremioProfileId(), "stremio");
    if (note.restored && note.account === accountHere()) return "restored";
    return !note.signedOut && checking ? "asking" : "empty";
  });
}

export function useSecretSwitches() {
  const state = useSyncExternalStore(subscribe, () => display);
  return account && account === accountHere() && !keysArePrivate(activeProfileId())
    ? state
    : hidden;
}

export async function setSecretSwitch(kind: Switch, on: boolean) {
  const scope = accountScope();
  if (!scope || scope.account !== account || display[kind] === null || display[kind] === on) return;
  if (kind === "paid" && on) {
    const accepted = await confirmAction({
      title: t("Sync paid API keys"),
      message: t("sync.paidWarning"),
      confirmLabel: t("Sync paid API keys"),
    });
    if (!accepted) return;
  }
  if (!scope.current()) return;
  pending.set(kind, on);
  wake?.();
}

async function syncPart(scope: Scope, kind: Switch, unlink: (id: string) => void) {
  const store = kind === "paid" ? "paid-keys" : "stremio/sessions";
  const { account } = scope;
  function show(on: boolean | null) {
    if (!scope.current()) return;
    display = { ...display, [kind]: on };
    writeNote(account, "switches", display);
    notify();
  }
  try {
    const change = pending.get(kind);
    if (change !== undefined) {
      const reply = await postSecret<{ on: boolean }>(scope, store, "switch", { on: change });
      if (!scope.current() || reply.on !== change) return;
      pending.delete(kind);
      show(change);
      if (change && kind === "signIns") {
        for (const { id } of readLocalRoster()) {
          if (keysArePrivate(id)) continue;
          for (const service of ["stremio", ...trackers]) {
            const note = readNote<SignIn>(id, service);
            if (note.signedOut) writeNote(id, service, {});
          }
        }
      }
    }
    const result = await postSecret<{
      on: boolean;
      sessions?: StremioRow[];
      profiles?: PaidProfile[];
    }>(scope, store, "read", {});
    if (!scope.current() || typeof result.on !== "boolean") return;
    if (!Array.isArray(kind === "paid" ? result.profiles : result.sessions)) return;
    show(result.on);
    const on = result.on;
    const other =
      kind === "signIns" && on
        ? await postSecret<{ on: boolean; sessions: TrackerRow[] }>(scope, "trackers", "read", {})
        : null;
    if (!scope.current() || other?.on === false) return;
    const rows = other?.sessions ?? [];
    const removed = new Set(tombstones().map((p) => p.syncId));
    for (const { profile } of result.sessions ?? result.profiles ?? []) {
      if (removed.has(profile)) await postSecret(scope, store, "remove", { profile });
    }
    for (const { profile, service } of rows) {
      if (removed.has(profile)) await postSecret(scope, "trackers", "remove", { profile, service });
    }
    const jobs: Promise<unknown>[] = [];
    for (const { id, shareStremioWith } of readLocalRoster()) {
      const profile = syncIdFor(id);
      if (!profile || removed.has(profile) || keysArePrivate(id)) continue;
      const person = {
        account,
        current: () => scope.current() && syncIdFor(id) === profile && !keysArePrivate(id),
      };
      if (kind === "paid") {
        const fields = result.profiles?.find((r) => r.profile === profile)?.fields ?? {};
        jobs.push(syncPaidKeys(person, id, profile, fields, on));
      } else {
        const session = result.sessions?.find((r) => r.profile === profile);
        jobs.push(
          syncStremio(person, id, profile, !!shareStremioWith, session, on, () => unlink(id)),
        );
        for (const service of trackers) {
          const remote = rows.find((r) => r.profile === profile && r.service === service);
          jobs.push(syncTracker(person, id, profile, service, remote, on));
        }
      }
    }
    const settled = await Promise.allSettled(jobs);
    for (const result of settled) if (result.status === "rejected") throw result.reason;
  } catch (error) {
    if (error instanceof SecretRequestError && error.status === 404 && scope.current()) {
      pending.delete(kind);
      show(null);
      return;
    }
    throw error;
  }
}

// Record ownership before the first network request, even if it never returns.
function rememberOwners() {
  for (const { id } of readLocalRoster()) {
    const account = signInOwner(id);
    if (!account) continue;
    rememberPaidOwner(id, account);
    for (const service of ["stremio", ...trackers] as const) {
      const note = readNote<SignIn>(id, service);
      if (note.account || note.signedOut) continue;
      if (service === "stremio" ? readProfileSession(id) : readTracker(service, id))
        writeNote(id, service, { account });
    }
  }
}

export function startSecretSync(unlink: (id: string) => void) {
  let timer = 0;
  let generation = 0;
  let failures = 0;
  let pulled = 0;
  const stopTrackers = startTrackerSync();
  const run = async () => {
    const scope = accountScope();
    if (!scope) return;
    const started = generation;
    const current = () => generation === started && scope.current();
    const results = await Promise.allSettled(
      (["signIns", "paid"] as const).map((kind) => syncPart({ ...scope, current }, kind, unlink)),
    );
    if (!current()) return;
    checking = false;
    notify();
    if (results.some((r) => r.status === "rejected")) {
      timer = window.setTimeout(run, Math.min(600_000, 8_000 * 2 ** Math.min(7, failures++)));
    } else failures = 0;
  };
  const schedule = () => {
    generation++;
    window.clearTimeout(timer);
    if (secretsReadable()) rememberOwners();
    const next = accountHere();
    if (next !== account) {
      pending.clear();
      account = next;
      display = account ? { ...hidden, ...readNote<Switches>(account, "switches") } : hidden;
      failures = 0;
    }
    const { phase } = getSyncStatus();
    checking = !!account && phase !== "first-pull-failed" && phase !== "no-refresh";
    notify();
    if (account) timer = window.setTimeout(run, 100);
  };
  wake = schedule;
  const unsubs = [
    subscribeAuthor(schedule),
    subscribeSyncEnabled(schedule),
    subscribeSyncStatus(() => {
      const { lastPullAt, phase } = getSyncStatus();
      if (lastPullAt === pulled && phase !== "first-pull-failed" && phase !== "no-refresh") return;
      pulled = lastPullAt;
      schedule();
    }),
  ];
  const events = [
    "harbor:secret-edited",
    "harbor:profiles-updated",
    "harbor:account-provider-changed",
    "online",
  ];
  for (const event of events) window.addEventListener(event, schedule);
  schedule();
  return () => {
    generation++;
    wake = undefined;
    window.clearTimeout(timer);
    stopTrackers();
    for (const off of unsubs) off();
    for (const event of events) window.removeEventListener(event, schedule);
  };
}
