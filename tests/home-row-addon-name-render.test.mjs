import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import * as homeCustomization from "../src/lib/home-customization.ts";

const empty = () => null;

function loadRows(scene) {
  const mocks = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/scene/scene-page": { sceneHomeEnabled: () => !!scene },
    "@/components/catalog/catalog-rows": { CatalogScene: scene },
    "@/components/profiled": { Profiled: ({ children }) => children },
    "lucide-react": { ChevronRight: empty },
    "@/components/home-groups": { HomeGroups: empty },
    "@/components/lazy-mount": { LazyMount: ({ children }) => children },
    "@/lib/release-info": {},
    "@/components/pick-card": { PickCard: empty },
    "@/components/row": {
      usePosterRow: () => ({ min: 144, shape: "portrait" }),
      Row: ({ title, titleExtra }) =>
        React.createElement("h3", { "data-row-title": "" }, title, titleExtra),
    },
    "@/components/custom-sources-row": {},
    "@/components/top-rank-card": {},
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/home-customization": homeCustomization,
    "@/lib/platform": {
      isMobilePhoneLayout: () => false,
      isAndroid: () => false,
      isWebOsTv: () => !!scene,
      isTvBuild: () => !!scene,
    },
    "@/lib/view": { useViewActions: () => ({ openGrid: empty }) },
    "./row-controls": { RowControls: empty },
    "@/lib/watched-title": { collapseWatchedKeys: (keys) => keys },
    "@/lib/settings": { useSettings: () => ({ settings: { hideUnreleased: false } }) },
    // Harbor's row shapes off: these rows render as in every other theme.
    "@/themes/harbor/home-rows": {
      useHarborHomeRow: () => ({ spotlight: false, numberCard: false }),
      withHomeSpotlight: (_on, metas, card) => metas.map(card),
    },
    "@/themes/harbor/harbor-rank-card": {},
  };
  const code = ts.transpileModule(
    readFileSync(new URL("../src/views/home/customizable-rows.tsx", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText;
  const exports = {};
  new Function("require", "exports", code)((name) => mocks[name] ?? {}, exports);
  return exports.CustomizableRows;
}

const rows = [
  {
    key: "org.example-movie-top",
    name: "Top picks",
    addonName: "Example Catalogs",
    metas: [{ id: "tt1", name: "One" }],
    fetcher: async () => [],
  },
  {
    key: "org.example-movie-short",
    name: "Short list",
    addonName: "Example Catalogs",
    metas: [{ id: "tt2", name: "Two" }],
  },
  { key: "tmdb-popular-movies", name: "Popular Movies", metas: [{ id: "tt9", name: "Nine" }] },
];

async function titles(customization, editMode = false, scene, input = rows) {
  const dom = new JSDOM("<div id='app'></div>", { url: "http://localhost/" });
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(document.querySelector("#app"));
  try {
    await React.act(() =>
      root.render(
        React.createElement(loadRows(scene), {
          rows: input,
          editMode,
          customization: { hidden: [], renamed: {}, ...customization },
          orderKeys: input.map((row) => row.key),
          onMove: empty,
          onToggleHidden: empty,
          onRename: empty,
          onToggleNumerals: empty,
          onLoadMore: empty,
        }),
      ),
    );
    return [...document.querySelectorAll("[data-row-title]")].map((el) => ({
      text: el.textContent,
      addon: el.querySelector("[data-row-addon]")?.textContent ?? null,
    }));
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}

test("Home shows no addon name while the switch is off", async () => {
  const shown = await titles({});
  assert.deepEqual(
    shown.map((row) => row.addon),
    [null, null, null],
  );
});

test("with the switch on, each addon row names its addon and Harbor's own rows do not", async () => {
  const shown = await titles({ addonNames: true });
  assert.deepEqual(
    shown.map((row) => row.addon),
    ["Example Catalogs", "Example Catalogs", null],
  );
  assert.ok(shown[0].text.startsWith("Top picks"), "the title still comes first");
  assert.equal(shown[2].text, "Popular Movies");
});

test("while Home is being edited the addon names show even with the switch off", async () => {
  const shown = await titles({}, true);
  assert.deepEqual(
    shown.map((row) => row.addon),
    ["Example Catalogs", "Example Catalogs", null],
  );
});

function loadBar() {
  const mocks = {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { ListPlus: empty, RotateCcw: empty, Plus: empty, SlidersHorizontal: empty },
    "@/components/icons/pencil-outline": { PencilOutlineIcon: empty },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/section-back": { useSectionBack: empty },
  };
  const code = ts.transpileModule(
    readFileSync(new URL("../src/views/home/customize-bar.tsx", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
  ).outputText;
  const exports = {};
  new Function("require", "exports", code)((name) => mocks[name] ?? {}, exports);
  return exports.CustomizeBar;
}

test("the Options menu of Home's customize bar holds the switch and flips it", async () => {
  const dom = new JSDOM("<div id='app'></div>", { url: "http://localhost/" });
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(document.querySelector("#app"));
  let flips = 0;
  const button = (label) =>
    [...document.querySelectorAll("button")].find((el) => el.textContent === label);
  try {
    await React.act(() =>
      root.render(
        React.createElement(loadBar(), {
          editMode: true,
          customization: homeCustomization.resetHomeRows(),
          onToggleEdit: empty,
          onReset: empty,
          onTogglePlaySquare: empty,
          onToggleMoreInfo: empty,
          onToggleAddonNames: () => flips++,
        }),
      ),
    );
    assert.equal(button("Show addon names"), undefined, "the menu starts closed");
    await React.act(() => button("Options").click());
    const toggle = button("Show addon names");
    assert.ok(toggle, "the Options menu lists the switch");
    await React.act(() => toggle.click());
    assert.equal(flips, 1);
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
});

test("Standard Home keeps shared titles, actions, group boundaries and native fallback in the TV scene", async () => {
  const customization = { addonNames: true };
  const input = [
    rows[0],
    { key: "groups", name: "Groups", metas: [], libraryGroups: [] },
    ...rows.slice(1),
  ];
  const original = await titles(customization);
  const batches = [];
  function Scene({ catalog, rows: group }) {
    assert.equal(catalog, "standard-home");
    batches.push(group.map(({ row }) => row.key));
    for (const shelf of group)
      assert.equal(typeof shelf.viewAll === "function", shelf.row.key === rows[0].key);
    return group.map(({ row, header }) =>
      React.createElement("h3", { key: row.key, "data-row-title": "" }, header),
    );
  }
  assert.deepEqual(await titles(customization, false, Scene, input), original);
  assert.deepEqual(batches, [[rows[0].key], [rows[1].key, rows[2].key]]);
  assert.deepEqual(
    await titles(customization, false, ({ fallback }) => fallback(), input),
    original,
  );
  assert.deepEqual(await titles(customization, true, Scene), original);
  assert.equal(batches.length, 2);
});
