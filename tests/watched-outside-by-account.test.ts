import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const OLD_KEY = "harbor.feed.external-watched.v1";

/** A sign-in as `trakt/session` and `simkl/session` keep it: one for every profile. */
function signIn() {
  let session: { username: string | null } | null = null;
  const subscribers = new Set<() => void>();
  return {
    getSession: () => session,
    subscribeSession: (fn: () => void) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    as(username: string | null | undefined) {
      session = username === undefined ? null : { username };
      for (const fn of subscribers) fn();
    },
  };
}

/** Answers its questions one by one, when the test says so. */
function service<T>() {
  const open: Array<{ give: (answer: T) => void; fail: () => void }> = [];
  return {
    open,
    ask: () =>
      new Promise<T>((resolve, reject) => {
        open.push({ give: resolve, fail: () => reject(new Error("offline")) });
      }),
  };
}

type Outside = Awaited<ReturnType<typeof outside>>;

/** What Trakt and Simkl call watched, as Discover asks for it. */
function outside() {
  const accounts = { trakt: signIn(), simkl: signIn() };
  const trakt = service<Set<string>>();
  const simkl = service<object[]>();
  const known = evaluateModule("src/lib/feed/external-watched.ts", {
    "@/lib/trakt/session": accounts.trakt,
    "@/lib/simkl/session": accounts.simkl,
    "@/lib/trakt/history": { fetchWatchedKeySet: trakt.ask },
    "@/lib/simkl/history": { fetchWatchedHistory: simkl.ask },
  });
  return {
    accounts,
    trakt: {
      open: trakt.open,
      give: (...keys: string[]) => trakt.open.shift()!.give(new Set(keys)),
    },
    simkl: { open: simkl.open, give: (...rows: object[]) => simkl.open.shift()!.give(rows) },
    set: () => known.externalWatchedIds() as Set<string>,
    ids: () => [...known.externalWatchedIds()] as string[],
    listen: (fn: () => void) => known.subscribeExternalWatched(fn) as () => void,
    ask: () => known.prewarmExternalWatched() as Promise<void>,
  };
}

const settled = () => new Promise<void>((done) => setImmediate(done));

const withPage = (run: (page: { start: () => Outside; storage: Storage }) => Promise<void>) => () =>
  withDomPage(async ({ window }) => {
    const g = globalThis as Record<string, unknown>;
    const before = g.localStorage;
    g.localStorage = window.localStorage;
    try {
      await run({ start: outside, storage: window.localStorage });
    } finally {
      g.localStorage = before;
    }
  });

test(
  "another account begins with a list of its own, which an open page gets at once",
  withPage(async ({ start }) => {
    const { accounts, trakt, ids, ask, listen } = start();
    accounts.trakt.as("anna");
    const first = ask();
    trakt.give("imdb:tt1", "tmdb:7:1:2");
    await first;
    assert.deepEqual(ids(), ["tt1", "tmdb:tv:7"]);

    let told = 0;
    listen(() => (told += 1));
    accounts.trakt.as("ben");
    assert.equal(told, 1);
    assert.deepEqual(ids(), [], "what Anna has seen is not Ben's");
    assert.equal(trakt.open.length, 1, "and his own is asked for");
    trakt.give("imdb:tt2");
    await settled();
    assert.equal(told, 2);
    assert.deepEqual(ids(), ["tt2"]);
  }),
);

test(
  "another profile has the same accounts, so nothing goes and nothing is asked again",
  withPage(async ({ start }) => {
    const { accounts, trakt, simkl, set, ids, ask, listen } = start();
    accounts.trakt.as("anna");
    accounts.simkl.as("anna");
    const first = ask();
    trakt.give("imdb:tt1");
    simkl.give({ type: "movie", imdb: "tt2", tmdb: 2 }, { type: "episode", showTmdb: 3 });
    await first;
    const shown = set();
    assert.deepEqual(ids(), ["tt1", "tt2", "tmdb:movie:2", "tmdb:tv:3"]);
    let told = 0;
    listen(() => (told += 1));
    accounts.trakt.as("anna");
    accounts.simkl.as("anna");
    assert.equal(set(), shown, "the same set, so that no page draws again");
    assert.deepEqual([told, trakt.open.length, simkl.open.length], [0, 0, 0]);

    const again = ask();
    trakt.give("imdb:tt1");
    simkl.give({ type: "movie", imdb: "tt2" });
    await again;
    assert.equal(set(), shown, "nor after an answer without anything new");
    assert.equal(told, 0);
  }),
);

test(
  "who signs out takes only the titles of that service along",
  withPage(async ({ start }) => {
    const { accounts, trakt, simkl, ids, ask } = start();
    accounts.trakt.as("anna");
    accounts.simkl.as("anna");
    const first = ask();
    trakt.give("imdb:tt1");
    simkl.give({ type: "movie", imdb: "tt2" });
    await first;
    accounts.trakt.as(undefined);
    assert.deepEqual(ids(), ["tt2"]);
    const again = ask();
    assert.equal(trakt.open.length, 0, "nobody is signed in there");
    simkl.give({ type: "movie", imdb: "tt3" });
    await again;
    assert.deepEqual(ids(), ["tt2", "tt3"]);
  }),
);

test(
  "a service that does not answer keeps what it said before, over a new start as well",
  withPage(async ({ start }) => {
    const { accounts, trakt, simkl, ask } = start();
    accounts.trakt.as("anna");
    accounts.simkl.as("anna");
    const first = ask();
    trakt.give("imdb:tt1");
    simkl.give({ type: "movie", imdb: "tt2" });
    await first;

    const next = start();
    next.accounts.trakt.as("anna");
    next.accounts.simkl.as("anna");
    assert.deepEqual(next.ids(), ["tt1", "tt2"]);
    const again = next.ask();
    next.trakt.open.shift()!.fail();
    next.simkl.give({ type: "movie", imdb: "tt3" });
    await again;
    // The services give their last entries only, so an older title is not one that was taken back.
    assert.deepEqual(next.ids(), ["tt1", "tt2", "tt3"]);
  }),
);

test(
  "an answer for the account before is not kept for the new one",
  withPage(async ({ start }) => {
    const { accounts, trakt, ids, ask } = start();
    accounts.trakt.as("anna");
    const late = ask();
    accounts.trakt.as("ben");
    const own = ask();
    assert.equal(trakt.open.length, 2);
    assert.equal(ask(), own, "one question at a time for the same accounts");
    const anna = trakt.open.shift()!;
    trakt.give("imdb:tt2");
    await own;
    anna.give(new Set(["imdb:tt1"]));
    await late;
    assert.deepEqual(ids(), ["tt2"]);
  }),
);

test(
  "the list of an older Harbor waits for the account that signs in first",
  withPage(async ({ start, storage }) => {
    storage.setItem(OLD_KEY, JSON.stringify(["tt1", "tmdb:tv:7"]));
    const { accounts, ids } = start();
    // The sign-ins are read from the disk a moment after the start.
    assert.deepEqual(ids(), []);
    accounts.simkl.as(null);
    assert.deepEqual(ids(), [], "nor has the account its name yet");
    assert.ok(storage.getItem(OLD_KEY));
    accounts.simkl.as("anna");
    assert.deepEqual(ids(), ["tt1", "tmdb:tv:7"]);
    assert.equal(storage.getItem(OLD_KEY), null);

    const next = start();
    next.accounts.simkl.as("anna");
    assert.deepEqual(next.ids(), ["tt1", "tmdb:tv:7"]);
    next.accounts.simkl.as("ben");
    assert.deepEqual(next.ids(), []);
  }),
);
