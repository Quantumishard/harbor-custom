import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { JSDOM } from "jsdom";
import { createRoot } from "react-dom/client";
import { evaluateModule } from "./helpers/module-dom.ts";
import * as chosenParts from "../src/lib/chosen.ts";
import * as catalogRuns from "../src/components/catalog/catalog-runs.ts";

// The numbered rows of Movies and Shows (`variant: "rank"`) and of the service pages: Harbor's
// number card while Harbor rows are on, TopRankCard exactly as before otherwise.
const h = React.createElement;
const empty = () => null;

const TopRankCard = ({ meta, rank }) => h("u", { "data-rank": `${rank}:${meta.id}` });
const HarborRankCard = ({ meta, place }) => h("s", { "data-place": `${place}:${meta.id}` });
const PickCard = ({ meta }) => h("i", { "data-card": meta.id });
const Row = ({ children, min, shape, title }) =>
  h(
    "section",
    { "data-min": String(min), "data-shape": String(shape), "data-title": String(title) },
    children,
  );

const state = { harbor: true };
// Like the real hook: kid rows (the `kids` prop) never get Harbor's cards.
const useHarborRows = (opts) => state.harbor && !opts?.kids;
const harborMocks = {
  "./catalog-runs": catalogRuns,
  "@/themes/harbor/use-harbor-rows": { useHarborRows },
  "@/themes/harbor/harbor-rank-card": { HarborRankCard, HARBOR_CHART_MIN: 192 },
};

const metas = (prefix, n) =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, type: "movie", name: `T${i}` }));

async function withPage(run) {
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

function catalogRows(file = "src/components/catalog/catalog-rows.tsx") {
  return evaluateModule(file, {
    "lucide-react": { ChevronRight: empty },
    "./catalog-faces": {},
    "@/lib/context-menu": {},
    "@/lib/card-anime": {},
    "@/lib/cinemeta": {},
    "@/views/home/scene-home": { sceneHomeEnabled: () => false },
    "@/views/home/scene-model": {},
    "@/components/lazy-mount": { LazyMount: ({ children }) => children },
    "@/components/pick-card": { PickCard },
    "@/components/top-rank-card": { TopRankCard },
    "@/components/row": { Row, usePosterRow: () => ({ min: 148, shape: "portrait" }) },
    "@/views/home/row-controls": { RowControls: empty },
    "@/lib/anime-hide": { useHideAnimeRows: (rows) => rows },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/page-rows": {
      applyPageRows: (rows) => rows,
      movePageRow: empty,
      orderedRowKeys: (keys) => keys,
      renamePageRow: empty,
      togglePageRowHidden: empty,
    },
    "@/lib/view": { useViewActions: () => ({ openGrid: empty }) },
    ...harborMocks,
  }).CatalogRows;
}

const catalogProps = (kids = false) => ({
  rows: [{ key: "trending", title: "Trending", metas: metas("tt", 12), variant: "rank" }],
  editMode: false,
  custom: { hidden: [], renamed: {} },
  onPersist: empty,
  scrollPrefix: "movies",
  onLoadMore: empty,
  kids,
});

// Movies' Top 10 row as it renders today, as these stubs print it.
const catalogTop10Html =
  '<div data-scroll-anchor="row:trending"><section data-min="216" data-shape="rank" data-title="[object Object]">' +
  metas("tt", 10)
    .map((m, i) => `<u data-rank="${i + 1}:${m.id}"></u>`)
    .join("") +
  "</section></div>";

test("Movies and Shows: a Top 10 row uses Harbor's number card, places 1 to 10", async () => {
  state.harbor = true;
  const CatalogRows = catalogRows();
  await withPage(async ({ render, count, html }) => {
    await render(h(CatalogRows, catalogProps()));
    assert.equal(count("[data-rank]"), 0);
    assert.equal(count("[data-place]"), 10);
    assert.match(html(), /data-min="192" data-shape="rank"/);
    assert.match(html(), /data-place="1:tt1"/);
    assert.match(html(), /data-place="10:tt10"/);
  });
});

test("Movies and Shows: other themes and kid rows keep TopRankCard exactly", async () => {
  const CatalogRows = catalogRows();
  await withPage(async ({ render, count, html }) => {
    state.harbor = false;
    await render(h(CatalogRows, catalogProps()));
    assert.equal(html(), catalogTop10Html);
    // A kid row with Harbor on: TopRankCard, never Harbor's card.
    state.harbor = true;
    await render(h(CatalogRows, catalogProps(true)));
    assert.equal(count("[data-place]"), 0);
    assert.equal(count("[data-rank]"), 10);
    assert.match(html(), /data-min="216" data-shape="rank"/);
  });
});

function serviceView(file = "src/views/service.tsx", bucket) {
  return evaluateModule(file, {
    "lucide-react": { ChevronLeft: empty, ChevronRight: empty, SlidersHorizontal: empty },
    "@/components/back-to-top": { BackToTop: empty },
    "@/components/pick-card": { PickCard },
    "@/components/row": { Row, usePosterRow: () => ({ min: 144, shape: "portrait" }) },
    "@/components/service-logo": { ServiceLogo: empty },
    "@/components/top-rank-card": { TopRankCard },
    "@/lib/providers/streaming": { SERVICES: { netflix: { name: "Netflix", tint: "#e50914" } } },
    "@/lib/providers/service-catalog": {
      CATEGORIES: [
        {
          id: "all",
          label: "All",
          fetchMovies: true,
          fetchTv: true,
          movieGenres: [],
          tvGenres: [],
        },
      ],
    },
    "@/lib/providers/use-service-catalog": {
      useServiceCatalog: () => ({ bucket, metas: [], loading: false, loadMore: empty }),
    },
    "@/lib/settings": {
      useSettings: () => ({ settings: { posterScale: 1, region: "US", tmdbKey: "k" } }),
    },
    "@/lib/view": { useScrollMemory: empty },
    "@/lib/chosen": chosenParts,
    "@/lib/i18n": { useT: () => (key, vars) => (vars ? `${key}|${vars.name}` : key) },
    ...harborMocks,
  }).ServiceView;
}

async function renderService(ServiceView, run) {
  const g = globalThis;
  const previousObserver = g.ResizeObserver;
  g.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  try {
    await withPage(async (page) => {
      globalThis.window.HTMLElement.prototype.scrollBy = () => {};
      await page.render(h(ServiceView, { service: "netflix" }));
      await run(page);
    });
  } finally {
    g.ResizeObserver = previousObserver;
  }
}

const serviceBucket = { movies: metas("m", 12), series: metas("s", 11) };

test("service pages: both Top 10 rows use Harbor's number card", async () => {
  state.harbor = true;
  await renderService(serviceView(undefined, serviceBucket), async ({ count, html }) => {
    assert.equal(count("[data-rank]"), 0);
    assert.equal(count("[data-place]"), 20);
    assert.match(html(), /data-place="10:m10"/);
    assert.match(html(), /data-place="10:s10"/);
    assert.equal((html().match(/data-min="192" data-shape="rank"/g) ?? []).length, 2);
    // The rest stay poster shelves.
    assert.equal(count("[data-card]"), 3);
  });
});

test("service pages: other themes keep TopRankCard", async () => {
  state.harbor = false;
  await renderService(serviceView(undefined, serviceBucket), async ({ count, html }) => {
    assert.equal(count("[data-place]"), 0);
    assert.equal(count("[data-rank]"), 20);
    assert.equal((html().match(/data-min="180" data-shape="rank"/g) ?? []).length, 2);
  });
  state.harbor = true;
});
