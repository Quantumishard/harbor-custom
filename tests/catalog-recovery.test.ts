import assert from "node:assert/strict";
import test from "node:test";
import { loadSource } from "./helpers/load-source.ts";
import { flushPromises, hookHarness } from "./helpers/hook-harness.ts";
import * as progressiveRows from "../src/lib/progressive-rows.ts";

test("catalog fallback distinguishes outages, usable shelves and valid empty results", async () => {
  let offline = true;
  let populated = false;
  const { loadCatalogShelves } = loadSource("src/lib/cinemeta-catalog.ts", {
    "./progressive-rows": progressiveRows,
    "./cinemeta": { CINEMETA: "catalog" },
    "./metadata-policy": { addonOnlyMetadata: () => false },
    "./addons": {
      loadAddonCatalogPage: async (...args: unknown[]) => {
        const hasItems = populated && args[4] != null;
        return { failed: offline && !hasItems, metas: hasItems ? [{ id: "1" }] : [] };
      },
    },
  }) as typeof import("../src/lib/cinemeta-catalog.ts");
  const load = () => loadCatalogShelves("series", ["Drama"]);
  assert.equal((await load()).failed, true);
  populated = true;
  const partial = await load();
  assert.equal(partial.failed, false);
  assert.equal(partial.byGenre[0][0].id, "1");
  populated = false;
  offline = false;
  assert.equal((await load()).failed, false);
});

test("collection search rejects unavailable pages and accepts a successful empty page", async () => {
  let response: unknown = null;
  const { tmdbSearchCollections } = loadSource("src/lib/providers/tmdb/tmdb-collection.ts", {
    "./tmdb-client": { get: async () => response },
    "../../settings/load": {},
    "./tmdb-image-rungs": {},
    "./tmdb-title-fallback": {},
    "../../metadata-ai-translation": {},
  }) as typeof import("../src/lib/providers/tmdb/tmdb-collection.ts");
  await assert.rejects(tmdbSearchCollections("", "title"));
  await assert.rejects(tmdbSearchCollections("key", "title", 2));
  response = { results: [], total_pages: 0 };
  assert.deepEqual(await tmdbSearchCollections("key", "title"), { hits: [], totalPages: 0 });
});

test("collection category retry keeps matches and repeats only the interrupted page", async () => {
  let observe = () => {};
  const pages: number[] = [];
  const hook = hookHarness(
    "src/views/collections/use-category-feed.ts",
    "useCategoryFeed",
    {
      "@/lib/providers/tmdb": {
        tmdbSearchCollections: async (_key: string, _query: string, page: number) => {
          pages.push(page);
          if (pages.length === 2) throw new Error();
          return { hits: page === 1 ? [{ id: 1 }] : [], totalPages: 3 };
        },
        tmdbCollection: async () => ({ id: 1, name: "A", parts: [{}, {}, {}, {}] }),
      },
    },
    {
      window: { clearTimeout },
      IntersectionObserver: class {
        constructor(callback: (entries: unknown[]) => void) {
          observe = () => callback([{ isIntersecting: true }]);
        }
        observe() {}
        disconnect() {}
      },
    },
  );
  const params = {
    tmdbKey: "key",
    category: "Sagas",
    active: true,
    excludeNames: new Set(),
    stripSuffix: (s: string) => s,
  };
  const render = () => hook.render(params);
  render().sentinelRef.current = {};
  render();
  observe();
  await flushPromises();
  const failed = render();
  assert.equal(failed.failed, true);
  assert.equal(failed.done, false);
  assert.equal(failed.hits.length, 1);
  observe();
  assert.deepEqual(pages, [1, 2]);
  failed.retry();
  render();
  observe();
  await flushPromises();
  assert.deepEqual(pages, [1, 2, 2]);
  assert.equal(render().done, true);
  assert.equal(render().hits.length, 1);
  hook.unmount();
});

test("TV collection detail distinguishes setup, failed lookup and a valid empty retry", async () => {
  const settings = { tmdbKey: "" };
  let result: unknown = null;
  const hook = hookHarness(
    "src/views/big-picture/use-bp-collections.ts",
    "useBpCollectionDetail",
    {
      "@/lib/settings": { useSettings: () => ({ settings }) },
      "@/lib/collections-catalog": { COLLECTION_CATEGORIES: [], COLLECTIONS_CATALOG: [] },
      "@/lib/providers/tmdb": {
        tmdbCollection: async () => result,
        tmdbSearchCollectionId: async () => null,
      },
    },
    { setTimeout: (done: () => void) => done() },
  );
  const render = (revision = 0) => hook.render(1, "A", revision);
  render();
  assert.equal(render().failure, "no-key");
  settings.tmdbKey = "key";
  render();
  await flushPromises();
  await flushPromises();
  assert.equal(render().failure, "failed");
  result = { name: "A", parts: [] };
  render(1);
  await flushPromises();
  assert.equal(render(1).failure, undefined);
  assert.equal(render(1).loading, false);
  hook.unmount();
});

test("calendar falls back only for sources hidden by the current connections", () => {
  const { availableCalendarSource } = loadSource("src/views/calendar/source-switcher.tsx", {
    "react/jsx-runtime": {},
    "lucide-react": {},
    "@/assets/trakt.svg": {},
    "@/assets/simkl.png": {},
    "@/lib/i18n": {},
    "@/components/icons/games-icon": {},
  }) as typeof import("../src/views/calendar/source-switcher.tsx");
  for (const source of ["trakt", "simkl", "simkl-anticipated"] as const) {
    assert.equal(availableCalendarSource(source, true, false, false), "library");
    assert.equal(availableCalendarSource(source, true, true, true), source);
  }
  assert.equal(availableCalendarSource("anticipated", true, false, false), "anticipated");
  assert.equal(availableCalendarSource("custom", true, false, false), "custom");
  assert.equal(availableCalendarSource("games", false, true, true), "library");
});
