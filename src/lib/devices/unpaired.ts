const KEY = "harbor.devices.unpaired.v1";
const REMOVED_KEY = "harbor.devices.removed.v1";
const MAX = 64;
const listeners = new Set<() => void>();

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
  } catch {
    return null;
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
  for (const fn of listeners) fn();
}

/** Devices the user unpaired here, which the account must not pair again. */
export function unpairedDevices(): string[] {
  const raw = read(KEY);
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
}

/** Devices no other device of the account may stay paired with either, and since when. */
export function removedDevices(): Record<string, number> {
  return readRemovals(read(REMOVED_KEY));
}

export function readRemovals(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0,
    ),
  );
}

export function noteUnpaired(id: string): void {
  const ids = unpairedDevices();
  if (!ids.includes(id)) save(KEY, [...ids, id].slice(-MAX));
}

/** For a device that was lost or sold: every other device of the account forgets it too. */
export function noteRemoved(id: string): void {
  const newest = Object.entries({ ...removedDevices(), [id]: Date.now() })
    .sort((a, b) => a[1] - b[1])
    .slice(-MAX);
  save(REMOVED_KEY, Object.fromEntries(newest));
}

/** Pairing by hand undoes an earlier unpairing. */
export function notePaired(id: string): void {
  const ids = unpairedDevices();
  if (ids.includes(id))
    save(
      KEY,
      ids.filter((other) => other !== id),
    );
  const { [id]: removed, ...others } = removedDevices();
  if (removed) save(REMOVED_KEY, others);
}

export function subscribeUnpaired(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
