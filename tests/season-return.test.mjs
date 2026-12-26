import * as episodeAbsolute from "../src/lib/episode-absolute.ts";
import * as spoilers from "../src/lib/spoilers.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { getViewedSeason, setViewedSeason } from "../src/lib/season-view-pref.ts";
import { groupEpisodes, episodeNumber, episodeSeason } from "../src/views/detail/episode-groups.ts";
import { selectOmdbSeasonsForOrder } from "../src/lib/omdb-season-queue.ts";
const require = createRequire(import.meta.url);
function load(path, mocks) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll(
    "import.meta.env",
    "({ DEV: false })",
  );
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", code)(
    (id) => mocks[id] ?? (id === "react/jsx-runtime" ? require(id) : {}),
    exports,
  );
  return exports;
}

test("returning to Ozark restores season 3 and validates the available seasons", () => {
  const seasons = [1, 2, 3, 4].map((seasonNumber) => ({ seasonNumber }));
  setViewedSeason("tt5071412", 3);
  assert.equal(getViewedSeason("tt5071412", seasons), 3);
  assert.equal(getViewedSeason("another-show", seasons), undefined);
  assert.equal(getViewedSeason("tt5071412", [{ seasonNumber: 1 }]), undefined);
  setViewedSeason("specials-show", 0);
  assert.equal(getViewedSeason("specials-show", [{ seasonNumber: 0 }, { seasonNumber: 1 }]), 0);
});

test("nobody begins at the season somebody else has looked at", (t) => {
  const store = new Map();
  globalThis.localStorage = { getItem: (key) => store.get(key) ?? null };
  t.after(() => delete globalThis.localStorage);
  const opens = (activeId) =>
    store.set(
      "harbor.profiles.v1",
      JSON.stringify({ activeId, profiles: [{ id: "anna" }, { id: "ben" }] }),
    );
  opens("anna");
  setViewedSeason("tt5071412", 3);
  opens("ben");
  assert.equal(getViewedSeason("tt5071412"), undefined);
  setViewedSeason("tt5071412", 1);
  opens("anna");
  assert.equal(getViewedSeason("tt5071412"), 3);
});

test("Cinemeta episode grids restore the saved season after recreation", () => {
  const EpisodeGrid = () => null;
  const explorerInputs = [];
  const { CinemetaEpisodes } = load("src/views/detail/cinemeta-episodes.tsx", {
    react: {
      useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
      useEffect: () => {},
      useMemo: (fn) => fn(),
      useCallback: (fn) => fn,
      useRef: (value) => ({ current: value }),
      useSyncExternalStore: () => 0,
    },
    "@/lib/season-view-pref": { getViewedSeason, setViewedSeason },
    "@/lib/episode-absolute": episodeAbsolute,
    "@/lib/spoilers": spoilers,
    "@/lib/settings": {
      useSettings: () => ({
        settings: { episodeLayout: "grid", showEpisodeRating: true, omdbKey: "test-key" },
        update: () => {},
      }),
    },
    "@/lib/i18n": { useT: () => (value) => value },
    "@/lib/manual-watched": {
      manualEpisodeKeys: () => ({ watched: new Set(), unwatched: new Set() }),
      manualWatchedState: () => undefined,
    },
    "@/lib/local-library/use-series-play": { useLocalAwareSeriesPlay: () => () => {} },
    "./episode-heatmap-utils": { runtimeMinutes: () => null },
    "@/lib/episode-progress": {
      createEpisodeProgressSnapshot: () => ({}),
      getEpisodeProgress: () => ({ ratio: 0, watched: false, startedAt: 0 }),
      resumeDefaultSeason: () => 1,
    },
    "./episode-groups": { groupEpisodes, episodeNumber, episodeSeason },
    "./helpers": { isUpcomingDate: () => false },
    "./episode-grid": { EpisodeGrid },
    "@/lib/providers/tmdb/tmdb-client": {
      tmdbLanguageIso: () => "en",
      effectiveTmdbLanguage: () => "en",
    },
    "@/lib/providers/tvdb": { tvdbLangFromIso1: () => "eng" },
    "./use-season-explorer": {
      useSeasonExplorerView: (options) => {
        explorerInputs.push(options);
        return { items: options.items };
      },
    },
    "./use-episode-imdb-ratings": { useEpisodeImdbRatings: () => new Map([["3:1", 8.3]]) },
    "./season-stepper": { SeasonStepper: () => null },
    "./use-episode-auto-scroll": { useEpisodeAutoScroll: () => () => {} },
  });
  setViewedSeason("tt5071412", 3);
  const tree = CinemetaEpisodes({
    meta: { id: "tt5071412" },
    videos: [
      { season: 1, episode: 1 },
      { season: 3, episode: 1, name: "Wartime" },
    ],
  });
  function find(node) {
    if (!node || typeof node !== "object") return;
    if (node.type === EpisodeGrid) return node;
    for (const child of [node.props?.children].flat(Infinity)) {
      const result = find(child);
      if (result) return result;
    }
  }
  const cards = find(tree).props.episodes;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].season, 3);
  CinemetaEpisodes({
    meta: { id: "addon:show" },
    imdbId: "tt5071412",
    videos: [{ season: 1, episode: 1 }],
  });
  assert.equal(explorerInputs.at(-1).metaId, "addon:show");
  assert.equal(explorerInputs.at(-1).imdbId, "tt5071412");
  assert.equal(explorerInputs.at(-1).enabled, false);
});

function seasonButton({ loading = false, season = 2, simklConnected = false } = {}) {
  const local = [];
  const sent = [];
  const mocks = {
    react: { useCallback: (fn) => fn },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/manual-watched": {
      recordManualWatchedMeta() {},
      setManualWatchedMany: (_, episodes) => local.push(...episodes),
    },
    "@/lib/nuvio/nuvio-client": { getNuvioAccountId: () => null },
    "@/lib/stremio-episode-watched": { syncSeriesWatchedToStremio() {} },
    "@/lib/publicmetadb/provider": { usePublicMetaDb: () => ({ isConnected: true }) },
    "@/lib/publicmetadb/ids": { stremioIdToPmdbTarget: (_, coords) => coords },
    "@/lib/publicmetadb/history": {
      markPmdbWatched: (ep) => sent.push(["mark", ep]),
      unmarkPmdbWatched: (ep) => sent.push(["unmark", ep]),
    },
    "@/lib/simkl/ids": { stremioIdToSimklTarget: () => ({ ok: false }) },
    "../helpers": { airedOnly: (episodes) => episodes },
  };
  const { useMarkSeason } = load("src/views/detail/series-episodes/use-mark-season.ts", mocks);
  const { EpisodeGridControls } = load("src/views/detail/episode-grid-controls.tsx", mocks);
  const onMarkSeason = useMarkSeason({
    meta: { id: "tt1" },
    active: 2,
    loading,
    enrichedEpisodes: [{ seasonNumber: season, episodeNumber: 3 }],
    simklConnected,
  });
  const button = (allWatched) => {
    const menu = EpisodeGridControls({ onMarkSeason, allWatched }).props.children[1];
    return menu.type(menu.props).props;
  };
  return { button, local, sent };
}

test("the season button stays disabled until its own episodes arrive", () => {
  for (const state of [{ season: 1 }, { loading: true }]) {
    const { button, local, sent } = seasonButton(state);
    for (const watched of [true, false]) {
      assert.equal(button(watched).disabled, true);
      button(watched).onClick();
    }
    assert.deepEqual([local, sent], [[], []]);
  }
});

test("PublicMetaDB receives season changes without a Simkl connection or mapping", () => {
  for (const simklConnected of [false, true]) {
    const { button, local, sent } = seasonButton({ simklConnected });
    const ep = { season: 2, episode: 3 };
    assert.ok(!button(false).disabled);
    button(false).onClick();
    button(true).onClick();
    assert.deepEqual(local, [ep, ep]);
    assert.deepEqual(sent, [
      ["mark", ep],
      ["unmark", ep],
    ]);
  }
});

test("TMDB season picker restores and persists selections across detail recreation", () => {
  const SeasonArcPicker = () => null;
  const pmdbWatched = new Set(["1:1"]);
  let ordering = null;
  let target;
  const react = {
    useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useRef: (value) => ({ current: value }),
    useSyncExternalStore: () => 0,
  };
  const mocks = {
    react,
    "@/lib/omdb-season-queue": { selectOmdbSeasonsForOrder },
    "./use-episode-imdb-ratings": { useEpisodeImdbRatings: () => new Map() },
    "@/lib/season-view-pref": { getViewedSeason, setViewedSeason },
    "@/lib/episode-absolute": episodeAbsolute,
    "@/lib/settings": {
      useSettings: () => ({
        settings: {
          aiSearchModel: "",
          aiSearchKey: "",
          aiGroqKey: "",
          episodeLayout: "grid",
          episodeSort: "airDate",
          episodeHiding: false,
          episodeArcGroups: false,
          tmdbKey: "test-key",
          tvdbKey: "",
          tvdbSeasonType: "aired",
          omdbKey: "",
        },
        update: () => {},
      }),
    },
    "@/lib/trakt/provider": { useTrakt: () => ({ isConnected: false }) },
    "@/lib/simkl/provider": { useSimkl: () => ({ isConnected: false }) },
    "@/lib/publicmetadb/provider": { usePublicMetaDb: () => ({ isConnected: true }) },
    "@/lib/i18n": { useT: () => (value) => value },
    "@/lib/manual-watched": {
      manualEpisodeKeys: () => ({ watched: new Set(), unwatched: new Set() }),
      manualWatchedVersion: () => 0,
      subscribeManualWatched: () => () => {},
    },
    "@/lib/episode-progress": {
      resumeDefaultSeason: () => 1,
      getEpisodeProgress: (_id, season) => ({ watched: season === 1 }),
    },
    "@/lib/episode-search": { episodeSearchVideos: () => [] },
    "@/lib/ai-models": { providerForModel: () => null },
    "@/lib/hidden-episodes": { useHiddenEpisodes: () => new Set() },
    "@/lib/settings/episode-order": {
      effectiveOrderProvider: () => "",
      tvdbPanelEnabled: () => false,
    },
    "@/lib/providers/tmdb": { tmdbSeasonEpisodes: async () => [] },
    "@/lib/providers/tvdb": { tvdbLangFromIso1: () => "eng" },
    "./use-season-explorer": { useSeasonExplorerView: (options) => ({ items: options.items }) },
    "@/lib/providers/tmdb/tmdb-client": {
      tmdbLanguageIso: () => "en",
      effectiveTmdbLanguage: () => "en",
    },
    "@/lib/localized-text": {
      pickLocalizedText: () => null,
      pickPreferredEpisodeTitle: () => null,
      pickPreferredEpisodeOverview: () => null,
    },
    "@/lib/meta-resource": {
      PREFERRED_TEXT_SCORE: 1,
      preferredVideoName: () => null,
      preferredVideoOverview: () => null,
    },
    "./series-episodes/use-watched-sets": {
      useWatchedSets: ({ pmdbConnected }) => {
        assert.equal(pmdbConnected, true);
        return { traktWatched: new Set(), simklWatched: new Set(), pmdbWatched };
      },
    },
    "./series-episodes/use-episode-enrich": {
      useEpisodeEnrich: () => ({
        episodes: [],
        imdbRatings: new Map(),
        preferredVideos: new Map(),
      }),
    },
    "./series-episodes/use-series-tvdb-stills": { useSeriesTvdbStills: () => ({}) },
    "./series-episodes/use-arc-groups": {
      useArcGroups: () => ({ hasArcs: false, arcs: [], episodes: [], loading: false }),
    },
    "./series-episodes/use-episode-order": { useEpisodeOrder: () => ordering },
    "./series-episodes/ordered-episodes": { OrderedEpisodes: () => null },
    "./series-episodes/use-tvdb-season-types": { useTvdbSeasonTypes: () => [] },
    "./series-episodes/use-episode-progress-map": {
      useEpisodeProgressMap: (args) => {
        assert.equal(args.pmdbWatched, pmdbWatched);
        return { progressByEp: new Map(), spoilerFor: () => null, allWatched: false };
      },
    },
    "./series-episodes/use-mark-season": { useMarkSeason: () => () => {} },
    "./series-episodes/season-arc-picker": { SeasonArcPicker },
    "./season-stepper": { SeasonStepper: () => null, pickerStepKeys: () => [] },
    "./use-episode-auto-scroll": {
      useEpisodeAutoScroll: (options) => {
        target = options.target;
        return () => {};
      },
    },
    "./helpers": { isNewSeason: () => false },
    "./episode-groups": {},
  };
  const { useSeasonArcPicker } = load("src/views/detail/series-episodes/use-season-arc-picker.ts", {
    react,
    "../helpers": { isNewSeason: () => false },
    "@/lib/season-view-pref": { getViewedSeason, setViewedSeason },
    "@/lib/providers/tvdb-order": {
      seasonDateRange: () => ({ from: "", to: "" }),
      isGenericTvdbSeasonName: () => false,
    },
  });
  mocks["./series-episodes/use-season-arc-picker"] = { useSeasonArcPicker };
  const { SeriesEpisodes } = load("src/views/detail/series-episodes.tsx", mocks);
  const seasons = [1, 2, 3].map((seasonNumber) => ({
    seasonNumber,
    episodeCount: 10,
    name: `Season ${seasonNumber}`,
  }));
  const render = () =>
    SeriesEpisodes({
      meta: { id: "series-1", name: "Fixture" },
      tvId: 1,
      imdbId: null,
      seasons,
      scrollRef: { current: null },
    });
  const findPicker = (node) => {
    if (!node || typeof node !== "object") return null;
    if (node.type === SeasonArcPicker) return node;
    for (const child of [node.props?.children].flat(Infinity)) {
      const result = findPicker(child);
      if (result) return result;
    }
    return null;
  };

  setViewedSeason("series-1", 3);
  const firstPicker = findPicker(render());
  assert.equal(firstPicker.props.activeKey, "3");

  firstPicker.props.onSelect("2");
  assert.equal(getViewedSeason("series-1", seasons), 2);
  assert.equal(findPicker(render()).props.activeKey, "2");

  const mixed = [1, 2].map((seasonNumber) => ({
    id: seasonNumber,
    seasonNumber,
    episodeNumber: 1,
  }));
  ordering = {
    seasons: [{ seasonNumber: 1 }],
    bySeason: new Map([[1, mixed]]),
    absByEpId: new Map(),
  };
  render();
  assert.deepEqual(target, { season: 2, episode: 1, first: false }, "not the first of season 1");
});
