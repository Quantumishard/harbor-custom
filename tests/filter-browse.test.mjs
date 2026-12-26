import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { browseGenres } from "../src/views/filter/browsed.ts";
import { languageRails } from "../src/views/filter/language-rails.ts";

test("country genre chips include the complete distinct movie and TV lists", () => {
  const country = { kind: "country", name: "Denmark", iso: "DK" };
  const movies = new Map(browseGenres({ ...country, mediaType: "movie" }));
  const series = new Map(browseGenres({ ...country, mediaType: "tv" }));
  assert.equal(new Set(movies.values()).size, 19);
  assert.equal(new Set(series.values()).size, 16);
  assert.equal(movies.get("Mystery"), 9648);
  assert.equal(movies.get("TV Movie"), 10770);
  assert.equal(movies.get("Western"), 37);
  assert.equal(series.get("War & Politics"), 10768);
  assert.equal(series.get("Reality"), 10764);
  assert.equal(browseGenres({ kind: "studio", mediaType: "movie" }).length, 12);
});

const rails = languageRails("da", "Danish");
test("every row retains its own language, vote minimum and media type", () => {
  assert.equal(rails.length, 39);
  for (const rail of rails) {
    assert.equal(rail.params.with_original_language, "da");
    assert.equal(
      rail.params["vote_count.gte"],
      /^(new-|mg-|tg-)/.test(rail.id) ? "5" : "25",
      rail.id,
    );
    assert.equal(rail.noDedup, true);
    assert.ok(["movie", "tv"].includes(rail.mediaType));
  }
});

const compiled = ts.transpileModule(readFileSync("src/views/filter/rail-section.tsx", "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;

test("See all uses the last complete page, including after horizontal scrolling", async () => {
  const calls = [];
  const load = async (key, type, params) => {
    calls.push({ type, params });
    return Array.from({ length: 20 }, (_, i) => ({ id: params.page + "-" + i }));
  };
  let grid, effect, cursor, slots;
  const mocks = {
    "./filter-key": { filterKey: (f) => f.iso },
    react: {
      useRef: (value) => (slots[cursor++] ??= { current: value }),
      useState: (value) => {
        const i = cursor++;
        if (!(i in slots)) slots[i] = value;
        return [
          slots[i],
          (v) => {
            slots[i] = typeof v === "function" ? v(slots[i]) : v;
          },
        ];
      },
      useContext: () => ({ ready: true }),
      useEffect: (run) => {
        effect = run;
      },
    },
    "react/jsx-runtime": { jsx: (type, props) => props, jsxs: (type, props) => props },
    "@/lib/view": {
      useViewActions: () => ({
        openGrid: (g) => {
          grid = g;
        },
      }),
    },
    "@/lib/i18n": { useT: () => (s) => s },
    "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: "mock" } }) },
    "@/lib/feed/seen-ids": { useClaimSeenIds: () => () => {}, useDedupOnSeenIds: () => () => [] },
    "@/components/row": { usePosterRow: () => ({}) },
    "@/lib/providers/tmdb": { tmdbDiscover: load },
    "./spotlight-gate": { MAX_PAGES: 30, MIN_INITIAL_FILL: 12 },
  };
  const exp = {};
  new Function("require", "exports", compiled)((id) => mocks[id] ?? {}, exp);
  for (const rail of rails) {
    slots = [];
    calls.length = 0;
    const render = () => {
      cursor = 0;
      return exp.RailSection({ rail, filter: { kind: "language", mediaType: "tv" } });
    };
    render();
    effect();
    await new Promise((resolve) => setImmediate(resolve));
    const first = render();
    assert.equal(first.viewAllLabel, "See all");
    first.onEndReached();
    await new Promise((resolve) => setImmediate(resolve));
    render().onViewAll();
    assert.equal(grid.initialPage, 2);
    assert.equal(grid.initial.length, 40);
    assert.equal(grid.pageLimit, 500);
    await grid.fetcher(3);
    assert.deepEqual(
      calls,
      [1, 2, 3].map((page) => ({
        type: rail.mediaType,
        params: { ...rail.params, page: String(page) },
      })),
    );
  }
});
