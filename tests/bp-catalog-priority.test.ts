import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness, flushPromises } from "./helpers/hook-harness";
import { applyPageRows, orderedRowKeys } from "../src/lib/page-rows";
import { upsertOrdered, withoutRepeats } from "../src/lib/progressive-rows";
import { recentFailures } from "../src/lib/recent-failures";
import * as loader from "../src/views/anime/load-anime-rows";
const { loadAnimeRows } = loader;

function animeFixture(scene = true, warm = false) {
  const requests: string[] = [];
  const timers = new Map<number, () => void>();
  let handle = 0;
  const replies = new Map<string, () => void>();
  const specs = ["empty", "a", "b", "c", "d", "e"].map((key) => ({
    key,
    fetcher(page: number) {
      requests.push(key + page);
      return new Promise((resolve, reject) =>
        replies.set(key + page, () =>
          key === "empty"
            ? reject(new Error("offline"))
            : resolve(Array.from({ length: 12 }, (_, index) => ({ id: key + page + index }))),
        ),
      );
    },
  }));
  if (warm) {
    Object.assign(specs[1].fetcher, {
      peek: () => Array.from({ length: 12 }, (_, id) => ({ id })),
    });
    Object.assign(specs[2].fetcher, { peek: () => [{ id: "cached" }] });
    Object.assign(specs[3].fetcher, { peek: () => [] });
  }
  const h = hookHarness(
    "src/views/big-picture/use-bp-anime-specs.ts",
    "useBpAnimeSpecs",
    {
      "@/lib/scene/scene-page": { sceneHomeEnabled: () => scene },
      "@/views/anime/load-anime-rows": loader,
      "@/views/anime/anime-rows": {
        SPECS: specs,
        EMPTY_ROW: { metas: [], page: 1, hasMore: false, ready: false },
        ROW_MIN_VISIBLE: 1,
        ROW_MAX_PAGES: 3,
      },
    },
    {
      window: {
        setTimeout(fn: () => void) {
          timers.set(++handle, fn);
          return handle;
        },
        clearTimeout(id: number) {
          timers.delete(id);
        },
      },
    },
  );
  h.render();
  return {
    ...h,
    requests,
    timers,
    async reply(id: string) {
      replies.get(id)!();
      await flushPromises();
      return h.render();
    },
  };
}

test("Anime uses warm first pages on mount, paging only full rows and loading misses in order", async () => {
  const f = animeFixture(true, true);
  const initial = f.render();
  assert.equal(initial.readyCount, 2);
  assert.equal(initial.itemCount, 13);
  assert.equal(initial.rowsByKey.b.metas[0].id, "cached");
  assert.deepEqual(f.requests, ["empty1", "c1", "d1", "e1"]);
  initial.loadMore("a");
  initial.loadMore("b");
  assert.equal(f.requests.at(-1), "a2");
  assert.equal((await f.reply("a2")).rowsByKey.a.page, 2);
  assert.equal((await f.reply("c1")).readyCount, 3);
  f.unmount();
  const dom = animeFixture(false, true);
  assert.equal(dom.render().readyCount, 0);
  assert.deepEqual(dom.requests, ["empty1", "a1", "b1", "c1", "d1", "e1"]);
  dom.unmount();
});

test("Anime starts every fetch in order, shows the first usable row and batches later replies without losing pages", async () => {
  const f = animeFixture();
  assert.deepEqual(f.requests, ["empty1", "a1", "b1", "c1", "d1", "e1"]);
  await f.reply("empty1");
  const first = await f.reply("a1");
  assert.equal(first.readyCount, 2);
  assert.equal(f.timers.size, 0);
  assert.equal((await f.reply("c1")).readyCount, 2);
  const [deadline] = f.timers.values();
  first.loadMore("a");
  await f.reply("a2");
  await f.reply("b1");
  assert.deepEqual([...f.timers.values()], [deadline]);
  deadline();
  assert.equal(f.render().readyCount, 4);
  assert.equal(f.render().rowsByKey.a.page, 2);
  await f.reply("d1");
  assert.equal((await f.reply("e1")).readyCount, 6);
  assert.equal(f.timers.size, 0);
  f.unmount();
});

test("the scene publishes a cached anime catalog in one pass without pacing groups of six", async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    key: String(i),
    title: String(i),
    fetcher: async () => [{ id: String(i), name: String(i), type: "series" as const }],
  }));
  const commits: string[][] = [];
  const stop = loadAnimeRows(rows, (patch) => commits.push(Object.keys(patch)), "scene", {
    setTimeout: () => assert.fail("cached rows need no delay"),
    clearTimeout: () => {},
  });
  await flushPromises();
  assert.deepEqual(commits, [rows.map((row) => row.key)]);
  stop();
});

test("Standard DOM still starts six rows, reports failures and cancels the next batch", async () => {
  const calls: number[] = [];
  const rows = Array.from({ length: 8 }, (_, i) => ({
    key: String(i),
    title: String(i),
    fetcher: async () => {
      calls.push(i);
      if (i === 1) throw new Error("offline");
      return [];
    },
  }));
  const failed: string[] = [];
  let deadline: number | undefined;
  const stop = loadAnimeRows(
    rows,
    (patch) => {
      for (const [key, row] of Object.entries(patch)) if (row.failed) failed.push(key);
    },
    "stagger",
    {
      setTimeout: (_, ms) => {
        deadline = ms;
        return 1;
      },
      clearTimeout: () => {
        deadline = undefined;
      },
    },
  );
  await flushPromises();
  assert.deepEqual(calls, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(failed, ["1"]);
  assert.equal(deadline, 350);
  stop();
  assert.equal(deadline, undefined);
});

test("Anime cancels pending scene updates and keeps immediate delivery elsewhere", async () => {
  for (const scene of [true, false]) {
    const f = animeFixture(scene);
    await f.reply("a1");
    assert.equal((await f.reply("b1")).readyCount, scene ? 1 : 2);
    f.unmount();
    assert.equal(f.timers.size, 0);
  }
});

function fixture(batch = true, missing = "", delayed = "", kind = "movies") {
  const carousels: string[] = [];
  async function carousel() {
    carousels.push(kind);
    return [];
  }
  const calls: string[] = [];
  const timers = new Map<number, () => void>();
  const delays = new Map<number, number>();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let id = 0;
  const clock = {
    setTimeout(f: () => void, delay: number) {
      timers.set(++id, f);
      delays.set(id, delay);
      return id;
    },
    clearTimeout(handle: number) {
      timers.delete(handle);
    },
  };
  const metas = (key: string) =>
    Array.from({ length: 12 }, (_, i) => ({ id: key + i, name: key, type: "movie" }));
  const keys = ["trending", "in-theaters", "hidden", "a", "b", "c", "d", "e", "favorite", "f"];
  const specs = keys.map((key) => ({
    key,
    title: key,
    fetcher: async () => {
      calls.push(key);
      if (key === delayed) await pending;
      return key === missing ? [] : metas(key);
    },
  }));
  const custom = { order: ["favorite", ...keys.slice(0, 8), "f"], hidden: ["hidden"], renamed: {} };
  const passthrough = (a: unknown) => a;
  const h = hookHarness(
    "src/views/big-picture/use-bp-shows.ts",
    "useBpCatalogPage",
    {
      "./use-bp-catalog": {
        bpTmdbScope: () => "current",
        recentBpHomeRows: () =>
          ["tmdb-trending-movies", "tmdb-now-playing"].map((key) => ({ key, metas: metas(key) })),
      },
      "@/lib/scene/scene-page": { sceneHomeEnabled: () => batch },
      "@/views/home/hooks/use-pinned-rows": { usePinnedCatalogRows: () => [] },
      "@/lib/cinemeta": {},
      "@/lib/anime-hide": { useHideAnimeMetas: passthrough, useHideAnimeRows: passthrough },
      "@/lib/list-pager": {},
      "@/lib/page-collection-rows": { useCollectionRowsForPage: () => [] },
      "@/lib/page-rows": { loadPageRows: () => custom, applyPageRows, orderedRowKeys },
      "@/lib/progressive-rows": { upsertOrdered, withoutRepeats, withTimeout: passthrough },
      "@/lib/recent-failures": { recentFailures },
      "@/lib/playback-history": { recentlyPlayed: () => [] },
      "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: "fixture", region: "US" } }) },
      "./bp-top10-feed": { useBpTop10Feed: () => {} },
      "@/views/shows/hero-curation": { buildShowHero: carousel },
      "@/views/movies/movie-specs": { movieSpecs: () => specs, buildMovieHero: carousel },
      "@/views/shows/show-specs": { showSpecs: () => specs },
    },
    { window: clock },
  );
  return {
    calls,
    keys,
    release,
    carousels,
    snapshot: () => h.render(kind),
    close: h.unmount,
    async advance(ms = Infinity) {
      for (const [i, f] of Array.from(timers)) if (delays.get(i)! <= ms && timers.delete(i)) f();
      await flushPromises();
    },
  };
}

test("Big Picture opens Movies and Shows from the actual rails without loading a separate carousel", async () => {
  for (const kind of ["movies", "shows"]) {
    const f = fixture(true, "", "", kind);
    f.snapshot();
    await flushPromises();
    await f.advance();
    await f.advance();
    const result = f.snapshot();
    assert.equal(result.loading, false);
    assert.ok(result.rows[0].metas[0]);
    assert.deepEqual(f.carousels, []);
    f.close();
  }
});

test("a warm TV tab starts upcoming visible rows before distant genres", async () => {
  const f = fixture();
  f.snapshot();
  assert.ok(f.calls.includes("favorite"));
  assert.ok(f.calls.includes("a"));
  assert.ok(!f.calls.includes("f"));
  assert.ok(!f.calls.includes("hidden"));
  await flushPromises();
  assert.equal(f.snapshot().rows[1].key, "favorite");
  await f.advance();
  await f.advance();
  assert.deepEqual([...f.calls].sort(), f.keys.slice(2).sort());
  assert.equal(f.snapshot().loading, false);
  f.close();
});

test("a slow opening source does not block preparation for the first Down presses", async () => {
  const f = fixture(true, "", "c");
  f.snapshot();
  await flushPromises();
  await f.advance(100);
  const keys = () => f.snapshot().rows.map((r: { key: string }) => r.key);
  assert.ok(keys().includes("favorite"));
  assert.ok(!keys().includes("c"));
  assert.ok(!f.calls.includes("f"));
  f.release();
  await flushPromises();
  assert.ok(keys().includes("c"));
  f.close();
});

test("an empty opening row does not hold back the other completed rows", async () => {
  const f = fixture(true, "c");
  f.snapshot();
  await flushPromises();
  assert.equal(f.snapshot().rows[1].key, "favorite");
  f.close();
});

test("leaving a TV catalog cancels its delayed requests", async () => {
  const f = fixture();
  f.snapshot();
  await flushPromises();
  f.close();
  await f.advance();
  assert.ok(!f.calls.includes("f"));
});

test("desktop still starts all rows together", async () => {
  const f = fixture(false);
  f.snapshot();
  assert.deepEqual(f.calls, f.keys);
  await flushPromises();
  assert.equal(f.snapshot().loading, false);
  f.close();
});

test("unchanged list sessions keep the same rail results across parent renders", () => {
  for (const [name, key] of [
    ["Mal", "mal"],
    ["Anilist", "anilist"],
  ]) {
    const h = hookHarness(
      "src/lib/use-" + key + "-anime-rails.ts",
      "use" + name + "AnimeRailsState",
      {
        ["@/lib/" + key + "/provider"]: { ["use" + name]: () => ({ isConnected: false }) },
        ["@/lib/" + key + "/lists"]: {},
        "@/lib/anilist/recommendations": {},
        "@/lib/anilist/to-meta": {},
      },
    );
    const first = h.render();
    assert.equal(h.render(), first);
    h.unmount();
  }
});

test("Big Picture reuses anime shelves until an actual episode or list changes", () => {
  const empty: never[] = [];
  const t = (s: string) => s;
  const settings = { animeRows: { renamed: {} }, cwSources: {}, hideContent: {} };
  const list = { rails: empty };
  const specs = { readyCount: 0, rowsByKey: {}, itemCount: 0 };
  let item = { _id: "one", state: { episode: 1 } };
  const h = hookHarness("src/views/big-picture/use-bp-anime.ts", "useBpAnime", {
    "@/views/anime/catalog-items": { filterSpecRows: () => ({}) },
    "@/views/home/hooks/use-pinned-rows": { usePinnedCatalogRows: () => empty },
    "@/lib/anilist/provider": { useAnilist: () => ({}) },
    "@/lib/anime-customization": { applyAnimeRowCustomization: (rows: unknown) => rows },
    "@/lib/mal/provider": { useMal: () => ({}) },
    "@/lib/page-collection-rows": { useCollectionRowsForPage: () => empty },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/use-anilist-anime-rails": { useAnilistAnimeRailsState: () => list },
    "@/lib/use-mal-anime-rails": { useMalAnimeRailsState: () => list },
    "@/lib/use-anilist-top": { useAnilistTrending: () => empty, useAnilistTop: () => empty },
    "@/lib/use-crunchyroll-award-metas": { useCrunchyrollAwardMetas: () => empty },
    "@/views/home/hooks/use-cw-advance": { useCwAdvance: () => [item] },
    "@/views/anime/anime-rows": { SPECS: empty },
    "./bp-i18n": { useBpT: () => t },
    "./bp-anime-groups": {
      dedupeAnimeAddonRows: () => empty,
      mergeAwardWinners: () => empty,
      buildBpAnimeGroups: ({ cwItems }: { cwItems: unknown }) => [
        { rows: [{ metas: [], cwItems }] },
      ],
    },
    "./use-bp-anime-cw": {
      useBpAnimeCwBase: () => ({ raw: empty, ready: true, addonRows: empty }),
    },
    "./use-bp-anime-hero": {
      useBpAnimeHero: () => ({ metas: empty, slides: empty, anilistTrending: empty }),
      useBpAnimeTopPicks: () => empty,
    },
    "./use-bp-anime-specs": { useBpAnimeSpecs: () => specs },
    "./use-bp-anime-watched": { useBpAnimeWatched: () => ({}) },
  });
  const first = h.render(false);
  assert.equal(h.render(true), first);
  item = { ...item, state: { episode: 2 } };
  const updated = h.render(false);
  assert.notEqual(updated, first);
  assert.equal(updated.cwRow.cwItems[0], item);
  h.unmount();
});

test("watch filters stay stable without linked services and ignore replies after disconnect", async () => {
  let userId: number | undefined;
  let simkl = false;
  const calls: string[][] = [];
  let reply: (map: Map<string, Set<string>>) => void = () => {};
  const h = hookHarness("src/views/big-picture/use-bp-anime-watched.ts", "useBpAnimeWatched", {
    "@/lib/simkl/provider": { useSimkl: () => ({ isConnected: simkl }) },
    "@/lib/simkl/list-status": {
      loadSimklWatchedMap: async () => new Map(),
      loadSimklStatusMap: async () => new Map([["mal:3", "completed"]]),
      simklWatchedForId: () => new Set(),
      statusForId: (map: Map<string, string>, id: string) => map.get(id),
    },
    "@/lib/anilist/provider": {
      useAnilist: () => ({ isConnected: !!userId, session: userId ? { userId } : null }),
    },
    "@/lib/anilist/watched-map": {
      loadAnilistWatchedMap: (ids: string[]) => {
        calls.push(ids);
        return new Promise((resolve) => {
          reply = resolve;
        });
      },
    },
  });
  const ids = ["mal:1", "mal:1", "tt2"];
  const first = h.render(ids);
  const again = h.render([...ids, "mal:2"]);
  assert.equal(again.isAnimeWatched, first.isAnimeWatched);
  assert.equal(calls.length, 0);
  userId = 10;
  simkl = true;
  h.render(ids);
  assert.deepEqual(calls, [["mal:1"]]);
  const watched = new Map([["mal:1", new Set(["1:1"])]]);
  reply(watched);
  await flushPromises();
  const linked = h.render(ids);
  assert.ok(linked.isAnimeWatched("mal:1"));
  assert.ok(linked.isAnimeWatched("mal:3"));
  userId = 11;
  assert.equal(h.render(ids).isAnimeWatched("mal:1"), false);
  assert.equal(calls.length, 2);
  userId = undefined;
  simkl = false;
  h.render(ids);
  reply(watched);
  await flushPromises();
  const off = h.render(ids);
  assert.equal(off.isAnimeWatched("mal:1"), false);
  assert.equal(off.isAnimeWatched("mal:3"), false);
  h.unmount();
});
