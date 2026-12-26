import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(file, deps) {
  const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name) => {
      assert.ok(name in deps, name);
      return deps[name];
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

test("reading history survives 501 chapters and progress survives 25 manga without cross-title collisions", () => {
  const values = new Map();
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => values.get(k) ?? null,
      setItem: (k, v) => values.set(k, v),
      removeItem: (k) => values.delete(k),
    },
  });
  try {
    const p = load("src/lib/manga-progress.ts", {
      react: {},
      "./profiles": {},
      "./storage-recovery": { persistCritical: (k, v) => values.set(k, v) },
      "./durable-store": { syncDurableStore() {} },
      "./manga/sources/suwayomi/progress-bridge": { queueSuwayomiProgress() {} },
    });
    for (let i = 1; i <= 501; i++) p.recordMangaChapterRead("fixture", "series", "chapter-" + i);
    assert.equal(p.listReadMangaChapters("fixture", "series").length, 501);
    assert.ok(p.listReadMangaChapters("fixture", "series").includes("chapter-1"));
    for (let i = 1; i <= 25; i++)
      p.recordMangaProgress("fixture", {
        id: "manga-" + i,
        title: "Same title",
        chapterId: "chapter-" + i,
        chapterNumber: "1",
        chapterLabel: "Chapter 1",
        page: 8,
        totalPages: 20,
        fraction: 0.65,
        updatedAt: i,
      });
    assert.equal(p.listMangaProgress("fixture").length, 25);
    assert.equal(p.resumePageForChapter("fixture", "manga-1", "Same title", "chapter-1", "1"), 7);
    assert.equal(
      p.resumePageForChapter("fixture", "other", "Same title", "chapter-1", "1"),
      undefined,
    );
    assert.equal(
      p.resumePageForChapter("fixture", "manga-1", "Same title", "another-edition", "1"),
      undefined,
    );
    assert.equal(p.listMangaProgress("fixture").at(-1).fraction, 0.65);
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("chapter-scoped remote dispatch rejects stale and unscoped commands", async () => {
  const d = load("src/lib/remote/manga-devices.ts", {});
  const calls = [];
  const m = load("src/lib/remote/manga-session.ts", {
    "@/lib/manga-bookmarks": {
      listMangaBookmarks: () => [],
      addMangaBookmark: () => calls.push("bookmark"),
      removeMangaBookmark: () => calls.push("remove"),
    },
    "./manga-devices": d,
  });
  m.registerRemoteManga({
    mangaId: "M",
    chapterId: "B",
    chapters: [{ index: 0 }, { index: 1 }],
    pageCount: 20,
    exitLocalReader: 0,
    turnPage: () => calls.push("turn"),
    setPage: () => calls.push("page"),
    jumpChapter: () => calls.push("chapter"),
    flipEnd: () => calls.push("flip"),
    close: () => calls.push("close"),
    bookmarkCurrent: () => ({}),
  });
  const commands = [
    { action: "mangaTurnPage", dir: "next" },
    { action: "mangaSetPage", page: 5 },
    { action: "mangaJumpChapter", index: 1 },
    { action: "mangaFlipEnd", commit: true, dir: "next" },
    { action: "mangaBookmark", page: 5 },
    { action: "mangaCloseReader" },
  ];
  for (const command of commands) {
    await m.dispatchMangaCommand({ ...command, scope: d.readingScope("M", "A") }, 1);
    await m.dispatchMangaCommand(command, 1);
  }
  assert.deepEqual(calls, []);
  const activeScope = m.buildRemoteMangaState().scope;
  for (const command of commands)
    await m.dispatchMangaCommand({ ...command, scope: activeScope }, 1);
  assert.deepEqual(calls, ["turn", "page", "chapter", "flip", "bookmark", "close"]);
  m.registerRemoteManga(null);
  m.registerRemoteManga({
    mangaId: "M",
    chapterId: "B",
    chapters: [],
    pageCount: 20,
    exitLocalReader: 0,
    turnPage: () => calls.push("reopened"),
  });
  assert.notEqual(m.buildRemoteMangaState().scope, activeScope);
  await m.dispatchMangaCommand({ action: "mangaTurnPage", dir: "next", scope: activeScope }, 1);
  assert.equal(calls.length, 6);
});

test("HTML sources release parsed trees after extracting titles, chapters and pages", async (t) => {
  const { window } = new JSDOM();
  const docs = [];
  const prior = Object.getOwnPropertyDescriptor(globalThis, "DOMParser");
  globalThis.DOMParser = class extends window.DOMParser {
    parseFromString(...args) {
      const parsed = super.parseFromString(...args);
      docs.push(parsed);
      return parsed;
    }
  };
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "DOMParser", prior);
    else delete globalThis.DOMParser;
    window.close();
  });
  const { makeHtmlProvider } = load("src/lib/manga/sources/html.ts", {
    "./html-list-client": { parseHtmlListOffThread: async () => null },
    "./html-list": load("src/lib/manga/sources/html-list.ts", {}),
    "@/lib/safe-fetch": {
      safeFetch: async () =>
        new Response(
          '<h1>Example</h1><a href="/series">Example</a><section><a href="/read">Chapter 2</a></section><img src="/page.png">',
        ),
    },
    "@/lib/manga/types": { MANGA_PAGE: 32, mangaThrottle: () => (fn) => fn() },
  });
  const source = makeHtmlProvider("sample", {
    name: "Sample",
    baseUrl: "https://example.org",
    popularPath: "/browse",
    list: { item: "body > a", link: "@href" },
    detail: { title: "h1" },
    chapters: { item: "section", link: "a@href", number: "a" },
    pages: { image: "img@src" },
  });
  assert.equal((await source.popular(0))[0].id, "/series");
  assert.equal((await source.detail("/series")).title, "Example");
  assert.equal((await source.chapters("/series"))[0].chapter, "2");
  assert.deepEqual(await source.pageUrls("/read"), ["https://example.org/page.png"]);
  assert.equal(docs.length, 4);
  for (const doc of docs) assert.equal(doc.documentElement.childElementCount, 0);
});

test("chapter grids share one storage read per turn without retaining idle chapters", async (t) => {
  let reads = 0;
  let manifest = "{}";
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem(key) {
        reads++;
        return key === "harbor.manga.downloads.v1" ? manifest : null;
      },
    },
  });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else delete globalThis.localStorage;
  });
  const api = load("src/lib/manga-downloads.ts", {
    react: { useSyncExternalStore: (_, snapshot) => snapshot() },
    "@/lib/durable-store": {},
    "@/lib/manga/api": {},
    "@/lib/manga/sources/suwayomi/auth-registry": {},
    "./manga/plugins/adapter": {},
    "./manga/upscale/download-policy": {},
    "./manga/download-integrity": {},
  });
  const idle = api.useMangaDownloadGroup(["c1"]);
  for (let i = 0; i < 1000; i++) assert.equal(api.useMangaDownloadGroup(["c" + i]), idle);
  assert.equal(reads, 2);
  await Promise.resolve();
  manifest = JSON.stringify({ c1: ["page.png"] });
  assert.equal(api.useMangaDownloadGroup(["c1"]).status, "done");
  assert.equal(api.useMangaDownloadGroup(["c2"]), idle);
  assert.equal(api.useMangaDownloadGroup(["c2", "c1"]).status, "done");
});

test("offline validation rejects corrupt bytes and a valid but modified page", async () => {
  const d = load("src/lib/manga/download-integrity.ts", {});
  const original = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const altered = new Uint8Array(original);
  altered[11] = 5;
  const fingerprint = {
    source: await d.pageSourceKey("https://example.org/1"),
    digest: await d.pageDigest(original),
  };
  assert.notEqual(fingerprint.source, await d.pageSourceKey("https://example.org/revised/1"));
  const values = new Map([
    ["harbor.manga.downloads.v1", JSON.stringify({ ch: ["0001.png", "0002.png"] })],
    [
      "harbor.manga.downloads.meta.v1",
      JSON.stringify({ ch: { mangaId: "m", at: 0, pageFingerprints: [fingerprint, fingerprint] } }),
    ],
  ]);
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
  try {
    const m = load("src/lib/manga-downloads.ts", {
      react: {},
      "@/lib/durable-store": { durableSetItem: (k, v) => values.set(k, v) },
      "@/lib/manga/api": {},
      "@/lib/manga/sources/suwayomi/auth-registry": {},
      "./manga/plugins/adapter": {},
      "./manga/upscale/download-policy": {
        getDownloadUpscalePolicy: () => ({ enabled: false, quality: "fast", autoDownload: true }),
      },
      "./manga/download-integrity": d,
      "@tauri-apps/api/core": { convertFileSrc: (f) => "asset:" + f },
      "@tauri-apps/plugin-fs": { readFile: async (f) => (f === "0001.png" ? original : altered) },
    });
    assert.equal(await m.downloadedPages("ch"), null);
    assert.equal(m.mangaDownloadStatus("ch").status, "error");
    assert.equal(m.mangaDownloadStatus("ch").done, 1);
    assert.deepEqual(JSON.parse(values.get("harbor.manga.downloads.v1")).ch, [
      "0001.png",
      "0002.png",
    ]);
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else Reflect.deleteProperty(globalThis, "navigator");
  }
});

test("repair keeps healthy matching pages and refetches both corrupt and revised pages", async () => {
  const d = load("src/lib/manga/download-integrity.ts", {});
  const bytes = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const urls = [
    "https://fixture.invalid/1.png",
    "https://fixture.invalid/2.png",
    "https://fixture.invalid/3.png",
  ];
  const paths = ["/fixture/ch/0001.png", "/fixture/ch/0002.png", "/fixture/ch/0003.png"];
  const fingerprints = await Promise.all(
    urls.map(async (url) => ({
      source: await d.pageSourceKey(url),
      digest: await d.pageDigest(bytes),
    })),
  );
  const disk = new Map(paths.map((path) => [path, bytes]));
  disk.set(paths[1], new Uint8Array([1, 2, 3]));
  const values = new Map([
    ["harbor.manga.downloads.v1", JSON.stringify({ ch: paths })],
    [
      "harbor.manga.downloads.meta.v1",
      JSON.stringify({ ch: { mangaId: "m", at: 0, pageFingerprints: fingerprints } }),
    ],
  ]);
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: false } });
  const fetched = [];
  let refreshed = false;
  const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1]);
  const revised = urls.slice();
  revised[2] = "https://fixture.invalid/revised/3.png";
  try {
    const m = load("src/lib/manga-downloads.ts", {
      react: {},
      "@/lib/durable-store": { durableSetItem: (k, v) => values.set(k, v) },
      "@/lib/manga/api": {
        chapterPages: async (_id, refresh) => {
          refreshed = refresh;
          return revised;
        },
      },
      "@/lib/manga/sources/suwayomi/auth-registry": {},
      "./manga/plugins/adapter": { pageHeadersFor: () => ({}) },
      "./manga/upscale/download-policy": {
        getDownloadUpscalePolicy: () => ({ enabled: false, quality: "fast", autoDownload: true }),
      },
      "./manga/download-integrity": d,
      "@tauri-apps/api/core": { convertFileSrc: (f) => "asset:" + f },
      "@tauri-apps/api/path": {
        join: async (...p) => p.join("/"),
        appDataDir: async () => "/fixture",
      },
      "@tauri-apps/plugin-fs": {
        mkdir: async () => {},
        readFile: async (f) => disk.get(f) ?? null,
        writeFile: async (f, b) => disk.set(f, b),
        remove: async (f) => disk.delete(f),
      },
      "@tauri-apps/plugin-http": {
        fetch: async (url) => {
          fetched.push(url);
          return { ok: true, arrayBuffer: async () => (url === revised[2] ? jpeg : bytes).buffer };
        },
      },
    });
    assert.equal(await m.downloadedPages("ch"), null);
    assert.equal(await m.downloadChapter("m", "ch"), true);
    assert.equal(refreshed, true);
    assert.deepEqual(fetched, [revised[1], revised[2]]);
    assert.equal(m.mangaDownloadStatus("ch").status, "done");
    assert.deepEqual(await m.downloadedPages("ch"), [
      "asset:" + paths[0],
      "asset:" + paths[1],
      "asset:/fixture/ch/0003.jpg",
    ]);
    assert.equal(disk.has(paths[2]), false);
    assert.deepEqual(disk.get("/fixture/ch/0003.jpg"), jpeg);
    assert.equal(
      JSON.parse(values.get("harbor.manga.downloads.meta.v1")).ch.pageFingerprints[2].source,
      await d.pageSourceKey(revised[2]),
    );
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else Reflect.deleteProperty(globalThis, "navigator");
  }
});

test("remote PC page downloads are chapter scoped, range checked and acknowledged once", async () => {
  const devices = load("src/lib/remote/manga-devices.ts", {});
  const m = load("src/lib/remote/manga-session.ts", {
    "@/lib/manga-bookmarks": { listMangaBookmarks: () => [] },
    "./manga-devices": devices,
  });
  const calls = [];
  const bind = (chapterId) =>
    m.registerRemoteManga({
      mangaId: "M",
      chapterId,
      pid: "test",
      pageCount: 3,
      exitLocalReader: 0,
      chapters: [],
      pageUrls: ["one", "two", "three"],
      downloadPage: async (page) => {
        calls.push([chapterId, page]);
        return page === 1;
      },
    });
  bind("A");
  const scope = m.buildRemoteMangaState().scope;
  const cmd = { action: "mangaDownloadPage", page: 2, requestId: "a".repeat(32), scope };
  await m.dispatchMangaCommand({ ...cmd, scope: "old" }, 1);
  await m.dispatchMangaCommand({ ...cmd, scope: undefined }, 1);
  assert.deepEqual(calls, []);
  await Promise.all([m.dispatchMangaCommand(cmd, 1), m.dispatchMangaCommand(cmd, 1)]);
  assert.deepEqual(calls, [["A", 1]]);
  assert.deepEqual(m.buildRemoteMangaState().pageDownloadResults, [
    { requestId: cmd.requestId, ok: true },
  ]);
  await m.dispatchMangaCommand({ ...cmd, page: 4, requestId: "b".repeat(32) }, 1);
  assert.equal(calls.length, 1);
  assert.equal(m.buildRemoteMangaState().pageDownloadResults.at(-1).ok, false);
  bind("B");
  await m.dispatchMangaCommand({ ...cmd, requestId: "c".repeat(32) }, 1);
  assert.equal(calls.length, 1);
  await m.dispatchMangaCommand(
    { ...cmd, page: 1, scope: m.buildRemoteMangaState().scope, requestId: "d".repeat(32) },
    1,
  );
  assert.deepEqual(calls, [
    ["A", 1],
    ["B", 0],
  ]);
  assert.equal(m.buildRemoteMangaState().pageDownloadResults.at(-1).ok, false);
});

test("completed chapter queues optional offline pre-upscale without delaying or altering originals", async () => {
  const d = load("src/lib/manga/download-integrity.ts", {});
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1sAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const values = new Map();
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) },
  });
  const disk = new Map();
  let policy = { enabled: true, quality: "best", autoDownload: false };
  const jobs = [];
  try {
    const m = load("src/lib/manga-downloads.ts", {
      react: {},
      "@/lib/durable-store": { durableSetItem: (k, v) => values.set(k, v) },
      "@/lib/manga/api": { chapterPages: async () => ["https://fixture.invalid/page.png"] },
      "@/lib/manga/sources/suwayomi/auth-registry": {},
      "./manga/plugins/adapter": { pageHeadersFor: () => ({}) },
      "./manga/download-integrity": d,
      "./manga/upscale/download-policy": { getDownloadUpscalePolicy: () => policy },
      "./manga/upscale/queue": {
        enqueueChapterUpscale: (job) => {
          jobs.push(job);
          return "queued";
        },
      },
      "@tauri-apps/api/core": { convertFileSrc: (f) => "asset:" + f },
      "@tauri-apps/api/path": {
        join: async (...parts) => parts.join("/"),
        appDataDir: async () => "/fixture",
      },
      "@tauri-apps/plugin-fs": {
        mkdir: async () => {},
        writeFile: async (p, b) => disk.set(p, b),
        readFile: async (p) => disk.get(p),
      },
      "@tauri-apps/plugin-http": {
        fetch: async () => ({ ok: true, arrayBuffer: async () => png.buffer }),
      },
    });
    assert.equal(await m.downloadChapter("m", "one"), true);
    assert.equal(m.mangaDownloadStatus("one").status, "done");
    await new Promise((r) => setImmediate(r));
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].mangaId, "m");
    assert.equal(jobs[0].chapterId, "one");
    assert.equal(jobs[0].quality, "best");
    assert.equal(jobs[0].autoDownload, false);
    assert.equal(jobs[0].offlineOnly, true);
    assert.equal((await m.downloadedPages("one")).length, 1);
    assert.deepEqual([...disk.values()][0], png);
    policy = { ...policy, enabled: false };
    assert.equal(await m.downloadChapter("m", "two"), true);
    await new Promise((r) => setImmediate(r));
    assert.equal(jobs.length, 1);
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("remote enhancement export preserves requested quality and destination in the result", async () => {
  const devices = load("src/lib/remote/manga-devices.ts", {});
  const m = load("src/lib/remote/manga-session.ts", {
    "@/lib/manga-bookmarks": { listMangaBookmarks: () => [] },
    "./manga-devices": devices,
  });
  const calls = [];
  m.registerRemoteManga({
    mangaId: "M",
    chapterId: "C",
    pid: "test",
    pageCount: 3,
    exitLocalReader: 0,
    chapters: [],
    upscaleMode: "best",
    downloadPage: async (...args) => {
      calls.push(args);
      return { url: "/manga-upscaled/fixture", quality: "best" };
    },
  });
  const scope = m.buildRemoteMangaState().scope;
  const requestId = "e".repeat(32);
  await m.dispatchMangaCommand(
    {
      action: "mangaDownloadPage",
      page: 2,
      requestId,
      scope,
      destination: "phone",
      quality: "best",
    },
    1,
  );
  assert.deepEqual(calls, [[1, "phone", "best"]]);
  assert.deepEqual(m.buildRemoteMangaState().pageDownloadResults, [
    { requestId, ok: true, url: "/manga-upscaled/fixture", quality: "best" },
  ]);
  await m.dispatchMangaCommand(
    {
      action: "mangaDownloadPage",
      page: 2,
      requestId: "f".repeat(32),
      scope,
      destination: "phone",
      quality: "invalid",
    },
    1,
  );
  assert.equal(calls.length, 1);
  assert.equal(m.buildRemoteMangaState().pageDownloadResults.at(-1).ok, false);
});
