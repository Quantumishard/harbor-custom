/**
 * Nuvio Cloud Profiles RPC Client
 * Matches the canonical Supabase PostgREST RPC architecture in NuvioMobile.
 */

import {
  nuvioFetch,
  loadNuvioState,
  updateNuvioState,
  isNuvioSignedIn,
  getNuvioAccountId,
} from "./nuvio-client";
import { safeFetch } from "@/lib/safe-fetch";
import { pushAvatarToEcosystem } from "@/lib/account/avatar-sync";
import {
  MAX_NUVIO_PROFILES,
  askNuvioProfiles,
  changeNuvioProfiles,
  keepLocalPicture,
  localPictureOf,
  pullNuvioProfiles,
  readAddonsOf,
  saveNuvioProfiles,
  tellNuvio,
  type ProfilesChange,
} from "./nuvio-profile-list";
import { clearNuvioSlot } from "./nuvio-slot";
import { hashProfilePassword } from "@/lib/profile-password";
import type { KidConfig } from "@/lib/profiles";
import type {
  NuvioProfile,
  ProfilePushPayload,
  PinVerifyResult,
  AvatarCatalogItem,
} from "./nuvio-types";

export { MAX_NUVIO_PROFILES, pullNuvioProfiles };
export { transferPrimaryNuvioProfile } from "./nuvio-exchange";
const NUVIO_SLOTS = Array.from({ length: MAX_NUVIO_PROFILES }, (_, i) => i + 1);

import DEFAULT_AVATAR_CATALOG from "./nuvio-avatar-catalog-data.json";

export const NUVIO_PROFILE_COLORS = [
  "#1E88E5",
  "#E53935",
  "#43A047",
  "#FB8C00",
  "#8E24AA",
  "#00ACC1",
  "#F4511E",
  "#3949AB",
  "#C0CA33",
  "#D81B60",
  "#00897B",
  "#5E35B1",
  "#7CB342",
  "#039BE5",
  "#FFB300",
  "#6D4C41",
];

const AVATAR_CATALOG_STORAGE_KEY = "harbor.nuvio.avatar_catalog";

function loadInitialAvatarCatalog(): AvatarCatalogItem[] {
  if (typeof window !== "undefined") {
    try {
      const stored = localStorage.getItem(AVATAR_CATALOG_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
  }
  return (DEFAULT_AVATAR_CATALOG as AvatarCatalogItem[]) || [];
}

let catalogCache: AvatarCatalogItem[] = loadInitialAvatarCatalog();

export function setAvatarCatalogCache(items: AvatarCatalogItem[]): void {
  catalogCache = items;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(AVATAR_CATALOG_STORAGE_KEY, JSON.stringify(items));
    } catch {}
  }
}

export function getAvatarCatalogCache(): AvatarCatalogItem[] {
  return catalogCache;
}

export function getNuvioAvatarUrl(storagePathOrUrl: string | null | undefined): string | null {
  if (!storagePathOrUrl) return null;
  const cleaned = storagePathOrUrl.trim();
  if (!cleaned) return null;
  if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) {
    return cleaned;
  }
  return `https://api.nuvio.tv/storage/v1/object/public/avatars/${cleaned}`;
}

/** A child's settings on a Nuvio profile. The account has no place for them: they are on this PC. */
export function nuvioKidOf(profileIndex: number): KidConfig | null {
  if (profileIndex === 1) return null;
  try {
    return JSON.parse(localStorage.getItem(`harbor.nuvio.kid.${profileIndex}`) ?? "null");
  } catch {
    return null;
  }
}

export function resolveNuvioAvatar(
  profile: NuvioProfile | null | undefined,
  catalog?: AvatarCatalogItem[],
): string | null {
  if (!profile) return null;
  try {
    const kidRaw = localStorage.getItem(`harbor.nuvio.kid.${profile.profile_index}`);
    if (kidRaw) {
      const parsed = JSON.parse(kidRaw);
      if (parsed?.avatar) return parsed.avatar;
    }
  } catch {}
  const url = profile.avatar_url?.trim();
  if (
    url &&
    (url.startsWith("http://") ||
      url.startsWith("https://") ||
      url.startsWith("/") ||
      url.startsWith("data:"))
  ) {
    return url;
  }
  const avatarId = profile.avatar_id?.trim();
  if (avatarId) {
    const list = catalog && catalog.length > 0 ? catalog : catalogCache;
    const matched =
      list.find((item) => item.id === avatarId) ||
      (DEFAULT_AVATAR_CATALOG as AvatarCatalogItem[]).find((item) => item.id === avatarId);
    if (matched?.storage_path) {
      return getNuvioAvatarUrl(matched.storage_path);
    }
    if (avatarId.includes("/") || avatarId.endsWith(".png") || avatarId.endsWith(".webp")) {
      return getNuvioAvatarUrl(avatarId);
    }
    return getNuvioAvatarUrl(avatarId);
  }
  return localPictureOf(profile.profile_index);
}

const NUVIO_AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const NUVIO_AVATAR_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

async function uploadAvatarToPublicHost(blob: Blob, filename: string): Promise<string | null> {
  try {
    const fd = new FormData();
    fd.append("reqtype", "fileupload");
    fd.append("fileToUpload", blob, filename);
    const res = await safeFetch("https://catbox.moe/user/api.php", {
      method: "POST",
      body: fd,
    });
    if (res.ok) {
      const text = (await res.text()).trim();
      if (text.startsWith("http://") || text.startsWith("https://")) return text;
    }
  } catch (err) {
    console.warn("[nuvio] Catbox avatar upload failed, trying tmpfiles", err);
  }

  try {
    const fd = new FormData();
    fd.append("file", blob, filename);
    const res = await safeFetch("https://tmpfiles.org/api/v1/upload", {
      method: "POST",
      body: fd,
    });
    if (res.ok) {
      const json = (await res.json()) as { status?: string; data?: { url?: string } };
      if (json?.status === "success" && json.data?.url) {
        return json.data.url.replace("tmpfiles.org/", "tmpfiles.org/dl/");
      }
    }
  } catch (err) {
    console.warn("[nuvio] Tmpfiles avatar upload failed, trying freeimage", err);
  }

  try {
    const fd = new FormData();
    fd.append("key", "6d207e02198a847aa98d0a2a901485a5");
    fd.append("action", "upload");
    fd.append("source", blob, filename);
    const res = await safeFetch("https://freeimage.host/api/1/upload", {
      method: "POST",
      body: fd,
    });
    if (res.ok) {
      const data = (await res.json()) as { image?: { url?: string } };
      const uploadedUrl = data?.image?.url;
      if (
        uploadedUrl &&
        (uploadedUrl.startsWith("http://") || uploadedUrl.startsWith("https://"))
      ) {
        return uploadedUrl;
      }
    }
  } catch (err) {
    console.warn("[nuvio] Freeimage avatar upload failed", err);
  }

  return null;
}

/**
 * Uploads a custom avatar (Base64 data URL, local path, or Blob) to Nuvio Storage,
 * falling back to the public image hosts when storage rejects it. External http(s)
 * URLs are passed through unchanged; binary uploads must be a supported image type
 * and stay within the size limit.
 */
export async function uploadNuvioCustomAvatar(
  input: string | Blob,
  profileIndex: number,
): Promise<string | null> {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      try {
        const parsed = new URL(trimmed);
        if (
          (parsed.protocol === "https:" || parsed.protocol === "http:") &&
          trimmed.length <= 2048
        ) {
          return trimmed;
        }
      } catch {}
      return null;
    }
  }

  const timestamp = Date.now();
  let blob: Blob | null = null;

  if (typeof input === "string") {
    if (input.startsWith("data:") && !input.startsWith("data:image/")) return null;
    if (input.startsWith("data:")) {
      const match = input.match(/^data:image\/([a-zA-Z0-9+]+);base64,/);
      try {
        const res = await fetch(input);
        blob = await res.blob();
      } catch {
        try {
          const base64Data = input.split(",")[1];
          const byteCharacters = atob(base64Data);
          const byteNumbers = new Uint8Array(byteCharacters.length);
          for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
          }
          blob = new Blob([byteNumbers], { type: match ? `image/${match[1]}` : "image/webp" });
        } catch {}
      }
    } else if (input.startsWith("/")) {
      try {
        const fullUrl =
          typeof window !== "undefined" && window.location?.origin
            ? `${window.location.origin}${input}`
            : input;
        const res = await fetch(fullUrl);
        blob = await res.blob();
      } catch {
        try {
          const res = await fetch(input);
          blob = await res.blob();
        } catch {}
      }
    }
  } else if (input instanceof Blob) {
    blob = input;
  }

  if (!blob) return null;

  const contentType = blob.type.toLowerCase().split(";")[0];
  if (!NUVIO_AVATAR_TYPES.has(contentType)) {
    console.warn("[nuvio] Avatar rejected: unsupported image type", contentType || "(none)");
    return null;
  }
  if (blob.size <= 0 || blob.size > NUVIO_AVATAR_MAX_BYTES) {
    console.warn("[nuvio] Avatar rejected: size", blob.size);
    return null;
  }

  const extension = contentType.includes("png")
    ? "png"
    : contentType.includes("jpeg")
      ? "jpg"
      : "webp";
  const filename = `avatar_p${profileIndex}-${timestamp}.${extension}`;
  const accountId = getNuvioAccountId();
  if (accountId) {
    const storagePath = `custom/${accountId}/${filename}`;
    try {
      const res = await nuvioFetch(`/storage/v1/object/avatars/${storagePath}`, {
        method: "POST",
        headers: {
          "Content-Type": contentType,
          "cache-control": "3600",
          "x-upsert": "true",
        },
        body: blob,
      });
      if (res.ok) {
        return `https://api.nuvio.tv/storage/v1/object/public/avatars/${storagePath}`;
      }
      console.warn("[nuvio] Nuvio Storage avatar upload rejected:", res.status);
    } catch (err) {
      console.warn("[nuvio] Nuvio Storage avatar upload failed", err);
    }
  }

  console.warn("[nuvio] Avatar upload fell back to a public image host");
  return uploadAvatarToPublicHost(blob, filename);
}

const rowIdAt = (place: number, profiles = loadNuvioState().profiles) =>
  profiles.find((p) => p.profile_index === place)?.id ?? null;

/** The address of a picture for the account, or the picture itself when no server takes it. */
async function addressOf(
  picture: string,
  profileIndex: number,
  account: string,
  expectedId?: string | null,
): Promise<string> {
  // Not while the account is silent: what its own storage does not take goes to a public one.
  if (/^https?:/.test(picture)) return picture;
  const held = await askNuvioProfiles(account);
  if (!held || (expectedId !== undefined && rowIdAt(profileIndex, held) !== expectedId))
    return picture;
  return (await uploadNuvioCustomAvatar(picture, profileIndex)) ?? picture;
}

/** Everybody in the Nuvio account has the same Harbor account. It wears the first one's picture. */
function sharePrimaryAvatar(profileIndex: number, picture: string | null | undefined): void {
  if (profileIndex === 1 && picture !== undefined) void pushAvatarToEcosystem(picture);
}

/**
 * Creates a new Nuvio profile slot (up to MAX_NUVIO_PROFILES). Resolves to the slot, which is
 * another one when the account already has somebody there, or to null when the account does not
 * hold the new profile.
 */
export async function createNuvioProfile(opts: {
  name: string;
  avatarColorHex?: string;
  avatarUrl?: string | null;
  usesPrimaryAddons?: boolean;
  profileIndex?: number;
}): Promise<number | null> {
  const picture = opts.avatarUrl?.trim() || null;
  let slot = 0;
  const created = await changeNuvioProfiles(async (account) => {
    const avatarUrl = picture && (await addressOf(picture, opts.profileIndex ?? 0, account));
    const held = await askNuvioProfiles(account);
    if (!held) return null;
    // An account without any profile has somebody all the same, whom Harbor calls "Primary".
    const somebody = held.length > 0 ? held : [unnamed(account)];
    const taken = new Set(somebody.map((p) => p.profile_index));
    const free = NUVIO_SLOTS.filter((place) => !taken.has(place));
    if (free.length === 0) return null;
    slot = free.find((place) => place === opts.profileIndex) ?? free[0];
    // Nobody at all is no answer: somebody may have this slot all the same.
    if (held.length > 0) clearNuvioSlot(slot);
    const profile: NuvioProfile = {
      id: `temp-${slot}`,
      user_id: account,
      profile_index: slot,
      name: opts.name.trim() || `Profile ${slot}`,
      avatar_color_hex:
        opts.avatarColorHex || NUVIO_PROFILE_COLORS[(slot - 1) % NUVIO_PROFILE_COLORS.length],
      uses_primary_addons: Boolean(opts.usesPrimaryAddons),
      avatar_url: avatarUrl,
    };
    const change: ProfilesChange = (profiles) =>
      [
        ...(profiles.length > 0 ? profiles : somebody).filter((p) => p.profile_index !== slot),
        profile,
      ].sort((a, b) => a.profile_index - b.profile_index);
    const saved = await saveNuvioProfiles(held, change, account);
    if (saved) keepLocalPicture(slot, avatarUrl);
    return saved;
  });
  if (!created) return null;
  sharePrimaryAvatar(slot, picture);
  return slot;
}

/** Somebody whose account has no profile yet, as Harbor shows them. */
const unnamed = (account: string): NuvioProfile => ({
  id: "temp-1",
  user_id: account,
  profile_index: 1,
  name: "Primary",
  avatar_color_hex: NUVIO_PROFILE_COLORS[0],
  uses_primary_addons: false,
});

/**
 * Updates a specific Nuvio profile. The change shows at once. When the account does not hold it
 * in the end, what was there before comes back and the answer is false. With `insteadOf` that is
 * also so when somebody chose another picture for the profile on another device. An account without
 * any profile gets its first one this way.
 */
export async function updateNuvioProfile(
  profileIndex: number,
  updates: Partial<ProfilePushPayload>,
  { insteadOf, expectedId }: { insteadOf?: string; expectedId?: string | null } = {},
): Promise<boolean> {
  const { name, avatar_color_hex = updates.avatarColorHex, uses_primary_addons } = updates;
  const given = updates.avatar_url !== undefined ? updates.avatar_url : updates.avatarUrl;
  const picture = given === undefined ? undefined : given?.trim() || null;
  const fields: Partial<NuvioProfile> = {};
  if (name !== undefined) fields.name = name.trim() || `Profile ${profileIndex}`;
  if (avatar_color_hex) fields.avatar_color_hex = avatar_color_hex;
  if (uses_primary_addons !== undefined) fields.uses_primary_addons = uses_primary_addons;
  if (picture !== undefined) Object.assign(fields, { avatar_url: picture, avatar_id: null });
  const unchanged = Object.keys(fields).length === 0;
  if (unchanged && expectedId === undefined) return true;
  const rowId = rowIdAt(profileIndex);
  if (expectedId !== undefined && rowId !== expectedId) return false;

  if (!isNuvioSignedIn()) return false;
  const local = picture === null ? localPictureOf(profileIndex) : null;
  if (local) keepLocalPicture(profileIndex, null);

  const owner = getNuvioAccountId() ?? "";
  const first = profileIndex === 1 && !insteadOf ? [unnamed(owner)] : [];
  const somebody = (profiles: NuvioProfile[]) => (profiles.length > 0 ? profiles : first);
  const change: ProfilesChange = (profiles) =>
    somebody(profiles).map((p) => (p.profile_index === profileIndex ? { ...p, ...fields } : p));
  const updated = await changeNuvioProfiles(async (account) => {
    if (picture) fields.avatar_url = await addressOf(picture, profileIndex, account, rowId);
    const held = await askNuvioProfiles(account);
    const one = held && somebody(held).find((p) => p.profile_index === profileIndex);
    const sameRow = rowId ? one?.id === rowId : held?.length === 0;
    const fits = one && sameRow && (!insteadOf || one.avatar_url === insteadOf);
    if (unchanged) return fits ? (profiles) => profiles : null;
    const saved = held && fits ? await saveNuvioProfiles(held, change, account) : null;
    if (saved && picture !== undefined) keepLocalPicture(profileIndex, fields.avatar_url ?? null);
    if (!saved && local && !localPictureOf(profileIndex)) keepLocalPicture(profileIndex, local);
    return saved;
  }, change);
  if (updated) sharePrimaryAvatar(profileIndex, picture);
  return updated;
}

const nuvioSessionUnlockedIndices = new Set<number>();
const sessionPlaintextPins = new Map<number, string>();

/** The PIN of a profile, when somebody typed it since Harbor started. */
export const knownNuvioPin = (profileIndex: number) => sessionPlaintextPins.get(profileIndex);

/** Two profiles have changed places: who is unlocked stays so. */
export function changeNuvioSessionPlaces(a: number, b: number): void {
  const places = [
    [a, b],
    [b, a],
  ].map(([from, to]) => ({
    to,
    unlocked: nuvioSessionUnlockedIndices.has(from),
    pin: sessionPlaintextPins.get(from),
  }));
  for (const { to, unlocked, pin } of places) {
    nuvioSessionUnlockedIndices.delete(to);
    sessionPlaintextPins.delete(to);
    if (unlocked) nuvioSessionUnlockedIndices.add(to);
    if (pin) sessionPlaintextPins.set(to, pin);
  }
}

/** Whoever is at this place now has to say the own PIN again. */
export function forgetWhoOpenedNuvio(profileIndex: number): void {
  nuvioSessionUnlockedIndices.delete(profileIndex);
  sessionPlaintextPins.delete(profileIndex);
  forgetNuvioPin(profileIndex);
}

export function getPinCacheKey(profileIndex: number, accountId?: string | null): string {
  const accountIdVal = accountId || getNuvioAccountId() || "anon";
  return `harbor.nuvio.pin_cache.${accountIdVal}.${profileIndex}`;
}

export function getCachedNuvioPinHash(profileIndex: number): string | null {
  try {
    return localStorage.getItem(getPinCacheKey(profileIndex));
  } catch {
    return null;
  }
}

export function clearAllNuvioPinCaches(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("harbor.nuvio.pin_cache.")) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
    nuvioPinAttempts.clear();
  } catch (e) {
    console.warn("[nuvio-profiles] failed to clear pin caches", e);
  }
}

const NUVIO_PIN_KDF = "pbkdf2";
const NUVIO_PIN_ITERATIONS = 120_000;
const NUVIO_PIN_MAX_FAILURES = 5;
const NUVIO_PIN_BASE_BLOCK_MS = 30_000;
const nuvioPinAttempts = new Map<string, { failures: number; blockedUntil: number }>();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveNuvioPinHash(
  pin: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const key = await subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, [
      "deriveBits",
    ]);
    const bits = await subtle.deriveBits(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      key,
      256,
    );
    return new Uint8Array(bits);
  } catch {
    return null;
  }
}

async function hashNuvioPin(pin: string): Promise<string> {
  const salt = globalThis.crypto?.getRandomValues(new Uint8Array(16));
  const derived = salt ? await deriveNuvioPinHash(pin, salt, NUVIO_PIN_ITERATIONS) : null;
  if (!salt || !derived) return hashProfilePassword(pin);
  return `${NUVIO_PIN_KDF}$${NUVIO_PIN_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(derived)}`;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function verifyNuvioPinHash(pin: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length === 4 && parts[0] === NUVIO_PIN_KDF) {
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) {
      return false;
    }
    try {
      const salt = base64ToBytes(parts[2]);
      const expected = base64ToBytes(parts[3]);
      const actual = await deriveNuvioPinHash(pin, salt, iterations);
      return Boolean(actual && timingSafeEqualBytes(actual, expected));
    } catch {
      return false;
    }
  }
  // Legacy fixed-salt SHA-256 cache from earlier builds.
  return (await hashProfilePassword(pin)) === storedHash;
}

function pinAttemptKey(profileIndex: number): string {
  return `${getNuvioAccountId() || "anon"}:${profileIndex}`;
}

function pinThrottleResult(profileIndex: number): PinVerifyResult | null {
  const entry = nuvioPinAttempts.get(pinAttemptKey(profileIndex));
  if (!entry) return null;
  const retryAfter = Math.ceil((entry.blockedUntil - Date.now()) / 1000);
  if (retryAfter <= 0) return null;
  return {
    unlocked: false,
    retry_after_seconds: retryAfter,
    message: `Too many attempts. Try again in ${retryAfter}s.`,
  };
}

function noteNuvioPinFailure(profileIndex: number, retryAfterSeconds = 0): PinVerifyResult | null {
  const key = pinAttemptKey(profileIndex);
  const entry = nuvioPinAttempts.get(key) ?? { failures: 0, blockedUntil: 0 };
  entry.failures += 1;
  if (retryAfterSeconds > 0) {
    entry.blockedUntil = Math.max(entry.blockedUntil, Date.now() + retryAfterSeconds * 1000);
  } else if (entry.failures % NUVIO_PIN_MAX_FAILURES === 0) {
    const rounds = entry.failures / NUVIO_PIN_MAX_FAILURES;
    entry.blockedUntil = Date.now() + NUVIO_PIN_BASE_BLOCK_MS * Math.min(8, 2 ** (rounds - 1));
  }
  nuvioPinAttempts.set(key, entry);
  return pinThrottleResult(profileIndex);
}

function clearNuvioPinFailures(profileIndex: number): void {
  nuvioPinAttempts.delete(pinAttemptKey(profileIndex));
}

/**
 * Local PIN cache utilities (matches Nuvio Mobile ProfilePinCacheStorage).
 * Caches salted PBKDF2 digests for instantaneous 0ms profile unlocks.
 */
export async function rememberNuvioPin(profileIndex: number, pin: string): Promise<void> {
  try {
    const hash = await hashNuvioPin(pin);
    localStorage.setItem(getPinCacheKey(profileIndex), hash);
  } catch {}
}

export function forgetNuvioPin(profileIndex: number): void {
  try {
    localStorage.removeItem(getPinCacheKey(profileIndex));
  } catch {}
}

export async function verifyNuvioPinLocally(profileIndex: number, pin: string): Promise<boolean> {
  try {
    const cachedHash = localStorage.getItem(getPinCacheKey(profileIndex));
    if (!cachedHash) return false;
    const matches = await verifyNuvioPinHash(pin, cachedHash);
    if (matches && !cachedHash.startsWith(`${NUVIO_PIN_KDF}$`)) {
      // Upgrade the legacy fixed-salt digest in place.
      void rememberNuvioPin(profileIndex, pin);
    }
    return matches;
  } catch {
    return false;
  }
}

/**
 * Deletes a Nuvio profile slot via `sync_delete_profile_data`. What this PC keeps for it goes
 * once the account has let go of the profile, not before.
 */
export async function deleteNuvioProfile(
  profileIndex: number,
  expectedId = rowIdAt(profileIndex),
): Promise<boolean> {
  if (profileIndex === 1) return false; // Primary profile cannot be deleted
  if (!expectedId) return false;
  const deleted = await changeNuvioProfiles(async (account) => {
    const before = await askNuvioProfiles(account);
    if (!before || rowIdAt(profileIndex, before) !== expectedId) return null;
    const without: ProfilesChange = (profiles) =>
      profiles.filter((p) => p.profile_index !== profileIndex);
    const command = { p_profile_id: profileIndex };
    if (await tellNuvio("sync_delete_profile_data", command, account)) return without;
    const held = await askNuvioProfiles(account);
    return held?.length && without(held).length === held.length ? without : null;
  });
  if (deleted) {
    nuvioSessionUnlockedIndices.delete(profileIndex);
    sessionPlaintextPins.delete(profileIndex);
  }
  return deleted;
}

/**
 * Verifies a Nuvio profile's PIN via local cache first, then Supabase `verify_profile_pin`.
 * With `askAccount` only the account's answer counts.
 */
export async function verifyNuvioPin(
  profileIndex: number,
  pin: string,
  options?: { skipProfilePull?: boolean; askAccount?: boolean },
): Promise<PinVerifyResult> {
  const throttled = pinThrottleResult(profileIndex);
  if (throttled) return throttled;

  // 1. Fast local verification (0ms unlock without network roundtrip)
  const isMatchLocally = !options?.askAccount && (await verifyNuvioPinLocally(profileIndex, pin));
  if (isMatchLocally) {
    clearNuvioPinFailures(profileIndex);
    nuvioSessionUnlockedIndices.add(profileIndex);
    sessionPlaintextPins.set(profileIndex, pin);
    return { unlocked: true };
  }

  if (!isNuvioSignedIn()) {
    const throttle = noteNuvioPinFailure(profileIndex);
    return throttle ?? { unlocked: false, message: "Not signed in to Nuvio" };
  }

  try {
    const res = await nuvioFetch("/rest/v1/rpc/verify_profile_pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_profile_id: profileIndex,
        p_pin: pin,
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { message?: string };
      const throttle = noteNuvioPinFailure(profileIndex);
      return throttle ?? { unlocked: false, message: errJson.message || "Invalid PIN" };
    }

    const raw = await res.json();
    const data = Array.isArray(raw) ? raw[0] : raw;
    const unlocked = Boolean(data?.unlocked ?? (typeof raw === "boolean" ? raw : false));

    if (unlocked) {
      clearNuvioPinFailures(profileIndex);
      nuvioSessionUnlockedIndices.add(profileIndex);
      sessionPlaintextPins.set(profileIndex, pin);
      // Written later, it could end up with somebody who has this place by then.
      const written = rememberNuvioPin(profileIndex, pin);
      if (options?.askAccount) await written;
      if (!options?.skipProfilePull) void pullNuvioProfiles();
    } else {
      const retryAfter = Math.max(0, Number(data?.retry_after_seconds) || 0);
      const throttle = noteNuvioPinFailure(profileIndex, retryAfter);
      if (throttle) return throttle;
    }

    return {
      unlocked,
      retry_after_seconds: data?.retry_after_seconds ?? 0,
      message: data?.message,
    };
  } catch (err) {
    console.error("[nuvio] failed to verify PIN", err);
    const throttle = noteNuvioPinFailure(profileIndex);
    return throttle ?? { unlocked: false, message: "Network error verifying PIN" };
  }
}

/**
 * Sets or updates a Nuvio profile's PIN via `set_profile_pin`.
 */
export async function setNuvioPin(
  profileIndex: number,
  pin: string,
  currentPin?: string,
): Promise<PinVerifyResult> {
  if (!isNuvioSignedIn()) {
    return { unlocked: false, message: "Not signed in to Nuvio" };
  }

  try {
    const body: Record<string, any> = {
      p_profile_id: profileIndex,
      p_pin: pin,
    };
    if (currentPin && currentPin.trim()) {
      body.p_current_pin = currentPin.trim();
    }

    const res = await nuvioFetch("/rest/v1/rpc/set_profile_pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { message?: string };
      return { unlocked: false, message: errJson.message || "Failed to set PIN" };
    }

    const raw = await res.json().catch(() => null);
    const data = Array.isArray(raw) ? raw[0] : raw;
    if (data && typeof data === "object") {
      if (data.unlocked === false) {
        return { unlocked: false, message: data.message || "Failed to set PIN" };
      }
    } else if (raw === false) {
      return { unlocked: false, message: "Failed to set PIN" };
    }

    nuvioSessionUnlockedIndices.add(profileIndex);
    sessionPlaintextPins.set(profileIndex, pin);
    void rememberNuvioPin(profileIndex, pin);
    await pullNuvioProfiles();
    return { unlocked: true };
  } catch (err) {
    console.error("[nuvio] failed to set PIN", err);
    return { unlocked: false, message: "Network error setting PIN" };
  }
}

/**
 * Clears/removes a Nuvio profile's PIN via `clear_profile_pin`.
 */
export async function clearNuvioPin(
  profileIndex: number,
  currentPin?: string,
): Promise<PinVerifyResult> {
  if (!isNuvioSignedIn()) {
    return { unlocked: false, message: "Not signed in to Nuvio" };
  }

  try {
    const body: Record<string, any> = {
      p_profile_id: profileIndex,
    };
    if (currentPin && currentPin.trim()) {
      body.p_current_pin = currentPin.trim();
    }

    const res = await nuvioFetch("/rest/v1/rpc/clear_profile_pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { message?: string };
      console.warn("[nuvio] clear_profile_pin RPC failure:", errJson);
      return { unlocked: false, message: errJson.message || "Failed to clear PIN on server" };
    }

    const raw = await res.json().catch(() => null);
    const data = Array.isArray(raw) ? raw[0] : raw;
    if (data && typeof data === "object") {
      if (data.unlocked === false) {
        return { unlocked: false, message: data.message || "Failed to clear PIN on server" };
      }
    } else if (raw === false) {
      return { unlocked: false, message: "Failed to clear PIN on server" };
    }

    forgetNuvioPin(profileIndex);
    sessionPlaintextPins.delete(profileIndex);
    nuvioSessionUnlockedIndices.delete(profileIndex);

    // Update local state directly so UI updates instantly without waiting
    const profiles = loadNuvioState().profiles.map((p) =>
      p.profile_index === profileIndex ? { ...p, pin_enabled: false } : p,
    );
    updateNuvioState({ profiles });

    await pullNuvioProfiles();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("harbor:nuvio-profile-changed"));
      window.dispatchEvent(new CustomEvent("harbor:nuvio-profiles-updated"));
    }
    return { unlocked: true };
  } catch (err) {
    console.error("[nuvio] failed to clear PIN", err);
    return { unlocked: false, message: "Network error clearing PIN" };
  }
}

/**
 * Fetches the official Nuvio avatar catalog from `get_avatar_catalog`.
 */
export async function fetchNuvioAvatarCatalog(): Promise<AvatarCatalogItem[]> {
  try {
    const res = await nuvioFetch("/rest/v1/rpc/get_avatar_catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    if (!res.ok) return catalogCache;
    const items = (await res.json()) as AvatarCatalogItem[];
    if (Array.isArray(items)) {
      const active = items.filter((i) => i.is_active);
      setAvatarCatalogCache(active);
      return active;
    }
    return catalogCache;
  } catch (err) {
    console.warn("[nuvio] failed to fetch avatar catalog", err);
    return catalogCache;
  }
}

export function isNuvioProfileLocked(profile: NuvioProfile | null | undefined): boolean {
  return Boolean(profile?.pin_enabled);
}

export function isNuvioProfileUnlocked(profileIndex: number): boolean {
  return nuvioSessionUnlockedIndices.has(profileIndex);
}

export function markNuvioProfileUnlocked(profileIndex: number): void {
  nuvioSessionUnlockedIndices.add(profileIndex);
}

export function clearNuvioSessionUnlocks(): void {
  nuvioSessionUnlockedIndices.clear();
  sessionPlaintextPins.clear();
}

export function refuseNuvioProfileSelect(
  target: NuvioProfile | null | undefined,
  unlockedIndices: ReadonlySet<number>,
  opts?: { unlocked?: boolean },
): boolean {
  if (!target) return true;
  if (opts?.unlocked === true) return false;
  if (!isNuvioProfileLocked(target)) return false;
  return !unlockedIndices.has(target.profile_index);
}

/**
 * Sets the active Nuvio profile index (1..6).
 * Gated by PIN verification if profile has pin_enabled.
 */
export function setActiveNuvioProfile(
  profileIndex: number,
  opts?: { unlocked?: boolean },
): boolean {
  const state = loadNuvioState();
  const bounded = Math.max(1, Math.min(MAX_NUVIO_PROFILES, profileIndex));
  const target = state.profiles.find((p) => p.profile_index === bounded);

  if (refuseNuvioProfileSelect(target, nuvioSessionUnlockedIndices, opts)) {
    console.warn(
      `[nuvio] Refusing switch to locked profile slot ${bounded} without PIN verification`,
    );
    return false;
  }

  // Clear previous session unlocks when switching profiles so other profiles don't stay unlocked
  nuvioSessionUnlockedIndices.clear();
  if (opts?.unlocked) {
    nuvioSessionUnlockedIndices.add(bounded);
  }

  if (state.activeProfileIndex === bounded) return true;

  updateNuvioState({ activeProfileIndex: bounded });
  window.dispatchEvent(
    new CustomEvent("harbor:nuvio-profile-changed", { detail: { profileIndex: bounded } }),
  );
  readAddonsOf(bounded);
  return true;
}

/**
 * Gets the current active Nuvio profile object.
 */
export function getActiveNuvioProfile(): NuvioProfile | null {
  const state = loadNuvioState();
  return (
    state.profiles.find((p) => p.profile_index === state.activeProfileIndex) ||
    state.profiles[0] ||
    null
  );
}
