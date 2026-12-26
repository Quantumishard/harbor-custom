import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogSorts, rankingProgress } from "../src/lib/catalog-ranking";
import { readFileSync } from "node:fs";
import ts from "typescript";

const read = (name: string) =>
  readFileSync(new URL("../src/lib/" + name + ".ts", import.meta.url), "utf8");
const addons = read("addons");
const browse = read("catalog-browse");
const code =
  addons.slice(
    addons.indexOf("export async function fetchAddonCatalogPage("),
    addons.indexOf("const TMDB_PROVIDER_ID_PATTERNS"),
  ) + browse.slice(browse.indexOf("export function browseFetcher("));
const js = ts.transpile(code, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS });
function make(request: Function) {
  const out: any = {};
  new Function(
    "exports",
    "fetchWithTimeout",
    "addonResourceUrl",
    "isExtensionCatalogueBase",
    "isCollectionCatalog",
    "extensionCataloguePage",
    "catalogOrigin",
    "adultContentHidden",
    "adultMetaVisible",
    js,
  )(
    out,
    request,
    (_: string, path: string) => path,
    () => false,
    () => false,
    () => [],
    () => ({}),
    () => false,
    () => true,
  );
  return out.browseFetcher;
}
const cat = { type: "movie", id: "tmdb.year", genreExtra: "genre" };
for (const { value } of catalogSorts)
  test(value + " sends exact order and raw skip on every page", async () => {
    const requests: string[] = [];
    const browse = make(async (url: string) => {
      requests.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ harborOrder: value, metas: [{ id: "x" }, { id: "y" }] }),
      };
    });
    const get = browse(cat, "2024", value);
    assert.deepEqual(
      (await get(1, 0)).map((x: any) => x.id),
      ["x", "y"],
    );
    assert.equal(requests.length, 1);
    await get(2, 100);
    const prefix = "catalog/movie/tmdb.year/genre=2024&harborOrder=" + value;
    assert.deepEqual(requests, [prefix + ".json", prefix + "&skip=100.json"]);
  });
test("pending ranking cannot be mistaken for end of list", async () => {
  const get = make(async () => ({
    ok: true,
    status: 202,
    json: async () => ({ harborOrder: "imdbVotes.asc", checked: 500 }),
  }))(cat, "2024", "imdbVotes.asc");
  await assert.rejects(get(1, 0), (e: unknown) => rankingProgress(e) === 500);
});
test("server must confirm order", async () => {
  const get = make(async () => ({ ok: true, status: 200, json: async () => ({ metas: [] }) }))(
    cat,
    "2024",
    "date.desc",
  );
  await assert.rejects(get(1, 0), /confirm/);
});
