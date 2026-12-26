import { flushPromises, hookHarness } from "./helpers/hook-harness";
import assert from "node:assert/strict";
import test from "node:test";
import "./_indexeddb-stub";
import { recentFailures } from "../src/lib/recent-failures";
import {
  bpHomeCacheSave,
  bpHomeCacheLoad,
  peekBpHomeCache,
  warmBpHomeCache,
} from "../src/views/big-picture/bp-home-cache";

test("Big Picture primes only the matching launch shelves, then releases the snapshot", async () => {
  const sample = {
    rows: [
      {
        key: "example",
        name: "Example",
        type: "movie" as const,
        page: 1,
        hasMore: true,
        metas: [],
      },
    ],
    hero: [],
  };
  await bpHomeCacheSave("first:en", sample);
  await warmBpHomeCache();
  assert.equal(peekBpHomeCache("second:en"), null);
  assert.equal(peekBpHomeCache("first:de"), null);
  assert.deepEqual(peekBpHomeCache("first:en"), sample);
  assert.deepEqual(await bpHomeCacheLoad("first:en"), sample);
  assert.equal(peekBpHomeCache("first:en"), null);

  await warmBpHomeCache();
  await bpHomeCacheSave("second:en", sample);
  assert.equal(peekBpHomeCache("first:en"), null);
  assert.equal(await bpHomeCacheLoad("first:en"), null);
  assert.deepEqual(await bpHomeCacheLoad("second:en"), sample);
});

test("paginated shelves persist data without the live callback", async () => {
  const row = {
    key: "trending",
    type: "movie" as const,
    name: "Example",
    metas: [],
    page: 1,
    hasMore: true,
  };
  await bpHomeCacheSave("with-pages", { rows: [{ ...row, fetcher: async () => [] }], hero: [] });
  const snapshot = await bpHomeCacheLoad("with-pages");
  assert.deepEqual(structuredClone(snapshot?.rows), [row]);
});

test("Big Picture drops all old shelves when the policy changes, and those of the account when it does", async () => {
  const settings = { hideContent: { adult: false } };
  let authKey = "first";
  let account = "one";
  let offline = false;
  const keys: string[] = [];
  const snapshot = { rows: [{ key: "startup", metas: [] }], hero: [] };
  const h = hookHarness("src/views/big-picture/use-bp-catalog.ts", "useBpCatalog", {
    "@/lib/active-profile-id": {
      activeProfileId: () => "profile",
      whoIsThere: () => `profile|nuvio.v2.${account}.slot.1`,
    },
    "@/lib/providers/tmdb/tmdb-client": { effectiveTmdbLanguage: () => "en" },
    "@/lib/auth": { useAuth: () => ({ authKey }) },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/views/home/home-rows": {
      buildCinemetaRows: async () => {
        if (offline) throw new Error("offline");
        return { rows: [{ key: "live", metas: [] }], hero: [] };
      },
      isStreamingServiceRow: () => false,
      mergeRows: (rows: unknown[], addons: unknown[]) => [...rows, ...addons],
    },
    "@/views/anime": { isAnimeRow: () => false },
    "@/lib/addon-store": {
      installedAddonsOwner: () => "nuvio-1",
      subscribeInstalledAddons: () => () => {},
    },
    "@/lib/recent-failures": { recentFailures },
    "@/lib/addons": {
      loadAddonRows: async (auth: string) =>
        offline ? [] : [{ key: account === "one" ? "of-" + auth : "other-account", metas: [] }],
    },
    "@/lib/home-customization": { applyHomeRowCustomization: (rows: unknown[]) => rows },
    "@/lib/anime-hide": { useHideAnimeRows: (rows: unknown[]) => rows },
    "./use-bp-extra-rows": { useBpExtraRows: () => ({ before: [], after: [] }) },
    "./bp-top10-feed": { useBpTop10Base() {} },
    "./bp-home-cache": {
      peekBpHomeCache: () => snapshot,
      bpHomeCacheLoad: async (key: string) => {
        keys.push(key);
        return null;
      },
      bpHomeCacheSave: async () => {},
    },
  });
  const shown = () => h.render().rows.map((row: { key: string }) => row.key);
  assert.deepEqual(shown(), ["startup"]);
  await flushPromises();
  assert.deepEqual(shown(), ["live", "of-first"]);
  settings.hideContent.adult = true;
  assert.deepEqual(shown(), []);
  assert.notEqual(keys[0], keys[1]);
  await flushPromises();
  assert.deepEqual(shown(), ["live", "of-first"]);
  authKey = "second";
  assert.deepEqual(shown(), ["live"], "nothing of the account before");
  assert.equal(keys[1], keys[2]);
  await flushPromises();
  assert.deepEqual(shown(), ["live", "of-second"]);

  account = "two";
  assert.deepEqual(shown(), ["live"], "the same Nuvio slot on another account has its own rows");
  await flushPromises();
  assert.deepEqual(shown(), ["live", "other-account"]);

  offline = true;
  settings.hideContent.adult = false;
  h.render();
  await flushPromises();
  const failure = h.render();
  assert.deepEqual([failure.rows, failure.failed, failure.loading], [[], true, false]);
  offline = false;
  failure.retry();
  h.render();
  await flushPromises();
  assert.deepEqual(shown(), ["live", "other-account"]);
  assert.equal(h.render().failed, false);
  h.unmount();
});
