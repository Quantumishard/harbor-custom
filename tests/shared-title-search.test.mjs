import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
const output = ts.transpileModule(
  readFileSync(new URL("../src/lib/social/shared-title-search.ts", import.meta.url), "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;
function fixture({
  addons = [],
  results = {},
  fallback = { movies: [{ id: "tt123", name: "A title" }], series: [] },
} = {}) {
  const calls = [];
  const deps = {
    "@/lib/meta-resource": { metadataAddons: async () => addons },
    "@/lib/metadata-addons": { metadataAddonKey: (addon) => addon.id },
    "@/lib/metadata-sources": {
      addonKeyFromSource: (id) => (id.startsWith("addon:") ? id.slice(6) : null),
    },
    "@/lib/search-addons": {
      createAddonSearchCatalogReader: () => {},
      searchAddonCatalogs: async ([addon]) => {
        calls.push(addon.id);
        if (results[addon.id] instanceof Error) throw results[addon.id];
        return results[addon.id] || { movies: [], series: [] };
      },
    },
    "@/lib/search": {
      searchCinemeta: async () => {
        calls.push("cinemeta");
        return fallback;
      },
      searchAnime: async () => [],
      searchAll: async () => {
        calls.push("tmdb");
        return fallback;
      },
    },
    "@/lib/manga/api": { searchManga: async () => [] },
  };
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  return { api, calls };
}
test("title insertion searches Cinemeta without a TMDB key", async () => {
  const f = fixture();
  const result = await f.api.searchSharedTitles("dark", {
    authKey: null,
    tmdbKey: "",
    signal: new AbortController().signal,
  });
  assert.equal(result.movies[0].id, "tt123");
  assert.deepEqual(f.calls, ["cinemeta"]);
});
test("saved provider order wins and an unavailable preferred provider falls back", async () => {
  const f = fixture({
    addons: [{ id: "a" }, { id: "b" }],
    results: { a: new Error("unavailable"), b: { movies: [], series: [{ id: "custom:1" }] } },
  });
  const result = await f.api.searchSharedTitles("dark", {
    authKey: null,
    tmdbKey: "",
    order: ["addon:a", "addon:b"],
    signal: new AbortController().signal,
  });
  assert.deepEqual(f.calls, ["a", "b"]);
  assert.equal(result.series[0].id, "custom:1");
});
test("empty configured providers fall back to Cinemeta and cancellation discards results", async () => {
  const f = fixture({ addons: [{ id: "a" }] });
  await f.api.searchSharedTitles("dark", {
    authKey: null,
    tmdbKey: "",
    signal: new AbortController().signal,
  });
  assert.deepEqual(f.calls, ["a", "cinemeta"]);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    f.api.searchSharedTitles("dark", { authKey: null, tmdbKey: "", signal: controller.signal }),
  );
});
