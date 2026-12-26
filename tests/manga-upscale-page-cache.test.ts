import assert from "node:assert/strict";
import test from "node:test";
import {
  BEST_PAGE_CACHE,
  PAGE_CACHE,
  MODEL_CACHE,
  BEST_MODEL_CACHE,
} from "../src/lib/manga/upscale/model.ts";
import {
  getUpscaleCacheLimit,
  readUpscaledPage,
  storeUpscaledPage,
  setUpscaleCacheLimit,
  upscaleCacheUsage,
  clearUpscaledPages,
  removeRetiredColorPages,
} from "../src/lib/manga/upscale/page-cache.ts";

test("persistent page cache applies a shared LRU budget without evicting models", async () => {
  const buckets = new Map<string, Map<string, Response>>();
  const prefs = new Map<string, string>();
  const oldCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const bucket = (name: string) => {
    if (!buckets.has(name)) buckets.set(name, new Map());
    return buckets.get(name)!;
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => prefs.get(key) ?? null,
      setItem: (key: string, value: string) => prefs.set(key, value),
    },
  });
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: {
      open: async (name: string) => ({
        keys: async () => [...bucket(name).keys()].map((url) => new Request(url)),
        match: async (key: string | Request) =>
          bucket(name)
            .get(typeof key === "string" ? key : key.url)
            ?.clone(),
        put: async (key: string, response: Response) => {
          bucket(name).set(key, response.clone());
        },
        delete: async (key: string | Request) =>
          bucket(name).delete(typeof key === "string" ? key : key.url),
      }),
      delete: async (name: string) => buckets.delete(name),
    },
  });
  const mb = 1048576;
  const oldest = "https://harbor.local/old-fast";
  const newer = "https://harbor.local/newer-best";
  const latest = "https://harbor.local/latest-fast";
  const seed = (name: string, url: string, bytes: number, at: number) =>
    bucket(name).set(
      url,
      new Response("fixture", {
        headers: { "x-harbor-page-bytes": String(bytes), "x-harbor-page-at": String(at) },
      }),
    );
  try {
    seed(PAGE_CACHE, oldest, 300 * mb, 1);
    seed(BEST_PAGE_CACHE, newer, 200 * mb, 2);
    seed(PAGE_CACHE, latest, 100 * mb, 3);
    seed(MODEL_CACHE, "https://harbor.local/model", 2 * mb, 0);
    seed(BEST_MODEL_CACHE, "https://harbor.local/best-model", 64 * mb, 0);
    assert.equal(getUpscaleCacheLimit(), 2048);
    assert.deepEqual(await upscaleCacheUsage(), { bytes: 600 * mb, fast: 2, best: 1 });
    await setUpscaleCacheLimit(512);
    assert.equal(getUpscaleCacheLimit(), 512);
    assert.equal(bucket(PAGE_CACHE).has(oldest), false);
    assert.deepEqual(await upscaleCacheUsage(), { bytes: 300 * mb, fast: 1, best: 1 });
    assert.equal(bucket(MODEL_CACHE).size, 1);
    assert.equal(bucket(BEST_MODEL_CACHE).size, 1);
    const key = "https://harbor.local/new-image";
    const blob = new Blob(["enhanced"]);
    await storeUpscaledPage(BEST_PAGE_CACHE, key, blob);
    assert.equal(await (await readUpscaledPage(BEST_PAGE_CACHE, key))?.text(), "enhanced");
    assert.equal(await readUpscaledPage(PAGE_CACHE, key), null);
    const span = "https://harbor.local/manga-upscale/illustration-v3-detail-fp32/span?page=fixture";
    const retired =
      "https://harbor.local/manga-upscale/illustration-v3-detail-fp32/fdat?page=fixture";
    await storeUpscaledPage(BEST_PAGE_CACHE, span, blob);
    await storeUpscaledPage(BEST_PAGE_CACHE, retired, blob);
    await removeRetiredColorPages();
    assert.equal(await readUpscaledPage(BEST_PAGE_CACHE, retired), null);
    assert.equal(await readUpscaledPage(BEST_PAGE_CACHE, span), null);
    assert.equal(await (await readUpscaledPage(BEST_PAGE_CACHE, key))?.text(), "enhanced");
    assert.deepEqual(await upscaleCacheUsage(), {
      bytes: 300 * mb + blob.size,
      fast: 1,
      best: 2,
    });
    const stale = "https://harbor.local/manga-upscale/best-mono-v3?page=tone";
    const corrected = "https://harbor.local/manga-upscale/best-mono-v4-tone?page=tone";
    const unrelated = "https://harbor.local/manga-upscale/best-mono-v3?page=other";
    await storeUpscaledPage(BEST_PAGE_CACHE, stale, new Blob(["old"]));
    await storeUpscaledPage(BEST_PAGE_CACHE, unrelated, new Blob(["unrelated"]));
    assert.equal(await readUpscaledPage(BEST_PAGE_CACHE, corrected), null);
    await storeUpscaledPage(BEST_PAGE_CACHE, corrected, new Blob(["corrected"]));
    assert.equal(await readUpscaledPage(BEST_PAGE_CACHE, stale), null);
    assert.equal(await (await readUpscaledPage(BEST_PAGE_CACHE, corrected))?.text(), "corrected");
    assert.equal(await (await readUpscaledPage(BEST_PAGE_CACHE, unrelated))?.text(), "unrelated");
    assert.equal(bucket(BEST_MODEL_CACHE).size, 1);
    await clearUpscaledPages();
    assert.deepEqual(await upscaleCacheUsage(), { bytes: 0, fast: 0, best: 0 });
    assert.equal(bucket(MODEL_CACHE).size, 1);
    assert.equal(bucket(BEST_MODEL_CACHE).size, 1);
  } finally {
    // Allow the debounced access index to flush before removing the test storage.
    await new Promise((resolve) => setTimeout(resolve, 550));
    if (oldCaches) Object.defineProperty(globalThis, "caches", oldCaches);
    else Reflect.deleteProperty(globalThis, "caches");
    if (oldStorage) Object.defineProperty(globalThis, "localStorage", oldStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
