import { registerHooks } from "node:module";

// The two places in a window where a list can be stored, IndexedDB and localStorage, with all that
// can go wrong there.

export const idb = new Map<string, unknown>();
export const local = new Map<string, string>();
export const storage = {
  /** How IndexedDB behaves right now. */
  trouble: "none" as "none" | "read" | "open" | "commit",
  localFull: false,
  puts: 0,
  gets: 0,
  onPut: null as (() => void) | null,
};

export function freshStorage(): void {
  idb.clear();
  local.clear();
  Object.assign(storage, { trouble: "none", localFull: false, puts: 0, gets: 0, onPut: null });
}

type Listener = (() => void) | null;
const request = <T>(run: () => T, fail: () => boolean) => {
  const req = {
    result: undefined as T | undefined,
    onsuccess: null as Listener,
    onerror: null as Listener,
  };
  queueMicrotask(() => {
    if (fail()) return req.onerror?.();
    req.result = run();
    req.onsuccess?.();
  });
  return req;
};
const db = {
  objectStoreNames: { contains: () => true },
  transaction() {
    const tx = {
      oncomplete: null as Listener,
      onerror: null as Listener,
      onabort: null as Listener,
      objectStore: () => ({
        get: (key: string) =>
          ++storage.gets &&
          request(
            () => idb.get(key),
            () => storage.trouble === "read",
          ),
        put(value: unknown, key: string) {
          storage.puts++;
          storage.onPut?.();
          const before = idb.get(key);
          const req = request(
            () => void idb.set(key, value),
            () => false,
          );
          // A full disk shows only when the transaction ends, after the request succeeded.
          setImmediate(() => {
            if (storage.trouble !== "commit") return tx.oncomplete?.();
            if (before === undefined) idb.delete(key);
            else idb.set(key, before);
            tx.onabort?.();
          });
          return req;
        },
      }),
    };
    return tx;
  },
};
Object.assign(globalThis, {
  indexedDB: {
    open: () => {
      const req = request(
        () => db,
        () => storage.trouble === "open",
      );
      return Object.assign(req, { onupgradeneeded: null, onblocked: null });
    },
  },
  localStorage: {
    get length() {
      return local.size;
    },
    key: (index: number) => [...local.keys()][index] ?? null,
    getItem: (key: string) => local.get(key) ?? null,
    removeItem: (key: string) => void local.delete(key),
    setItem(key: string, value: string) {
      if (storage.localFull) throw new DOMException("full", "QuotaExceededError");
      local.set(key, value);
    },
  },
});

export const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

let starts = 0;
/** The module of a Harbor that is started again: fresh, with those that `fresh` matches, on the same storage. */
export async function startAgain<T>(file: string, fresh: RegExp): Promise<T> {
  const run = ++starts;
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const found = next(specifier, context);
      return fresh.test(found.url) ? { ...found, url: `${found.url}?start=${run}` } : found;
    },
  });
  try {
    return (await import(`../../src/lib/${file}?start=${run}`)) as T;
  } finally {
    hook.deregister();
  }
}
