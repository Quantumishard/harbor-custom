import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import { MOVIE_GENRES, TV_GENRES } from "../src/lib/feed/tags.ts";
import { LANGUAGES } from "../src/lib/i18n/languages.ts";
import { detectIntent } from "../src/lib/search.ts";
import * as chosenParts from "../src/lib/chosen.ts";

const require = createRequire(import.meta.url);

function load(path, mocks) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name) => {
      if (name.startsWith("@/components/icons/")) return icons;
      assert.ok(Object.hasOwn(mocks, name), `Unexpected dependency: ${name}`);
      return mocks[name];
    },
    module,
    module.exports,
  );
  return module.exports;
}

const icons = new Proxy({}, { get: (_, name) => (name === "__esModule" ? true : () => null) });
/** Marks what went through the translation, so a word that did not is told apart. */
const t = (key, vars) => `<${[key, ...Object.values(vars ?? {})].join("|")}>`;
const shared = {
  react: React,
  "react/jsx-runtime": require("react/jsx-runtime"),
  "lucide-react": icons,
  "@/lib/chosen": chosenParts,
  "@/lib/i18n": { t, useT: () => t },
};

const emptyState = {
  ...shared,
  "@/lib/feed/tags": { MOVIE_GENRES },
  "@/lib/parental": { useParental: () => ({ hiddenTabs: {} }) },
  "@/lib/search-context": { useSearch: () => ({ recent: [] }) },
  "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: "", streaming: {} } }) },
  "@/lib/surprise-me": {},
  "@/lib/providers/tmdb": {},
  "@/lib/providers/streaming": { SERVICES: {}, providerIdsFor: () => "" },
  "@/lib/view": { useView: () => ({}) },
  "@/components/pick-card": { PickCard: () => null },
  "@/components/catalog/catalog-error": { CatalogError: () => null },
};

/** The open search with nothing found but the shortcut for what was typed. */
function overlay(query, intent) {
  const none = [];
  const currentResults = Object.fromEntries(
    "movies series people liveTv anime manga music ebooks sports".split(" ").map((k) => [k, none]),
  );
  const parts =
    "anime-row manga-row music-row ebook-row sports-row character-group empty-state guide-modal live-tv-row top-match collection-pane explore-pane person-top-match people-row meta-list search-filter-bar addon-hits addon-results magnet-card url-card ai-search-section ai-mode-button";
  return load("src/components/search/search-overlay.tsx", {
    ...shared,
    ...Object.fromEntries(parts.split(" ").map((name) => [`./${name}`, icons])),
    "react-dom": { createPortal: (tree) => tree },
    "./result-list": { RestoringResults: ({ children }) => children },
    "@/lib/back-intercept": { pushBackHandler: () => () => {} },
    "@/lib/back-layer": { topBackLayer: () => null },
    "@/lib/platform": { isMobilePhoneLayout: () => false },
    "@/lib/scene/scene-page": { useFrozenBackdrop: () => {} },
    "@tauri-apps/api/core": { isTauri: () => false },
    "@/components/tv-modal-close": icons,
    "@/components/ai-example-hint": { AiExampleHint: () => null, SEARCH_EXAMPLES: [] },
    "@/lib/keyboard-navigation": { tvFocus() {} },
    "@/lib/search-context": {
      useSearch: () => ({ open: true, query, status: "done", setAiHold() {}, setQuery() {} }),
    },
    "@/lib/search-top-match": { matchPersonForQuery: () => null },
    "@/lib/view": { useView: () => ({ topPath: "home" }) },
    "@/lib/feed/tags": { MOVIE_GENRES, TV_GENRES },
    "@/lib/anime-detect": { warmAnimeResolution() {} },
    "./use-collection-hits": { useCollectionHits: () => none, collectionForTitle: () => null },
    "./use-held-results": { useHeldResults: (results) => results },
    "@/lib/music/navigation": {},
    "@/lib/ai-models": { providerTabFor: () => null },
    "@/lib/search-display-state": {
      getSearchDisplayState: () => ({ currentResults: { ...currentResults, intent } }),
    },
    "@/lib/settings": { useSettings: () => ({ settings: { aiSearchKey: "", aiGroqKey: "" } }) },
    "@/lib/use-exit-presence": { useExitPresence: () => ({ mounted: true, closing: false }) },
    "@/lib/use-window-fullscreen": { useWindowFullscreen: () => false },
    "@/lib/torrent/magnet": { isMagnetInput: () => false, isDirectVideoUrl: () => false },
    "@/lib/profiles": { useProfiles: () => ({ activeProfile: { id: "p" } }) },
    "@/lib/features/install": {
      useInstallFeatures: () => ({ games: false }),
      useInstallFeaturesReady: () => true,
    },
    "@/lib/games/steam-store-search": { steamStoreQuery: () => null },
  });
}

async function render(tst, element) {
  const dom = new JSDOM("<!doctype html><div id='app'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const app = document.querySelector("#app");
  const root = createRoot(app);
  tst.after(() => React.act(async () => root.unmount()));
  await React.act(async () => root.render(element));
  return {
    text: (selector) => [...app.querySelectorAll(selector)].map((el) => el.textContent),
    pressAll: (selector) =>
      React.act(async () => {
        const found = [...app.querySelectorAll(selector)];
        assert.ok(found.length > 0, `nothing matches ${selector}`);
        found.forEach((el) => el.click());
      }),
    press: (label) =>
      React.act(async () => {
        const button = [...app.querySelectorAll("button")].find((b) =>
          b.textContent.includes(label),
        );
        assert.ok(button, `no button says ${label}`);
        button.click();
      }),
  };
}

test("a live channel that was found is described in the chosen language", async (tst) => {
  const played = [];
  const { LiveTvRow } = load("src/components/search/live-tv-row.tsx", {
    ...shared,
    "@/components/paced-image": icons,
    "@/lib/view": { useView: () => ({ openPlayer: (src) => played.push(src) }) },
    "@/lib/context-menu": { useContextMenu: () => ({ open: () => {} }) },
  });
  const channel = { url: "http://tv", logo: null, playlistId: "p", playlistName: "Mine" };
  const items = [
    { ...channel, channelId: "1", name: "Das Erste", group: "News" },
    { ...channel, channelId: "2", name: "Arte", group: null },
  ];
  const page = await render(tst, React.createElement(LiveTvRow, { items, onClose: () => {} }));
  assert.deepEqual(page.text("h3"), [t("Live TV")]);

  await page.press("Das Erste");
  await page.press("Arte");
  const said = played.map(({ meta, title, subtitle }) => ({
    id: meta.id,
    names: [meta.name, title],
    description: meta.description,
    releaseInfo: meta.releaseInfo,
    subtitle,
  }));
  assert.deepEqual(said, [
    {
      id: "iptv:1",
      names: ["Das Erste", "Das Erste"],
      description: t("Live channel: {group}", { group: "News" }),
      releaseInfo: t("Live"),
      subtitle: "News",
    },
    {
      id: "iptv:2",
      names: ["Arte", "Arte"],
      description: t("Live channel"),
      releaseInfo: t("Live"),
      subtitle: t("Live"),
    },
  ]);
});

test("every way to a live channel describes it in the chosen language", async (tst) => {
  const view = {
    openPlayer: (src) => played.push(src),
    replacePlayerSrc: (src) => played.push(src),
  };
  const played = [];
  const source = load("src/lib/iptv/playback-source.ts", {
    ...shared,
    "./channel-headers": { headersFromChannel: () => undefined },
  });
  const live = {
    ...shared,
    "@/lib/iptv/playback-source": source,
    "@/lib/iptv/channel-headers": { headersFromChannel: () => undefined },
    "@/lib/view": { useView: () => view },
    "@/lib/iptv/channel-stats": { recordChannelPlay() {} },
    "@/lib/iptv/xmltv": { findCurrent: () => ({}) },
    "@/lib/iptv/playlists-store": { usePlaylists: () => [] },
  };
  const { synthChannelMeta } = load("src/views/live/hooks/use-live-actions.ts", {
    ...live,
    "@tauri-apps/plugin-dialog": {},
    "@tauri-apps/plugin-fs": {},
    "@/lib/iptv/catchup": {},
    "@/lib/iptv/export": {},
  });
  const { ChannelCard } = load("src/views/live/channel-card.tsx", {
    ...live,
    "@/lib/iptv/favorites": { useFavorites: () => ({ has: () => false, isFavorite: () => false }) },
    "@/lib/iptv/pins": { usePinnedOrder: () => [], togglePin() {} },
    "@/components/hover-tooltip": { HoverTooltip: ({ children }) => children },
    "./favorite-button": { FavoriteButton: () => null },
    "@/lib/context-menu": { useContextTarget: () => ({}) },
  });
  const group = { id: "1", name: "Das Erste", group: "News", logo: null, url: "http://tv" };
  const alone = { ...group, id: "2", name: "Arte", group: null };
  const said = [t("Live channel: {group}", { group: "News" }), t("Live channel")];
  for (const describe of [(c) => source.liveChannelSource(c).meta, synthChannelMeta]) {
    assert.deepEqual(
      [group, alone].map((c) => describe(c).description),
      said,
    );
    assert.deepEqual(
      [group, alone].map((c) => describe(c).name),
      ["Das Erste", "Arte"],
    );
  }

  const shown = [];
  const page = await render(
    tst,
    React.createElement(
      React.Fragment,
      null,
      [group, alone].map((channel) =>
        React.createElement(ChannelCard, {
          key: channel.id,
          channel,
          now: 0,
          onPlay() {},
          onInfo: (meta) => shown.push(meta.description),
        }),
      ),
    ),
  );
  await page.pressAll(`[aria-label="${t("Open details")}"]`);
  assert.deepEqual(shown, said);
});

for (const [query, words] of [
  ["1984", t("Movies from {year}", { year: 1984 })],
  ["horror", t("{genre} movies", { genre: t("Horror") })],
  ["mystery shows", t("{genre} shows", { genre: t("Mystery") })],
]) {
  test(`the shortcut for "${query}" is offered in the chosen language`, async (tst) => {
    const { SearchOverlay } = overlay(query, detectIntent(query));
    const page = await render(tst, React.createElement(SearchOverlay));
    assert.ok(page.text(".harbor-search-body button span").includes(words));
  });
}

test("a genre is shown in the chosen language and asked for by its own name", async (tst) => {
  const asked = [];
  const ask = async (genre) => {
    asked.push(genre);
    return [];
  };
  const { EmptyState } = load("src/components/search/empty-state.tsx", {
    ...emptyState,
    "@/lib/cinemeta-catalog": { loadTopCatalog: (_type, genre) => ask(genre) },
  });
  const page = await render(
    tst,
    React.createElement(EmptyState, { onClose() {}, onOpenGuide() {} }),
  );
  const buttons = page.text("button");
  for (const genre of Object.keys(MOVIE_GENRES)) assert.ok(buttons.includes(t(genre)), genre);

  await page.press(t("Horror"));
  assert.deepEqual(page.text("h3"), [t("Horror")]);
  assert.ok(page.text("p")[0].startsWith(t("No titles found for {genre}", { genre: t("Horror") })));
  assert.ok(asked.length > 0);
  assert.deepEqual([...new Set(asked)], ["Horror"]);
});

test("a service without titles of a genre is named inside the sentence", async (tst) => {
  const { EmptyState } = load("src/components/search/empty-state.tsx", {
    ...emptyState,
    "@/lib/settings": {
      useSettings: () => ({ settings: { tmdbKey: "key", streaming: { netflix: true } } }),
    },
    "@/lib/providers/tmdb": { tmdbDiscover: async () => [] },
    "@/lib/providers/streaming": {
      SERVICES: { netflix: { name: "Netflix" } },
      providerIdsFor: () => "8",
    },
    "@/lib/cinemeta-catalog": { loadTopCatalog: async () => [] },
  });
  const page = await render(
    tst,
    React.createElement(EmptyState, { onClose() {}, onOpenGuide() {} }),
  );
  await page.press(t("Horror"));
  await page.press("Netflix");
  assert.equal(
    page.text("p")[0].trim(),
    `${t("No titles found for {genre} on {service}", { genre: t("Horror"), service: "Netflix" })}.`,
  );
});

test("every word of the search's shortcuts exists in every language", async () => {
  const words = [
    "Movies from {year}",
    "{genre} movies",
    "{genre} shows",
    "No titles found for {genre} on {service}",
    "Live channel",
    "Live channel: {group}",
    ...Object.keys(TV_GENRES),
  ];
  for (const { code } of LANGUAGES) {
    if (code === "en") continue;
    const catalog = (await import(`../src/lib/i18n/locales/${code}.ts`)).default;
    assert.deepEqual(
      words.filter((word) => !catalog[word]),
      [],
      code,
    );
  }
});

test("every genre has a word in every language", async () => {
  for (const { code } of LANGUAGES) {
    if (code === "en") continue;
    const catalog = (await import(`../src/lib/i18n/locales/${code}.ts`)).default;
    const missing = Object.keys(MOVIE_GENRES).filter((genre) => !catalog[genre]);
    assert.deepEqual(missing, [], code);
  }
});
