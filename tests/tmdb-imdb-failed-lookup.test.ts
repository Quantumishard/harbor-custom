import "./_localstorage-stub.ts";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { registerHooks } from "node:module";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";

const client = new URL("../src/lib/providers/tmdb/tmdb-client.ts", import.meta.url).href;
const hook = registerHooks({
  load(url: string, context: unknown, next: (url: string, context: unknown) => unknown) {
    return url === client
      ? {
          format: "module",
          shortCircuit: true,
          source: "export const get = (...args) => globalThis.fixtureTmdbGet(...args);",
        }
      : next(url, context);
  },
});

type Resolver = typeof import("../src/lib/providers/tmdb/tmdb-imdb-resolve.ts");
let copies = 0;
const startApp = (): Promise<Resolver> =>
  import(`../src/lib/providers/tmdb/tmdb-imdb-resolve.ts?copy=${++copies}`);
await startApp();
hook.deregister();

let answer: unknown = null;
let requests = 0;
(globalThis as any).fixtureTmdbGet = async () => {
  requests += 1;
  return answer;
};

const directions = [
  {
    name: "TMDB to IMDb",
    id: "tmdb:movie:278",
    found: "tt0111161",
    answer: { imdb_id: "tt0111161" },
    noId: { imdb_id: null },
    storageKey: "harbor.tmdb.imdb.v1",
    lookup: (app: Resolver, id: string) => app.tmdbImdbId("key", id),
    cached: (app: Resolver, id: string) => app.tmdbImdbCached(id),
    subscribe: (app: Resolver, id: string, fn: () => void) => app.subscribeTmdbImdb(id, fn),
  },
  {
    name: "IMDb to TMDB",
    id: "tt0111161",
    found: "tmdb:movie:278",
    answer: { movie_results: [{ id: 278 }], tv_results: [] },
    noId: { movie_results: [], tv_results: [] },
    storageKey: "harbor.imdb.tmdb.v1",
    lookup: (app: Resolver, id: string) => app.tmdbIdFromImdb("key", id, "movie"),
    cached: (app: Resolver, id: string) => app.tmdbFromImdbCached(id),
    subscribe: (app: Resolver, id: string, fn: () => void) => app.subscribeImdbTmdb(id, fn),
  },
];

for (const d of directions) {
  test(`${d.name}: a failed request falls back at once and is asked again after a minute`, async (t: any) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
    localStorage.clear();
    const app = await startApp();
    let notified = 0;
    d.subscribe(app, d.id, () => (notified += 1));
    answer = null;
    requests = 0;

    assert.equal(d.cached(app, d.id), undefined);
    assert.equal(await d.lookup(app, d.id), null);
    assert.equal(d.cached(app, d.id), null, "the poster stops waiting and shows the normal one");
    assert.equal(notified, 1);
    assert.equal(await d.lookup(app, d.id), null);
    assert.equal(requests, 1, "cards on screen do not repeat a request that just failed");

    t.mock.timers.tick(60_000);
    assert.equal(d.cached(app, d.id), null, "nothing on screen waits for it once more");
    answer = d.answer;
    assert.equal(await d.lookup(app, d.id), d.found);
    assert.equal(d.cached(app, d.id), d.found);
    assert.equal(notified, 2);
  });

  test(`${d.name}: a failed request is not saved for the next start`, async (t: any) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
    localStorage.clear();
    answer = null;
    await d.lookup(await startApp(), d.id);
    t.mock.timers.tick(5_000);

    const app = await startApp();
    assert.equal(d.cached(app, d.id), undefined);
    answer = d.answer;
    assert.equal(await d.lookup(app, d.id), d.found);
    t.mock.timers.tick(5_000);
    assert.equal(d.cached(await startApp(), d.id), d.found, "a real answer is saved");
  });

  test(`${d.name}: a missing id saved by an older version is asked again`, async () => {
    localStorage.clear();
    localStorage.setItem(d.storageKey, JSON.stringify({ [d.id]: null }));
    const app = await startApp();
    assert.equal(d.cached(app, d.id), undefined);
    answer = d.answer;
    assert.equal(await d.lookup(app, d.id), d.found);
  });

  test(`${d.name}: a title that really has no id is asked once`, async (t: any) => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
    localStorage.clear();
    const app = await startApp();
    answer = d.noId;
    requests = 0;
    assert.equal(await d.lookup(app, d.id), null);
    t.mock.timers.tick(600_000);
    assert.equal(d.cached(app, d.id), null);
    assert.equal(await d.lookup(app, d.id), null);
    assert.equal(requests, 1);
    assert.deepEqual(
      JSON.parse(localStorage.getItem(d.storageKey) ?? "{}"),
      {},
      "the next start would not trust it, so it is not saved",
    );
  });
}
