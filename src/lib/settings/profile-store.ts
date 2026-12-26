import { loadStoredSettings, parseStoredSettings } from "./load";
import { setItemWithRecovery, setItemWithRecoveryDetailed } from "@/lib/storage-recovery";
import {
  flushSecrets,
  getSecret,
  getSecretsWriteStatus,
  secretsDurable,
  secretsSettled,
  setSecret,
  subscribeSecretsDurable,
} from "@/lib/secret-store";
import {
  TRAKT_LEGACY_MIGRATED_KEY,
  applySecretChanges,
  changedSecrets,
  mergeSecrets,
  missingSecrets,
  parseSecrets,
  pickSecrets,
  serializeSecrets,
  settingsSecretsKey,
  settingsSecretsKeyForBlob,
  stripSecrets,
  type SettingsSecrets,
} from "./secret-fields";
import type { Settings } from "./types";

export const MIRROR_KEY = "harbor.settings";
export const SHARED_KEY = "harbor.settings.shared";
export const PROFILES_KEY = "harbor.profiles.v1";
let lastSavedAt = 0;

export function profileKey(id: string): string {
  return `harbor.settings.${id}`;
}

export function sourceKeyFor(profileId: string, linked: boolean): string {
  return linked ? SHARED_KEY : profileKey(profileId);
}

function legacyTraktMigrated(): boolean {
  try {
    return localStorage.getItem(TRAKT_LEGACY_MIGRATED_KEY) != null;
  } catch {
    return false;
  }
}

export function serializeSettings(settings: Settings): string {
  const { backgroundImage: _drop, ...themeRest } = settings.theme;
  void _drop;
  return JSON.stringify({ ...stripSecrets(settings, legacyTraktMigrated()), theme: themeRest });
}

// Until every secret is written to secrets.json, the blob keeps its secrets so no crash or failed write loses the only copy.
function serializeForBlob(settings: Settings): string {
  if (secretsDurable()) return serializeSettings(settings);
  const { backgroundImage: _drop, ...themeRest } = settings.theme;
  void _drop;
  return JSON.stringify({ ...settings, theme: themeRest });
}

function readSecretsAt(secretKey: string): SettingsSecrets {
  return parseSecrets(getSecret(secretKey));
}

function writeSecretsAt(secretKey: string, secrets: SettingsSecrets): void {
  setSecret(secretKey, serializeSecrets(secrets));
}

export function readSettingsSecrets(profileId: string, linked: boolean): SettingsSecrets {
  return readSecretsAt(settingsSecretsKey(profileId, linked));
}

/** Applies explicit secret edits to a scope; an empty value deletes its entry. */
export function writeSettingsSecrets(
  profileId: string,
  linked: boolean,
  changes: SettingsSecrets,
): void {
  if (Object.keys(changes).length === 0) return;
  const key = settingsSecretsKey(profileId, linked);
  writeSecretsAt(key, applySecretChanges(readSecretsAt(key), changes));
}

/** Copies non-empty values the scope lacks into the store; never overwrites or deletes a stored one. */
function fillMissingSecrets(secretKey: string, source: object): void {
  const stored = readSecretsAt(secretKey);
  const missing = missingSecrets(source, stored);
  if (Object.keys(missing).length > 0) writeSecretsAt(secretKey, { ...stored, ...missing });
}

// Blob key to the secret scope its values belong to, for blobs kept whole until the next successful secrets_write.
const unstrippedBlobs = new Map<string, string>();
let durableSubscribed = false;

function stripOnceDurable(blobKey: string, secretKey: string): void {
  unstrippedBlobs.set(blobKey, secretKey);
  if (durableSubscribed) return;
  durableSubscribed = true;
  subscribeSecretsDurable(() => {
    const pending = Array.from(unstrippedBlobs);
    unstrippedBlobs.clear();
    for (const [blob, scope] of pending) moveBlobSecrets(blob, scope, false);
  });
}

/** Moves a stored blob's secrets into a scope (blob values win with `overwrite`) and strips the blob once they are durable. */
function moveBlobSecrets(blobKey: string, secretKey: string, overwrite: boolean): void {
  if (!secretsSettled() || !getSecretsWriteStatus().ok) return;
  try {
    const raw = localStorage.getItem(blobKey);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const embedded = pickSecrets(parsed);
    if (Object.keys(embedded).length === 0) return;
    if (overwrite) writeSecretsAt(secretKey, { ...readSecretsAt(secretKey), ...embedded });
    else fillMissingSecrets(secretKey, parsed);
    if (!secretsDurable()) {
      stripOnceDurable(blobKey, secretKey);
      return;
    }
    setItemWithRecovery(blobKey, JSON.stringify(stripSecrets(parsed, legacyTraktMigrated())));
  } catch {
    return;
  }
}

export function seedSharedFromLegacy(): void {
  try {
    if (localStorage.getItem(SHARED_KEY)) return;
    const legacy = localStorage.getItem(MIRROR_KEY);
    if (legacy) localStorage.setItem(SHARED_KEY, legacy);
  } catch {
    return;
  }
}

export function loadEffective(profileId: string, linked: boolean): Settings {
  const key = sourceKeyFor(profileId, linked);
  const blobKey = [key, SHARED_KEY, MIRROR_KEY].find((k) => localStorage.getItem(k) != null) ?? key;
  const secretKey = settingsSecretsKeyForBlob(blobKey);
  const settings = loadStoredSettings(blobKey);
  return secretKey ? mergeSecrets(settings, readSecretsAt(secretKey)) : settings;
}

/** Lightweight read for playback policy outside React. The mirror may
 * belong to another profile or be stale; follow the same precedence as
 * loadEffective() without parsing the complete settings object. */
export function readActiveSettingsRaw(): string | null {
  const { profileId, linked } = readActiveSource();
  return (
    localStorage.getItem(sourceKeyFor(profileId, linked)) ??
    localStorage.getItem(SHARED_KEY) ??
    localStorage.getItem(MIRROR_KEY)
  );
}

export function recoverableLegacyBlob(): string | null {
  return localStorage.getItem(SHARED_KEY) ?? localStorage.getItem(MIRROR_KEY);
}

export function readActiveSource(): { profileId: string; linked: boolean } {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return { profileId: "default", linked: true };
    const s = JSON.parse(raw) as {
      profiles?: Array<{ id: string; settingsLinked?: boolean }>;
      activeId?: string | null;
    };
    const id = s.activeId || "default";
    const p = s.profiles?.find((x) => x.id === id);
    return { profileId: id, linked: p?.settingsLinked !== false };
  } catch {
    return { profileId: "default", linked: true };
  }
}

export function applyLegacyToActive(): boolean {
  const blob = recoverableLegacyBlob();
  if (blob == null) return false;
  const { profileId, linked } = readActiveSource();
  const target = sourceKeyFor(profileId, linked);
  if (!linked) copyScopeSecrets(settingsSecretsKey(profileId, true), profileId);
  const ok = setItemWithRecovery(target, blob);
  setItemWithRecovery(MIRROR_KEY, blob);
  const secretKey = settingsSecretsKey(profileId, linked);
  moveBlobSecrets(target, secretKey, false);
  moveBlobSecrets(MIRROR_KEY, secretKey, false);
  return ok;
}

/** Whether somebody has the settings of everybody; null for who is not on this PC. */
export function hasSharedSettings(profileId: string): boolean | null {
  const { profiles } = JSON.parse(localStorage.getItem(PROFILES_KEY) ?? "{}") as {
    profiles?: Array<{ id: string; settingsLinked?: boolean }>;
  };
  const profile = profiles?.find(({ id }) => id === profileId);
  return profile ? profile.settingsLinked !== false : null;
}

/** Changes the settings of somebody who is not there. Nothing of it shows for who is. */
export function changeStoredSettings(profileId: string, patch: Partial<Settings>): boolean {
  try {
    const linked = hasSharedSettings(profileId);
    if (linked === null) return false;
    const before = loadEffective(profileId, linked);
    const after = { ...before, ...patch };
    if (secretsSettled()) writeSettingsSecrets(profileId, linked, changedSecrets(before, after));
    persist(after, profileId, linked, false);
    return true;
  } catch {
    return false;
  }
}

/** Returns the settings.json copy, which drops secrets once secrets.json is writable. */
export function persistEffective(settings: Settings, profileId: string, linked: boolean): string {
  return persist(settings, profileId, linked, true);
}

/** `open`: they are the settings of who is there, which the parts read that draw nothing. */
function persist(settings: Settings, profileId: string, linked: boolean, open: boolean): string {
  const source = sourceKeyFor(profileId, linked);
  const secretKey = settingsSecretsKey(profileId, linked);
  if (secretsSettled()) fillMissingSecrets(secretKey, settings);
  lastSavedAt = Math.max(Date.now(), lastSavedAt + 1);
  const stamp = { _savedAt: lastSavedAt, _savedSource: source };
  const json = JSON.stringify({ ...JSON.parse(serializeForBlob(settings)), ...stamp });
  const ok = setItemWithRecoveryDetailed(source, json).ok;
  if (open) setItemWithRecoveryDetailed(MIRROR_KEY, json);
  if (secretsSettled() && !secretsDurable()) {
    stripOnceDurable(source, secretKey);
    if (open) stripOnceDurable(MIRROR_KEY, secretKey);
  }
  if (!ok) {
    console.error(
      `[settings] blob of ${json.length} chars did not persist in browser storage; disk backup required`,
    );
  }
  if (!secretsSettled() || !getSecretsWriteStatus().ok) return json;
  return JSON.stringify({ ...JSON.parse(serializeSettings(settings)), ...stamp });
}

/** A failed browser write must not hide a newer disk copy on the next launch. */
export function recoverSettingsFile(
  raw: string | null,
  profileId: string,
  linked: boolean,
): Settings | null {
  if (!raw) return null;
  try {
    const disk = JSON.parse(raw);
    if (!disk || typeof disk !== "object" || Array.isArray(disk)) return null;
    const source = sourceKeyFor(profileId, linked);
    if (disk._savedSource && disk._savedSource !== source) return null;
    const existing = localStorage.getItem(source) ?? localStorage.getItem(MIRROR_KEY);
    let restored = raw;
    if (existing) {
      const local = JSON.parse(existing);
      // Legacy files have no ordering information: keep the browser copy.
      if (!(typeof disk._savedAt === "number" && disk._savedAt > (local?._savedAt ?? 0)))
        return null;
      // The disk copy carries no secrets, so the browser copy keeps any it still holds.
      if (local && typeof local === "object") {
        const kept = missingSecrets(local, pickSecrets(disk));
        if (Object.keys(kept).length > 0) restored = JSON.stringify(mergeSecrets(disk, kept));
      }
    }
    const { settings } = parseStoredSettings(restored);
    setItemWithRecoveryDetailed(source, restored);
    setItemWithRecoveryDetailed(MIRROR_KEY, restored);
    // Hydrate directly even if browser storage is still full.
    return mergeSecrets(settings, readSettingsSecrets(profileId, linked));
  } catch {
    return null;
  }
}

/** Gives a profile its own copy of a scope's secrets, filling only what it lacks. */
function copyScopeSecrets(fromSecretKey: string, toProfileId: string): void {
  const from = readSecretsAt(fromSecretKey);
  if (Object.keys(from).length > 0)
    fillMissingSecrets(settingsSecretsKey(toProfileId, false), from);
}

/** Copies a settings blob into a profile's own blob, bringing the secrets of its scope along. */
export function copyBlobToProfile(fromBlobKey: string, blob: string, toProfileId: string): void {
  const target = profileKey(toProfileId);
  const fromSecretKey = settingsSecretsKeyForBlob(fromBlobKey);
  const toSecretKey = settingsSecretsKey(toProfileId, false);
  if (fromSecretKey && fromSecretKey !== toSecretKey) {
    writeSecretsAt(toSecretKey, readSecretsAt(fromSecretKey));
  }
  setItemWithRecovery(target, blob);
  moveBlobSecrets(target, toSecretKey, false);
}

/** Stores restored secrets in the scope of `scopeBlobKey`, then moves keys the restored blobs still embed there (blob values win). */
export function restoreSettingsSecrets(
  blobKeys: string[],
  scopeBlobKey: string,
  secrets: SettingsSecrets,
): void {
  const secretKey = settingsSecretsKeyForBlob(scopeBlobKey);
  if (!secretKey) return;
  if (Object.keys(secrets).length > 0) {
    writeSecretsAt(secretKey, { ...readSecretsAt(secretKey), ...secrets });
  }
  for (const key of blobKeys) moveBlobSecrets(key, secretKey, true);
}

/** Writes restored secrets to secrets.json, then returns the settings.json copy, without them once they are durable. */
export async function settingsFileAfterRestore(active: string): Promise<string> {
  await flushSecrets();
  if (!secretsDurable()) return active;
  return JSON.stringify(stripSecrets(JSON.parse(active) as object, legacyTraktMigrated()));
}

export function forkToProfile(profileId: string): void {
  const fromKey = localStorage.getItem(SHARED_KEY) != null ? SHARED_KEY : MIRROR_KEY;
  const shared = localStorage.getItem(fromKey);
  if (shared != null) copyBlobToProfile(fromKey, shared, profileId);
  else copyScopeSecrets(settingsSecretsKey(profileId, true), profileId);
}

export function dropProfileBlob(profileId: string): void {
  try {
    localStorage.removeItem(profileKey(profileId));
  } catch {
    return;
  }
}
