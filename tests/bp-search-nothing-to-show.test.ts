// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as displayState from "../src/lib/search-display-state.ts";
import { hookHarness } from "./helpers/hook-harness.ts";

const LISTS =
  "people movies series liveTv anime manga music ebooks sports characters addonGroups addons";

/** Big Picture's search after everybody has answered, with one hit in one list. */
function found(list: string, installed: { music: boolean; ebook: boolean }) {
  const results = {
    query: "dune",
    topMatch: null,
    intent: null,
    ...Object.fromEntries(
      LISTS.split(" ").map((name) => [name, name === list ? [{ id: "1" }] : []]),
    ),
  };
  const search = hookHarness("src/views/big-picture/use-bp-search.ts", "useBpSearch", {
    "@/lib/search-context": {
      useSearch: () => ({
        query: "dune",
        results,
        addonQueries: [],
        status: "done",
        setAiHold() {},
      }),
    },
    "@/lib/search-display-state": displayState,
    "@/lib/search-top-match": { matchPersonForQuery: () => null },
    "@/lib/settings": {
      useSettings: () => ({ settings: { hideContent: {}, mangaEnabled: true } }),
    },
    "@/lib/features/install": {
      useInstallFeatures: () => ({ manga: true, ...installed }),
      useInstallFeaturesReady: () => true,
    },
    "@/lib/iptv/playlists-store": { usePlaylists: () => [] },
    "@/lib/parental": { useParental: () => ({ hiddenTabs: {} }) },
    "@/lib/i18n": { useUiLanguage: () => "en" },
    "@/components/search/use-collection-hits": { useCollectionHits: () => [] },
    "./bp-i18n": { useBpT: () => (text: string) => text },
  }).render("all");
  assert.equal(search.noResults, !search.hasResults);
  return { says: search.hasResults, shows: search.total > 0 };
}

test("the TV search says that it found something only when it has a row for it", () => {
  const all = { music: true, ebook: true };
  const none = { music: false, ebook: false };
  assert.deepEqual(found("music", all), { says: true, shows: true });
  assert.deepEqual(found("ebooks", all), { says: true, shows: true });
  assert.deepEqual(found("music", none), { says: false, shows: false });
  assert.deepEqual(found("ebooks", none), { says: false, shows: false });
  assert.deepEqual(found("sports", all), { says: false, shows: false });
  assert.deepEqual(found("movies", none), { says: true, shows: true });
});
