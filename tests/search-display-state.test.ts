// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { getSearchDisplayState } from "../src/lib/search-display-state.ts";
import { normalizeSearchQuery } from "../src/lib/search-query.ts";
import type { SearchResults } from "../src/lib/search.ts";

function results(query: string, tmdbUnavailable = false): SearchResults {
  return {
    query,
    topMatch: null,
    people: [],
    movies: [],
    series: [],
    liveTv: [],
    anime: [],
    manga: [],
    music: [],
    ebooks: [],
    sports: [],
    characters: [],
    addonGroups: [],
    addons: [],
    intent: null,
    tmdbUnavailable,
  };
}

test("normalizes cache and result comparisons consistently", () => {
  assert.equal(normalizeSearchQuery("  Ｂａｔｍａｎ   "), "batman");
  assert.equal(normalizeSearchQuery("Batman"), normalizeSearchQuery("batman"));

  const state = getSearchDisplayState(results("Batman"), "  batman  ", "done");
  assert.equal(state.currentResults?.query, "Batman");
});

test("does not present a TMDB outage as no matches", () => {
  const state = getSearchDisplayState(results("Batman", true), "batman", "done");

  assert.equal(state.tmdbUnavailable, true);
  assert.equal(state.hasResults, false);
  assert.equal(state.noResults, false);
});

test("shows no matches only after a complete successful search", () => {
  const state = getSearchDisplayState(results("Batman"), "batman", "done");

  assert.equal(state.tmdbUnavailable, false);
  assert.equal(state.noResults, true);
});

test("every kind of result the panel draws counts as a match", () => {
  const empty = results("Dune");
  const lists = Object.keys(empty).filter((key) =>
    Array.isArray(empty[key as keyof SearchResults]),
  );
  assert.ok(lists.length === 12);
  for (const list of lists) {
    const state = getSearchDisplayState({ ...empty, [list]: [{ id: "1" }] }, "dune", "done");
    assert.equal(state.hasResults, true, list);
    assert.equal(state.noResults, false, list);
    // Big Picture asks for its own rows of these three.
    const elsewhere = ["music", "ebooks", "sports"].includes(list);
    assert.equal(state.hasTitleResults, !elsewhere, list);
  }
});

test("ignores results for a superseded query", () => {
  const state = getSearchDisplayState(results("Batman"), "superman", "done");
  assert.equal(state.currentResults, null);
  assert.equal(state.hasResults, false);
  assert.equal(state.noResults, false);
});

test("a standalone book, music or sports match replaces the loading state", () => {
  for (const source of ["music", "ebooks", "sports"]) {
    const query = "single source";
    const hit = { ...results(query), [source]: [{ id: "hit" }] };
    assert.equal(getSearchDisplayState(hit, query, "loading").hasResults, true);
    assert.equal(getSearchDisplayState(hit, query, "done").noResults, false);
  }
});
