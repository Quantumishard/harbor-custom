import assert from "node:assert/strict";
import test from "node:test";
import { chars, quotaStorage, type Seed } from "./helpers/quota-storage.ts";

// omdb.ts keeps its ratings in module state, so every case loads its own copy (`?case=`).
type Omdb = typeof import("../src/lib/providers/omdb.ts");

const CACHE_KEY = "harbor.omdb.v1";
const MISS_KEY = "harbor.omdb.misses";
const MIRROR: [string, string] = ["harbor.nuvio.watched_items.account.slot.1", "w".repeat(20_000)];
const ids = (n: number) => Array.from({ length: n }, (_, i) => `tt${String(1_000_000 + i)}`);

/** Ratings stored by an earlier session, oldest first, all still fresh. */
function storedRatings(n: number): string {
  const now = Date.now();
  const entries = ids(n).map((id, i) => [id, { imdbRating: "7.1", fetchedAt: now - 60_000 + i }]);
  return JSON.stringify(Object.fromEntries(entries));
}

function setup(seed: Seed, limit: number) {
  const storage = quotaStorage(seed, limit);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  // persistSoon waits 5 s on window.setTimeout: hold the callbacks and run them on demand.
  const timers: Array<() => void> = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      setTimeout: (fn: () => void) => timers.push(fn),
    },
  });
  const requested: string[] = [];
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: async (url: string) => {
      const id = new URL(url).searchParams.get("i") ?? "";
      requested.push(id);
      const body = id.startsWith("tt9")
        ? { Response: "False", Error: "Movie not found!" }
        : { Response: "True", imdbRating: "8.0", imdbVotes: "1,000", Ratings: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    },
  });
  const flush = () => {
    for (const fn of timers.splice(0)) fn();
  };
  return { storage, flush, requested };
}

const load = (name: string) => import(`../src/lib/providers/omdb.ts?case=${name}`) as Promise<Omdb>;
const storedIds = (raw: string | null) => Object.keys(JSON.parse(raw ?? "{}") as object);

test("ratings a quota rescue deleted are not written back, and stay usable this session", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const seed: Seed = [MIRROR, [CACHE_KEY, storedRatings(300)]];
  const { storage, flush, requested } = setup(seed, chars(seed) + 2_000);
  const omdb = await load("evicted");
  const [oldest] = ids(300);
  assert.ok(omdb.omdbScoresCached(oldest), "the stored ratings are loaded");

  // A rating arrives, then a layout save on a full store spends the rating cache for its room
  // before the 5 s write runs.
  clock += 1_000;
  await omdb.omdbScores("key", "tt2000000");
  storage.removeItem(CACHE_KEY);
  clock += 5_000;
  flush();
  assert.deepEqual(storedIds(storage.getItem(CACHE_KEY)), ["tt2000000"], "only the new rating");

  clock += 1_000;
  await omdb.omdbScores("key", "tt2000001");
  clock += 5_000;
  flush();
  assert.deepEqual(storedIds(storage.getItem(CACHE_KEY)), ["tt2000000", "tt2000001"], "and later");
  assert.ok(omdb.omdbScoresCached(oldest), "the old ratings are still in memory");
  assert.equal(await omdb.omdbScores("key", oldest).then((s) => s?.imdbRating), "7.1");

  // A second rescue drops the copy again: what was written before it stays off disk too.
  clock += 1_000;
  storage.removeItem(CACHE_KEY);
  await omdb.omdbScores("key", "tt2000002");
  clock += 5_000;
  flush();
  assert.deepEqual(storedIds(storage.getItem(CACHE_KEY)), ["tt2000002"], "after a second rescue");
  assert.deepEqual(requested, ["tt2000000", "tt2000001", "tt2000002"], "nothing asked again");
});

test("with no stored ratings at start, a rescue after the first write still counts", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const seed: Seed = [MIRROR];
  const { storage, flush } = setup(seed, chars(seed) + 2_000);
  const omdb = await load("empty-start");
  await omdb.omdbScores("key", "tt2000000");
  clock += 5_000;
  flush();
  assert.deepEqual(storedIds(storage.getItem(CACHE_KEY)), ["tt2000000"]);

  clock += 1_000;
  storage.removeItem(CACHE_KEY);
  await omdb.omdbScores("key", "tt2000001");
  clock += 5_000;
  flush();
  assert.deepEqual(storedIds(storage.getItem(CACHE_KEY)), ["tt2000001"]);
});

test("a write the store refused doesn't count as stored", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const seed: Seed = [MIRROR, [CACHE_KEY, storedRatings(20)]];
  const { storage, flush } = setup(seed, chars(seed) + 2_000);
  const omdb = await load("refused-then-room");
  clock += 1_000;
  await omdb.omdbScores("key", "tt2000000");
  const plainSetItem = storage.setItem;
  storage.setItem = (key: string, value: string) => {
    if (key === CACHE_KEY)
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    plainSetItem(key, value);
  };
  clock += 5_000;
  flush();
  storage.setItem = plainSetItem;

  // The rating never reached the disk, so a rescue that drops the old copy doesn't drop it.
  clock += 1_000;
  storage.removeItem(CACHE_KEY);
  await omdb.omdbScores("key", "tt2000001");
  clock += 5_000;
  flush();
  assert.deepEqual(storedIds(storage.getItem(CACHE_KEY)), ["tt2000000", "tt2000001"]);
});

test("misses a rescue deleted are not written back either", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const misses = JSON.stringify({ tt9000001: clock - 60_000 });
  const seed: Seed = [MIRROR, [MISS_KEY, misses]];
  const { storage, flush } = setup(seed, chars(seed) + 2_000);
  const omdb = await load("misses-evicted");
  omdb.omdbScoresCached("tt2000000"); // loads the stored copies
  clock += 1_000;
  storage.removeItem(MISS_KEY);
  await omdb.omdbScores("key", "tt9000002");
  clock += 5_000;
  flush();
  assert.deepEqual(storedIds(storage.getItem(MISS_KEY)), ["tt9000002"]);
});

test("a store that can't be read doesn't stop the write of the misses", async () => {
  const seed: Seed = [MIRROR, [CACHE_KEY, storedRatings(5)]];
  const { storage, flush } = setup(seed, chars(seed) + 2_000);
  const omdb = await load("unreadable");
  await omdb.omdbScores("key", "tt9000001");
  await omdb.omdbScores("key", "tt2000000");
  const plainGetItem = storage.getItem;
  storage.getItem = (key: string) => {
    if (key === CACHE_KEY) throw new DOMException("The operation is insecure.", "SecurityError");
    return plainGetItem(key);
  };
  assert.doesNotThrow(flush);
  storage.getItem = plainGetItem;
  assert.deepEqual(storedIds(storage.getItem(MISS_KEY)), ["tt9000001"]);
});

test("a cache write the store refuses keeps every rating in memory", async () => {
  const seed: Seed = [MIRROR, [CACHE_KEY, storedRatings(300)]];
  const { storage, flush, requested } = setup(seed, chars(seed));
  const omdb = await load("refused");
  await omdb.omdbScores("key", "tt2000000");
  flush();

  // 301 ratings don't fit where 300 were: the newer half (151) goes to disk.
  assert.deepEqual(storedIds(storage.getItem(CACHE_KEY)), [...ids(300).slice(150), "tt2000000"]);
  for (const id of ids(300)) assert.ok(omdb.omdbScoresCached(id), id);
  await omdb.omdbScores("key", ids(300)[0]);
  assert.deepEqual(requested, ["tt2000000"]);
});

test("titles OMDb doesn't have are stored even when the rating write fails", async () => {
  const seed: Seed = [MIRROR, [CACHE_KEY, storedRatings(50)]];
  const { storage, flush } = setup(seed, chars(seed) + 200);
  const omdb = await load("misses");
  await omdb.omdbScores("key", "tt9000001");
  await omdb.omdbScores("key", "tt2000000");
  // The store refuses the rating write; the list of misses is small and goes in on its own.
  const plainSetItem = storage.setItem;
  storage.setItem = (key: string, value: string) => {
    if (key === CACHE_KEY)
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    plainSetItem(key, value);
  };
  flush();
  assert.deepEqual(storedIds(storage.getItem(MISS_KEY)), ["tt9000001"]);
});
