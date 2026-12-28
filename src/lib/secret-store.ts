import { invoke } from "@tauri-apps/api/core";
import { profilesForSessionAdoption } from "./active-profile-id";
import { SETTINGS_SECRETS_PREFIX } from "./settings/secret-fields";

// Xtream logins by playlist id; global like the playlists list itself, so a restore never retargets it to a profile.
export const IPTV_CREDENTIALS_KEY = "harbor.iptv.credentials.v1";
// Mirror of each harbor.auth.<profile> Stremio session, kept by stremio-session.ts; never exported in backups.
export const STREMIO_SESSION_SECRET_PREFIX = "harbor.stremio.session.v1";
// The PINs of two Nuvio profiles that are changing places, until they have; never exported in backups.
export const NUVIO_EXCHANGE_PINS_PREFIX = "harbor.nuvio.exchange.pins.v1";
// Private identity of this installation, including copies retargeted by older restores.
export const DEVICE_PAIRING_KEY = "harbor.device.pairing-key.v1";
// What somebody typed in for a stream plugin, by plugin and field.
export const PLUGIN_SECRET_PREFIX = "harbor.plugin.secret.v1";

// Their names end in no profile, or in more than one: a restore leaves them as they are.
const NAMED_FOR_GOOD = [
  DEVICE_PAIRING_KEY,
  "harbor.lastfm.v1",
  "harbor.sports.api-sports.v1",
  "harbor.media-server.token.v1",
  PLUGIN_SECRET_PREFIX,
  IPTV_CREDENTIALS_KEY,
  // They follow the blob's scope (shared or per profile), which the backup retargets itself.
  SETTINGS_SECRETS_PREFIX,
];
// Read by readSharedSecret, which looks at the bare name first.
const SHARED_SESSIONS = [
  "harbor.trakt.session.v1",
  "harbor.simkl.session.v1",
  "harbor.refract.key.v1",
];
// API keys as the Harbor account last held them, by synced document; never exported in backups.
export const SYNC_BASE_KEYS_PREFIX = "harbor.sync-base-keys.v1";

export const FILM_GEMINI_KEY = "harbor.film-gemini.v1";
const SECRET_PREFIXES = [
  FILM_GEMINI_KEY,
  NUVIO_EXCHANGE_PINS_PREFIX,
  SYNC_BASE_KEYS_PREFIX,
  STREMIO_SESSION_SECRET_PREFIX,
  "harbor.lastfm.v1",
  "harbor.sports.api-sports.v1",
  "harbor.simkl.session.v1",
  "harbor.trakt.session.v1",
  "harbor.mal.session.v1",
  "harbor.anilist.session.v1",
  "harbor.media-server.token.v1",
  "harbor.plex-auth.device.v1",
  DEVICE_PAIRING_KEY,
  "harbor.publicmetadb.session.v1",
  "harbor.refract.key.v1",
  PLUGIN_SECRET_PREFIX,
  IPTV_CREDENTIALS_KEY,
  SETTINGS_SECRETS_PREFIX,
];

// Sign-ins that only the native side changes: the page knows them as they were when it started, and
// what it writes for them does not count (NATIVE_SECRETS in settings_store.rs).
const MUSIC_SIGN_IN_PREFIXES = ["harbor.spotify.", "harbor.subsonic."];

export function isMusicSignInKey(key: string): boolean {
  return MUSIC_SIGN_IN_PREFIXES.some((prefix) => key.startsWith(prefix));
}

const musicSignInsOf = (items: Record<string, string>) =>
  Object.fromEntries(Object.entries(items).filter(([key]) => isMusicSignInKey(key)));

/** The music sign-ins as they are now, for a backup. */
export async function readMusicSignIns(): Promise<Record<string, string>> {
  if (!rustAvailable) return {};
  const raw = await invoke<string | null>("secrets_read");
  return musicSignInsOf(raw ? (JSON.parse(raw) as Record<string, string>) : {});
}

/** Hands the music sign-ins of a backup to the native side, which keeps one that is there now. */
export async function restoreMusicSignIns(items: Record<string, string>): Promise<void> {
  const signIns = musicSignInsOf(items);
  if (!rustAvailable || Object.keys(signIns).length === 0) return;
  await invoke("secrets_restore", { items: signIns });
}

let store: Record<string, string> = {};
let rustAvailable = false;
let loaded = false;
let settled = false;
let persistTimer: number | null = null;
let persistChain: Promise<void> = Promise.resolve();
let retryTimer: number | null = null;
let retryIndex = 0;

// A failed secrets_write retries after each delay in turn, then every last delay until one succeeds.
const RETRY_DELAYS_MS = [1000, 5000, 30_000];

export type SecretsWriteStatus =
  | { ok: true; at: number }
  | { ok: false; error: string; at: number };

let writeStatus: SecretsWriteStatus = { ok: true, at: 0 };
const writeStatusListeners = new Set<() => void>();

export function getSecretsWriteStatus(): SecretsWriteStatus {
  return writeStatus;
}

export function subscribeSecretsWriteStatus(listener: () => void): () => void {
  writeStatusListeners.add(listener);
  return () => {
    writeStatusListeners.delete(listener);
  };
}

function recordSecretsWrite(error: string | null): void {
  const at = Date.now();
  writeStatus = error == null ? { ok: true, at } : { ok: false, error, at };
  for (const listener of Array.from(writeStatusListeners)) {
    try {
      listener();
    } catch (e) {
      console.error("[secrets] write status listener failed", e);
    }
  }
}

/**
 * Session and credential keys change rarely and losing one costs the listener a
 * re-login — a rotated refresh token, for instance, is invalid server-side as soon as
 * it is handed out. They skip the debounce a sudden quit can cut short; everything
 * else still batches.
 */
const IMMEDIATE_KEY_PREFIXES = [
  STREMIO_SESSION_SECRET_PREFIX,
  "harbor.lastfm.v1",
  "harbor.sports.api-sports.v1",
  "harbor.simkl.session.v1",
  "harbor.trakt.session.v1",
  "harbor.mal.session.v1",
  "harbor.anilist.session.v1",
  "harbor.media-server.token.v1",
  "harbor.plex-auth.device.v1",
  "harbor.publicmetadb.session.v1",
  "harbor.refract.key.v1",
];

function isImmediateKey(key: string): boolean {
  return IMMEDIATE_KEY_PREFIXES.some((prefix) => key === prefix || key.startsWith(`${prefix}.`));
}

export function isSecretKey(key: string): boolean {
  return SECRET_PREFIXES.some((p) => key === p || key.startsWith(`${p}.`));
}

/** Rewrites a session key so it targets a specific profile, used when restoring a backup. The one of
 *  a profile that `isHere` stays with it. */
export function secretKeyForProfile(
  key: string,
  profileId: string,
  isHere: (id: string) => boolean = () => false,
): string {
  if (SHARED_SESSIONS.includes(key)) return key;
  if (NAMED_FOR_GOOD.some((name) => key === name || key.startsWith(`${name}.`))) return key;
  for (const prefix of SECRET_PREFIXES) {
    if (key === prefix) return `${prefix}.${profileId}`;
    if (!key.startsWith(`${prefix}.`)) continue;
    return isHere(key.slice(prefix.length + 1)) ? key : `${prefix}.${profileId}`;
  }
  return key;
}

/** Snapshot of the Rust-persisted secret store, for backup/export use. */
export function getAllSecrets(): Record<string, string> {
  return { ...store };
}

// setSecret bumps dirtyVersion; a successful write of a snapshot taken at version v raises writtenVersion to v.
let dirtyVersion = 0;
let writtenVersion = 0;
const durableListeners = new Set<() => void>();

/** True once every secret set so far is in secrets.json (or localStorage off-Tauri), so callers may drop other copies. */
export function secretsDurable(): boolean {
  if (!settled || !writeStatus.ok) return false;
  return !rustAvailable || writtenVersion >= dirtyVersion;
}

/** Runs the listener after each successful secrets_write that leaves every set secret durable. */
export function subscribeSecretsDurable(listener: () => void): () => void {
  durableListeners.add(listener);
  return () => {
    durableListeners.delete(listener);
  };
}

function notifyDurable(): void {
  if (!secretsDurable()) return;
  for (const listener of Array.from(durableListeners)) {
    try {
      listener();
    } catch (e) {
      console.error("[secrets] durable listener failed", e);
    }
  }
}

function scheduleRetry(): void {
  if (retryTimer != null) return;
  const delay = RETRY_DELAYS_MS[Math.min(retryIndex, RETRY_DELAYS_MS.length - 1)];
  retryIndex += 1;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void persistSoon();
  }, delay);
}

function clearRetry(): void {
  if (retryTimer != null) window.clearTimeout(retryTimer);
  retryTimer = null;
}

async function persist(): Promise<void> {
  if (!rustAvailable) return;
  const version = dirtyVersion;
  try {
    await invoke("secrets_write", { content: JSON.stringify(store) });
  } catch (e) {
    console.error("[secrets] secrets_write failed", e);
    recordSecretsWrite(e instanceof Error ? e.message : String(e));
    scheduleRetry();
    return;
  }
  writtenVersion = Math.max(writtenVersion, version);
  retryIndex = 0;
  clearRetry();
  recordSecretsWrite(null);
  notifyDurable();
}

/** Writes in order, so an old snapshot can never land after a newer one. */
function persistSoon(): Promise<void> {
  persistChain = persistChain.then(persist, persist);
  return persistChain;
}

function schedulePersist(): void {
  if (persistTimer != null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    void persistSoon();
  }, 200);
}

/** Flushes any pending secret writes immediately, for callers about to leave the page. */
export async function flushSecrets(): Promise<void> {
  if (persistTimer != null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  clearRetry();
  await persistSoon();
}

const settledListeners = new Set<() => void>();

function markSettled(): void {
  if (settled) return;
  settled = true;
  const listeners = Array.from(settledListeners);
  settledListeners.clear();
  for (const fn of listeners) fn();
}

/** True once loadSecrets reached secrets.json; false before that and off Tauri, where secrets live in localStorage. */
export function secretsInNativeStore(): boolean {
  return rustAvailable;
}

/** True once loadSecrets has finished, so getSecret answers from the persisted store (or its browser fallback). */
export function secretsSettled(): boolean {
  return settled;
}

/** Runs fn once secrets are settled, at once when they already are; returns an unsubscribe. */
export function subscribeSecretsSettled(fn: () => void): () => void {
  if (settled) {
    fn();
    return () => {};
  }
  settledListeners.add(fn);
  return () => settledListeners.delete(fn);
}

/** The entries of a set (settings keys by name, television logins by list), or null when it is none. */
function setOf(key: string, value: string): Record<string, unknown> | null {
  if (key !== IPTV_CREDENTIALS_KEY && !key.startsWith(`${SETTINGS_SECRETS_PREFIX}.`)) return null;
  try {
    const set: unknown = JSON.parse(value);
    return set && typeof set === "object" && !Array.isArray(set) ? { ...set } : {};
  } catch {
    return {};
  }
}

/** What counts of a value in secrets.json and a newer one beside it. A set may hold less than the
 *  file: a run that could not read the file knew only what was typed in then. */
function newerOf(key: string, inFile: string | undefined, beside: string): string {
  const added = inFile == null ? null : setOf(key, beside);
  return added ? JSON.stringify({ ...setOf(key, inFile ?? ""), ...added }) : beside;
}

export async function loadSecrets(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await invoke<string | null>("secrets_read");
    rustAvailable = true;
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") store = parsed as Record<string, string>;
    }
  } catch {
    rustAvailable = false;
    markSettled();
    return;
  }

  let migrated = false;
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      // Left by a restore of an older version, in a place where nothing reads them.
      if (key && isMusicSignInKey(key)) localStorage.removeItem(key);
      if (!key || !isSecretKey(key)) continue;
      const beside = localStorage.getItem(key);
      const val = beside == null ? null : newerOf(key, store[key], beside);
      // setSecret clears this copy when secrets.json takes the value, so one that is still here is
      // newer: from an older version, or from a run in which the file could not be read.
      if (val != null && store[key] !== val) {
        store[key] = val;
        dirtyVersion += 1;
        migrated = true;
      }
    }
  } catch {
    void 0;
  }

  // The localStorage copies stay until secrets.json holds the keys, since they are the only durable copy.
  if (migrated) await persistSoon();
  if (migrated && writeStatus.ok) {
    try {
      for (const key of Object.keys(store)) {
        if (isSecretKey(key)) localStorage.removeItem(key);
      }
    } catch {
      void 0;
    }
  }

  markSettled();
  // Readers that mounted before this resolved saw an empty store, and migration has
  // already removed the localStorage copies they would have fallen back to, so every
  // connected account read as signed out until something re-read it. Tell them now.
  try {
    window.dispatchEvent(new Event(SECRETS_READY));
  } catch {
    void 0;
  }
}

/** Fires once the persisted store is in memory, so session readers can re-read. */
export const SECRETS_READY = "harbor:secrets-ready";

export function subscribeSecretsReady(fn: () => void): () => void {
  if (loaded && rustAvailable) fn();
  if (typeof window !== "undefined") {
    window.addEventListener(SECRETS_READY, fn);
    return () => window.removeEventListener(SECRETS_READY, fn);
  }
  return () => {};
}

export function getSecret(key: string): string | null {
  if (rustAvailable) {
    if (store[key] != null) return store[key];
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Tracker sessions follow the account, not the profile: a connection made once serves
 * every profile on this device, so it lives under one shared key. Older builds stored a
 * session per profile — the first copy found (the active profile, then the main one) is
 * adopted, and a disconnect clears the rest so nothing resurrects it.
 */
export function readSharedSecret(base: string): string | null {
  const shared = getSecret(base);
  if (shared) return shared;
  for (const id of profilesForSessionAdoption()) {
    const found = getSecret(`${base}.${id}`);
    if (!found) continue;
    setSecret(`${base}.${id}`, null);
    setSecret(base, found);
    return found;
  }
  return null;
}

/** Writes the shared session; a disconnect also removes every per-profile copy. */
export function writeSharedSecret(base: string, value: string | null): void {
  setSecret(base, value);
  if (value !== null) return;
  for (const id of profilesForSessionAdoption()) setSecret(`${base}.${id}`, null);
}

export function setSecret(key: string, value: string | null): void {
  if (rustAvailable) {
    if ((store[key] ?? null) !== value) {
      if (value == null) delete store[key];
      else store[key] = value;
      dirtyVersion += 1;
      if (isImmediateKey(key)) void persistSoon();
      else schedulePersist();
    }
    try {
      localStorage.removeItem(key);
    } catch {
      void 0;
    }
    return;
  }
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    void 0;
  }
}
