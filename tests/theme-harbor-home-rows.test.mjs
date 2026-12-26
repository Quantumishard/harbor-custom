import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { JSDOM } from "jsdom";
import { createRoot } from "react-dom/client";
import * as homeCustomization from "../src/lib/home-customization.ts";
import * as rowShape from "../src/themes/harbor/row-shape.ts";
import { evaluateModule } from "./helpers/module-dom.ts";

// Home's rows with Harbor's row shapes. The real `customizable-rows.tsx`, `home-rows.tsx` and
// `spotlight-row.tsx` run; cards and Row are stubs that print what they were given.
const h = React.createElement;
const empty = () => null;

function harness() {
  const state = {
    harbor: true,
    settings: { hideUnreleased: false, posterDockMagnification: false },
    inLibrary: false,
  };
  const calls = { opened: [], toggled: [], built: [], spotlights: [], actions: new Map() };
  // A card counts its renders: a row that renders again draws its cards again.
  const PickCard = ({ meta }) => {
    calls.built.push(meta.id);
    return h("i", { "data-card": meta.id });
  };
  const TopRankCard = ({ meta, rank }) => h("u", { "data-rank": `${rank}:${meta.id}` });
  const HarborRankCard = ({ meta, place }) => h("s", { "data-place": `${place}:${meta.id}` });
  const SpotlightCard = ({ meta, actions }) => {
    calls.spotlights.push(meta.id);
    calls.actions.set(meta.id, actions);
    return h("b", {
      "data-spotlight": meta.id,
      "data-primary": actions?.primaryLabel,
      "data-save": actions?.saveLabel,
      "data-saved": String(actions?.saved),
    });
  };
  const view = {
    useViewActions: () => ({
      openGrid: empty,
      openMeta: (...args) => calls.opened.push(args),
    }),
  };
  const useHarborRows = () => state.harbor;
  const useSettings = () => ({ settings: state.settings });
  const spotlightRow = evaluateModule("src/themes/harbor/spotlight-row.tsx", {
    "@/lib/settings": { useSettings },
    "./harbor-spotlight-card": { HarborSpotlightCard: SpotlightCard },
    "./row-shape": rowShape,
    "./use-harbor-rows": { useHarborRows },
  });
  const homeRows = evaluateModule("src/themes/harbor/home-rows.tsx", {
    "@/lib/i18n": { useT: () => (key) => `[${key}]` },
    "@/lib/providers/tmdb": { useTmdbImdbId: (id) => (id.startsWith("tmdb:") ? "tt1" : null) },
    "@/lib/view": view,
    "@/lib/watchlist": {
      toggleWatchlist: (input) => calls.toggled.push(input),
      useInWatchlist: () => state.inLibrary,
    },
    "./harbor-spotlight-card": { HarborSpotlightCard: SpotlightCard },
    "./row-shape": rowShape,
    "./spotlight-row": spotlightRow,
    "./use-harbor-rows": { useHarborRows },
  });
  const rows = evaluateModule("src/views/home/customizable-rows.tsx", {
    "@/components/profiled": { Profiled: ({ children }) => children },
    "lucide-react": { ChevronRight: empty },
    "@/components/home-groups": { HomeGroups: empty },
    "@/components/lazy-mount": { LazyMount: ({ children }) => children },
    "@/lib/release-info": { releaseYear: () => Number.NaN },
    "@/components/pick-card": { PickCard },
    "@/components/row": {
      usePosterRow: () => ({ min: 144, shape: "portrait" }),
      Row: ({ children, min, shape, scrollKey }) =>
        h(
          "section",
          { "data-min": String(min), "data-shape": shape, "data-scroll": scrollKey },
          children,
        ),
    },
    "@/components/custom-sources-row": { CustomSourcesRow: empty },
    "@/components/streaming-rail": { StreamingRail: empty },
    "@/components/top-rank-card": { TopRankCard },
    "@/components/catalog/catalog-rows": {},
    "@/lib/platform": {
      isAndroid: () => false,
      isMobilePhoneLayout: () => false,
      isTvBuild: () => false,
    },
    "@/lib/scene/scene-page": { sceneHomeEnabled: () => false },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/home-customization": homeCustomization,
    "@/lib/view": view,
    "./row-controls": { RowControls: empty },
    "@/lib/playback-history": {},
    "@/lib/watched-title": { collapseWatchedKeys: (keys) => keys, isTitleWatched: () => false },
    "@/lib/settings": { useSettings },
    "@/themes/harbor/home-rows": homeRows,
    "@/themes/harbor/harbor-rank-card": { HarborRankCard, HARBOR_CHART_MIN: 192 },
  });
  return { state, calls, CustomizableRows: rows.CustomizableRows };
}

const metasFor = (key, n) =>
  Array.from({ length: n }, (_, i) => ({ id: `${key}-${i}`, type: "movie", name: `T${i}` }));
const rowOf = (key, n) => ({ key, name: key, metas: metasFor(key, n) });

async function withRows(run) {
  const dom = new JSDOM("<div id='app'></div>", { url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(dom.window.document.querySelector("#app"));
  try {
    await run({
      html: () => dom.window.document.querySelector("#app").innerHTML,
      count: (selector) => dom.window.document.querySelectorAll(selector).length,
      render: (element) => React.act(() => root.render(element)),
    });
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}

function props(rows, customization = {}) {
  return {
    rows,
    editMode: false,
    customization: { hidden: [], renamed: {}, ...customization },
    orderKeys: rows.map((row) => row.key),
    onMove: empty,
    onToggleHidden: empty,
    onRename: empty,
    onToggleNumerals: empty,
    onLoadMore: empty,
  };
}

// What a poster row of `n` titles renders today (before Harbor), as these stubs print it.
const shelfHtml = (key, n) =>
  `<div data-scroll-anchor="row:${key}"><section data-min="144" data-shape="portrait" data-scroll="home:${key}">` +
  metasFor(key, n)
    .map((m) => `<i data-card="${m.id}"></i>`)
    .join("") +
  "</section></div>";

test("a main row opens with a spotlight, another row stays a shelf", async () => {
  const { CustomizableRows } = harness();
  await withRows(async ({ render, count, html }) => {
    await render(h(CustomizableRows, props([rowOf("cm-trending-tv", 5)])));
    assert.equal(count("[data-spotlight]"), 1);
    assert.equal(count("[data-card]"), 4);
    assert.match(
      html(),
      /^<div data-scroll-anchor="row:cm-trending-tv"><section [^>]*><b data-spotlight="cm-trending-tv-0"/,
    );
    // The row keeps its scroll memory key.
    assert.match(html(), /data-scroll="home:cm-trending-tv"/);
    await render(h(CustomizableRows, props([rowOf("cm-action", 5)])));
    assert.equal(count("[data-spotlight]"), 0);
    assert.equal(html(), shelfHtml("cm-action", 5));
  });
});

test("with Harbor rows off, every row renders exactly as before", async () => {
  const { state, CustomizableRows } = harness();
  state.harbor = false;
  await withRows(async ({ render, count, html }) => {
    for (const key of ["cm-trending-tv", "cm-action", "pinned:anilist:trending"]) {
      await render(h(CustomizableRows, props([rowOf(key, 5)])));
      assert.equal(count("[data-spotlight]"), 0, key);
      assert.equal(html(), shelfHtml(key, 5), key);
    }
  });
});

test("with the poster dock on, a main row stays a shelf", async () => {
  const { state, CustomizableRows } = harness();
  state.settings.posterDockMagnification = true;
  await withRows(async ({ render, html }) => {
    await render(h(CustomizableRows, props([rowOf("tmdb-trending-movies", 5)])));
    assert.equal(html(), shelfHtml("tmdb-trending-movies", 5));
  });
});

test("a main row the user numbered gets no spotlight", async () => {
  const { CustomizableRows } = harness();
  await withRows(async ({ render, count, html }) => {
    // Under ten titles a numbered row is drawn as a plain row, as today.
    await render(
      h(CustomizableRows, props([rowOf("cm-trending-tv", 5)], { numerals: ["cm-trending-tv"] })),
    );
    assert.equal(count("[data-spotlight]"), 0);
    assert.equal(html(), shelfHtml("cm-trending-tv", 5));
  });
});

// A numbered row of 12 titles as it renders today, as these stubs print it.
const numberedHtml = (key) =>
  `<div data-scroll-anchor="row:${key}"><section data-min="180" data-shape="rank" data-scroll="home:${key}">` +
  metasFor(key, 10)
    .map((m, i) => `<u data-rank="${i + 1}:${m.id}"></u>`)
    .join("") +
  "</section></div>";

test("a numbered row uses Harbor's number card, places 1 to 10; other themes keep TopRankCard", async () => {
  const { state, CustomizableRows } = harness();
  await withRows(async ({ render, count, html }) => {
    for (const key of ["cm-trending-tv", "cm-action"]) {
      state.harbor = true;
      await render(h(CustomizableRows, props([rowOf(key, 12)], { numerals: [key] })));
      assert.equal(count("[data-spotlight]"), 0, key);
      assert.equal(count("[data-rank]"), 0, key);
      assert.equal(count("[data-place]"), 10, key);
      assert.match(html(), /data-min="192" data-shape="rank"/);
      assert.match(html(), new RegExp(`data-place="1:${key}-0"`));
      assert.match(html(), new RegExp(`data-place="10:${key}-9"`));
      state.harbor = false;
      await render(h(CustomizableRows, props([rowOf(key, 12)], { numerals: [key] })));
      assert.equal(html(), numberedHtml(key), key);
    }
  });
});

test("a main row with one title shows the spotlight alone; an empty one renders as today", async () => {
  const { CustomizableRows } = harness();
  await withRows(async ({ render, count, html }) => {
    await render(h(CustomizableRows, props([rowOf("simkl-trending", 1)])));
    assert.equal(count("[data-spotlight]"), 1);
    assert.equal(count("[data-card]"), 0);
    await render(h(CustomizableRows, props([rowOf("simkl-trending", 0)])));
    assert.equal(html(), shelfHtml("simkl-trending", 0));
  });
});

test("Home's spotlight carries the Home hero's Play and library save", async () => {
  const { state, calls, CustomizableRows } = harness();
  await withRows(async ({ render, html }) => {
    const row = {
      key: "tmdb-trending-movies",
      name: "x",
      metas: [
        {
          id: "tmdb:157336",
          type: "movie",
          name: "Interstellar",
          poster: "p.jpg",
          addonOrigin: "https://addon.example",
        },
        ...metasFor("tmdb-trending-movies", 2),
      ],
    };
    await render(h(CustomizableRows, props([row])));
    assert.match(html(), /data-primary="\[Play\]"/);
    assert.match(html(), /data-save="\[Save to library\]"/);
    assert.match(html(), /data-saved="false"/);
    const actions = calls.actions.get("tmdb:157336");
    actions.onPrimary();
    assert.deepEqual(calls.opened, [[row.metas[0]]]);
    actions.onToggleSave();
    assert.deepEqual(calls.toggled, [
      {
        id: "tmdb:157336",
        type: "movie",
        name: "Interstellar",
        poster: "p.jpg",
        imdbId: "tt1",
        addonOrigin: "https://addon.example",
        videos: undefined,
      },
    ]);
  });
  // In the library: the hero's label and state.
  state.inLibrary = true;
  await withRows(async ({ render, html }) => {
    await render(h(CustomizableRows, props([rowOf("trakt-recs-shows", 3)])));
    assert.match(html(), /data-save="\[In library\]"/);
    assert.match(html(), /data-saved="true"/);
  });
});

test("changing one row does not rebuild the other rows' cards or spotlights", async () => {
  const { calls, CustomizableRows } = harness();
  const rows = [
    rowOf("tmdb-trending-movies", 4),
    rowOf("cm-trending-tv", 4),
    rowOf("cm-action", 4),
  ];
  // Home passes stable props (memoised rows, useCallback handlers): only `rows` changes here.
  const base = props(rows);
  await withRows(async ({ render, count }) => {
    await render(h(CustomizableRows, base));
    assert.equal(count("[data-spotlight]"), 2);
    calls.built.length = 0;
    calls.spotlights.length = 0;
    await render(h(CustomizableRows, { ...base, rows: [{ ...rows[0] }, rows[1], rows[2]] }));
    assert.deepEqual(
      calls.built,
      ["tmdb-trending-movies-1", "tmdb-trending-movies-2", "tmdb-trending-movies-3"],
      "only the changed row builds its card elements",
    );
    assert.deepEqual(calls.spotlights, [], "no spotlight is drawn again");
  });
});
