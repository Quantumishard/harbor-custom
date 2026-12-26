import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function load(file, deps, globals = {}) {
  const out = {};
  const code = ts.transpileModule(
    readFileSync(new URL("../src/" + file, import.meta.url), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText;
  new Function("require", "exports", ...Object.keys(globals), code)(
    (id) => {
      assert.ok(id in deps, `Unexpected import ${id}`);
      return deps[id];
    },
    out,
    ...Object.values(globals),
  );
  return out;
}
const normalize = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const portable = {
  isPortableMangaId: (id) => /^(mangaupdates:|manga-share:)/.test(id),
  portableMangaReference: async () => "mangaupdates:42",
  rememberMangaShare: () => {},
  portableMangaInfo: async () => null,
  mangaName: normalize,
};
const reference = () =>
  load("lib/social/shared-title-reference.ts", { "@/lib/manga/portable-title": portable });

test("shared media kind survives a server that retains only id/title/poster", async () => {
  const api = reference();
  for (const mediaType of ["movie", "series", "anime"]) {
    const sent = await api.sharedTitleForTransport({
      type: "title",
      id: "tt123",
      title: "Title",
      mediaType,
    });
    assert.match(sent.id, /^[A-Za-z0-9:_\-.]{1,120}$/);
    const received = api.readSharedTitle({ id: sent.id, title: sent.title });
    assert.equal(received.id, "tt123");
    assert.equal(api.sharedTitleKind(received), mediaType);
  }
  const manga = await api.sharedTitleForTransport({
    type: "title",
    id: "sender::local-id",
    title: "Manga",
    mediaType: "manga",
  });
  assert.equal(manga.id, "mangaupdates:42");
  assert.equal(api.sharedTitleKind({ id: manga.id }), "manga");
  const profile = { type: "profile", id: "friend" };
  assert.equal(await api.sharedTitleForTransport(profile), profile);
  await assert.rejects(
    api.sharedTitleForTransport({ type: "title", mediaType: "series", id: "x".repeat(120) }),
    /too long/,
  );
});

function metadataFixture(records, overrides = {}) {
  const calls = [];
  const api = load("lib/social/shared-title-metadata.ts", {
    "@/lib/meta-resource": {
      resolveMeta: async (_auth, type, id, options) => {
        calls.push({ type, id });
        return (records[type] ?? []).find(options.accept) ?? null;
      },
    },
    "@/lib/metadata-addons": { fillMissingMetadata: (a, b) => ({ ...b, ...a }) },
    "@/lib/manga/api": { mangaDetail: async () => null },
    "@/lib/manga/mangaupdates": { mangaUpdatesFor: async () => null },
    "@/lib/manga/portable-title": portable,
    "./shared-title-reference": reference(),
    "./shared-anime-metadata": { sharedAnimeMetadata: async () => null },
    ...overrides,
  });
  return { ...api, calls };
}

test("series metadata rejects a movie response before trying the correct series source", async () => {
  const api = metadataFixture({
    series: [
      { id: "tt123", type: "movie", name: "Wrong", description: "Wrong story", runtime: "160 min" },
      {
        id: "tt123",
        type: "series",
        name: "Series",
        description: "Correct story",
        releaseInfo: "2024",
      },
    ],
  });
  const result = await api.loadSharedTitleMetadata(
    { id: "tt123", mediaType: "series", title: "Series" },
    null,
  );
  assert.equal(result.meta.description, "Correct story");
  assert.equal(result.meta.type, "series");
  assert.equal(api.calls.length, 1);
  assert.equal(
    await api.loadSharedTitleMetadata({ id: "tt999", mediaType: "series", title: "Series" }, null),
    null,
  );
});

test("legacy ambiguous TMDB ids require one exact name match instead of preferring movies", async () => {
  const api = metadataFixture({
    movie: [{ id: "tmdb:movie:12", type: "movie", name: "Unrelated movie" }],
    series: [{ id: "tmdb:tv:12", type: "series", name: "A Series" }],
  });
  const result = await api.loadSharedTitleMetadata({ id: "tmdb:12", title: "A Series" }, null);
  assert.equal(result.meta.type, "series");
  assert.equal(await api.loadSharedTitleMetadata({ id: "tmdb:12", title: "Unknown" }, null), null);
});

test("series counts deduplicate coordinates, exclude specials and honor declared totals", () => {
  const { sharedSeriesCounts } = metadataFixture({});
  const meta = {
    type: "series",
    videos: [
      { season: 1, episode: 1 },
      { season: 1, episode: 1 },
      { season: 2, episode: 1 },
      { season: 0, episode: 1 },
      { season: 1 },
    ],
  };
  assert.deepEqual(sharedSeriesCounts(meta), { seasons: 2, episodes: 2 });
  assert.deepEqual(
    sharedSeriesCounts({
      ...meta,
      seasons: [
        { season: 1, episodeCount: 12 },
        { season: 2, episodeCount: 8 },
      ],
    }),
    { seasons: 2, episodes: 20 },
  );
  assert.deepEqual(sharedSeriesCounts({ ...meta, type: "movie" }), {});
});

test("canonical MangaUpdates identity remains usable when a server truncates the caption", async () => {
  const api = metadataFixture(
    {},
    {
      "@/lib/manga/portable-title": {
        ...portable,
        portableMangaDetail: async () => ({
          title: "Complete verified title",
          description: "Verified story",
          year: 2020,
        }),
      },
    },
  );
  const result = await api.loadSharedTitleMetadata(
    { id: "mangaupdates:42", title: "Complete verified", mediaType: "manga" },
    null,
  );
  assert.equal(result.meta.name, "Complete verified title");
  assert.equal(result.meta.description, "Verified story");
  assert.equal(result.mangaId, "mangaupdates:42");
});

test("shared anime resolves exact mapped entries and keeps alternate-language captions", async () => {
  const requests = [];
  const api = load("lib/social/shared-anime-metadata.ts", {
    "@/lib/providers/anime-entry": { resolveAnimeEntry: async () => ({ kitsuId: 77, meta: null }) },
    "@/lib/providers/anime-kitsu-addon": {
      animeKitsuMeta: async () => ({
        id: "kitsu:77",
        type: "series",
        name: "Japanese title",
        description: "Anime synopsis",
      }),
    },
    "@/lib/providers/kitsu": {
      parseKitsuId: (id) => (/^kitsu:(\d+)$/.test(id) ? Number(id.slice(6)) : null),
      kitsuAnime: async (id) => {
        requests.push(id);
        return {
          id,
          title: "English title",
          altTitles: ["Japanese title"],
          episodeCount: 24,
          year: "2020",
          subtype: "TV",
          poster: "poster",
        };
      },
    },
  });
  const result = await api.sharedAnimeMetadata({ id: "mal:9", title: "日本語タイトル" });
  assert.equal(result.meta.name, "日本語タイトル");
  assert.equal(result.meta.description, "Anime synopsis");
  assert.equal(result.meta.releaseInfo, "2020");
  assert.deepEqual(result.counts, { episodes: 24 });
  assert.deepEqual(requests, [77]);
});

test("anime films keep their own runtime and are never promoted to a parent series", async () => {
  const api = load("lib/social/shared-anime-metadata.ts", {
    "@/lib/providers/anime-entry": {
      resolveAnimeEntry: async () => {
        throw Error("Must not remap direct ID");
      },
    },
    "@/lib/providers/anime-kitsu-addon": { animeKitsuMeta: async () => null },
    "@/lib/providers/kitsu": {
      parseKitsuId: () => 8,
      kitsuAnime: async () => ({
        id: 8,
        title: "Film",
        subtype: "movie",
        episodeLength: 112,
        episodeCount: 1,
      }),
    },
  });
  const result = await api.sharedAnimeMetadata({ id: "kitsu:8" });
  assert.equal(result.meta.type, "movie");
  assert.equal(result.meta.runtime, "112 min");
  assert.equal(result.counts, undefined);
});

test("portable manga details and fallback captions work without any source module", async () => {
  const storage = new Map();
  let available = true;
  const info = {
    seriesId: 42,
    title: "Manga",
    altTitles: ["漫画"],
    description: "Canonical story",
    year: "2018",
    image: "poster",
    authors: [{ name: "Author" }],
    latestChapter: 100,
  };
  const api = load(
    "lib/manga/portable-title.ts",
    {
      "./mangaupdates": {
        mangaUpdatesFor: async () => (available ? info : null),
        mangaUpdatesById: async () => (available ? info : null),
      },
      "@/lib/storage-recovery": { setItemWithRecovery: (key, value) => storage.set(key, value) },
    },
    { localStorage: { getItem: (key) => storage.get(key) } },
  );
  assert.equal(await api.portableMangaReference("漫画"), "mangaupdates:42");
  const result = await api.portableMangaDetail("mangaupdates:42");
  assert.equal(result.title, "漫画");
  assert.equal(result.description, "Canonical story");
  assert.equal(result.year, 2018);
  available = false;
  const id = await api.portableMangaReference("Unlisted title", "sender-poster");
  const fallback = await api.portableMangaDetail(id);
  assert.equal(fallback.title, "Unlisted title");
  assert.equal(fallback.cover, "sender-poster");
  assert.equal(fallback.description, undefined);
});

test("portable manga bypasses source and enablement gates, and exposes the share action", () => {
  const view = readFileSync(new URL("../src/views/manga.tsx", import.meta.url), "utf8");
  assert.match(view, /!settings\.mangaEnabled && !portablePage/);
  assert.match(view, /!hasAnyMangaSource\(\) && !portablePage/);
  const detail = readFileSync(
    new URL("../src/views/manga/manga-detail.tsx", import.meta.url),
    "utf8",
  );
  assert.match(detail, /requestShareToDm\(\{[\s\S]*?mediaType: "manga"/);
});

function mangaUpdatesFixture(hits, records) {
  const cache = new Map();
  const calls = [];
  const api = load(
    "lib/manga/mangaupdates.ts",
    {
      "@/lib/safe-fetch": {
        safeFetch: async (url) => {
          calls.push(url);
          return {
            ok: true,
            status: 200,
            json: async () =>
              url.endsWith("/search") ? { results: hits } : records[Number(url.split("/").at(-1))],
          };
        },
      },
      "@/lib/storage-recovery": { setItemWithRecovery: (key, value) => cache.set(key, value) },
      "./types": { mangaThrottle: () => (run) => run() },
    },
    { localStorage: { getItem: (key) => cache.get(key) } },
  );
  return { ...api, calls };
}

test("MangaUpdates sharing uses one exact alias match, validates the full record and coalesces requests", async () => {
  const record = {
    series_id: 42,
    title: "Manga",
    associated: [{ title: "漫画" }],
    type: "Manhwa",
    year: "2020",
    description: "Correct",
  };
  const api = mangaUpdatesFixture([{ record, hit_title: "漫画" }], { 42: record });
  const [a, b] = await Promise.all([
    api.mangaUpdatesFor("漫画", { exact: true }),
    api.mangaUpdatesFor("漫画", { exact: true }),
  ]);
  assert.equal(a.seriesId, 42);
  assert.equal(a, b);
  assert.equal(api.calls.length, 2);
  assert.equal((await api.mangaUpdatesById(42)).description, "Correct");
  assert.equal(api.calls.length, 2, "exact matches populate the canonical ID cache");
});

test("MangaUpdates sharing rejects similar names, ambiguous matches, novels and mismatched detail records", async () => {
  for (const [hits, records] of [
    [[{ record: { series_id: 1, title: "Manga sequel" } }], {}],
    [
      [{ record: { series_id: 1, title: "Manga" } }, { record: { series_id: 2, title: "Manga" } }],
      {},
    ],
    [[{ record: { series_id: 1, title: "Manga", type: "Novel" } }], {}],
    [[{ record: { series_id: 1, title: "Manga" } }], { 1: { series_id: 1, title: "Unrelated" } }],
  ]) {
    assert.equal(
      await mangaUpdatesFixture(hits, records).mangaUpdatesFor("Manga", { exact: true }),
      null,
    );
  }
});

function mangaApiFixture(hasSource) {
  const calls = [];
  const provider = {
    id: "reader",
    search: async () => [{ id: "copy", title: "Manga" }],
    detail: async () => ({ id: "copy", title: "Manga", year: 2020 }),
    chapters: async (id) => {
      calls.push(id);
      return [{ id: "chapter1", chapter: "1" }];
    },
  };
  const api = load(
    "lib/manga/api.ts",
    {
      "./portable-title": {
        ...portable,
        portableMangaDetail: async () => ({ title: "Manga", year: 2020 }),
        portableMangaInfo: async () => ({ title: "Manga", altTitles: [], authors: [] }),
      },
      "@/lib/storage-recovery": { setItemWithRecovery: () => {} },
      "./sources": {
        ensureMangaSources: async () => {},
        aggregateSubProviders: () => (hasSource ? [provider] : []),
        activeMangaSourceId: () => "reader",
        activeMangaProvider: () => provider,
      },
      "./sources/aggregate": {
        routeById: (id) => (id.startsWith("reader::") ? { provider, orig: id.slice(8) } : null),
        streamAll: async (run) =>
          (await run(provider)).map((row) => ({ ...row, id: "reader::" + row.id })),
      },
      "./sources/suwayomi/source-events": { suwayomiSourcesRevision: () => 0 },
      "./sources/suwayomi/source-order": { suwayomiSourceOrderRevision: () => 0 },
      "./library-events": {},
      "./lang-filter": {},
      "./model": {},
    },
    { window: { setTimeout, clearTimeout }, localStorage: { getItem: () => null } },
  );
  return { ...api, calls };
}

test("portable manga needs no reading source for details and skips chapter lookup without one", async () => {
  const api = mangaApiFixture(false);
  assert.equal((await api.mangaDetail("mangaupdates:42")).title, "Manga");
  assert.deepEqual(await api.mangaChapters("mangaupdates:42"), []);
  assert.deepEqual(api.calls, []);
});

test("portable manga automatically selects an exact local copy and preserves chapter routing", async () => {
  const api = mangaApiFixture(true);
  assert.deepEqual(await api.mangaChapters("mangaupdates:42"), [
    { id: "reader::chapter1", chapter: "1" },
  ]);
  assert.deepEqual(api.calls, ["copy"]);
});
