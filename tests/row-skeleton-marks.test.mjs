import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { evaluateModule } from "./helpers/module-dom.ts";
import * as chosenParts from "../src/lib/chosen.ts";

// Row's placeholder for a cell that has not mounted its card names its poster box (with the
// row's shape) and its caption box, so a theme's stylesheet can size them without knowing
// Row's utility classes. Nothing else about the placeholder changes.
function loadRow(settings) {
  const mocks = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/poster-dock": { resetPosterDock: () => {}, updatePosterDock: () => {} },
    "@/lib/visibility": { observeResize: () => () => {}, observeWithin: () => () => {} },
    "@/lib/platform": { isMobilePhoneLayout: () => false, isTvBuild: () => false },
    "@/lib/scroll-activity": { isScrollActive: () => false },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/i18n": { useT: () => (s) => s, useUiLanguage: () => "en", isRtl: () => false },
    "@/lib/view": {
      useViewActions: () => ({ rememberRowScroll: () => {}, recallRowScroll: () => null }),
    },
    "lucide-react": { ChevronLeft: () => null, ChevronRight: () => null },
    "./nav-arrow": { NavChevron: () => null },
    "./shelf-heading": { ShelfHeading: () => null },
  };
  const code = ts.transpileModule(
    readFileSync(new URL("../src/components/row.tsx", import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", code)((name) => mocks[name] ?? {}, exports);
  return exports;
}

async function rendered(settingsPatch, element, read) {
  const dom = new JSDOM("<div id='app'></div>", { url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    getComputedStyle: globalThis.getComputedStyle,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ gridAutoColumns: undefined }),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const row = loadRow({
    posterRadius: 12,
    hidePosterTitles: false,
    posterScale: 1,
    rowTitleScale: 1,
    cardTitleScale: 1,
    rowCardStyle: "poster",
    posterBackdropExpansion: false,
    posterDockMagnification: false,
    ...settingsPatch,
  });
  const root = createRoot(dom.window.document.querySelector("#app"));
  try {
    await React.act(() => root.render(element(row)));
    return read(dom.window.document.querySelector("#app"));
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}

const placeholder = (shape, settingsPatch) =>
  rendered(
    settingsPatch,
    ({ RowSkeletonCard }) => React.createElement(RowSkeletonCard, { shape }),
    (app) => {
      const art = app.querySelector("[data-row-skeleton-art]");
      const caption = app.querySelector("[data-row-skeleton-caption]");
      return {
        art: art ? art.getAttribute("data-row-skeleton-art") : "none",
        // The caption box follows the poster box directly (the stylesheet's sibling rule).
        captionAfterArt: !!caption && art?.nextElementSibling === caption,
        caption: !!caption,
      };
    },
  );

test("a poster placeholder names its poster box with the row's shape and its caption box", async () => {
  assert.deepEqual(await placeholder("portrait"), {
    art: "portrait",
    captionAfterArt: true,
    caption: true,
  });
  assert.deepEqual(await placeholder("square"), {
    art: "square",
    captionAfterArt: true,
    caption: true,
  });
  assert.deepEqual(await placeholder("landscape"), {
    art: "landscape",
    captionAfterArt: false,
    caption: false,
  });
  assert.deepEqual(await placeholder("portrait", { hidePosterTitles: true }), {
    art: "portrait",
    captionAfterArt: false,
    caption: false,
  });
});

test("a number-row placeholder is marked as rank; other shapes carry no mark", async () => {
  assert.deepEqual(await placeholder("rank"), {
    art: "rank",
    captionAfterArt: false,
    caption: false,
  });
  for (const shape of ["service", "tile", "cta"]) {
    assert.deepEqual(
      await placeholder(shape),
      { art: "none", captionAfterArt: false, caption: false },
      shape,
    );
  }
});

test("with poster titles hidden a number-row placeholder says that it has no caption", async () => {
  const bare = (shape, hidePosterTitles) =>
    rendered(
      { hidePosterTitles },
      ({ RowSkeletonCard }) => React.createElement(RowSkeletonCard, { shape }),
      (app) => !!app.querySelector("[data-row-skeleton-art='rank'][data-row-skeleton-bare]"),
    );
  assert.equal(await bare("rank", true), true);
  assert.equal(await bare("rank", false), false);
  assert.equal(await bare("portrait", true), false);
});

// Row's track: which rows hold poster cards, and the card title scale, for the same stylesheet.
const PosterLike = Object.assign(
  React.memo(() => null),
  { isPosterCard: true },
);
const Other = () => null;
const track = (children, settingsPatch) =>
  rendered(
    settingsPatch,
    (row) => React.createElement(row.Row, { title: "Airing Now" }, children(row)),
    (app) => {
      const el = app.querySelector(".harbor-row-track");
      return {
        posterCards: el.hasAttribute("data-row-poster-cards"),
        titleScale: el.style.getPropertyValue("--card-title-scale"),
      };
    },
  );
const h = React.createElement;

test("a row marks its track when any child is a poster card or a poster placeholder", async () => {
  const marked = async (children) => (await track(children)).posterCards;
  assert.equal(await marked(() => [h(PosterLike, { key: "a" })]), true);
  // A main row opens with the large title; the filter page nests its lists.
  assert.equal(await marked(() => [h(Other, { key: "s" }), h(PosterLike, { key: "a" })]), true);
  assert.equal(
    await marked(() => [null, [h(Other, { key: "s" }), h(PosterLike, { key: "a" })]]),
    true,
  );
  assert.equal(await marked(() => h(PosterLike)), true);
  assert.equal(
    await marked(({ RowSkeletonCard }) => [h(RowSkeletonCard, { key: "a", shape: "portrait" })]),
    true,
  );
});

test("a row of other cards has no mark", async () => {
  const marked = async (children) => (await track(children)).posterCards;
  assert.equal(
    await marked(() => [
      h(Other, { key: "a" }),
      h("div", { key: "b" }),
      h("div", { key: "c" }, h(Other), "x"),
      null,
      "x",
    ]),
    false,
  );
  assert.equal(await marked(() => []), false);
});

test("a row marks its track for poster cards that sit in a wrapper", async () => {
  const marked = (rowOf) =>
    rendered({}, rowOf, (app) =>
      app.querySelector(".harbor-row-track").hasAttribute("data-row-poster-cards"),
    );
  const i18n = { useT: () => (key) => key, useUiLanguage: () => "en" };
  // Discover's curated lists: a plain element around the card and its badge.
  const list = { id: "l", title: "List", head: ["a", "b"] };
  assert.equal(
    await marked((row) =>
      h(
        evaluateModule("src/components/curated-list-row.tsx", {
          "@/assets/awards/nyt-logo.svg": {},
          "@/components/curated-card-badge": { CuratedCardBadge: Other },
          "@/components/pick-card": { PickCard: PosterLike },
          "@/lib/chosen": chosenParts,
          "@/lib/i18n": i18n,
          "@/lib/curated/registry": {
            cardBadge: () => null,
            curatedList: () => list,
            itemMeta: (_list, item) => ({ id: item }),
          },
          "@/lib/view": { useView: () => ({ openCuratedList: () => {} }) },
          "./feed-shelf": { FeedShelf: ({ fallback }) => fallback() },
          "./row": row,
        }).CuratedListRow,
        { listId: "l" },
      ),
    ),
    true,
  );
  // A studio's or service's page: cards with a line of their own under the poster card.
  const titles = [1, 2, 3].map((tmdbId) => ({
    tmdbId,
    meta: { id: `tmdb:movie:${tmdbId}` },
    revenue: 1e6,
    episodes: 1,
    seasons: 1,
  }));
  const stats = { grossing: titles, longest: titles, franchises: titles };
  const rail = (name) =>
    marked((row) =>
      h(
        evaluateModule("src/views/filter/brand-rails.tsx", {
          "@/lib/session-state": {},
          "@/components/collection-card": { CollectionCard: Other },
          "@/components/pick-card": { PickCard: PosterLike },
          "@/components/row": row,
          "@/lib/chosen": chosenParts,
          "@/lib/i18n": i18n,
          "@/lib/providers/tmdb/browse-kind": {},
          "./browsed": {},
          "./filter-key": { filterKey: () => "studio" },
          "./rail-section": {},
        })[name],
        { stats, filter: { name: "Studio" } },
      ),
    );
  assert.equal(await rail("BoxOfficeRail"), true);
  assert.equal(await rail("LongestRunningRail"), true);
  assert.equal(await rail("FranchisesRail"), false);
});

test("a row's track carries the card title scale of the settings", async () => {
  const scale = async (cardTitleScale) =>
    (await track(() => [h(PosterLike, { key: "a" })], { cardTitleScale })).titleScale;
  assert.equal(await scale(1), "1");
  assert.equal(await scale(1.3), "1.3");
});
