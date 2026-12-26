import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(path, mocks = {}, storage = globalThis.localStorage) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  );
  const module = { exports: {} };
  new Function("require", "module", "exports", "window", "localStorage", outputText)(
    (name) => {
      assert.ok(Object.hasOwn(mocks, name), name);
      return mocks[name];
    },
    module,
    module.exports,
    globalThis,
    storage,
  );
  return module.exports;
}
const { rankMangaSearch, mangaSearchScore } = load("src/lib/manga/search-relevance.ts");
test("exact and alternate titles rank ahead of sequels, stable within ties", () => {
  const items = [
    { id: "sequel", title: "Solo Leveling: Ragnarok" },
    { id: "exact", title: "Solo Leveling" },
    { id: "alias", title: "Ore dake Level Up na Ken", altTitle: "Solo Leveling" },
    { id: "other", title: "Different work" },
  ];
  assert.deepEqual(
    rankMangaSearch(items, "solo leveling").map((m) => m.id),
    ["exact", "alias", "sequel", "other"],
  );
  assert.equal(mangaSearchScore(items[1], "solo levelng") > 0, true);
  assert.equal(mangaSearchScore({ title: "進撃の巨人" }, "進撃の巨人"), 100);
  assert.equal(mangaSearchScore({ title: "Pokémon" }, "pokemon"), 100);
});
function apiHarness(providers, active) {
  const zero = () => 0;
  return load("src/lib/manga/api.ts", {
    "./portable-title": {},
    "@/lib/storage-recovery": {},
    "./sources": {
      activeMangaSourceId: () => active?.id ?? "all",
      activeMangaProvider: () => active,
      ensureMangaSources: async () => {},
      aggregateSubProviders: () => providers,
    },
    "./sources/aggregate": { withProviderTag: (_provider, tag, run) => run(tag) },
    "./sources/suwayomi/source-events": { suwayomiSourcesRevision: zero },
    "./sources/suwayomi/source-order": { suwayomiSourceOrderRevision: zero },
    "./library-events": { mangaLibraryRevision: zero },
    "./lang-filter": { mangaLangFilterRevision: zero },
    "./model": {},
  });
}
test("one manga source shares the featured request with its streamed browse grid", async () => {
  const calls = [];
  const source = {
    id: "catalog",
    popular: async (offset, tag) => {
      calls.push([offset, tag]);
      return [{ id: String(offset), title: "Title" }];
    },
  };
  const api = apiHarness([source], source);
  const chunks = [];
  const [featured, grid] = await Promise.all([
    api.popularManga(),
    api.popularMangaStream(0, undefined, (chunk) => chunks.push(chunk)),
  ]);
  assert.equal(featured, grid);
  assert.deepEqual(chunks, [grid]);
  await api.popularMangaStream(48, undefined, () => {});
  await api.popularMangaStream(0, "genre", () => {});
  assert.deepEqual(calls, [
    [0, undefined],
    [48, undefined],
    [0, "genre"],
  ]);
});
test("combined browse streams extension results, coalesces requests and replays cached results", async () => {
  let runs = 0,
    release;
  const preferred = {
    id: "preferred",
    browseSearch: async (q, offset, emit) => {
      runs++;
      emit([{ id: "e1~1", title: q }]);
      await new Promise((r) => (release = r));
      return [
        { id: "e1~1", title: q },
        { id: "e2~2", title: q },
      ];
    },
  };
  const failed = {
    id: "failed",
    search: async () => {
      throw Error("unavailable");
    },
  };
  const api = apiHarness([preferred, failed]);
  const first = [],
    second = [];
  const a = api.searchMangaStream("Solo Leveling", 0, undefined, (c) => first.push(...c));
  await new Promise((r) => setTimeout(r, 0));
  const b = api.searchMangaStream("Solo Leveling", 0, undefined, (c) => second.push(...c));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(runs, 1);
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  release();
  const [x, y] = await Promise.all([a, b]);
  assert.deepEqual(x, y);
  assert.deepEqual(
    first.map((i) => i.id),
    ["preferred::e1~1", "preferred::e2~2"],
  );
  assert.deepEqual(first, second);
});
test("obsolete search stops publishing and cancels queued extension work", async () => {
  let release,
    cancelled = false;
  const api = apiHarness([
    {
      id: "source",
      browseSearch: async (q, o, emit, isCancelled) => {
        await new Promise((r) => (release = r));
        cancelled = isCancelled();
        emit([{ id: "1", title: q }]);
        return [];
      },
    },
  ]);
  const controller = new AbortController(),
    chunks = [];
  const p = api.searchMangaStream("old", 0, undefined, (c) => chunks.push(...c), controller.signal);
  await new Promise((r) => setTimeout(r, 0));
  controller.abort();
  release();
  await p;
  assert.equal(cancelled, true);
  assert.deepEqual(chunks, []);
});
test("complete empty search is cached, failed searches are not", async () => {
  let runs = 0;
  const api = apiHarness([
    {
      id: "source",
      search: async () => {
        runs++;
        return [];
      },
    },
  ]);
  await api.searchMangaStream("missing", 0, undefined, () => {});
  await api.searchMangaStream("missing", 0, undefined, () => {});
  assert.equal(runs, 1);
  let failures = 0;
  const bad = apiHarness([
    {
      id: "broken",
      search: async () => {
        failures++;
        throw Error("unavailable");
      },
    },
  ]);
  for (let i = 0; i < 2; i++)
    await assert.rejects(
      bad.searchMangaStream("missing", 0, undefined, () => {}),
      /All manga sources failed/,
    );
  assert.equal(failures, 2);
});

test("detail recovers an exact source card from persisted browse metadata after a cold worker", async () => {
  let calls = 0;
  let live = { id: "2VgNt", title: "2VgNt" };
  const provider = {
    id: "atsumaru",
    detail: async () => {
      calls++;
      return live;
    },
  };
  const other = { id: "other", detail: async () => ({ id: "2VgNt", title: "2VgNt" }) };
  const entries = new Map([
    [
      "harbor.manga.cache.v2.atsumaru|pop2|0|",
      JSON.stringify({
        at: Date.now(),
        data: [
          {
            id: "2VgNt",
            title: "Witch Hat Atelier",
            cover: "https://example.org/cover",
            description: "Correct description",
            year: 2016,
          },
        ],
      }),
    ],
  ]);
  const storage = {
    get length() {
      return entries.size;
    },
    key: (i) => [...entries.keys()][i],
    getItem: (k) => entries.get(k) ?? null,
  };
  const api = detailHarness([provider, other], storage);
  const fallback = await api.mangaDetail("atsumaru::2VgNt");
  assert.equal(fallback.title, "Witch Hat Atelier");
  assert.equal(fallback.description, "Correct description");
  assert.equal(fallback.year, 2016);
  assert.equal(await api.mangaDetail("other::2VgNt"), null, "never mix sources with identical IDs");
  live = { id: "2VgNt", title: "Witch Hat Atelier", author: "Kamome Shirahama" };
  const recovered = await api.mangaDetail("atsumaru::2VgNt");
  assert.equal(calls, 2, "placeholder responses must not enter the detail cache");
  assert.equal(recovered.author, "Kamome Shirahama");
  assert.equal(recovered.description, "Correct description");
  assert.equal((await api.mangaDetail("atsumaru::2VgNt")).author, "Kamome Shirahama");
  assert.equal(calls, 2, "genuine detail responses remain cached");
});

test("streamed search results are available to detail before the extension finishes", async () => {
  let release;
  const provider = {
    id: "atsumaru",
    detail: async () => ({ id: "2VgNt", title: "2VgNt" }),
    browseSearch: async (_q, _o, emit) => {
      emit([{ id: "2VgNt", title: "Witch Hat Atelier", description: "Search metadata" }]);
      await new Promise((r) => {
        release = r;
      });
      return [];
    },
  };
  const api = detailHarness([provider]);
  let resolveChunk;
  const chunk = new Promise((r) => {
    resolveChunk = r;
  });
  const task = api.searchMangaStream("Witch Hat Atelier", 0, undefined, resolveChunk);
  await chunk;
  assert.equal((await api.mangaDetail("atsumaru::2VgNt")).description, "Search metadata");
  release();
  await task;
});

function detailHarness(providers, storage = { length: 0, key: () => null, getItem: () => null }) {
  const zero = () => 0;
  return load(
    "src/lib/manga/api.ts",
    {
      "./portable-title": { isPortableMangaId: () => false },
      "@/lib/storage-recovery": {},
      "./sources": {
        activeMangaSourceId: () => "all",
        activeMangaProvider: () => ({ id: "all" }),
        ensureMangaSources: async () => {},
        aggregateSubProviders: () => providers,
      },
      "./sources/aggregate": {
        routeById: (id) => {
          const separator = id.indexOf("::");
          const p = providers.find((p) => p.id === id.slice(0, separator));
          return separator > 0 && p ? { provider: p, orig: id.slice(separator + 2) } : null;
        },
      },
      "./sources/suwayomi/source-events": { suwayomiSourcesRevision: zero },
      "./sources/suwayomi/source-order": { suwayomiSourceOrderRevision: zero },
      "./library-events": { mangaLibraryRevision: zero },
      "./lang-filter": { mangaLangFilterRevision: zero },
      "./model": {},
    },
    storage,
  );
}
