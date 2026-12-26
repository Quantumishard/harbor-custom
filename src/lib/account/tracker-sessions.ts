import { activeProfileId, primaryProfileId } from "@/lib/active-profile-id";
import * as anilist from "@/lib/anilist/session";
import type { AnilistSession } from "@/lib/anilist/types";
import { readSettingsFor } from "@/lib/layout-sync/store";
import { configureRefresh as configureMal } from "@/lib/mal/auth";
import * as mal from "@/lib/mal/session";
import type { MalSession } from "@/lib/mal/types";
import { syncIdFor } from "@/lib/profile-sync/id-map";
import { flushSecrets, getSecret, setSecret } from "@/lib/secret-store";
import { keysArePrivate } from "@/lib/settings-sync/synced-keys";
import * as simkl from "@/lib/simkl/session";
import type { SimklSession } from "@/lib/simkl/types";
import { configureRefresh as configureTrakt } from "@/lib/trakt/client";
import * as trakt from "@/lib/trakt/session";
import type { TraktSession } from "@/lib/trakt/types";
import { accountScope, postSecret, SecretRequestError, type Scope } from "./secret-api";
import {
  noteSignIn,
  readNote,
  signInOwner,
  writeNote,
  type SignIn,
  type Tracker,
} from "./secret-edits";

const stores = { trakt, mal, anilist, simkl };
export const trackers = Object.keys(stores) as Tracker[];
type Session = TraktSession | MalSession | AnilistSession | SimklSession;
export type TrackerRow = { service: Tracker; profile: string; session: Session; revision: number };
type Reply = { on: boolean; sessions: TrackerRow[] };
const shared = (service: Tracker) => service === "trakt" || service === "simkl";
const owner = (service: Tracker) => (shared(service) ? primaryProfileId() : activeProfileId());

function allowed(service: Tracker, id: string) {
  if (shared(service) && id !== primaryProfileId()) return false;
  if (service !== "trakt") return true;
  const settings = readSettingsFor(id);
  return settings && !settings.traktClientId && !settings.traktClientSecret;
}

export function readTracker(service: Tracker, id: string): Session | null {
  if (shared(service) && id !== primaryProfileId()) return null;
  if (shared(service) || id === activeProfileId()) return stores[service].getSession();
  const raw = getSecret(`harbor.${service}.session.v1.${id}`);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function install(service: Tracker, id: string, session: Session) {
  if (shared(service) || id === activeProfileId()) {
    stores[service].setSession(session as never, false);
  } else {
    setSecret(`harbor.${service}.session.v1.${id}`, JSON.stringify(session));
  }
}

function live(session: Session | null): session is Session {
  return !!session?.accessToken && (!("userId" in session) || session.expiresAt > Date.now());
}

async function save(
  scope: Scope,
  profile: string,
  service: Tracker,
  session: Session,
  revision: number | null,
  lease: string | null = null,
) {
  const fields = {
    trakt: ["accessToken", "refreshToken", "createdAt", "expiresIn", "username"],
    mal: ["accessToken", "refreshToken", "createdAt", "expiresAt", "userName", "avatar"],
    simkl: ["accessToken", "username"],
    anilist: ["accessToken", "createdAt", "expiresAt", "userName", "userId", "avatar"],
  };
  const data = Object.fromEntries(fields[service].map((k) => [k, session[k as keyof Session]]));
  return postSecret<{ revision: number }>(scope, "trackers", "save", {
    profile,
    service,
    session: data,
    revision,
    lease,
  });
}

export async function syncTracker(
  scope: Scope,
  id: string,
  profile: string,
  service: Tracker,
  remote: TrackerRow | undefined,
  on: boolean,
) {
  if (!scope.current() || !allowed(service, id) || keysArePrivate(id)) return;
  const note = readNote<SignIn & { pending?: Session }>(id, service);
  if (note.signedOut) return;
  let local = readTracker(service, id);
  const { account } = scope;
  if ((live(local) || note.pending) && note.account && account !== note.account) return;
  if (note.pending) {
    local = note.pending;
    install(service, id, local);
    writeNote(id, service, { account, renewed: true, revision: note.revision });
  }
  if (!on) {
    if (local) writeNote(id, service, { account });
    return;
  }
  if (!live(local)) {
    if (!remote || !live(remote.session)) return;
    if (note.account === account && remote.revision <= (note.refusedRevision ?? 0)) return;
    install(service, id, remote.session);
    writeNote(id, service, { account, revision: remote.revision, restored: true });
    return;
  }
  if (local.accessToken === remote?.session.accessToken) {
    writeNote(id, service, { account, revision: remote.revision, restored: note.restored });
    return;
  }
  if (!note.edited && !note.renewed && (remote || note.revision)) return;
  if (note.renewed && remote && remote.revision !== note.revision) return;
  const revision = note.edited ? null : (remote?.revision ?? 0);
  const result = await save(scope, profile, service, local, revision);
  if (scope.current() && readTracker(service, id)?.accessToken === local.accessToken)
    writeNote(id, service, { account, revision: result.revision });
}

export type Renewal<T> = (
  current: T,
  owned: () => boolean,
  exchange: () => Promise<T | "refused" | null>,
  apply: (session: T | null) => T | null,
) => Promise<T | null>;

const wait = () => new Promise((resolve) => setTimeout(resolve, 800));

export function renewal<T extends TraktSession | MalSession>(service: "trakt" | "mal"): Renewal<T> {
  return async (current, owned, exchange, apply) => {
    const id = owner(service);
    const profile = syncIdFor(id);
    const scope = accountScope();
    const note = readNote<SignIn>(id, service);
    const here = () =>
      owned() &&
      scope?.current() &&
      profile === syncIdFor(id) &&
      allowed(service, id) &&
      !keysArePrivate(id);
    const alone = async () => {
      const result = await exchange();
      if (!result || !owned()) return null;
      if (result !== "refused") return apply(result);
      if (note.account && note.revision)
        writeNote(id, service, { account: note.account, refusedRevision: note.revision });
      return apply(null);
    };
    if (!scope || !profile || !here() || note.edited) return alone();
    if (note.account && note.account !== scope.account) return alone();

    const { account } = scope;
    const record = async () => {
      const data = await postSecret<Reply>(scope, "trackers", "read", {});
      return data.on && data.sessions.find((r) => r.service === service && r.profile === profile);
    };
    const newer = (row: TrackerRow) => {
      const next = row.session as T;
      const name = (s: T) => ("username" in s ? s.username : s.userName);
      if (!here() || !note.revision || row.revision <= note.revision) return null;
      if (name(next) !== name(current) || next.refreshToken === current.refreshToken) return null;
      writeNote(id, service, { account, revision: row.revision });
      return apply(next);
    };
    let revision = note.revision;
    let lease: string | null = null;
    try {
      try {
        const row = await record();
        if (!here()) return null;
        if (!row) return alone();
        if ((row.session as T).refreshToken !== current.refreshToken) {
          if (note.renewed && row.revision === revision) return null;
          return newer(row) ?? alone();
        }
        revision = row.revision;
        note.revision = revision;
        try {
          const claim = await postSecret<{ lease: string }>(scope, "trackers", "claim", {
            profile,
            service,
            revision,
          });
          lease = claim.lease;
        } catch (error) {
          if (!(error instanceof SecretRequestError) || ![409, 412].includes(error.status))
            throw error;
          for (let i = 0; i < 5 && here(); i++) {
            await wait();
            const changed = await record().catch(() => null);
            if (!changed) return null;
            if (changed.revision !== revision) return newer(changed);
          }
          return null;
        }
        const locked = await record();
        if (!locked || !here()) return null;
        if (locked.revision !== revision) return newer(locked);
      } catch (error) {
        if (!here()) return null;
        if (error instanceof SecretRequestError && error.status === 404) return alone();
        const expires =
          "expiresAt" in current
            ? current.expiresAt
            : (current.createdAt + current.expiresIn) * 1000;
        if (Date.now() < expires) return null;
      }

      if (!here()) return null;
      const next = await exchange();
      if (!next || !owned()) return null;
      if (next === "refused") {
        if (!here()) return null;
        const latest = await record().catch(() => null);
        if (!here()) return null;
        const replacement = latest && newer(latest);
        if (replacement) return replacement;
        writeNote(id, service, { account, refusedRevision: revision });
        apply(null);
        if (latest && latest.revision === revision) {
          await postSecret(scope, "trackers", "remove", { profile, service }, revision).catch(
            () => {},
          );
        }
        return null;
      }
      // Rotation spent the old credential. Persist the new one and the owed revision before HTTP.
      if (!here()) {
        writeNote(id, service, { account, renewed: true, revision, pending: next });
        await flushSecrets();
        return null;
      }
      if (!apply(next)) return null;
      writeNote(id, service, { account, renewed: true, revision });
      await flushSecrets();
      if (scope.current() && readTracker(service, id)?.accessToken === next.accessToken) {
        try {
          const saved = await save(scope, profile, service, next, revision ?? 0, lease);
          if (scope.current() && readTracker(service, id)?.accessToken === next.accessToken)
            writeNote(id, service, { account, revision: saved.revision });
        } catch {
          window.dispatchEvent(new Event("harbor:secret-edited"));
        }
      }
      const same = readTracker(service, id)?.accessToken === next.accessToken;
      return scope.current() && same ? next : null;
    } finally {
      if (lease && scope.current())
        await postSecret(scope, "trackers", "release", { profile, service, lease }).catch(() => {});
    }
  };
}

export function startTrackerSync() {
  configureTrakt(renewal("trakt"));
  configureMal(renewal("mal"));
  const stops = trackers.map((service) =>
    stores[service].subscribeSession((edited) => {
      if (!edited) return;
      const id = owner(service);
      noteSignIn(id, service, !!stores[service].getSession(), signInOwner(activeProfileId()));
    }),
  );
  return () => {
    configureTrakt(null);
    configureMal(null);
    stops.forEach((stop) => stop());
  };
}
