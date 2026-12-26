import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { act, type FC, type ReactElement } from "react";
import ts from "typescript";
import type { SearchPerson, SearchResults } from "../src/lib/search.ts";
import * as displayState from "../src/lib/search-display-state.ts";
import * as topMatch from "../src/lib/search-top-match.ts";

const dom = new JSDOM('<div id="app"></div>');
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { useHeldResults } = await import("../src/components/search/use-held-results.ts");

const found = (query: string, topMatchPending: boolean) =>
  ({ query, topMatchPending }) as SearchResults;

function app(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  dom.window.setTimeout = setTimeout as unknown as typeof dom.window.setTimeout;
  dom.window.clearTimeout = clearTimeout as unknown as typeof dom.window.clearTimeout;
  const root = createRoot(dom.window.document.querySelector("#app")!);
  t.after(() => act(async () => root.unmount()));
  return {
    draw: (element: ReactElement) => act(async () => root.render(element)),
    wait: (ms: number) => act(async () => t.mock.timers.tick(ms)),
  };
}

async function mount(t: TestContext) {
  const { draw, wait } = app(t);
  let shown: SearchResults | null = null;
  function Shown(props: { results: SearchResults | null; taken: boolean }) {
    shown = useHeldResults(props.results, props.taken);
    return null;
  }
  return {
    shown: () => shown,
    show: (results: SearchResults | null, taken = false) =>
      draw(<Shown results={results} taken={taken} />),
    wait,
  };
}

/** The real panel. What it draws from other files is an empty tag with the name of that part. */
function mountPanel(t: TestContext) {
  const require = createRequire(import.meta.url);
  const parts = new Proxy({} as Record<string, FC>, {
    get: (_, name) => () => <i data-part={String(name)} />,
  });
  const search = {
    open: true,
    query: "",
    results: null as SearchResults | null,
    status: "loading",
  };
  const modules: Record<string, unknown> = {
    react: require("react"),
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react-dom": require("react-dom"),
    "./use-held-results": { useHeldResults },
    "@/lib/search-display-state": displayState,
    "@/lib/search-top-match": topMatch,
    "@/lib/search-context": { useSearch: () => ({ ...search, setAiHold: () => {} }) },
    "@/lib/view": { useView: () => ({ topPath: "home" }) },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/keyboard-navigation": { tvFocus: () => {} },
    "@/lib/back-intercept": { pushBackHandler: () => () => {} },
    "@/lib/platform": { isMobilePhoneLayout: () => false },
    "./result-list": {
      RestoringResults: ({ children }: { children: ReactElement }) => children,
    },
    "@/lib/anime-detect": { warmAnimeResolution: () => {} },
    "@/lib/profiles": { useProfiles: () => ({ activeProfile: null }) },
    "@/lib/settings": { useSettings: () => ({ settings: { aiSearchKey: "", aiGroqKey: "" } }) },
    "@/lib/features/install": {
      useInstallFeatures: () => ({}),
      useInstallFeaturesReady: () => true,
    },
    "@/lib/use-exit-presence": { useExitPresence: () => ({ mounted: true, closing: false }) },
    "@/lib/use-window-fullscreen": { useWindowFullscreen: () => false },
    "@/lib/torrent/magnet": { isMagnetInput: () => false, isDirectVideoUrl: () => false },
    "@/lib/ai-models": { providerTabFor: () => null },
    "./use-collection-hits": { useCollectionHits: () => [], collectionForTitle: () => null },
  };
  const file = new URL("../src/components/search/search-overlay.tsx", import.meta.url);
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {} as { SearchOverlay: FC };
  new Function("require", "exports", code)((name: string) => modules[name] ?? parts, exports);
  const { draw, wait } = app(t);
  const page = dom.window.document;
  return {
    wait,
    show: (results: SearchResults) => {
      Object.assign(search, { query: results.query, results });
      return draw(<exports.SearchOverlay />);
    },
    has: (part: string) => !!page.querySelector(`[data-part="${part}"]`),
    /** Whether something without words stands above the lists. */
    room: () => {
      const list = page.querySelector('[data-part="MetaList"]')!;
      const above = dom.window.Node.DOCUMENT_POSITION_PRECEDING;
      return [...page.querySelectorAll("[aria-hidden]")].some(
        (el) => list.compareDocumentPosition(el) & above,
      );
    },
  };
}

const dune = (topMatchPending: boolean, more: Partial<SearchResults> = {}): SearchResults => ({
  query: "dune",
  topMatchPending,
  topMatch: null,
  intent: null,
  people: [],
  movies: [{ id: "tt1160419", type: "movie", name: "Dune" }],
  series: [],
  liveTv: [],
  anime: [],
  manga: [],
  characters: [],
  music: [],
  ebooks: [],
  sports: [],
  addons: [],
  addonGroups: [],
  ...more,
});

test("the lists wait until it is known who gets the large place", async (t) => {
  const page = await mount(t);
  await page.show(null);
  assert.equal(page.shown(), null);
  await page.show(found("dune", true));
  assert.equal(page.shown(), null);
  const known = found("dune", false);
  await page.show(known);
  assert.equal(page.shown(), known);
});

test("somebody who has the large place already lets them in", async (t) => {
  const page = await mount(t);
  const results = found("tom hanks", true);
  await page.show(results, true);
  assert.equal(page.shown(), results);
});

test("the panel draws the lists once the large place is known, with nothing empty above", async (t) => {
  const panel = mountPanel(t);
  await panel.show(dune(true));
  assert.equal(panel.has("MetaList"), false);
  await panel.show(dune(false));
  assert.equal(panel.has("MetaList"), true);
  assert.equal(panel.room(), false);
});

test("after the wait the panel keeps the large place free above the lists", async (t) => {
  const panel = mountPanel(t);
  await panel.show(dune(true));
  await panel.wait(700);
  assert.equal(panel.has("MetaList"), true);
  assert.equal(panel.room(), true);
  const meta = { id: "tt1160419", type: "movie" as const, name: "Dune" };
  await panel.show(dune(false, { topMatch: { kind: "movie", meta, popularity: 0 } }));
  assert.equal(panel.has("TopMatch"), true);
  assert.equal(panel.room(), false);
});

test("the panel lets the lists in at once when a person has the large place", async (t) => {
  const panel = mountPanel(t);
  const people = [{ id: 1, name: "Dune", profile: "/face.jpg" } as SearchPerson];
  await panel.show(dune(true, { people }));
  assert.equal(panel.has("PersonTopMatch"), true);
  assert.equal(panel.has("MetaList"), true);
  assert.equal(panel.room(), false);
});

test("a slow source holds them up for a moment only, and so for every new word", async (t) => {
  const page = await mount(t);
  await page.show(found("dune", true));
  await page.wait(400);
  // More results that come in meanwhile do not start the wait over.
  const more = found("dune", true);
  await page.show(more);
  await page.wait(299);
  assert.equal(page.shown(), null);
  await page.wait(1);
  assert.equal(page.shown(), more);

  await page.show(found("dune part", true));
  assert.equal(page.shown(), null);
});
