import { isNuvioProviderActive } from "@/lib/active-profile-id";
import { boundAccount } from "@/lib/profile-sync/revs";
import { readLocalRoster } from "@/lib/profile-sync/roster-store";
import {
  getSecret,
  secretsInNativeStore,
  secretsSettled,
  setSecret,
  SYNC_BASE_KEYS_PREFIX,
} from "@/lib/secret-store";
import { PAID_FIELDS } from "@/lib/settings-sync/scopes";
import type { Settings } from "@/lib/settings/types";
import { harborAccountOf, primaryAccountId } from "@/lib/theme-auth";

export type Tracker = "trakt" | "mal" | "anilist" | "simkl";
export type Service = Tracker | "stremio";
export type SignIn = {
  account?: string;
  signedOut?: boolean;
  refusedRevision?: number;
  refusedUserId?: string;
  edited?: boolean;
  revision?: number;
  renewed?: boolean;
  restored?: boolean;
};
export type PaidKey = {
  account: string;
  value?: string;
  revision?: number;
  edit?: string;
};
export type PaidKeys = Record<string, PaidKey>;

// A different profile can become primary. Ownership follows the underlying local store.
function noteKey(id: string, kind: string): string {
  const profile = kind === "paid" && readLocalRoster().find((p) => p.id === id);
  const shared =
    kind === "trakt" || kind === "simkl" || (profile && profile.settingsLinked !== false);
  return `${SYNC_BASE_KEYS_PREFIX}.account.${shared ? "shared" : id}.${kind}`;
}

// Like the ordinary API key bases these belong to the secret store and never to a backup.
// Only a rotation that finishes after an account switch has to wait here for its owner.
export function readNote<T extends object>(id: string, kind: string): T {
  const raw = getSecret(noteKey(id, kind));
  try {
    return (JSON.parse(raw ?? "null") ?? {}) as T;
  } catch {
    return {} as T;
  }
}

export function writeNote(id: string, kind: string, value: object): void {
  setSecret(noteKey(id, kind), JSON.stringify(value));
}

export function secretsReadable(): boolean {
  return secretsSettled() && (!("__TAURI_INTERNALS__" in window) || secretsInNativeStore());
}

export function signInOwner(id?: string): string {
  return (id && harborAccountOf(id)) || primaryAccountId();
}

export function noteSignIn(
  id: string,
  service: Service,
  signedIn: boolean,
  account = signInOwner(id),
  onlyIfEmpty = false,
) {
  writeNote(
    id,
    service,
    signedIn ? { account, edited: !!account && !onlyIfEmpty } : { signedOut: true },
  );
  window.dispatchEvent(new Event("harbor:secret-edited"));
}

export function notePaidEdits(id: string, author: string, patch: Partial<Settings>): void {
  const edited = PAID_FIELDS.filter((name) => typeof patch[name] === "string");
  if (!edited.length || !secretsReadable() || isNuvioProviderActive()) return;
  const account = signInOwner(author);
  const enabled = account && readNote<{ paid?: boolean }>(account, "switches").paid;
  const keys = readNote<PaidKeys>(id, "paid");
  for (const name of edited) {
    const before = keys[name];
    const same = before?.account === account && account === boundAccount();
    keys[name] = {
      ...(same ? before : {}),
      account,
      edit: enabled ? (patch[name] as string) : undefined,
    };
  }
  writeNote(id, "paid", keys);
  window.dispatchEvent(new Event("harbor:secret-edited"));
}
