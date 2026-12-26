import type { Settings } from "@/lib/settings/types";
import { harborAccountOf, primaryAccountId } from "@/lib/theme-auth";
import { SETTING_SCOPES } from "./scopes";

type Fields = Record<string, unknown>;

/** API keys that travel with the shared settings while `syncApiKeys` is on. */
export const KEY_FIELDS = (Object.keys(SETTING_SCOPES) as Array<keyof Settings>).filter(
  (name) => SETTING_SCOPES[name] === "key",
);

const CLEARED_KEY = "harbor.sync.clearedKeys";

function readCleared(): Record<string, string[]> {
  try {
    return (JSON.parse(localStorage.getItem(CLEARED_KEY) ?? "null") as never) ?? {};
  } catch {
    return {};
  }
}

function setCleared(profileId: string, names: string[]): void {
  const all = readCleared();
  if ((all[profileId] ?? []).join() === names.join()) return;
  try {
    localStorage.setItem(CLEARED_KEY, JSON.stringify({ ...all, [profileId]: names }));
  } catch {
    // Without the note the account's key comes back, which loses nothing.
  }
}

/**
 * Remembers which keys the user emptied. An empty key alone may also mean that this device has
 * not loaded its keys or could not read them, and that must never empty the other devices.
 */
export function noteKeyEdits(profileId: string, patch: Partial<Settings>): void {
  const edited = KEY_FIELDS.filter((name) => name in patch);
  if (edited.length === 0) return;
  const kept = (readCleared()[profileId] ?? []).filter((name) => !edited.includes(name as never));
  setCleared(profileId, [...kept, ...edited.filter((name) => !patch[name])]);
}

export function dropKeys<T extends Fields>(fields: T): T {
  const out: Fields = { ...fields };
  for (const name of KEY_FIELDS) delete out[name];
  return out as T;
}

/**
 * Sync uses the main profile's account. The keys of somebody with an account of their own are not
 * for that one, so key sync counts as switched off for them, which also takes back what was sent.
 */
export function keysArePrivate(profileId: string): boolean {
  const own = harborAccountOf(profileId);
  return own !== null && own !== primaryAccountId();
}

/** The keys to send, given what the account last held. Off means the account holds none. */
export function withOwnKeys(profileId: string, settings: Settings, received: Fields, out: Fields) {
  if (keysArePrivate(profileId)) return dropKeys({ ...out, syncApiKeys: false });
  if (!settings.syncApiKeys) return dropKeys(out);
  const cleared = readCleared()[profileId] ?? [];
  const fields = { ...out };
  for (const name of KEY_FIELDS) {
    if (settings[name]) fields[name] = settings[name];
    else if (name in received) fields[name] = cleared.includes(name) ? "" : received[name];
    else delete fields[name];
  }
  return fields;
}

/**
 * Finishes a merge. A device that joins with this switched off keeps it off, so its keys are not
 * sent, and a key the account only knows as emptied never empties one it has not seen.
 */
export function settleKeys(merged: Fields, mine: Fields, before: Fields | null): Fields {
  if (merged.syncApiKeys === false || (!before && mine.syncApiKeys === false)) {
    return dropKeys({ ...merged, syncApiKeys: false });
  }
  const out = { ...merged };
  for (const name of KEY_FIELDS) {
    if (out[name] === "" && mine[name] && !before?.[name]) out[name] = mine[name];
  }
  return out;
}

/** The change to this device's keys a received document asks for. */
export function keyPatch(current: Settings, fields: Fields): Partial<Settings> {
  const patch: Fields = {};
  if ((fields.syncApiKeys ?? current.syncApiKeys) === false) return patch;
  for (const name of KEY_FIELDS) {
    const value = fields[name];
    if (typeof value === "string" && value !== current[name]) patch[name] = value;
  }
  return patch as Partial<Settings>;
}

function prefsFields(doc: unknown): Fields | null {
  const fields = (doc as { fields?: unknown } | null)?.fields;
  return fields && typeof fields === "object" && !Array.isArray(fields) ? (fields as Fields) : null;
}

/** A synced document without its keys, for the copies kept outside the secret store. */
export function docWithoutKeys<T>(doc: T): T {
  const fields = prefsFields(doc);
  return fields ? { ...doc, fields: dropKeys(fields) } : doc;
}

/** Splits a document into a copy with blanks for its keys, which keep their place, and the keys. */
export function splitDocKeys(doc: unknown): { doc: unknown; keys: Record<string, string> } {
  const fields = prefsFields(doc);
  const keys: Record<string, string> = {};
  if (!fields) return { doc, keys };
  const blanked = { ...fields };
  for (const name of KEY_FIELDS) {
    if (typeof fields[name] !== "string") continue;
    keys[name] = fields[name];
    blanked[name] = null;
  }
  return { doc: { ...(doc as object), fields: blanked }, keys };
}

export function joinDocKeys(doc: unknown, keys: Record<string, string>): unknown {
  const fields = prefsFields(doc);
  if (!fields) return doc;
  const joined = { ...fields };
  for (const name of KEY_FIELDS) {
    if (!(name in joined)) continue;
    if (typeof keys[name] === "string") joined[name] = keys[name];
    else delete joined[name];
  }
  return { ...(doc as object), fields: joined };
}
