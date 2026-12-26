import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
const load = (file, mocks) =>
  evaluateModule(
    file,
    new Proxy(mocks, { has: () => true, get: (own, key) => own[key] ?? nothing }),
  );
const never = () => new Promise(() => {});
const SOURCE = { id: "s", title: "Row", provider: "tmdb", tmdbSourceType: "COMPANY" };
const FOLDER = { id: "f", title: "Folder", sources: [SOURCE], nativeSources: [SOURCE] };

const ROWS = [
  [
    "src/views/filter/rail-section.tsx",
    "RailSection",
    { filter: { mediaType: "movie" }, rail: { id: "r", title: "Row", kicker: "", params: {} } },
  ],
  [
    "src/views/filter/topic-section.tsx",
    "TopicSection",
    { mediaType: "movie", topic: { id: "t", title: "Row", kicker: "", keywords: [] } },
  ],
  [
    "src/views/filter/spotlight-section.tsx",
    "SpotlightSection",
    { mediaType: "movie", genreId: 1, spotlight: { name: "Ann", sub: "Director" } },
  ],
  [
    "src/views/filter/country-canon.tsx",
    "CountryCanon",
    { name: "Japan", mediaType: "movie", titles: null },
  ],
  ["src/views/folder-hub.tsx", "FolderHubView", { folder: FOLDER }],
];

/** The boxes a row shows while its titles are on the way, drawn with the row's own loading card. */
async function loadingBoxes(file, name, props, settings) {
  const useSettings = () => ({
    settings: { tmdbKey: "key", homeRows: {}, posterRadius: 12, ...settings },
  });
  const { RowSkeletonCard, usePosterRow } = load("src/components/row.tsx", {
    "@/lib/settings": { useSettings },
  });
  const own = load(file, {
    "@/components/row": {
      Row: ({ children }) => h("div", { id: "row" }, children),
      RowSkeletonCard,
      usePosterRow,
    },
    "@/lib/auth": { useAuth: () => ({ authKey: null }) },
    "@/lib/custom-sources": {
      folderLayout: () => "CLASSIC",
      tmdbSourceParams: () => ({}),
      updateSourceFolder: () => {},
    },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/providers/tmdb": {
      tmdbDiscover: never,
      tmdbPerson: never,
      tmdbPersonIdByName: never,
      tmdbResolveKeywordIds: never,
    },
    "@/lib/settings": { useSettings },
    "@/lib/view": {
      useScrollMemory: () => ({ current: null }),
      useView: () => ({ goBack() {}, openGrid() {}, openPerson() {} }),
    },
    "./spotlight-gate": { SpotlightGateContext: React.createContext({ ready: false }) },
  });
  assert.ok(own[name], `${file} has no ${name}`);
  let boxes = [];
  await withDomPage(async (page) => {
    globalThis.IntersectionObserver = class {
      observe() {}
      disconnect() {}
    };
    await page.render(h(own[name], props));
    boxes = [...page.document.querySelectorAll("#row > :not(button)")].map((box) => ({
      art: !!box.querySelector("[class*='aspect-']"),
      caption: box.children.length > 1,
    }));
  });
  return boxes;
}

test("a row that loads keeps the room of the lines under its posters", async (t) => {
  for (const [file, name, props] of ROWS) {
    await t.test(name, async () => {
      for (const [settings, caption] of [
        [{}, true],
        [{ hidePosterTitles: true }, false],
        [{ rowCardStyle: "tv" }, false],
      ]) {
        const boxes = await loadingBoxes(file, name, props, settings);
        assert.ok(boxes.length >= 6, `${boxes.length} boxes`);
        for (const box of boxes) assert.deepEqual(box, { art: true, caption });
      }
    });
  }
});
