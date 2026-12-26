import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { searchLocale } from "../src/lib/search-locale.ts";

const require = createRequire(import.meta.url);
function searchHarness() {
  const refs = [],
    states = [],
    deps = [];
  let ri, si, ei, pending;
  const state = {
    open: true,
    mounted: true,
    closing: false,
    query: "ozark",
    profile: "first",
    topPath: "home",
    navigating: false,
  };
  const TopMatch = () => null;
  const mocks = {
    "@/lib/scene/scene-page": { useFrozenBackdrop: () => {} },
    "@/lib/platform": { isMobilePhoneLayout: () => false, isTvBuild: () => false },
    "./use-held-results": { useHeldResults: (r) => r },
    react: {
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      lazy: () => () => null,
      useEffect: () => {},
      useLayoutEffect: (run, next) => {
        const index = ei++;
        if (!deps[index] || next.some((value, n) => !Object.is(value, deps[index][n]))) {
          deps[index] = next;
          pending.push(run);
        }
      },
      useRef: (value) => (refs[ri++] ??= { current: value }),
      useState: (value) => {
        const index = si++;
        if (!(index in states)) states[index] = value;
        return [
          states[index],
          (next) => {
            states[index] = next;
          },
        ];
      },
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react-dom": { createPortal: (tree) => tree },
    "@/lib/search-locale": { searchLocale },
    "@/lib/search-context": {
      useSearch: () => ({
        ...state,
        results: null,
        status: "idle",
        recordRecent: (query) => {
          state.recent = query;
        },
        closeForNavigation: () => {
          state.open = false;
        },
      }),
    },
    "@/lib/view": {
      useView: () => ({
        topPath: state.topPath,
        openFilter: (filter) => {
          state.filter = filter;
        },
      }),
    },
    "./top-match": { TopMatch },
    "@/lib/i18n": { useT: () => (text) => text },
    "@/lib/settings": { useSettings: () => ({ settings: { aiSearchKey: "", aiGroqKey: "" } }) },
    "@/lib/profiles": { useProfiles: () => ({ activeProfile: { id: state.profile } }) },
    "@/lib/use-exit-presence": { useExitPresence: () => state },
    "@/lib/use-window-fullscreen": { useWindowFullscreen: () => false },
    "@/lib/games/steam-store-search": { steamStoreQuery: () => null },
    "./use-collection-hits": { useCollectionHits: () => [], collectionForTitle: () => null },
    "@/lib/search-top-match": { matchPersonForQuery: () => null },
    "@/lib/search-display-state": {
      getSearchDisplayState: () =>
        state.navigating
          ? {
              hasResults: true,
              currentResults: {
                topMatch: { meta: { name: "Ozark" } },
                movies: [],
                series: [],
                people: [],
                liveTv: [],
                anime: [],
                manga: [],
                music: [],
                ebooks: [],
                sports: [],
              },
            }
          : { currentResults: null },
    },
    "@/lib/torrent/magnet": { isMagnetInput: () => false, isDirectVideoUrl: () => false },
    "@/lib/features/install": {
      useInstallFeaturesReady: () => true,
      useInstallFeatures: () => ({ games: false }),
    },
  };
  const source = readFileSync(
    new URL("../src/components/search/search-overlay.tsx", import.meta.url),
    "utf8",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  new Function(
    "require",
    "exports",
    "document",
    "const HTMLElement = class {}; const window={setTimeout:()=>1,clearTimeout:()=>{}};\n" + code,
  )((name) => mocks[name] ?? {}, exports, {
    body: { style: {} },
  });
  function find(node, predicate) {
    if (!node || typeof node !== "object") return null;
    if (predicate(node)) return node;
    for (const child of [node.props?.children].flat(Infinity)) {
      const found = find(child, predicate);
      if (found) return found;
    }
    return null;
  }
  let element;
  return {
    state,
    render() {
      ri = si = ei = 0;
      pending = [];
      const tree = exports.SearchOverlay();
      const node = find(tree, (el) => el.props?.className?.startsWith("harbor-search-body"));
      if (node) {
        element ??= { scrollTop: 0 };
        node.props.ref.current = element;
      } else {
        element = null;
        refs[2].current = null;
      }
      for (const run of pending) run();
      return node
        ? {
            element,
            input: find(tree, (el) => el.type === "input"),
            browse: find(
              tree,
              (el) => el.type === "button" && el.props.className?.includes("border-accent/40"),
            ),
            commit: () => find(tree, (el) => el.type === TopMatch).props.onClose(),
            scroll: (top) => {
              element.scrollTop = top;
              node.props.onScroll({ currentTarget: element });
            },
          }
        : null;
    },
  };
}

test("search restores its scroll after the panel unmounts on close or title navigation", () => {
  for (const reason of ["close", "title navigation"]) {
    const h = searchHarness();
    h.render().scroll(1400);
    h.state.open = false;
    h.state.closing = true;
    h.render().scroll(0);
    h.state.mounted = false;
    h.state.closing = false;
    assert.equal(h.render(), null, reason);
    h.state.open = h.state.mounted = true;
    assert.equal(h.render().element.scrollTop, 1400, reason);
  }
});

test("a new query or profile cannot inherit another search position", () => {
  const h = searchHarness();
  h.render().scroll(1400);
  h.state.query = "different";
  assert.equal(h.render().element.scrollTop, 0);
  h.render().scroll(700);
  h.state.profile = "second";
  assert.equal(h.render().element.scrollTop, 0);
});

test("search removes results on committed navigation and restores scroll on immediate Back", () => {
  const h = searchHarness();
  h.state.navigating = true;
  const panel = h.render();
  panel.scroll(1400);
  panel.commit();
  assert.ok(h.render(), "closing without a destination keeps the ordinary exit");
  h.state.topPath = "meta:ozark";
  assert.equal(h.render(), null);
  h.state.topPath = "home";
  h.state.open = true;
  assert.equal(h.render().element.scrollTop, 1400);
});

test("main search opens a country by click and a language by Enter before title results arrive", () => {
  for (const [query, kind, iso, mediaType] of [
    ["Iceland", "country", "IS", "movie"],
    ["Icelandic", "language", "is", "tv"],
  ]) {
    const h = searchHarness();
    assert.equal(h.render().browse, null);
    h.state.query = query;
    const { input, browse } = h.render();
    assert.ok(browse);
    if (kind === "country") browse.props.onClick();
    else
      input.props.onKeyDown({
        key: "Enter",
        nativeEvent: { isComposing: false },
        preventDefault() {},
      });
    assert.deepEqual(h.state.filter, { kind, iso, mediaType, name: query });
    assert.equal(h.state.recent, query);
    assert.equal(h.state.open, false);
  }
});
