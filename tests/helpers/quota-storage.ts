import assert from "node:assert/strict";

export type Seed = Array<[string, string]>;
export type QuotaStorage = ReturnType<typeof quotaStorage>;

export const chars = (seed: Seed) => seed.reduce((n, [k, v]) => n + k.length + v.length, 0);

/**
 * localStorage with Chromium's quota rule (WebView2): a write that grows the store past `limit`
 * characters throws QuotaExceededError, while a write that does not grow its entry always lands.
 */
export function quotaStorage(seed: Seed, limit: number) {
  const values = new Map(seed);
  return {
    values,
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, raw: string) {
      const value = String(raw);
      const old = values.get(key);
      const before = old === undefined ? 0 : key.length + old.length;
      const after = key.length + value.length;
      if (after > before && chars([...values]) - before + after > limit) {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      }
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => values.clear(),
  };
}

/** A store filled to the last character, as WebView2 leaves it once caches and mirrors fill it. */
export function fullStore(seed: Seed): QuotaStorage {
  const storage = quotaStorage(seed, chars(seed));
  assert.throws(() => storage.setItem("probe", "x"), { name: "QuotaExceededError" });
  return storage;
}

export function withStorage<T>(storage: QuotaStorage, run: () => T): T {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  try {
    return run();
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
}
