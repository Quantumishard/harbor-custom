import {
  getSecret,
  secretsInNativeStore,
  secretsSettled,
  setSecret,
  STREMIO_SESSION_SECRET_PREFIX,
  subscribeSecretsSettled,
} from "./secret-store";

// localStorage stays the working copy, since many modules read harbor.auth.<profile> synchronously.
const SESSION_KEY_PREFIX = "harbor.auth.";
// Set by the legacy single-session migration in profiles.tsx; a marker, never a session.
const MIGRATED_MARKER_KEY = "harbor.auth.migrated.v1";

export function stremioSessionKey(profileId: string): string {
  return SESSION_KEY_PREFIX + profileId;
}

function mirrorKey(profileId: string): string {
  return `${STREMIO_SESSION_SECRET_PREFIX}.${profileId}`;
}

function rosterProfileIds(): string[] {
  try {
    const raw = localStorage.getItem("harbor.profiles.v1");
    const state = raw ? (JSON.parse(raw) as { profiles?: Array<{ id?: unknown }> }) : null;
    const profiles = Array.isArray(state?.profiles) ? state.profiles : [];
    return profiles
      .map((p) => p?.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

/** An older Harbor made up an id when Stremio did not say who had signed in. */
export const isMadeUpAccount = (id: string) => id.startsWith("stremio:");

/** Every sign-in on this PC, and whose account it is. */
export function stremioSignIns(): { profileId: string; authKey: string; user?: string }[] {
  return rosterProfileIds().flatMap((profileId) => {
    try {
      const session = JSON.parse(localStorage.getItem(stremioSessionKey(profileId)) ?? "null");
      const { authKey, user } = session ?? {};
      return authKey ? [{ profileId, authKey, user: user?._id }] : [];
    } catch {
      return [];
    }
  });
}

/** Everybody on this PC who has this sign-in. */
export function stremioProfilesOf(authKey: string): string[] {
  return stremioSignIns()
    .filter((one) => one.authKey === authKey)
    .map((one) => one.profileId);
}

/** Writes or removes a profile's Stremio session and its secrets.json mirror; throws like localStorage.setItem. */
export function writeStremioSession(profileId: string, raw: string | null): void {
  const key = stremioSessionKey(profileId);
  if (raw == null) localStorage.removeItem(key);
  else localStorage.setItem(key, raw);
  if (key === MIGRATED_MARKER_KEY) return;
  // Waits for loadSecrets; off Tauri the secret store is localStorage itself, so no mirror is kept there.
  subscribeSecretsSettled(() => {
    if (secretsInNativeStore()) setSecret(mirrorKey(profileId), raw);
  });
}

/** Boot step after loadSecrets and loadDurableStore: restores wiped sessions of roster profiles and mirrors unmirrored ones. */
export function restoreStremioSessions(): void {
  if (!secretsSettled() || !secretsInNativeStore()) return;
  for (const id of rosterProfileIds()) {
    const key = stremioSessionKey(id);
    if (key === MIGRATED_MARKER_KEY) continue;
    try {
      const local = localStorage.getItem(key);
      const mirrored = getSecret(mirrorKey(id));
      if (local == null) {
        if (mirrored != null) localStorage.setItem(key, mirrored);
      } else if (local !== mirrored) {
        setSecret(mirrorKey(id), local);
      }
    } catch (error) {
      console.warn("[stremio-session] could not restore a profile session", error);
    }
  }
}
