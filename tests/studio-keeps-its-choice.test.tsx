import assert from "node:assert/strict";
import test from "node:test";
import * as sessionState from "../src/lib/session-state.ts";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const asked: Record<string, string>[] = [];
const { BrandBrowse } = evaluateModule(
  "src/views/filter/brand-browse.tsx",
  quietImports({
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/session-state": sessionState,
    "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: "k" } }) },
    "@/lib/feed/tags": { MOVIE_GENRES: { Action: 28, Drama: 18 }, TV_GENRES: { Drama: 18 } },
    "@/lib/providers/tmdb/browse-kind": { browseDiscoverKey: () => "with_companies" },
    "@/lib/providers/tmdb": {
      tmdbDiscover: async (_key: string, _type: string, params: Record<string, string>) => {
        asked.push(params);
        return [];
      },
    },
    "./browsed": { browsedId: () => 1 },
    "./filter-key": evaluateModule("src/views/filter/filter-key.ts", {}),
  }),
);
const chosen = (page: DomPage) =>
  [...page.document.querySelectorAll(".is-on")].map((chip) => chip.textContent);
const open = (page: DomPage, name: string, mediaType = "movie", id = name.length) =>
  page.render(
    <BrandBrowse key={name + mediaType + id} filter={{ kind: "studio", name, mediaType, id }} />,
  );

test("everything from a studio is still ordered and filtered as one left it", () =>
  withDomPage(async (page) => {
    Object.assign(globalThis, {
      IntersectionObserver: class {
        observe() {}
        disconnect() {}
      },
    });
    await open(page, "Warner");
    assert.deepEqual(chosen(page), ["Popular"]);
    for (const name of ["Newest", "1990s", "Drama"]) {
      const chip = [...page.document.querySelectorAll("button")].find(
        (button) => button.textContent === name,
      )!;
      await page.act(() => chip.click());
    }
    await open(page, "A24");
    assert.deepEqual(chosen(page), ["Popular"], "another studio has its own");
    await open(page, "Warner", "movie", 99);
    assert.deepEqual(chosen(page), ["Popular"], "also one with the same name");
    await open(page, "Warner", "series");
    assert.deepEqual(chosen(page), ["Popular"], "the series too");

    asked.length = 0;
    await open(page, "Warner");
    assert.deepEqual(chosen(page), ["Newest", "1990s", "Drama"]);
    assert.equal(asked.length, 1, "asked for once, with all of it");
    assert.equal(asked[0].with_genres, "18");
    assert.equal(asked[0]["primary_release_date.gte"], "1990-01-01");
  }));
