// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";

// A localStorage with a character budget, so a write hits the quota the way WebView2 does.
const store = new Map<string, string>();
let budget = Number.POSITIVE_INFINITY;
let injectedErrors: unknown[] = [];
let quotaErrors: DOMException[] = [];
let attemptedKeys: string[] = [];
const size = (key: string, value: string) => key.length + value.length;
const used = () => {
  let total = 0;
  for (const [key, value] of store) total += size(key, value);
  return total;
};

(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    attemptedKeys.push(key);
    if (injectedErrors.length) throw injectedErrors.shift();
    const next =
      used() - (store.has(key) ? size(key, store.get(key)!) : 0) + size(key, String(value));
    if (next > budget) {
      const error = new DOMException(
        `quota refusal ${quotaErrors.length + 1}`,
        "QuotaExceededError",
      );
      quotaErrors.push(error);
      throw error;
    }
    store.set(key, String(value));
  },
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: (index: number) => [...store.keys()][index] ?? null,
  get length() {
    return store.size;
  },
};
(globalThis as { window?: unknown }).window ??= globalThis;
(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {};
(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
  invoke: async () => null,
  transformCallback: () => 0,
};

const durable = await import("../src/lib/durable-store.ts");
const recovery = await import("../src/lib/storage-recovery.ts");
// main.tsx and main-tv.tsx wire this at boot; importing the recovery module no longer does.
durable.setDurableQuotaRescue(recovery.durableQuotaRescue);

const CONNECTIONS = "harbor.media-server.connections.v1";
const WATCHLIST = "harbor.watchlist.v1.p1";
const CONNECTION_VALUE = JSON.stringify([{ id: "c1", provider: "jellyfin" }]);

test("a durable write at the quota evicts a cache and lands", () => {
  store.clear();
  store.set(WATCHLIST, "[]");
  store.set("harbor.omdb.v1", "x".repeat(4000));
  budget = used() + 20;
  durable.durableSetItem(CONNECTIONS, CONNECTION_VALUE);
  assert.equal(store.get(CONNECTIONS), CONNECTION_VALUE);
  assert.equal(store.get("harbor.omdb.v1"), undefined);
  assert.equal(store.get(WATCHLIST), "[]");
});

test("the Nuvio watched and progress mirrors are not evictable yet", () => {
  store.clear();
  store.set(WATCHLIST, "[]");
  const watched = JSON.stringify(Array.from({ length: 300 }, (_, i) => ({ content_id: `tt${i}` })));
  store.set("harbor.nuvio.watched_items.acc.slot.1", watched);
  store.set("harbor.nuvio.watch_progress.acc", JSON.stringify({ tt1: { position: 30 } }));
  const progress = store.get("harbor.nuvio.watch_progress.acc");
  budget = used() + 20;
  assert.throws(
    () => durable.durableSetItem(CONNECTIONS, CONNECTION_VALUE),
    (error: { name?: string }) => error?.name === "QuotaExceededError",
  );
  assert.equal(store.get(CONNECTIONS), undefined);
  assert.equal(store.get("harbor.nuvio.watched_items.acc.slot.1"), watched);
  assert.equal(store.get("harbor.nuvio.watch_progress.acc"), progress);
  assert.equal(store.get(WATCHLIST), "[]");
});

test("a durable write spends caches before a saved frame", () => {
  store.clear();
  const frame = "data:image/jpeg;base64," + "y".repeat(4000);
  store.set("harbor.snap.index", "[]");
  store.set("harbor.snap.cw-1", frame);
  store.set("harbor.omdb.v1", "x".repeat(500));
  budget = used() + 20;
  durable.durableSetItem(CONNECTIONS, CONNECTION_VALUE);
  assert.equal(store.has("harbor.omdb.v1"), false);
  assert.equal(store.get("harbor.snap.cw-1"), frame);

  budget = used() + 20;
  durable.durableSetItem(WATCHLIST, JSON.stringify(["w".repeat(200)]));
  assert.equal(store.has("harbor.snap.cw-1"), false);
  assert.equal(store.get("harbor.snap.index"), "[]");
});

test("a durable write with nothing to free throws and keeps the old value", () => {
  store.clear();
  store.set(WATCHLIST, "[]");
  budget = used() + 10;
  assert.throws(
    () => durable.durableSetItem(CONNECTIONS, "z".repeat(500)),
    (error: { name?: string }) => error?.name === "QuotaExceededError",
  );
  assert.equal(store.get(CONNECTIONS), undefined);
  assert.equal(store.get(WATCHLIST), "[]");
});

test("a Jellyfin connection saves before the native store is loaded", async () => {
  store.clear();
  injectedErrors = [];
  const history = "harbor.playback-history.v1.p1";
  store.set(history, "history");
  store.set("harbor.omdb.v1", "x".repeat(500));
  budget = used() + 10;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async () => {
      throw new Error("native bridge unavailable");
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?before-native");
  fresh.setDurableQuotaRescue(recovery.durableQuotaRescue);
  fresh.durableSetItem(CONNECTIONS, CONNECTION_VALUE);
  assert.equal(localStorage.getItem(CONNECTIONS), CONNECTION_VALUE);
  assert.equal(store.has("harbor.omdb.v1"), false);
  assert.equal(store.get(history), "history");
});

test("an exhausted store rethrows the original QuotaExceededError and keeps the previous value", async () => {
  store.clear();
  injectedErrors = [];
  quotaErrors = [];
  store.set(CONNECTIONS, "value A");
  store.set("harbor.omdb.v1", "x".repeat(100));
  budget = used();
  const fresh = await import("../src/lib/durable-store.ts?exhausted");
  fresh.setDurableQuotaRescue(recovery.durableQuotaRescue);
  assert.throws(
    () => fresh.durableSetItem(CONNECTIONS, "z".repeat(1000)),
    (error: unknown) => error === quotaErrors[0],
  );
  assert.equal(quotaErrors.length, 1);
  assert.equal(store.get(CONNECTIONS), "value A");
  assert.equal(store.has("harbor.omdb.v1"), true);
});

test("foreign-realm quota errors retry; a SecurityError does not spend candidates", async () => {
  const fresh = await import("../src/lib/durable-store.ts?foreign-errors");
  for (const error of [
    { name: "QuotaExceededError", code: 22 },
    { name: "NS_ERROR_DOM_QUOTA_REACHED", code: 1014 },
  ]) {
    store.clear();
    budget = Infinity;
    store.set("harbor.omdb.v1", "cache".repeat(30));
    injectedErrors = [error];
    fresh.setDurableQuotaRescue(recovery.durableQuotaRescue);
    fresh.durableSetItem(CONNECTIONS, CONNECTION_VALUE);
    assert.equal(store.get(CONNECTIONS), CONNECTION_VALUE);
    assert.equal(store.has("harbor.omdb.v1"), false);
  }
  store.clear();
  store.set("harbor.omdb.v1", "cache");
  let candidateCalls = 0;
  fresh.setDurableQuotaRescue({
    plan: () => {
      candidateCalls++;
      return ["harbor.omdb.v1"];
    },
    prune: (key) => store.delete(key),
  });
  const security = { name: "SecurityError" };
  injectedErrors = [security];
  assert.throws(
    () => fresh.durableSetItem(CONNECTIONS, CONNECTION_VALUE),
    (error: unknown) => error === security,
  );
  assert.equal(candidateCalls, 0);
  assert.equal(store.get("harbor.omdb.v1"), "cache");
});

test("pressure never spends the Nuvio mirrors, history or saved frames", async () => {
  store.clear();
  injectedErrors = [];
  const protectedKeys = [
    "harbor.nuvio.watched_items.acc.slot.1",
    "harbor.nuvio.watch_progress.acc.slot.1",
    "harbor.playback-history.v1.p1",
    "harbor.watchlist.v1.p1",
    "harbor.manualwatched.v1.p1",
    "harbor.snap.frame-1",
    "harbor.ratings.v1.p1",
  ];
  for (const key of protectedKeys) store.set(key, `value for ${key}`);
  store.set("harbor.omdb.v1", "x".repeat(500));
  budget = used() + 10;
  const fresh = await import("../src/lib/durable-store.ts?protected");
  fresh.setDurableQuotaRescue(recovery.durableQuotaRescue);
  fresh.durableSetItem(CONNECTIONS, CONNECTION_VALUE);
  assert.equal(store.get(CONNECTIONS), CONNECTION_VALUE);
  assert.equal(store.has("harbor.omdb.v1"), false);
  for (const key of protectedKeys) assert.equal(store.get(key), `value for ${key}`, key);
});

test("a partial restore records failed keys without changing durable values", async () => {
  store.clear();
  injectedErrors = [];
  const small = "harbor.watchlist.v1.p1";
  const large = "harbor.playback-history.v1.p1";
  let file = JSON.stringify({ [small]: "small", [large]: "x".repeat(1000) });
  const original = JSON.parse(file);
  let writes = 0;
  const pagehide: Array<() => void> = [];
  const previousAddEventListener = window.addEventListener;
  window.addEventListener = ((type: string, listener: () => void) => {
    if (type === "pagehide") pagehide.push(listener);
  }) as typeof window.addEventListener;
  budget = size(small, "small") + 10;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        writes++;
        file = args.content!;
        return null;
      }
      throw new Error(`unexpected command ${cmd}`);
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?partial-restore");
  fresh.setDurableQuotaRescue(recovery.durableQuotaRescue);
  try {
    await fresh.loadDurableStore();
    assert.equal(writes, 1);
    assert.deepEqual(JSON.parse(file), { ...original, "__harbor.pendingRestore.v1": [large] });
    assert.equal(localStorage.getItem("harbor.durable-store.v1"), null);
    assert.equal(localStorage.getItem(small), "small");
    assert.equal(localStorage.getItem(large), null);
    assert.equal(pagehide.length, 1);
    for (const listener of pagehide) listener();
    await fresh.flushDurableStore();
    assert.equal(writes, 1);
  } finally {
    window.addEventListener = previousAddEventListener;
  }
});

test("incident replay: a Jellyfin connection spends the legacy Simkl cache", async () => {
  store.clear();
  injectedErrors = [];
  budget = 5_242_880;
  const entries: Array<[string, number]> = [
    ["harbor.nuvio.watched_items.acc.slot.1", 2_505_786],
    ["harbor.stremio.expunge-targets.v1", 553_106],
    ["harbor.manualwatched.v1.nuvio.v2.acc.slot.1", 516_841],
    ["harbor.simkl.cache.v2", 220_825],
    ["harbor.nuvio.watch_progress.acc.slot.1", 173_196],
    ["harbor.cw.dismissed.private.v1.nuvio-1", 161_401],
    ["harbor.playback-history.v1.p1", 127_298],
  ];
  for (const [key, length] of entries) store.set(key, "x".repeat(length));
  const fillerKey = "harbor.incident.filler";
  store.set(fillerKey, "x".repeat(5_249_342 - used() - fillerKey.length));
  assert.equal(used(), 5_249_342);
  const watched = store.get(entries[0][0]);
  const progress = store.get(entries[4][0]);
  const history = store.get(entries[6][0]);
  durable.setDurableQuotaRescue(recovery.durableQuotaRescue);
  const { saveMediaServerConnection } =
    await import("../src/lib/media-server/connections.ts?incident");
  saveMediaServerConnection({
    id: "jellyfin-1",
    profileId: "p1",
    provider: "jellyfin",
    name: "Jellyfin",
    origin: "https://jellyfin.example",
    userId: "user",
    enabled: true,
    readProgress: true,
    writeProgress: true,
    fanOut: false,
    includeContinueWatching: true,
    directPlay: true,
    transcodeFallback: true,
    preferredQuality: "original",
    priority: 1,
    createdAt: 1,
    refreshInterval: "launch",
  });
  assert.equal(JSON.parse(store.get(CONNECTIONS)!)[0].id, "jellyfin-1");
  assert.equal(store.has("harbor.simkl.cache.v2"), false);
  assert.equal(store.get(entries[0][0]), watched);
  assert.equal(store.get(entries[4][0]), progress);
  assert.equal(store.get(entries[6][0]), history);
});

test("cross-boot pending restore makes the original roster win over a fallback", async () => {
  store.clear();
  injectedErrors = [];
  attemptedKeys = [];
  const roster = "harbor.profiles.v1";
  const other = "harbor.watchlist.v1.p1";
  const original = JSON.stringify({ profiles: [{ id: "original", name: "x".repeat(1000) }] });
  const fallback = JSON.stringify({ profiles: [{ id: "fallback" }] });
  const otherValue = "small";
  const stale = "harbor.ratings.v1.missing";
  let file = JSON.stringify({ [other]: otherValue, [roster]: original });
  let writes = 0;
  budget = size(other, otherValue) + 100;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        writes++;
        file = args.content!;
        return null;
      }
      throw new Error(`unexpected command ${cmd}`);
    },
    transformCallback: () => 0,
  };
  const first = await import("../src/lib/durable-store.ts?file-restore-first");
  first.setDurableQuotaRescue(recovery.durableQuotaRescue);
  await first.loadDurableStore();
  assert.equal(writes, 1);
  assert.deepEqual(JSON.parse(file), {
    [other]: otherValue,
    [roster]: original,
    "__harbor.pendingRestore.v1": [roster],
  });
  assert.equal(store.has(roster), false);
  assert.equal(store.get(other), otherValue);
  assert.equal(store.has("harbor.durable-store.pending.v1"), false);
  assert.equal(store.has("harbor.durable-store.v1"), false);
  localStorage.setItem(roster, fallback);
  const beforeSecondBoot = JSON.parse(file);
  beforeSecondBoot["__harbor.pendingRestore.v1"].push(stale);
  file = JSON.stringify(beforeSecondBoot);
  budget = 10_000;
  const second = await import("../src/lib/durable-store.ts?file-restore-second");
  second.setDurableQuotaRescue(recovery.durableQuotaRescue);
  await second.loadDurableStore();
  assert.equal(store.get(roster), original);
  assert.equal(store.has("harbor.durable-store.pending.v1"), false);
  assert.equal(attemptedKeys.includes("harbor.durable-store.pending.v1"), false);
  assert.equal(store.get("harbor.durable-store.v1"), "1");
  assert.equal(writes, 2);
  assert.equal(JSON.parse(file)[roster], original);
  assert.equal(JSON.parse(file)[other], otherValue);
  assert.equal(Object.hasOwn(JSON.parse(file), "__harbor.pendingRestore.v1"), false);
  assert.equal(store.has(stale), false);
  assert.equal(attemptedKeys.includes(stale), false);
});

test("only pending keys win over local values", async () => {
  store.clear();
  injectedErrors = [];
  budget = 10_000;
  const pending = "harbor.watchlist.v1.p1";
  const other = "harbor.ratings.v1.p1";
  const fileValue = JSON.stringify({ value: "file", updatedAt: 1 });
  const localValue = JSON.stringify({ value: "local", updatedAt: 2 });
  store.set(pending, localValue);
  store.set(other, localValue);
  let file = JSON.stringify({
    [pending]: fileValue,
    [other]: fileValue,
    "__harbor.pendingRestore.v1": [pending],
  });
  let writes = 0;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        writes++;
        file = args.content!;
        return null;
      }
      throw new Error(`unexpected command ${cmd}`);
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?file-wins");
  await fresh.loadDurableStore();
  assert.equal(store.get(pending), fileValue);
  assert.equal(store.get(other), localValue);
  assert.equal(JSON.parse(file)[pending], fileValue);
  assert.equal(JSON.parse(file)[other], localValue);
  assert.equal(Object.hasOwn(JSON.parse(file), "__harbor.pendingRestore.v1"), false);
  assert.equal(writes, 1);
  assert.equal(store.get("harbor.durable-store.v1"), "1");

  // On failure the merge retains owed data and snapshots other live values.
  store.clear();
  store.set(pending, localValue);
  store.set(other, localValue);
  const oversized = "x".repeat(1000);
  file = JSON.stringify({
    [pending]: oversized,
    [other]: fileValue,
    "__harbor.pendingRestore.v1": [pending],
  });
  budget = used();
  writes = 0;
  const failed = await import("../src/lib/durable-store.ts?pending-local-failure");
  await failed.loadDurableStore();
  assert.equal(store.get(pending), localValue);
  assert.equal(store.get(other), localValue);
  assert.equal(writes, 1);
  assert.deepEqual(JSON.parse(file), {
    [pending]: oversized,
    [other]: localValue,
    "__harbor.pendingRestore.v1": [pending],
  });
  assert.equal(store.has("harbor.durable-store.v1"), false);
});

test("the roster is restored before other keys", async () => {
  store.clear();
  injectedErrors = [];
  const roster = "harbor.profiles.v1";
  const large = "harbor.watchlist.v1.p1";
  const value = "roster";
  let file = JSON.stringify({ [large]: "x".repeat(1000), [roster]: value });
  budget = size(roster, value);
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        file = args.content!;
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?priority-roster");
  await fresh.loadDurableStore();
  assert.equal(store.get(roster), value);
  assert.equal(store.has(large), false);
  assert.deepEqual(JSON.parse(file)["__harbor.pendingRestore.v1"], [large]);
});

test("a rejected metadata write falls back to the localStorage pending list", async () => {
  store.clear();
  injectedErrors = [];
  const key = "harbor.profiles.v1";
  const original = "x".repeat(1000);
  let file = JSON.stringify({ [key]: original });
  let rejected = 0;
  store.set("harbor.omdb.v1", "x".repeat(200));
  budget = used();
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        if (JSON.parse(args.content!)["__harbor.pendingRestore.v1"]) {
          rejected++;
          throw new Error("write rejected");
        }
        file = args.content!;
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  const first = await import("../src/lib/durable-store.ts?local-fallback-first");
  let plans = 0;
  first.setDurableQuotaRescue({
    plan: (needed, key) => (++plans === 1 ? [] : recovery.durableQuotaRescue.plan(needed, key)),
    prune: recovery.durableQuotaRescue.prune,
  });
  await first.loadDurableStore();
  assert.equal(rejected, 2);
  assert.equal(store.has("harbor.omdb.v1"), false);
  assert.deepEqual(JSON.parse(store.get("harbor.durable-store.pending.v1")!), [key]);
  assert.equal(Object.hasOwn(JSON.parse(file), "__harbor.pendingRestore.v1"), false);
  localStorage.setItem(key, "fallback");
  budget = 10_000;
  const second = await import("../src/lib/durable-store.ts?local-fallback-second");
  await second.loadDurableStore();
  assert.equal(store.get(key), original);
  assert.equal(store.has("harbor.durable-store.pending.v1"), false);
  assert.equal(Object.hasOwn(JSON.parse(file), "__harbor.pendingRestore.v1"), false);
  assert.equal(JSON.parse(file)[key], original);
  assert.equal(store.get("harbor.durable-store.v1"), "1");
});

test("only keys that fail in this boot stay owed", async () => {
  store.clear();
  injectedErrors = [];
  const a = "harbor.watchlist.v1.p1";
  const b = "harbor.ratings.v1.p1";
  const valueA = "a".repeat(100);
  const valueB = "b".repeat(1000);
  let file = JSON.stringify({ [a]: valueA, [b]: valueB });
  store.set(b, "existing");
  budget = used() + 10;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        file = args.content!;
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  const first = await import("../src/lib/durable-store.ts?owed-first");
  await first.loadDurableStore();
  assert.deepEqual(JSON.parse(file)["__harbor.pendingRestore.v1"], [a]);
  file = JSON.stringify({ ...JSON.parse(file), [b]: valueB });
  store.delete(b);
  budget = size(a, valueA) + 100;
  const second = await import("../src/lib/durable-store.ts?owed-second");
  await second.loadDurableStore();
  assert.equal(store.get(a), valueA);
  assert.deepEqual(JSON.parse(file)["__harbor.pendingRestore.v1"], [b]);
  localStorage.setItem(a, "edited");
  budget = 10_000;
  const third = await import("../src/lib/durable-store.ts?owed-third");
  await third.loadDurableStore();
  assert.equal(store.get(a), "edited");
  assert.equal(store.get(b), valueB);
  assert.equal(JSON.parse(file)[a], "edited");
  assert.equal(Object.hasOwn(JSON.parse(file), "__harbor.pendingRestore.v1"), false);
});

test("a read failure records nothing", async () => {
  store.clear();
  injectedErrors = [];
  budget = 10_000;
  const file = JSON.stringify({ "harbor.profiles.v1": "original" });
  const contents: string[] = [];
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") throw new Error("read rejected");
      if (cmd === "user_data_write") {
        contents.push(args.content!);
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?read-rejected");
  await fresh.loadDurableStore();
  await fresh.flushDurableStore();
  assert.deepEqual(contents, []);
  assert.equal(store.has("harbor.durable-store.v1"), false);
  assert.equal(store.has("harbor.durable-store.pending.v1"), false);
  assert.equal(Object.hasOwn(JSON.parse(file), "__harbor.pendingRestore.v1"), false);
});

test("prefix boundary excludes later cache versions", () => {
  store.clear();
  const exact = ["harbor.simkl.cache.v2", "harbor.nuvio.manifest_cache.v1"];
  const later = ["harbor.simkl.cache.v20", "harbor.nuvio.manifest_cache.v10"];
  for (const key of [...exact, ...later]) store.set(key, "cache");
  for (const key of exact) {
    for (const other of exact) if (other !== key) store.delete(other);
    assert.deepEqual(recovery.durableQuotaRescue.plan(1, ""), [key]);
    store.set(key, "cache");
    for (const other of exact) store.set(other, "cache");
  }
  for (const key of exact) store.delete(key);
  for (const key of later)
    assert.equal(recovery.durableQuotaRescue.plan(1, "").includes(key), false, key);
});

test("an owed session flushes live changes alongside owed values", async () => {
  store.clear();
  injectedErrors = [];
  const key = "harbor.watchlist.v1.p1";
  let file = JSON.stringify({ [key]: "x".repeat(1000) });
  let writes = 0;
  budget = 100;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        writes++;
        file = args.content!;
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?paused-session");
  await fresh.loadDurableStore();
  assert.equal(writes, 1);
  fresh.durableSetItem("harbor.onboarding", "ok");
  assert.equal(await fresh.flushDurableStore(), "saved");
  assert.equal(writes, 2);
  assert.equal(JSON.parse(file)[key], "x".repeat(1000));
  assert.equal(JSON.parse(file)["harbor.onboarding"], "ok");
});

test("marker-only quota spends a cache and flushes the restored data", async () => {
  store.clear();
  injectedErrors = [];
  const key = "harbor.watchlist.v1.p1";
  const value = "restored";
  store.set("harbor.omdb.v1", "x".repeat(100));
  budget = used() + size(key, value);
  let file = JSON.stringify({ [key]: value });
  let writes = 0;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        writes++;
        file = args.content!;
        return null;
      }
      throw new Error(`unexpected command ${cmd}`);
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?marker-quota");
  fresh.setDurableQuotaRescue(recovery.durableQuotaRescue);
  await fresh.loadDurableStore();
  assert.equal(store.get(key), value);
  assert.equal(store.has("harbor.omdb.v1"), false);
  assert.equal(store.get("harbor.durable-store.v1"), "1");
  assert.equal(writes, 1);
  assert.equal(JSON.parse(file)[key], value);
});

test("rescue skips the failing key and false prunes without retrying", async () => {
  store.clear();
  injectedErrors = [];
  quotaErrors = [];
  store.set(CONNECTIONS, "old");
  store.set("cache", "x".repeat(200));
  budget = used();
  let calls = 0;
  const pruned: string[] = [];
  const fresh = await import("../src/lib/durable-store.ts?rescue-contract");
  fresh.setDurableQuotaRescue({
    plan: () => {
      calls++;
      return [CONNECTIONS, "missing1", "missing2", "cache"];
    },
    prune: (key) => {
      pruned.push(key);
      return store.delete(key);
    },
  });
  fresh.durableSetItem(CONNECTIONS, "new value");
  assert.equal(calls, 1);
  assert.deepEqual(pruned, ["missing1", "missing2", "cache"]);
  assert.equal(quotaErrors.length, 1);
  assert.equal(store.get(CONNECTIONS), "new value");
});

test("an exhausted custom rescue and a throwing candidate enumeration preserve the first error", async () => {
  const fresh = await import("../src/lib/durable-store.ts?rescue-failure");
  for (const throws of [false, true]) {
    store.clear();
    injectedErrors = [];
    quotaErrors = [];
    store.set(CONNECTIONS, "old");
    store.set("cache", "x".repeat(10));
    budget = used();
    let calls = 0;
    const pruned: string[] = [];
    fresh.setDurableQuotaRescue({
      plan: () => {
        calls++;
        if (throws) throw new Error("enumeration failed");
        return [CONNECTIONS, "missing", "cache", "missing2"];
      },
      prune: (key) => {
        pruned.push(key);
        return store.delete(key);
      },
    });
    assert.throws(
      () => fresh.durableSetItem(CONNECTIONS, "x".repeat(1000)),
      (error: unknown) => error === quotaErrors[0],
    );
    assert.equal(calls, 1);
    assert.deepEqual(pruned, throws ? [] : ["missing", "cache", "missing2"]);
    assert.equal(quotaErrors.length, throws ? 1 : 2);
    assert.equal(store.get(CONNECTIONS), "old");
  }
});

test("pruning logs a redacted manifest cache key and its freed size", () => {
  store.clear();
  const key = "harbor.nuvio.manifest_cache.v1.https://addon.example/manifest.json?token=secret";
  const value = "cache value";
  store.set(key, value);
  const messages: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => {
    messages.push(args.join(" "));
  };
  try {
    assert.equal(recovery.durableQuotaRescue.prune(key), true);
  } finally {
    console.info = original;
  }
  assert.equal(messages.length, 1);
  assert.doesNotMatch(messages[0], /https|token|secret/i);
  assert.ok(messages[0].includes(String(size(key, value))));
});

test("legacy exact cache keys are candidates but user data is not", () => {
  store.clear();
  const protectedKeys = [
    "harbor.nuvio.watched_items.acc.slot.1",
    "harbor.nuvio.watch_progress.acc.slot.1",
    "harbor.snap.frame-1",
    "harbor.playback-history.v1.p1",
  ];
  for (const key of protectedKeys) store.set(key, "user data");
  store.set("harbor.simkl.cache.v2", "cache");
  store.set("harbor.nuvio.manifest_cache.v1", "cache");
  const candidates = recovery.durableQuotaRescue.plan(1, "");
  assert.ok(
    candidates.includes("harbor.simkl.cache.v2") ||
      candidates.includes("harbor.nuvio.manifest_cache.v1"),
  );
  for (const key of protectedKeys) assert.equal(candidates.includes(key), false, key);
  assert.equal(recovery.durableQuotaRescue.prune("harbor.simkl.cache.v2"), true);
  assert.equal(store.has("harbor.simkl.cache.v2"), false);
  assert.deepEqual(recovery.durableQuotaRescue.plan(1, ""), ["harbor.nuvio.manifest_cache.v1"]);
  for (const key of protectedKeys) assert.equal(store.get(key), "user data");
});

test("a small durable save spends the cheap cache before Simkl", () => {
  store.clear();
  injectedErrors = [];
  store.set("harbor.omdb.v1", "x".repeat(200));
  store.set("harbor.simkl.cache.v2.cheap-test", "y".repeat(1000));
  budget = used();
  durable.durableSetItem(CONNECTIONS, CONNECTION_VALUE);
  assert.equal(store.get(CONNECTIONS), CONNECTION_VALUE);
  assert.equal(store.has("harbor.omdb.v1"), false);
  assert.equal(store.has("harbor.simkl.cache.v2.cheap-test"), true);
});

test("an unfittable owed key leaves caches intact across two boots", async () => {
  store.clear();
  injectedErrors = [];
  const key = "harbor.watchlist.v1.p1";
  const value = "x".repeat(5000);
  store.set("harbor.omdb.v1", "a".repeat(100));
  store.set("harbor.simkl.cache.v2.unfit", "b".repeat(200));
  budget = used();
  let file = JSON.stringify({ [key]: value });
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        file = args.content!;
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  for (const tag of ["unfit-one", "unfit-two"]) {
    const fresh = await import(`../src/lib/durable-store.ts?${tag}`);
    let prunes = 0;
    fresh.setDurableQuotaRescue({
      plan: recovery.durableQuotaRescue.plan,
      prune: (candidate) => {
        prunes++;
        return recovery.durableQuotaRescue.prune(candidate);
      },
    });
    await fresh.loadDurableStore();
    assert.deepEqual([...fresh.owedDurableKeys()], [key]);
    assert.throws(
      () => fresh.durableSetItem(key, value),
      (error: { name?: string }) => error.name === "QuotaExceededError",
    );
    assert.equal(prunes, 0);
    assert.equal(store.has("harbor.omdb.v1"), true);
    assert.equal(store.has("harbor.simkl.cache.v2.unfit"), true);
  }
});

test("merge-write survives reboot", async () => {
  store.clear();
  injectedErrors = [];
  const a = "harbor.watchlist.v1.p1";
  const b = "harbor.ratings.v1.p1";
  const c = "harbor.playback-history.v1.p1";
  const valueA = "a".repeat(2000);
  const valueC = "c".repeat(2500);
  let file = JSON.stringify({ [a]: valueA, [b]: "old", [c]: valueC });
  budget = 300;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        file = args.content!;
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  const first = await import("../src/lib/durable-store.ts?merge-first");
  await first.loadDurableStore();
  assert.deepEqual(new Set(first.owedDurableKeys()), new Set([a, c]));
  first.durableSetItem(b, "new");
  first.durableRemoveItem(c);
  first.durableSetItem("harbor.onboarding", "ok");
  assert.equal(await first.flushDurableStore(), "saved");
  assert.equal(JSON.parse(file)[a], valueA);
  assert.equal(JSON.parse(file)[b], "new");
  assert.equal(Object.hasOwn(JSON.parse(file), c), false);
  assert.deepEqual(JSON.parse(file)["__harbor.pendingRestore.v1"], [a]);
  budget = 10_000;
  const second = await import("../src/lib/durable-store.ts?merge-second");
  await second.loadDurableStore();
  assert.equal(store.get(a), valueA);
  assert.equal(Object.hasOwn(JSON.parse(file), "__harbor.pendingRestore.v1"), false);
  assert.equal(Object.hasOwn(JSON.parse(file), c), false);
});

test("flushDurableStore reports failure", async () => {
  store.clear();
  injectedErrors = [];
  budget = 10_000;
  let file = JSON.stringify({ [WATCHLIST]: "old" });
  let reject = false;
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: { content?: string }) => {
      if (cmd === "user_data_read") return file;
      if (cmd === "user_data_write") {
        if (reject) throw new Error("write rejected");
        file = args.content!;
        return null;
      }
      throw new Error(cmd);
    },
    transformCallback: () => 0,
  };
  const fresh = await import("../src/lib/durable-store.ts?flush-failure");
  await fresh.loadDurableStore();
  const previous = file;
  reject = true;
  fresh.durableSetItem(WATCHLIST, "new");
  assert.equal(await fresh.flushDurableStore(), "failed");
  assert.equal(file, previous);
});

test("an evicted cache stays off disk", () => {
  store.clear();
  injectedErrors = [];
  const key = "harbor.simkl.cache.v2.eviction-test";
  store.set(key, "x".repeat(500));
  budget = used();
  const result = durable.writeWithQuotaRescue(
    CONNECTIONS,
    CONNECTION_VALUE,
    "throw",
    recovery.durableQuotaRescue,
  );
  assert.equal(result.recovered, true);
  assert.equal(recovery.wasCacheEvicted(key), true);
  assert.equal(recovery.writeCacheBestEffort(key, "delayed"), false);
  assert.equal(store.has(key), false);
  assert.equal(store.get(CONNECTIONS), CONNECTION_VALUE);
});

test("quota rescue counts free space and the value being replaced", () => {
  store.clear();
  budget = 5_242_880;
  store.set(WATCHLIST, "a".repeat(10_000));
  store.set("harbor.omdb.v1", "c".repeat(30_000));
  store.set("pad", "x".repeat(budget - used() - 100_000 - 3));
  durable.durableSetItem(WATCHLIST, "b".repeat(130_000));
  assert.equal(store.get(WATCHLIST)?.length, 130_000);
  assert.equal(store.has("harbor.omdb.v1"), false);
});

test("storage inventory failures block native writes and release the inventory", async () => {
  store.clear();
  store.set(WATCHLIST, "[]");
  for (const field of ["length", "key", "getItem"]) {
    const fresh = await import(`../src/lib/durable-store.ts?blocked-${field}`);
    let ended = false;
    fresh.setDurableQuotaRescue({
      ...recovery.durableQuotaRescue,
      endRestore() {
        recovery.durableQuotaRescue.endRestore?.();
        ended = true;
      },
    });
    const descriptor = Object.getOwnPropertyDescriptor(localStorage, field)!;
    try {
      Object.defineProperty(localStorage, field, {
        configurable: true,
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
      await fresh.loadDurableStore();
      assert.equal(ended, true);
      assert.equal(fresh.durableRecoveryNeeded(), true);
      assert.equal(await fresh.flushDurableStore(), "unavailable");
    } finally {
      Object.defineProperty(localStorage, field, descriptor);
    }
  }
});

test("a browser boot is quiet", async () => {
  store.clear();
  const prior = (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  const warn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };
  try {
    const fresh = await import("../src/lib/durable-store.ts?quiet-browser");
    await fresh.loadDurableStore();
    assert.deepEqual(warnings, []);
    assert.equal(fresh.durableRecoveryNeeded(), false);
    assert.equal(await fresh.flushDurableStore(), "unavailable");
  } finally {
    console.warn = warn;
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = prior;
  }
});

test("an owed roster survives critical writes and a backup round trip", async () => {
  store.clear();
  budget = 100;
  const roster = "harbor.profiles.v1";
  const original = JSON.stringify({
    profiles: [{ id: "p1", name: "x".repeat(200), isPrimary: true }],
    activeId: "p1",
  });
  const list = JSON.stringify([{ id: "tt1", name: "y".repeat(200) }]);
  let file = JSON.stringify({ [roster]: original, [WATCHLIST]: list });
  Object.assign(globalThis, {
    __TAURI_INTERNALS__: {
      invoke: async (cmd: string, args: { content: string }) => {
        if (cmd === "user_data_read") return file;
        if (cmd === "user_data_write") file = args.content;
        return null;
      },
    },
  });
  await durable.loadDurableStore();
  assert.equal(recovery.persistCritical(roster, '{"profiles":[{"id":"fallback"}]}'), false);
  await durable.flushDurableStore();
  assert.equal(JSON.parse(file)[roster], original);
  const { activeProfileId } = await import("../src/lib/active-profile-id");
  assert.equal(activeProfileId(), "p1");
  const { buildBackup, applyBackup } = await import("../src/lib/backup");
  const selected = await buildBackup(["watchlist"]);
  assert.equal(selected.data[WATCHLIST], list);
  assert.equal(selected.data[roster], undefined);
  const backup = await buildBackup(["profiles", "watchlist"]);
  budget = 100_000;
  await applyBackup(backup);
  assert.equal(store.get(roster), original);
  assert.equal(store.get(WATCHLIST), list);
});
