import {
  SYNC_BASE_KEYS_PREFIX,
  getAllSecrets,
  getSecret,
  setSecret,
  subscribeSecretsSettled,
} from "@/lib/secret-store";
import { joinDocKeys, splitDocKeys } from "@/lib/settings-sync/synced-keys";
import { setItemWithRecovery } from "@/lib/storage-recovery";
import { BASE_PREFIX, readJson, removeKey, syncKeys } from "./keys";

const secretKey = (key: string) => `${SYNC_BASE_KEYS_PREFIX}.${key}`;

function readKeys(key: string): Record<string, string> {
  try {
    return (JSON.parse(getSecret(secretKey(key)) ?? "null") as never) ?? {};
  } catch {
    return {};
  }
}

/** The value this device and the account last agreed on, which is what a three-way merge needs. */
export function readBase(key: string): unknown {
  const doc = readJson<unknown>(BASE_PREFIX + key, null);
  return doc ? joinDocKeys(doc, readKeys(key)) : null;
}

/**
 * Without room for it the base is dropped: merging without one only ever adds. API keys in it go
 * to the secret store, like the settings they belong to.
 */
export function saveBase(key: string, value: unknown): void {
  const { doc, keys } = splitDocKeys(value);
  const saved = setItemWithRecovery(BASE_PREFIX + key, JSON.stringify(doc));
  if (!saved) removeKey(BASE_PREFIX + key);
  setSecret(secretKey(key), saved && Object.keys(keys).length > 0 ? JSON.stringify(keys) : null);
}

/** Those of one profile. Also a key whose base is gone, and one that is only read from the file later. */
export function clearBasesOf(syncId: string): void {
  const theirs = `${syncId}:`;
  clearBases(theirs);
  subscribeSecretsSettled(() => {
    for (const name of Object.keys(getAllSecrets()))
      if (name.startsWith(secretKey(theirs))) setSecret(name, null);
  });
}

export function clearBases(startingWith = ""): void {
  for (const stored of syncKeys()) {
    if (!stored.startsWith(BASE_PREFIX + startingWith)) continue;
    setSecret(secretKey(stored.slice(BASE_PREFIX.length)), null);
    removeKey(stored);
  }
}
