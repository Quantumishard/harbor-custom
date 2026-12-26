import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

function fixture({
  quality = "fast",
  installed = true,
  bestInstalled = installed,
  cached = false,
  local = null,
} = {}) {
  const calls = [];
  const releases = [];
  const source = readFileSync(
    new URL("../src/lib/manga/upscale/chapter.ts", import.meta.url),
    "utf8",
  );
  const dependencies = {
    "../api": {
      chapterPages: async (id) => {
        calls.push(["pages", id]);
        return ["mono", "color"];
      },
    },
    "../plugins/adapter": { pageHeadersFor: () => ({ Referer: "reader" }) },
    "../../manga-downloads": { downloadedPages: async () => local },
    "@/views/manga/manga-reader/manga-upscale": {
      readBlob: async (url, headers) => {
        calls.push(["read", url, headers]);
        return url;
      },
    },
    "./index": {
      cachedMangaPage: async () => cached,
      mangaUpscaleStatus: async () => ({ installed }),
      downloadMangaModel: async () => {
        installed = true;
        calls.push(["download"]);
      },
      retainMangaUpscaler: () => () => releases.push("fast"),
      upscaleMangaPage: async (key) => calls.push(["fast", key]),
    },
    "./best": {
      cachedBestPage: async () => cached,
      chapterBestHeight: () => 1600,
      bestModelInstalled: async () => bestInstalled,
      downloadBestModel: async () => {
        bestInstalled = true;
        calls.push(["download-best"]);
      },
      retainBestUpscaler: () => () => releases.push("best"),
      upscaleBestPage: async (key) => calls.push(["best", key]),
    },
    "@/views/manga/manga-reader/chapter-image-cache": {
      chapterImageBlob: async () => {
        throw Error("Unexpected fallback");
      },
    },
    "./eligibility": { MAX_GPU_PAGE_PIXELS: 9_000_000 },
    "./page-color": { classifyMangaBitmap: (bitmap) => bitmap.pageType },
  };
  const load = (source) => {
    const exports = {};
    vm.runInNewContext(
      ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
      {
        exports,
        require: (name) => {
          assert.ok(name in dependencies, name);
          return dependencies[name];
        },
        createImageBitmap: async (blob) => ({
          width: 800,
          height: 1200,
          pageType: blob === "color" ? "color" : blob === "smooth" ? "smooth" : "mono",
          close() {},
        }),
      },
    );
    return exports;
  };
  dependencies["./export-page"] = load(
    readFileSync(new URL("../src/lib/manga/upscale/export-page.ts", import.meta.url), "utf8"),
  );
  const exports = load(source);
  return {
    calls,
    releases,
    enhance: dependencies["./export-page"].enhancePageForExport,
    run: (options) =>
      exports.preUpscaleChapter("manga", "chapter", {
        quality,
        autoDownload: false,
        sourceId: "owner",
        ...options,
      }),
  };
}

test("pre-upscale uses the owning source and reader cache keys, and coalesces duplicate requests", async () => {
  const f = fixture();
  const first = f.run();
  assert.equal(f.run(), first);
  await first;
  assert.deepEqual(
    f.calls.filter((call) => call[0] === "pages"),
    [["pages", "owner::chapter"]],
  );
  assert.deepEqual(
    f.calls.filter((call) => call[0] === "fast"),
    [
      ["fast", "manga:chapter:0"],
      ["fast", "manga:chapter:1"],
    ],
  );
  assert.deepEqual(f.releases, ["fast", "best", "fast", "best"]);
});

test("best quality uses the fast model for color pages", async () => {
  const f = fixture({ quality: "best" });
  await f.run();
  assert.deepEqual(
    f.calls.filter((call) => ["fast", "best"].includes(call[0])),
    [
      ["best", "manga:chapter:0"],
      ["fast", "manga:chapter:1"],
    ],
  );
});

test("cached downloaded chapters need neither page requests nor model work", async () => {
  const f = fixture({ cached: true, local: ["local-page"] });
  await f.run();
  assert.deepEqual(f.calls, []);
});

test("missing models report failure, release workers and permit retry with auto-download", async () => {
  const f = fixture({ installed: false });
  await assert.rejects(f.run(), /Install the manga upscale model/);
  assert.deepEqual(f.releases, ["fast", "best"]);
  await f.run({ autoDownload: true });
  assert.equal(f.calls.filter((call) => call[0] === "download").length, 1);
  assert.equal(f.calls.filter((call) => call[0] === "fast").length, 2);
});

test("offline-only preparation never requests chapter URLs from the provider", async () => {
  const f = fixture({ local: null });
  await assert.rejects(f.run({ offlineOnly: true }), /Downloaded chapter is no longer available/);
  assert.deepEqual(f.calls, []);
  const g = fixture({ local: ["local-page"] });
  await g.run({ offlineOnly: true });
  assert.equal(
    g.calls.some(([kind]) => kind === "pages"),
    false,
  );
  assert.equal(
    g.calls.some(([kind, url]) => kind === "read" && url === "local-page"),
    true,
  );
});

test("explicit export waits for the selected enhancement, including the color fallback", async () => {
  const f = fixture();
  const base = { key: "manga:chapter:0", quality: "best", autoDownload: false };
  assert.equal((await f.enhance({ ...base, url: "mono" })).quality, "best");
  assert.equal((await f.enhance({ ...base, url: "color" })).quality, "fast");
  assert.equal((await f.enhance({ ...base, url: "smooth" })).quality, "fast");
  const g = fixture({ installed: false });
  await assert.rejects(g.enhance({ ...base, url: "mono" }), /Install the manga upscale model/);
  assert.equal(
    g.calls.some(([kind]) => kind === "best"),
    false,
  );
});

test("adaptive picks Fast for color and missing Best models, Best for suitable monochrome when installed", async () => {
  const ready = fixture({ quality: "adaptive" });
  const progress = [];
  const selected = [];
  await ready.run({
    onModel: (m) => selected.push(m),
    onProgress: (d, n, m) => progress.push([d, n, m]),
  });
  assert.deepEqual(selected, ["best", "fast"]);
  assert.deepEqual(progress, [
    [0, 2, undefined],
    [1, 2, "best"],
    [2, 2, "fast"],
  ]);
  const missing = fixture({ quality: "adaptive", bestInstalled: false });
  await missing.run({ autoDownload: true });
  assert.equal(missing.calls.filter((c) => c[0] === "fast").length, 2);
  assert(!missing.calls.some((c) => c[0] === "download-best"));
});

test("download preparation uses Fast for smooth monochrome without downloading MangaJaNai", async () => {
  const f = fixture({ quality: "best", local: ["smooth"], bestInstalled: false });
  await f.run({ autoDownload: true });
  assert.deepEqual(
    f.calls.filter(([kind]) => ["fast", "best", "download-best"].includes(kind)),
    [["fast", "manga:chapter:0"]],
  );
});
