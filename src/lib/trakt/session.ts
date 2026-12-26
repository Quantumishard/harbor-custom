import { activeProfileIsPrimary } from "@/lib/active-profile-id";
import { readSharedSecret, subscribeSecretsReady, writeSharedSecret } from "@/lib/secret-store";
import { REFRESH_THRESHOLD_SEC } from "./config";
import type { TraktSession } from "./types";

const BASE_KEY = "harbor.trakt.session.v1";
const LEGACY_MIGRATED_KEY = "harbor.trakt.legacy-migrated.v1";

const subscribers = new Set<(edited?: boolean) => void>();
let cached: TraktSession | null = null;
let loaded = false;

// The settings-blob tokens are a one-time import, so a disconnect is never undone by a later read.
function takeLegacyMigration(): boolean {
  if (!activeProfileIsPrimary()) return false;
  if (localStorage.getItem(LEGACY_MIGRATED_KEY)) return false;
  localStorage.setItem(LEGACY_MIGRATED_KEY, "1");
  return true;
}

function read(): TraktSession | null {
  try {
    const migrateLegacy = takeLegacyMigration();
    const raw = readSharedSecret(BASE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TraktSession;
      if (
        typeof parsed?.accessToken === "string" &&
        typeof parsed?.refreshToken === "string" &&
        typeof parsed?.createdAt === "number" &&
        typeof parsed?.expiresIn === "number"
      ) {
        return parsed;
      }
    }
    const settingsRaw = migrateLegacy ? localStorage.getItem("harbor.settings") : null;
    if (settingsRaw) {
      const s = JSON.parse(settingsRaw);
      if (
        typeof s?.traktAccessToken === "string" &&
        typeof s?.traktRefreshToken === "string" &&
        typeof s?.traktExpiresAt === "number"
      ) {
        const now = Date.now();
        const expiresInSec = Math.floor((s.traktExpiresAt - now) / 1000);
        const session: TraktSession = {
          accessToken: s.traktAccessToken,
          refreshToken: s.traktRefreshToken,
          createdAt: Math.floor(now / 1000),
          expiresIn: Math.max(0, expiresInSec),
          username: s.traktUsername ?? null,
        };
        if (session.expiresIn > 0) {
          write(session);
          return session;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

function write(session: TraktSession | null): void {
  try {
    writeSharedSecret(BASE_KEY, session ? JSON.stringify(session) : null);
  } catch {
    return;
  }
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  cached = read();
}

export function resetForProfile(): void {
  loaded = false;
  cached = null;
  for (const fn of subscribers) fn();
}

// A reader that mounted before the persisted store landed cached a null session, and
// nothing cleared it: the account stayed signed out for the whole run while its calls
// went out without a token. The store announcing itself must re-arm this module.
subscribeSecretsReady(resetForProfile);

export function getSession(): TraktSession | null {
  ensureLoaded();
  return cached;
}

export function setSession(session: TraktSession | null, local = true): void {
  ensureLoaded();
  const edited = local && (!session || session.accessToken !== cached?.accessToken);
  cached = session;
  write(session);
  for (const fn of subscribers) fn(edited);
}

export function subscribeSession(fn: (edited?: boolean) => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export function isAuthenticated(): boolean {
  const s = getSession();
  if (!s) return false;
  return Date.now() / 1000 < s.createdAt + s.expiresIn + REFRESH_THRESHOLD_SEC;
}

export function shouldRefresh(): boolean {
  const s = getSession();
  if (!s) return false;
  const expiresAt = s.createdAt + s.expiresIn;
  const now = Date.now() / 1000;
  return now > expiresAt - REFRESH_THRESHOLD_SEC;
}

export function isAccessTokenStillValid(): boolean {
  const s = getSession();
  if (!s) return false;
  return Date.now() / 1000 < s.createdAt + s.expiresIn;
}
