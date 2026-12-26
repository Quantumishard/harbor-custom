import assert from "node:assert/strict";
import test from "node:test";
import {
  createChapterImageCache,
  ReaderImageError,
} from "../src/views/manga/manga-reader/chapter-image-cache-core.ts";

const image = (size) => new Blob([new Uint8Array(size)], { type: "image/jpeg" });
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

test("Flipbook and Long Strip share compressed image bytes and a single in-flight request", async () => {
  const deferredLoad = deferred();
  const calls = [];
  const cache = createChapterImageCache((url, headers) => {
    calls.push({ url, headers });
    return deferredLoad.promise;
  });
  const url = "https://img.batcave.biz/img/1.jpg?signature=token";
  const first = cache.fetch(url, { Referer: "https://batcave.biz/" });
  const second = cache.fetch(url, { referer: "https://batcave.biz/" });
  assert.equal(first, second, "case-normalized headers coalesce across modes");
  await Promise.resolve();
  assert.equal(calls.length, 1);
  deferredLoad.resolve(image(150));
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a, b);
  assert.equal(cache.peek(url, { Referer: "https://batcave.biz/" }), a);
  assert.equal(await cache.fetch(url, { Referer: "https://batcave.biz/" }), a);
  assert.equal(calls.length, 1);
});

test("different header values never share a cached image", async () => {
  let calls = 0;
  const cache = createChapterImageCache(async () => {
    calls++;
    return image(50);
  });
  const url = "https://cdn.test/image.jpg";
  await cache.fetch(url, { Referer: "https://source-one.test/" });
  await cache.fetch(url, { Referer: "https://source-two.test/" });
  assert.equal(calls, 2);
  assert.equal(cache.peek(url, { Referer: "https://source-one.test/" })?.size, 50);
});

test("cache evicts least-recently-used bytes and keeps current page hot", async () => {
  let calls = 0;
  const cache = createChapterImageCache(
    async () => {
      calls++;
      return image(4);
    },
    {
      maxBytes: 8,
      maxEntries: 4,
    },
  );
  await cache.fetch("page-1", {});
  await cache.fetch("page-2", {});
  cache.peek("page-1", {});
  await cache.fetch("page-3", {});
  assert.equal(cache.peek("page-2", {}), undefined);
  assert.equal(cache.peek("page-1", {})?.size, 4);
  assert.equal(cache.peek("page-3", {})?.size, 4);
  assert.equal(calls, 3);
});

test("visible requests overtake queued prefetch while concurrency stays bounded", async () => {
  const started = [];
  const gates = new Map();
  const cache = createChapterImageCache(
    async (url) => {
      started.push(url);
      const gate = deferred();
      gates.set(url, gate);
      return gate.promise;
    },
    { maxConcurrent: 1 },
  );
  const a = cache.fetch("a", {}, { priority: "near" });
  const b = cache.fetch("b", {}, { priority: "near" });
  const c = cache.fetch("c", {}, { priority: "visible" });
  await Promise.resolve();
  assert.deepEqual(started, ["a"]);
  gates.get("a").resolve(image(1));
  await a;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, ["a", "c"]);
  gates.get("c").resolve(image(1));
  await c;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, ["a", "c", "b"]);
  gates.get("b").resolve(image(1));
  await b;
});

test("rejected requests are retryable and manual refresh bypasses a cached success", async () => {
  let calls = 0;
  const cache = createChapterImageCache(async () => {
    calls++;
    if (calls === 1) throw Error("HTTP 403");
    return image(calls);
  });
  await assert.rejects(cache.fetch("page", {}), /HTTP 403/);
  await cache.fetch("page", {});
  assert.equal(calls, 2);
  await cache.fetch("page", {});
  assert.equal(calls, 2);
  await cache.fetch("page", {}, { refresh: true });
  assert.equal(calls, 3);
});

test("background chapter probes reserve a slot for visible images", async () => {
  const started = [];
  const gates = new Map();
  const cache = createChapterImageCache(
    async (url) => {
      started.push(url);
      const gate = deferred();
      gates.set(url, gate);
      return gate.promise;
    },
    { maxConcurrent: 3 },
  );
  const a = cache.fetch("near1", {}, { priority: "near" });
  const b = cache.fetch("near2", {}, { priority: "near" });
  const c = cache.fetch("near3", {}, { priority: "near" });
  await Promise.resolve();
  assert.deepEqual(started, ["near1", "near2"]);
  const v = cache.fetch("visible", {}, { priority: "visible" });
  await Promise.resolve();
  assert.deepEqual(started, ["near1", "near2", "visible"]);
  for (const id of ["visible", "near1", "near2"]) gates.get(id).resolve(image(1));
  await Promise.all([a, b, v]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, ["near1", "near2", "visible", "near3"]);
  gates.get("near3").resolve(image(1));
  await c;
});

test("Suwayomi retries a transient HTTP 500 or network failure, sharing the in-flight result", async () => {
  let calls = 0;
  const cache = createChapterImageCache(
    async () => {
      calls++;
      if (calls === 1) throw new ReaderImageError("http", 500);
      if (calls === 2) throw new ReaderImageError("network");
      return image(5);
    },
    { sourceGroup: () => "server", retryBaseMs: 1 },
  );
  const a = cache.fetch("page", {});
  const b = cache.fetch("page", {});
  assert.equal(a, b);
  assert.equal((await a).size, 5);
  assert.equal(calls, 3);
  assert.equal((await cache.fetch("page", {})).size, 5);
  assert.equal(calls, 3);
});

test("Suwayomi preloads are bounded and failures can recover when opened", async () => {
  let calls = 0;
  const cache = createChapterImageCache(
    async () => {
      if (++calls <= 2) throw new ReaderImageError("http", 500);
      return image(1);
    },
    { sourceGroup: () => "server", retryBaseMs: 1 },
  );
  await assert.rejects(cache.fetch("page", {}, { priority: "near" }), /HTTP 500/);
  assert.equal(calls, 2);
  assert.equal(cache.peek("page", {}), undefined);
  await cache.fetch("page", {}, { priority: "visible" });
  assert.equal(calls, 3);
});

test("a rate limit pauses the same server but not another server or cached images", async () => {
  const calls: string[] = [];
  const cache = createChapterImageCache(
    async (url) => {
      calls.push(url);
      if (url.endsWith("limited")) throw new ReaderImageError("http", 429, 60_000);
      return image(1);
    },
    { sourceGroup: (url) => new URL(url).origin, retryBaseMs: 1 },
  );
  await cache.fetch("http://one.test/cached", {});
  await assert.rejects(cache.fetch("http://one.test/limited", {}), /HTTP 429/);
  await assert.rejects(cache.fetch("http://one.test/next", {}), /HTTP 429/);
  await cache.fetch("http://one.test/cached", {});
  await cache.fetch("http://two.test/next", {});
  assert.deepEqual(calls, [
    "http://one.test/cached",
    "http://one.test/limited",
    "http://two.test/next",
  ]);
});

test("each Suwayomi server reserves a visible slot and stale speculative work is cancelled", async () => {
  const started: string[] = [];
  const gates = new Map();
  const cache = createChapterImageCache(
    async (url) => {
      started.push(url);
      const gate = deferred();
      gates.set(url, gate);
      return gate.promise;
    },
    { sourceGroup: (url) => url.split("/")[0], groupConcurrency: 2 },
  );
  let valid = true;
  const a = cache.fetch("one/near1", {}, { priority: "near" });
  const b = cache.fetch("one/near2", {}, { priority: "near", valid: () => valid });
  const cancelled = assert.rejects(b, /cancelled/);
  const c = cache.fetch("one/visible", {});
  const d = cache.fetch("two/near", {}, { priority: "near" });
  await Promise.resolve();
  assert.deepEqual(started, ["one/near1", "one/visible", "two/near"]);
  valid = false;
  for (const url of started) gates.get(url).resolve(image(1));
  await Promise.all([a, cancelled, c, d]);
  assert.equal(started.includes("one/near2"), false);
});

test("authentication and invalid-image errors do not retry", async () => {
  for (const error of [
    new ReaderImageError("http", 401),
    new ReaderImageError("http", 403),
    new ReaderImageError("invalid"),
  ]) {
    let calls = 0;
    const cache = createChapterImageCache(
      async () => {
        calls++;
        throw error;
      },
      { sourceGroup: () => "server", retryBaseMs: 1 },
    );
    await assert.rejects(cache.fetch("page", {}), (e) => e === error);
    assert.equal(calls, 1);
  }
});

test("responsive Suwayomi connections gain a third slot and failures restore the safe cap", async () => {
  const gates = new Map();
  const started = [];
  let controlled = false;
  const cache = createChapterImageCache(
    async (url) => {
      if (!controlled) return image(1);
      started.push(url);
      const gate = deferred();
      gates.set(url, gate);
      return gate.promise;
    },
    { sourceGroup: () => "server", groupConcurrency: 2, adaptiveGroups: true },
  );
  for (let i = 0; i < 4; i++) await cache.fetch("warm" + i, {});
  await new Promise((resolve) => setImmediate(resolve));
  controlled = true;
  const a = cache.fetch("a", {}),
    b = cache.fetch("b", {}),
    c = cache.fetch("c", {});
  await Promise.resolve();
  assert.deepEqual(started, ["a", "b", "c"]);
  const rejection = assert.rejects(a);
  gates.get("a").reject(new ReaderImageError("http", 403));
  await rejection;
  const d = cache.fetch("d", {});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started.includes("d"), false);
  gates.get("b").resolve(image(1));
  await b;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started.includes("d"), true);
  gates.get("c").resolve(image(1));
  gates.get("d").resolve(image(1));
  await Promise.all([c, d]);
});

test("speculation has a short deadline; promotion restores the visible timeout", async () => {
  const calls = [];
  const gates = new Map();
  const cache = createChapterImageCache(
    async (url, _headers, timeout) => {
      calls.push([url, timeout]);
      const gate = deferred();
      gates.set(url, gate);
      return gate.promise;
    },
    { sourceGroup: () => "server", groupConcurrency: 2, adaptiveGroups: true, retryBaseMs: 1 },
  );
  const a = cache.fetch("near", {}, { priority: "near", timeoutMs: 15000 });
  const b = cache.fetch("later", {}, { priority: "near", timeoutMs: 15000 });
  assert.equal(cache.fetch("later", {}), b);
  await Promise.resolve();
  assert.deepEqual(calls, [
    ["near", 8000],
    ["later", 30000],
  ]);
  gates.get("near").resolve(image(1));
  gates.get("later").resolve(image(1));
  await Promise.all([a, b]);
});
