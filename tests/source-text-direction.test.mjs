import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const TEXT = "A film about sand.";
const LENGTH = "152 min";
const META = { id: "tt1", type: "movie", name: "Dune", runtime: LENGTH, description: TEXT };
const nothing = new Proxy(
  {},
  {
    get: (_, key) =>
      key === "__esModule" ? true : String(key).startsWith("use") ? () => ({}) : () => null,
  },
);
const load = (file) => {
  const mocks = {
    "@/components/facts": evaluateModule("src/components/facts.tsx", {}),
    "@/lib/hero-mute": {
      getHeroMuted: () => true,
      subscribeHeroMuted: () => () => {},
      syncHeroMutedFromSetting() {},
    },
    "@/lib/logo": { peekCachedLogo: () => null, resolveLogo: async () => null },
    "@/lib/trailer": {
      fetchFirstTrailer: async () => null,
      prefetchTrailer() {},
      resolveTrailerQuality: () => null,
    },
    "@/lib/trailer-resolver": { resolveTrailerCandidates: async () => [] },
    "./result-list": { ResultList: ({ children }) => children },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/imdb-rating": { useImdbRating: () => null },
    "@/lib/providers/omdb": { useOmdbScores: () => null, omdbPrefetch() {} },
    "@/lib/providers/tmdb": {
      tmdbImdbCached: () => null,
      tmdbImdbId: async () => null,
      tmdbLogo: async () => null,
      tmdbMovieImages: async () => null,
      useTmdbImdbId: () => null,
    },
    "@/lib/cinemeta": { meta: async () => null, narrowMediaType: () => "movie" },
    "@/lib/settings": { useSettings: () => ({ settings: {} }) },
    "@/lib/title-logo": { useTitleLogo: () => null },
    "@/lib/use-localized-overview": { useLocalizedOverview: () => TEXT },
    "@/lib/visibility": { observe: () => () => {}, usePageVisible: () => true },
  };
  return evaluateModule(
    file,
    new Proxy(mocks, { has: () => true, get: (own, key) => own[key] ?? nothing }),
  );
};

const PLACES = [
  ["src/views/detail/synopsis.tsx", "Synopsis", { text: TEXT }],
  ["src/components/hero.tsx", "Hero", { meta: META }, true],
  ["src/components/cinema-hero.tsx", "CinemaHero", { slides: [META] }, true],
  ["src/components/feed-hero.tsx", "FeedHero", { item: { meta: META, tag: "New" } }, true],
  ["src/components/featured-banner/side-panel.tsx", "SidePanel", { meta: META }],
  ["src/components/hover-preview/block.tsx", "PreviewBlock", { data: { meta: META } }],
  ["src/components/search/top-match.tsx", "TopMatch", { match: { kind: "movie", meta: META } }],
  ["src/components/search/meta-list.tsx", "MetaList", { items: [META] }],
  [
    "src/components/search/ai-search/ai-result-list.tsx",
    "AiResultList",
    { results: [{ meta: META }] },
  ],
];

test("a text that comes from a source reads in its own direction", async (t) => {
  for (const [file, name, props, hasLength] of PLACES) {
    await t.test(name, async () => {
      await withDomPage(async (page) => {
        globalThis.IntersectionObserver = globalThis.ResizeObserver = class {
          observe() {}
          disconnect() {}
        };
        await page.render(h(load(file)[name], props));
        const holder = (text) =>
          [...page.document.querySelectorAll("*")].find(
            (el) => el.childNodes.length === 1 && el.firstChild.nodeValue === text,
          );
        // On the element that cuts the text, so that the dots of a long one stand at its end too.
        assert.equal(holder(TEXT)?.dir, "auto");
        if (hasLength) assert.equal(holder(LENGTH)?.tagName, "BDI");
      });
    });
  }
});
