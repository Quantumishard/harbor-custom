import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import * as topMatch from "../src/lib/search-top-match.ts";

const require = createRequire(import.meta.url);

function load(path, mocks, globals = {}) {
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
  new Function("require", "module", "exports", ...Object.keys(globals), outputText)(
    (name) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected dependency: ${name}`);
      return mocks[name];
    },
    module,
    module.exports,
    ...Object.values(globals),
  );
  return module.exports;
}

// What each source answers when it has nothing. For TMDB that is also the answer without a key.
const NOTHING = {
  tmdb: {
    query: "dune",
    topMatch: null,
    people: [],
    movies: [],
    series: [],
    liveTv: [],
    anime: [],
    manga: [],
    music: [],
    ebooks: [],
    sports: [],
    characters: [],
    addonGroups: [],
    addons: [],
    intent: null,
  },
  anime: [],
  manga: [],
  music: [],
  ebooks: [],
  sports: [],
  characters: [],
  addons: { movies: [], series: [] },
  addonGroups: [],
  cinemeta: { movies: [], series: [] },
};

// The real provider on the real installation store. Every source is a promise the test settles,
// and the typing pause is a timer the test fires.
async function mountSearch(
  t,
  {
    settings = {},
    hiddenTabs = {},
    localAddons = [],
    addons = [],
    looksAnime = () => false,
    stored = new Map(),
    profile = { id: "first", isPrimary: true },
    tv = false,
    yieldToBrowser = async () => {},
  } = {},
) {
  const dom = new JSDOM("<!doctype html><div id='app'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  const asked = [];
  const pending = new Map();
  const source = (name) => () => {
    asked.push(name);
    return new Promise((resolve) => pending.set(name, resolve));
  };
  const probe = Promise.withResolvers();
  const timers = new Map();
  const frames = new Map();
  let sendSlot;
  let indexReads = 0;
  let nextTimer = 1;
  const listeners = new Map();
  const clock = {
    performance: { now: () => 0 },
    requestAnimationFrame: (run) => {
      frames.set(nextTimer, run);
      return nextTimer++;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    addEventListener: (event, run) => listeners.set(event, [...(listeners.get(event) ?? []), run]),
    removeEventListener: () => {},
    setTimeout: (run) => {
      timers.set(nextTimer, run);
      return nextTimer++;
    },
    clearTimeout: (id) => timers.delete(id),
  };
  const globals = {
    localStorage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, value),
      removeItem: (key) => stored.delete(key),
    },
    window: clock,
  };
  const addonsAsked = [];

  const install = load("src/lib/features/install.ts", {
    "@/lib/platform": { isAndroid: () => false },
    "@tauri-apps/api/core": { invoke: () => probe.promise },
    react: React,
  });
  const allSettings = {
    tmdbKey: "key",
    mangaEnabled: true,
    hideContent: {},
    metadataSources: {},
    metadataAddonOrder: [],
    ...settings,
  };
  const playlists = [];
  let activeProfile = profile;
  const { SearchProvider, useSearchActions, useSearchData } = load(
    "src/lib/search-context.tsx",
    {
      react: React,
      "react/jsx-runtime": require("react/jsx-runtime"),
      "./search-context-state": load("src/lib/search-context-state.ts", { react: React }),
      "@/lib/addon-store": load(
        "src/lib/addon-store.ts",
        {
          "./addons-store/adult-filter": {
            adultContentHidden: () => false,
            isAdultInstallation: () => false,
          },
          "./i18n/translate": { t: (text) => text },
          "@/lib/safe-fetch": {},
          "@/lib/local-network": {},
          "./auth": {},
          "./addons": {},
          "./durable-store": {},
          "./addons-store/reorder": {},
          "./in-turn": { takingTurns: () => (job) => job() },
        },
        globals,
      ),
      "@/lib/addons": {
        gatherCatalogAddons: async () => (typeof addons === "function" ? addons() : addons),
      },
      "@/lib/anilist/character": { anilistCharacterSearch: source("characters") },
      "@/lib/anime-detect": { metaLooksAnime: looksAnime },
      "@/lib/auth": { useAuth: () => ({ authKey: null }) },
      "@/lib/ebook/api": { searchEBooks: source("ebooks") },
      "@/lib/features/install": install,
      "@/lib/feed/tags": { MOVIE_GENRES: { Animation: 16 } },
      "@/lib/hotkeys": { effectiveBinding: () => "ctrl+k", eventToBinding: () => "" },
      "@/lib/iptv/playlists-store": { usePlaylists: () => playlists },
      "@/lib/platform": { isWebOsTv: () => tv, isTvBuild: () => tv },
      "@/lib/yield-to-browser": { yieldToBrowser },
      "@/lib/manga/api": { searchManga: source("manga") },
      "@/lib/metadata-addons": { orderedMetadataAddons: (addons) => addons },
      "@/lib/metadata-sources": { addonKeyFromSource: () => null },
      "@/lib/music/catalog": { searchTyped: source("music") },
      "@/lib/parental": { useParental: () => ({ hiddenTabs }) },
      "@/lib/profiles": {
        useProfiles: () => ({ activeId: activeProfile.id, activeProfile }),
      },
      "@/lib/search": {
        searchAll: source("tmdb"),
        searchAnime: source("anime"),
        searchCinemeta: source("cinemeta"),
        searchLiveTvChannels: () => [],
      },
      "@/lib/search-addon-index": {
        searchAddonIndex: () => {
          indexReads++;
          return localAddons;
        },
      },
      "@/lib/search-addons": {
        createAddonSearchCatalogReader: () => null,
        mergeMetas: (primary, extra) => [...primary, ...extra],
        searchAddonCatalogs: source("addons"),
        searchAddonGroups: (found, _q, _group, slot) => {
          addonsAsked.push(found);
          sendSlot = slot;
          return source("addonGroups")();
        },
      },
      "@/lib/search-display-state": load("src/lib/search-display-state.ts", {
        "./search-query.ts": load("src/lib/search-query.ts", {}),
      }),
      "@/lib/search-music-hits": { toMusicHits: (hits) => hits },
      "@/lib/search-query": load("src/lib/search-query.ts", {}),
      "@/lib/search-request-guard": load("src/lib/search-request-guard.ts", {}, { window: clock }),
      "@/lib/search-top-match": topMatch,
      "@/lib/settings": { useSettings: () => ({ settings: allSettings }) },
      "@/lib/sports/search-events": { searchSportsEvents: source("sports") },
      "@/lib/torrent/magnet": { isDirectVideoUrl: () => false, isMagnetInput: () => false },
      "@/lib/view": { useView: () => ({ navDepth: 0, rootFrame: null }) },
    },
    globals,
  );

  const snapshots = [];
  let data;
  let actions;
  const Reader = () => {
    data = useSearchData();
    snapshots.push(data);
    actions = useSearchActions();
    return null;
  };
  const root = createRoot(document.querySelector("#app"));
  t.after(() => React.act(async () => root.unmount()));
  const open = (next) => {
    activeProfile = next;
    return React.act(async () =>
      root.render(React.createElement(SearchProvider, null, React.createElement(Reader))),
    );
  };
  await open(profile);

  const act = (run) => React.act(async () => void run());
  const pauseTyping = () =>
    act(() => {
      const due = [...timers.values()];
      timers.clear();
      for (const run of due) run();
    });
  return {
    open,
    snapshots,
    slot: (id, state, metas = []) => act(() => sendSlot({ id, name: id, state, metas })),
    indexReads: () => indexReads,
    frame: () =>
      act(() => {
        const due = [...frames.values()];
        frames.clear();
        for (const run of due) run();
      }),
    asked: () => [...asked].sort(),
    addonsAsked: () => addonsAsked.at(-1),
    settle: act,
    event: (name) => act(() => listeners.get(name)?.forEach((run) => run())),
    forget: () => asked.splice(0),
    results: () => data.results,
    query: () => data.query,
    recent: () => data.recent,
    remember: (query) => act(() => actions.recordRecent(query)),
    forgetSearches: () => act(() => actions.clearRecent()),
    status: () => data.status,
    failed: () => data.allProvidersFailed,
    retry: () => act(() => actions.retry()),
    // The overlay's own condition for its loading rows, as far as it depends on the search.
    loadingRows: () => !data.results && data.status !== "done",
    pauseTyping,
    async search(query) {
      await act(() => actions.setQuery(query));
      await pauseTyping();
    },
    installation: (features) => act(() => probe.resolve(features)),
    installationUnreadable: () => act(() => probe.reject(new Error("no native host"))),
    answer: (name, value = NOTHING[name]) => act(() => pending.get(name)(value)),
  };
}

const DUNE = { movies: [{ id: "tt1160419", type: "movie", name: "Dune" }], series: [] };

const QUERIED_ALWAYS = [
  "addonGroups",
  "addons",
  "anime",
  "characters",
  "cinemeta",
  "sports",
  "tmdb",
];

test("optional lookups wait until the installation is known", async (t) => {
  for (const [component, lookup] of [
    ["manga", "manga"],
    ["music", "music"],
    ["ebook", "ebooks"],
  ]) {
    await t.test(`only ${component} is installed`, async (t) => {
      const search = await mountSearch(t);
      await search.search("dune");
      // The boot watchdog let the app start while the native answer was still out. Until it is
      // here the store reports every component as installed, so it must not be acted on yet.
      assert.deepEqual(search.asked(), QUERIED_ALWAYS);

      search.forget();
      await search.installation({ manga: false, music: false, ebook: false, [component]: true });
      await search.pauseTyping();
      assert.deepEqual(search.asked(), [...QUERIED_ALWAYS, lookup].sort());
    });
  }
});

test("a search is not started over when no optional lookup was waiting", async (t) => {
  for (const [reason, options, installed] of [
    ["nothing optional is installed", {}, {}],
    ["manga is, with manga search off", { settings: { mangaEnabled: false } }, { manga: true }],
  ]) {
    await t.test(reason, async (t) => {
      const search = await mountSearch(t, options);
      await search.search("dune");
      await search.answer("addons", DUNE);
      search.forget();
      await search.installation({ manga: false, music: false, ebook: false, ...installed });
      await search.pauseTyping();
      assert.deepEqual(search.asked(), []);
      assert.equal(search.results()?.movies[0].name, "Dune");
    });
  }
});

test("every lookup runs where the installation cannot be read", async (t) => {
  const search = await mountSearch(t);
  await search.installationUnreadable();
  await search.search("dune");
  assert.deepEqual(search.asked(), [...QUERIED_ALWAYS, "ebooks", "manga", "music"].sort());
});

test("manga is not asked with manga search switched off", async (t) => {
  const search = await mountSearch(t, { settings: { mangaEnabled: false } });
  await search.installation({});
  await search.search("dune");
  assert.deepEqual(search.asked(), [...QUERIED_ALWAYS, "ebooks", "music"].sort());
});

test("the loading rows stay until there is something to show", async (t) => {
  for (const [reason, installed, options] of [
    ["eBooks left out", { ebook: false }, {}],
    ["Music left out", { music: false }, {}],
    ["Manga left out", { manga: false }, {}],
    ["manga search off", {}, { settings: { mangaEnabled: false } }],
    ["anime hidden", {}, { hiddenTabs: { anime: true } }],
    ["anime hidden, no manga", { manga: false }, { hiddenTabs: { anime: true } }],
    ["add-on metadata only", {}, { settings: { addonOnlyMetadata: true } }],
    ["every source queried", {}, {}],
  ]) {
    await t.test(reason, async (t) => {
      const search = await mountSearch(t, options);
      await search.installation(installed);
      await search.search("dune");
      assert.equal(search.status(), "loading");
      assert.ok(search.loadingRows(), "no queried source has answered yet");

      await search.answer("sports");
      assert.ok(search.loadingRows(), "one has, with nothing to show");

      await search.answer("addons", DUNE);
      assert.ok(!search.loadingRows());
      assert.equal(search.results().movies[0].name, "Dune");
    });
  }
});

test("a search that finds nothing keeps the loading rows to the end", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  await search.search("dune");
  for (const name of search.asked()) {
    assert.ok(search.loadingRows(), `before ${name}`);
    await search.answer(name);
  }
  assert.equal(search.status(), "done");
  assert.deepEqual(search.results()?.movies, []);
});

test("everything the panel can show takes the place of the loading rows", async (t) => {
  for (const [what, part] of [
    ["intent", { intent: { kind: "year", year: 1984 } }],
    ["tmdbUnavailable", { tmdbUnavailable: true }],
    ["people", { people: [{ id: 1, name: "Denis Villeneuve" }] }],
  ]) {
    await t.test(`TMDB's ${what}`, async (t) => {
      const search = await mountSearch(t);
      await search.installation({});
      await search.search("dune");
      await search.answer("tmdb", { ...NOTHING.tmdb, ...part });
      assert.deepEqual(search.results()?.[what], part[what]);
    });
  }
  await t.test("an add-on found by name", async (t) => {
    const local = { id: "addon", name: "Dune Catalogue", installed: true };
    const search = await mountSearch(t, { localAddons: [local] });
    await search.installation({});
    await search.search("dune");
    await search.answer("sports");
    assert.deepEqual(search.results()?.addons, [local]);
  });
});

const anime = (name, format = "TV") => ({ malId: 1, format, name, year: "2006", score: 7 });
const film = (id, name) => ({ id, type: "movie", name });
const titles = (...movies) => ({ movies, series: [] });
const tmdb = (...movies) => ({
  ...NOTHING.tmdb,
  movies,
  topMatch: { kind: "movie", meta: movies[0], popularity: 1 },
});

function orders(list) {
  if (list.length < 2) return [list];
  return list.flatMap((one, i) => orders(list.toSpliced(i, 1)).map((rest) => [one, ...rest]));
}

/** Every name that stood in first place, in turn, with the four title sources in the given order. */
async function firstPlaces(t, query, answers, order) {
  const search = await mountSearch(t, { settings: { searchTmdbTopMatch: true } });
  await search.installation({});
  await search.search(query);
  const seen = [];
  for (const name of [...order, "manga", "characters", "addonGroups"]) {
    const answer = answers[name] ?? NOTHING[name];
    await search.answer(name, name === "tmdb" ? { ...answer, query } : answer);
    const first = search.results()?.topMatch?.meta.name ?? null;
    if (first !== (seen.at(-1) ?? null)) seen.push(first);
  }
  assert.equal(search.status(), "done");
  return { seen, results: search.results() };
}

test("the first place goes to the right title, in whatever order the sources answer", async (t) => {
  const spiderMan = film("tt1", "Spider-Man");
  const rascal = film("tt2", "Rascal Does Not Dream of Bunny Girl Senpai");
  const dreaming = film("tt3", "Rascal Does Not Dream of a Dreaming Girl");
  const dune = film("tt4", "Dune");
  const both = [anime(rascal.name), { ...anime(dreaming.name, "MOVIE"), malId: 2, year: "2019" }];
  for (const [what, query, answers, wanted] of [
    [
      "a film that starts with the word",
      "spider",
      {
        tmdb: tmdb(spiderMan),
        anime: [anime("Spider Riders")],
        cinemeta: titles(spiderMan),
        addons: titles(spiderMan),
      },
      ["Spider-Man"],
    ],
    [
      "a film that TMDB alone knows",
      "spider",
      { tmdb: tmdb(spiderMan), anime: [anime("Spider Riders")] },
      ["Spider-Man"],
    ],
    [
      "a film that starts with the word, without a TMDB key",
      "spider",
      { anime: [anime("Spider Riders")], cinemeta: titles(spiderMan) },
      [],
    ],
    [
      "an add-on that knows the film alone",
      "spider",
      { anime: [anime("Spider Riders")], addons: titles(spiderMan) },
      null,
    ],
    [
      "a series that starts with the word",
      "spider",
      {
        anime: [anime("Spider Riders")],
        cinemeta: { movies: [], series: [show("tt5", "Spider-Noir")] },
      },
      [],
    ],
    [
      "a film and a music video of the same name",
      "dune",
      { tmdb: tmdb(dune), anime: [anime("DUNE", "MUSIC")], cinemeta: titles(dune) },
      ["Dune"],
    ],
    [
      "the same music video without a TMDB key",
      "dune",
      { anime: [anime("DUNE", "MUSIC")], cinemeta: titles(dune) },
      [],
    ],
    [
      "an anime whose films are only its own",
      "rascal does not dream of",
      { anime: both, cinemeta: titles(rascal, dreaming) },
      [rascal.name],
    ],
    [
      "an anime whose own film leads, with one it does not know behind it",
      "rascal does not dream of",
      { anime: [both[0]], cinemeta: titles(rascal, dreaming) },
      [rascal.name],
    ],
  ]) {
    await t.test(what, async (t) => {
      for (const order of orders(["tmdb", "anime", "cinemeta", "addons"])) {
        const { seen } = await firstPlaces(t, query, answers, order);
        if (wanted) assert.deepEqual(seen, wanted, order.join(", "));
        else assert.ok(seen.length <= 1, `${order.join(", ")}: ${seen.join(", ")}`);
      }
    });
  }
});

test("an anime takes the first place from another title at most once", async (t) => {
  const other = film("tt9", "The Dreaming Rascal");
  const answers = {
    tmdb: tmdb(other),
    anime: [anime("Rascal Does Not Dream of Bunny Girl Senpai")],
    cinemeta: titles(other),
    addons: titles(film("tt8", "Rascal Does Not Dream, the Making of")),
  };
  for (const order of orders(["tmdb", "anime", "cinemeta", "addons"])) {
    const { seen } = await firstPlaces(t, "rascal does not dream", answers, order);
    const changes = seen.length - 1;
    // As before: only a TMDB answer that came first is ever replaced.
    const allowed = order.indexOf("tmdb") < order.indexOf("anime") ? 1 : 0;
    assert.ok(changes <= allowed, `${order.join(", ")}: ${seen.join(", ")}`);
  }
});

test("an anime with exactly the typed name does not wait for the films", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  await search.search("dune");
  await search.answer("anime", [anime("Dune")]);
  assert.equal(search.results()?.topMatch?.meta.name, "Dune");
});

test("a music video does not take the film of the same name and year out of the list", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  const same = titles({ ...film("tt1", "Dune"), releaseInfo: "2006" });
  await search.search("dune");
  await search.answer("cinemeta", same);
  await search.answer("anime", [anime("DUNE", "MUSIC")]);
  assert.deepEqual(
    search.results().movies.map((m) => m.name),
    ["Dune"],
  );
  await search.search("dune!");
  await search.answer("cinemeta", same);
  await search.answer("anime", [anime("Dune")]);
  assert.deepEqual(search.results().movies, []);
});

const OUTSIDE = { music: "Dune Theme", ebooks: "Dune Messiah", sports: "Dune Cup" };

test("music, eBooks and sports take the place of the loading rows", async (t) => {
  for (const [name, title] of Object.entries(OUTSIDE)) {
    await t.test(name, async (t) => {
      const search = await mountSearch(t);
      await search.installation({});
      await search.search("dune");
      await search.answer(name, []);
      assert.ok(search.loadingRows(), "nothing to show yet");
      const again = await mountSearch(t);
      await again.installation({});
      await again.search("dune");
      await again.answer(name, [{ id: "1", title }]);
      assert.equal(again.results()?.[name][0].title, title);
    });
  }
});

test("a search with nothing yet is not over before music, eBooks and sports have answered", async (t) => {
  for (const [name, title] of Object.entries(OUTSIDE)) {
    await t.test(name, async (t) => {
      const search = await mountSearch(t);
      await search.installation({});
      await search.search("dune");
      for (const other of search.asked()) if (other !== name) await search.answer(other);
      assert.equal(search.status(), "loading");
      assert.ok(search.loadingRows());
      await search.answer(name, [{ id: "1", title }]);
      assert.equal(search.status(), "done");
      assert.equal(search.results()?.[name][0].title, title);
    });
  }
});

test("a search that found something does not wait for music, eBooks and sports", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  await search.search("dune");
  for (const name of search.asked()) {
    if (Object.hasOwn(OUTSIDE, name)) continue;
    await search.answer(name, name === "cinemeta" ? DUNE : undefined);
  }
  assert.equal(search.status(), "done");
  await search.answer("music", [{ id: "1", title: OUTSIDE.music }]);
  assert.equal(search.results()?.music.length, 1);
});

test("a title of the typed name from TMDB stays before the anime of that name", async (t) => {
  const naruto = film("tt1", "Naruto");
  for (const order of orders(["tmdb", "anime", "cinemeta", "addons"])) {
    const { results } = await firstPlaces(
      t,
      "naruto",
      { tmdb: tmdb(naruto), anime: [anime("Naruto")] },
      order,
    );
    assert.equal(results.topMatch.meta.id, "tt1", order.join(", "));
  }
});

test("an anime hides no film that only shares its script or its number", async (t) => {
  for (const [typed, own, films] of [
    ["дюна", "進撃の巨人", ["Дюна", "Дюна 2", "Брат 2", "كثيب"]],
    ["2", "進撃の巨人 2", ["Дюна 2", "Брат 2"]],
    ["???", "!!!", ["???"]],
  ]) {
    await t.test(own, async (t) => {
      const search = await mountSearch(t);
      await search.installation({});
      await search.search(typed);
      await search.answer("anime", [anime(own)]);
      await search.answer("cinemeta", titles(...films.map((name, i) => film(`tt${i}`, name))));
      assert.deepEqual(
        search.results().movies.map((m) => m.name),
        films,
      );
    });
  }
});

test("an anime hides the film of its name, with or without the accent", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  await search.search("pokemon");
  await search.answer("anime", [anime("Pokémon")]);
  await search.answer(
    "cinemeta",
    titles({ ...film("tt1", "Pokemon"), releaseInfo: "2006" }, film("tt2", "Pokémon 2")),
  );
  assert.deepEqual(
    search.results().movies.map((m) => m.id),
    ["tt2"],
  );
});

test("the same film in another script is shown once", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  await search.search("дюна");
  const from = (id, releaseInfo) => ({ ...film(id, "Дюна"), releaseInfo });
  await search.answer("cinemeta", titles(from("tt1", "2021")));
  await search.answer("addons", titles(from("tt1160419", "2021"), from("tt2", "1984")));
  assert.deepEqual(
    search.results().movies.map((m) => m.releaseInfo),
    ["2021", "1984"],
  );
});

test("an anime that gave the first place to the film of its name does not take it back", async (t) => {
  const naruto = { ...film("tt0409591", "Naruto"), type: "series" };
  const other = film("tt0988824", "Naruto Shippuden");
  const addon = { manifest: { id: "one", resources: ["meta"] }, transportUrl: "one" };
  const answers = {
    anime: [anime("Naruto")],
    tmdb: { ...tmdb(other), query: "naruto" },
    addons: { movies: [], series: [{ ...naruto, addonOrigin: { id: "one" } }] },
  };
  for (const order of orders(["tmdb", "anime", "cinemeta", "addons"])) {
    const search = await mountSearch(t, {
      settings: { searchTmdbTopMatch: true },
      addons: [addon],
    });
    await search.installation({});
    await search.search("naruto");
    const seen = [];
    for (const name of order) {
      await search.answer(name, answers[name]);
      const id = search.results()?.topMatch?.meta.id;
      if (id && id !== seen.at(-1)) seen.push(id);
    }
    assert.equal(new Set(seen).size, seen.length, `${order.join(", ")}: ${seen.join(", ")}`);
    assert.notEqual(seen.at(-1), other.id, order.join(", "));
  }
});

test("film sources that never answer do not keep the anime waiting for ever", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await search.search("demon slayer");
  await search.answer("anime", [anime("Demon Slayer: Kimetsu no Yaiba")]);
  assert.equal(search.results()?.topMatch, null);
  await React.act(async () => t.mock.timers.tick(8000));
  assert.equal(search.results()?.topMatch?.meta.name, "Demon Slayer: Kimetsu no Yaiba");
  assert.equal(search.status(), "done");
});

test("the first place without anime is the best hit of what is asked", async (t) => {
  const spider = film("tt1", "Spider-Man");
  for (const options of [
    { hiddenTabs: { anime: true } },
    { settings: { hideContent: { anime: true } } },
    { settings: { addonOnlyMetadata: true } },
  ]) {
    const search = await mountSearch(t, {
      ...options,
      settings: { searchTmdbTopMatch: true, ...options.settings },
    });
    await search.installation({});
    await search.search("spider");
    assert.ok(!search.asked().includes("anime"));
    await search.answer("tmdb", { ...tmdb(spider), query: "spider" });
    assert.equal(search.results()?.topMatch?.meta.name, "Spider-Man");
  }
});

test("a first place does not follow into the next typed word", async (t) => {
  const search = await mountSearch(t);
  await search.installation({});
  await search.search("naruto");
  await search.answer("anime", [anime("Naruto")]);
  assert.equal(search.results()?.topMatch?.meta.name, "Naruto");
  await search.search("naruto the");
  assert.equal(search.results(), null);
  await search.answer("cinemeta", titles(film("tt1", "Naruto the Movie")));
  await search.answer("tmdb");
  assert.equal(search.results()?.topMatch, null);
});

const show = (id, name) => ({ id, type: "series", name });
const TITLE_SOURCES = ["tmdb", "anime", "cinemeta", "addons"];

/** Every id that stood in first place, in turn, and what had answered when the first one came. */
async function guestPlaces(t, query, answers, order, { settings = {}, addons = [] } = {}) {
  const search = await mountSearch(t, {
    settings: { tmdbKey: "", searchTmdbTopMatch: true, ...settings },
    addons,
  });
  await search.installation({});
  await search.search(query);
  const seen = [];
  let answered = null;
  for (const [i, name] of order.entries()) {
    await search.answer(name, name === "tmdb" ? { ...NOTHING.tmdb, query } : answers[name]);
    const id = search.results()?.topMatch?.meta.id ?? null;
    if (id) answered ??= order.slice(0, i + 1);
    if (id !== (seen.at(-1) ?? null)) seen.push(id);
  }
  return { seen, answered, topMatch: search.results()?.topMatch };
}

test("a guest who types an exact name gets that title in the first place", async (t) => {
  const other = film("tt9", "Dune: Part Two");
  for (const [what, query, answers, wanted] of [
    [
      "the better placed film of that name",
      "dune",
      { cinemeta: titles(other, film("tt1", "Dune"), film("tt2", "DUNE")) },
      "tt1",
    ],
    [
      "a series no film shares its name with",
      "breaking bad",
      { cinemeta: { movies: [film("tt3", "El Camino")], series: [show("tt4", "Breaking Bad")] } },
      "tt4",
    ],
    [
      "the film when both stand equally high",
      "fargo",
      { cinemeta: { movies: [film("tt5", "Fargo")], series: [show("tt6", "Fargo")] } },
      "tt5",
    ],
    [
      "the series when it stands higher",
      "fargo",
      { cinemeta: { movies: [other, film("tt5", "Fargo")], series: [show("tt6", "Fargo")] } },
      "tt6",
    ],
    [
      "the film and not the music video",
      "dune",
      { cinemeta: titles(film("tt1", "Dune")), anime: [anime("DUNE", "MUSIC")] },
      "tt1",
    ],
    [
      "the anime of that name",
      "naruto",
      { cinemeta: titles(film("tt7", "Naruto")), anime: [anime("Naruto")] },
      "mal:1",
    ],
    ["nothing when no name is the same", "dun", { cinemeta: titles(film("tt1", "Dune")) }, null],
  ]) {
    await t.test(what, async (t) => {
      for (const order of orders(TITLE_SOURCES)) {
        const { seen, answered, topMatch } = await guestPlaces(t, query, answers, order);
        assert.deepEqual(seen, wanted ? [wanted] : [], order.join(", "));
        if (!wanted?.startsWith("tt")) continue;
        assert.equal(topMatch.kind, topMatch.meta.type);
        for (const name of ["cinemeta", "anime"])
          assert.ok(answered.includes(name), `${order.join(", ")}: before ${name}`);
      }
    });
  }
});

test("the first place of a guest has the picture and the story of its title", async (t) => {
  const dune = { ...film("tt1", "Dune"), background: "dune.jpg", description: "Sand." };
  const { topMatch } = await guestPlaces(t, "dune", { cinemeta: titles(dune) }, TITLE_SOURCES);
  assert.equal(topMatch.backdrop, "dune.jpg");
  assert.equal(topMatch.overview, "Sand.");
});

test("a guest who hides anime gets the film of that name that is none", async (t) => {
  const search = await mountSearch(t, {
    settings: { tmdbKey: "", hideContent: { anime: true } },
    looksAnime: (meta) => meta.id === "tt1",
  });
  await search.installation({});
  await search.search("death note");
  const both = { movies: [film("tt1", "Death Note"), film("tt2", "Death Note")], series: [] };
  await search.answer("cinemeta", both);
  await search.answer("tmdb", { ...NOTHING.tmdb, query: "death note" });
  assert.equal(search.results()?.topMatch?.meta.id, "tt2");
});

test("the exact name decides nothing with a key or with a metadata add-on", async (t) => {
  const answers = { cinemeta: titles(film("tt1", "Dune")) };
  const addon = { manifest: { id: "one", resources: ["meta"] }, transportUrl: "one" };
  for (const order of orders(TITLE_SOURCES)) {
    for (const options of [{ settings: { tmdbKey: "key" } }, { addons: [addon] }]) {
      const { seen } = await guestPlaces(t, "dune", answers, order, options);
      assert.deepEqual(seen, [], order.join(", "));
    }
  }
});

test("the exact name waits until it is known which add-ons there are", async (t) => {
  const list = Promise.withResolvers();
  const search = await mountSearch(t, { settings: { tmdbKey: "" }, addons: list.promise });
  await search.installation({});
  await search.search("dune");
  await search.answer("anime");
  await search.answer("cinemeta", DUNE);
  assert.equal(search.results().topMatch, null);
  await React.act(async () => list.resolve([]));
  await search.answer("addons");
  assert.equal(search.results().topMatch?.meta.name, "Dune");
});

test("results say whether the first place can still be taken", async (t) => {
  await t.test("until the films, the anime and the add-ons have answered", async (t) => {
    const search = await mountSearch(t, {
      addons: [{ transportUrl: "https://titles.example", manifest: { id: "titles" } }],
    });
    await search.installation({});
    await search.search("arrakis");
    await search.answer("cinemeta", DUNE);
    assert.equal(search.results().topMatchPending, true);
    await search.answer("tmdb", { ...NOTHING.tmdb, query: "arrakis" });
    await search.answer("anime");
    assert.equal(search.results().topMatchPending, true, "an add-on ranks titles as well");
    await search.answer("addons");
    assert.equal(search.results().topMatchPending, false);
    assert.equal(search.results().topMatch, null);
  });
  await t.test("not for an add-on that only has lists", async (t) => {
    const search = await mountSearch(t);
    await search.installation({});
    await search.search("arrakis");
    await search.answer("cinemeta", DUNE);
    await search.answer("tmdb", { ...NOTHING.tmdb, query: "arrakis" });
    assert.equal(search.results().topMatchPending, true, "an anime can get it");
    await search.answer("anime");
    assert.equal(search.results().topMatchPending, false);
  });
  await t.test("while the films are out, though the anime have answered", async (t) => {
    const search = await mountSearch(t);
    await search.installation({});
    await search.search("arrakis");
    await search.answer("cinemeta", DUNE);
    await search.answer("anime");
    assert.equal(search.results().topMatchPending, true);
  });
  await t.test("no longer when a title has it", async (t) => {
    const search = await mountSearch(t, { settings: { searchTmdbTopMatch: true } });
    await search.installation({});
    await search.search("dune");
    await search.answer("tmdb", tmdb(film("tt4", "Dune")));
    assert.equal(search.results().topMatchPending, false);
  });
});

for (const event of ["harbor:addons-changed", "harbor:active-profile-changed"])
  test(`the search asks the add-ons that are installed after ${event}`, async (t) => {
    const addon = (name) => ({ transportUrl: `https://${name}.example`, manifest: { id: name } });
    let installed = [addon("first")];
    const search = await mountSearch(t, { addons: () => installed });
    await search.search("dune");
    assert.deepEqual(search.addonsAsked(), installed);
    installed = [addon("second")];
    await search.event(event);
    await search.pauseTyping();
    assert.deepEqual(search.addonsAsked(), installed, "the same words");
    await search.search("alien");
    assert.deepEqual(search.addonsAsked(), installed, "and the next ones");
  });

test("a late answer about the add-ons of before is not kept for the next words", async (t) => {
  const answers = [];
  const search = await mountSearch(t, {
    addons: () => new Promise((resolve) => void answers.push(resolve)),
  });
  const addon = (name) => ({ transportUrl: `https://${name}.example`, manifest: { id: name } });
  await search.search("dune");
  await search.event("harbor:active-profile-changed");
  await search.pauseTyping();
  assert.equal(answers.length, 2);
  await search.settle(() => answers[1]([addon("second")]));
  await search.settle(() => answers[0]([addon("first")]));
  await search.search("alien");
  assert.deepEqual(search.addonsAsked(), [addon("second")]);
  assert.equal(answers.length, 2, "and they are not asked for again");
});

const FIRST = { id: "first", isPrimary: true };
const SECOND = { id: "second", isPrimary: false };

test("every profile has its own searches, and the first one keeps the list all had", async (t) => {
  const stored = new Map([["harbor.search.recent", JSON.stringify(["horror", "dune"])]]);
  const search = await mountSearch(t, { stored, profile: SECOND });
  assert.deepEqual(search.recent(), []);
  await search.remember("frozen");
  await search.open(FIRST);
  assert.deepEqual(search.recent(), ["horror", "dune"]);
  await search.remember("alien");
  assert.deepEqual(search.recent(), ["alien", "horror", "dune"]);
  await search.open(SECOND);
  assert.deepEqual(search.recent(), ["frozen"]);
  await search.open(FIRST);
  assert.deepEqual(search.recent(), ["alien", "horror", "dune"]);
  await search.forgetSearches();
  assert.ok(![...stored.values()].some((value) => value.includes("horror")), "forgotten for good");
  await search.open(SECOND);
  await search.open(FIRST);
  assert.deepEqual(search.recent(), []);
});

test("a list that an older Harbor wrote meanwhile does not replace the own one", async (t) => {
  const stored = new Map([
    ["harbor.search.recent", JSON.stringify(["horror"])],
    ["harbor.search.recent.first", JSON.stringify(["alien"])],
  ]);
  const search = await mountSearch(t, { stored, profile: FIRST });
  assert.deepEqual(search.recent(), ["alien"]);
});

test("the words one profile has typed are gone when another one opens, and only then", async (t) => {
  const search = await mountSearch(t, { profile: FIRST });
  await search.search("dune");
  await search.open({ ...FIRST, name: "Renamed" });
  assert.equal(search.query(), "dune");
  await search.open(SECOND);
  assert.equal(search.query(), "");
});

test("a replacement query never publishes the previous response or its completion", async (t) => {
  const search = await mountSearch(t);
  await search.search("dune");
  for (const source of QUERIED_ALWAYS)
    await search.answer(source, source === "addons" ? DUNE : undefined);
  assert.equal(search.status(), "done");
  assert.equal(search.results()?.movies[0].name, "Dune");
  await search.search("arrival");
  const first = search.snapshots.find((s) => s.query === "arrival");
  assert.equal(first.status, "typing");
  assert.equal(first.results, null);
  assert.deepEqual(first.addonQueries, []);
});

test("TV publishes local hits once, skips empty responses and keeps the last pending frame", async (t) => {
  const local = { id: "addon", name: "Dune Catalogue", installed: true };
  const search = await mountSearch(t, { tv: true, localAddons: [local] });
  await search.search("dune");
  await search.frame();
  const first = search.results();
  assert.deepEqual(first.addons, [local]);
  await search.answer("sports");
  await search.frame();
  assert.equal(search.results(), first);
  for (const name of search.asked()) {
    if (name !== "addons" && name !== "sports") await search.answer(name);
  }
  await search.answer("addons", DUNE);
  assert.equal(search.status(), "done");
  assert.equal(search.results().movies[0].name, "Dune");
  assert.equal(search.indexReads(), 1);
  const final = search.results();
  await search.frame();
  assert.equal(search.results(), final);
  await search.search("arrival");
  await search.frame();
  assert.equal(search.indexReads(), 2);
});

test("on a TV an empty last answer still lets the right title into the first place", async (t) => {
  for (const [what, settings, query, answers, last, wanted] of [
    ["a guest", { tmdbKey: "" }, "dune", { cinemeta: DUNE }, "anime", "Dune"],
    ["an anime", {}, "spider", { anime: [anime("Spider Riders")] }, "cinemeta", "Spider Riders"],
  ]) {
    await t.test(what, async (t) => {
      const search = await mountSearch(t, { tv: true, settings });
      await search.installation({});
      await search.search(query);
      for (const name of search.asked()) {
        if (name !== last)
          await search.answer(name, name === "tmdb" ? { ...NOTHING.tmdb, query } : answers[name]);
      }
      await search.frame();
      assert.equal(search.results()?.topMatch ?? null, null);
      await search.answer(last);
      await search.frame();
      assert.equal(search.results()?.topMatch?.meta.name, wanted);
    });
  }
});

test("TV search keeps addon order and publishes slot bursts with the next provider frame", async (t) => {
  const search = await mountSearch(t, { tv: true });
  await search.search("dune");
  const previous = search.snapshots.length;
  await search.slot("b", "pending");
  await search.slot("a", "pending");
  assert.equal(search.snapshots.length, previous);
  await search.frame();
  assert.ok(search.loadingRows());
  const slots = () => search.snapshots.at(-1).addonQueries.map((q) => [q.id, q.state]);
  assert.deepEqual(slots(), [
    ["b", "pending"],
    ["a", "pending"],
  ]);
  await search.answer("tmdb");
  await search.slot("a", "failed");
  await search.slot("b", "ok", DUNE.movies);
  await search.answer("addons", DUNE);
  await search.frame();
  assert.deepEqual(slots(), [
    ["b", "ok"],
    ["a", "failed"],
  ]);
  assert.equal(search.results().movies[0].name, "Dune");
  const first = search.results();
  await search.slot("a", "empty");
  for (const name of search.asked())
    if (name !== "addons" && name !== "tmdb") await search.answer(name);
  assert.equal(search.status(), "done");
  assert.deepEqual(slots(), [
    ["b", "ok"],
    ["a", "empty"],
  ]);
  assert.equal(search.results(), first);
  await search.slot("c", "failed");
  await search.search("arrival");
  await search.frame();
  assert.deepEqual(slots(), []);
});

test("TV cancels a pending result when the query changes and settles empty searches", async (t) => {
  const search = await mountSearch(t, { tv: true });
  await search.search("arrival");
  await search.answer("addons", DUNE);
  search.forget();
  await search.search("dune");
  await search.frame();
  assert.equal(search.results(), null);
  assert.equal(search.indexReads(), 1);
  for (const name of search.asked()) await search.answer(name);
  assert.equal(search.status(), "done");
  assert.deepEqual(search.results().movies, []);
});

test("TV keeps loading while the last optional source is outstanding", async (t) => {
  for (const last of ["music", "ebooks", "sports"]) {
    await t.test(last, async (t) => {
      const search = await mountSearch(t, { tv: true });
      await search.installation({ music: true, ebook: true });
      await search.search("dune");
      assert.ok(search.asked().includes(last));
      for (const name of search.asked()) if (name !== last) await search.answer(name);
      await search.frame();
      assert.equal(search.status(), "loading");
      assert.ok(search.loadingRows());
      await search.answer(last);
      assert.equal(search.status(), "done");
    });
  }
});

test("TV spaces search launches without waiting for an earlier provider to answer", async (t) => {
  const turns = [];
  const search = await mountSearch(t, {
    tv: true,
    yieldToBrowser: () => new Promise((resume) => turns.push(resume)),
  });
  await search.installation({ music: true, ebook: true });
  await search.search("dune");
  assert.equal(turns.length, 1);
  assert.ok(!search.asked().includes("anime"));
  await React.act(async () => turns.shift()());
  assert.ok(search.asked().includes("anime"));
  assert.ok(!search.asked().includes("music"));
  assert.equal(turns.length, 1);
  while (turns.length) await React.act(async () => turns.shift()());
  assert.ok(search.asked().includes("music"));
  assert.ok(search.asked().includes("sports"));
});

test("TV drops superseded lookups while yielding to input", async (t) => {
  const task = Promise.withResolvers();
  const search = await mountSearch(t, { tv: true, yieldToBrowser: () => task.promise });
  await search.installation({ music: true, ebook: true });
  await search.search("dune");
  assert.ok(search.asked().includes("tmdb"));
  await search.search("");
  await React.act(async () => task.resolve());
  assert.equal(search.asked().includes("music"), false);
  assert.equal(search.asked().includes("sports"), false);
});

test("TV search prioritizes nearby lists, drains the rest, and cancels on close", async () => {
  const { window } = new JSDOM("<main class='harbor-search-body'></main>");
  Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const observers = new Map();
  const frames = new Set();
  const timers = new Set();
  const enqueue = (queue) => (fn) => {
    queue.add(fn);
    return fn;
  };
  const tick = async (queue) => {
    assert.equal(queue.size, 1);
    const [fn] = queue;
    queue.delete(fn);
    await React.act(async () => {
      fn();
      if (queue === frames) assert.equal(frames.size, 0, "no new batch before React commits");
    });
  };
  const { ResultList } = load(
    "src/components/search/result-list.tsx",
    {
      react: React,
      "react/jsx-runtime": require("react/jsx-runtime"),
      "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
    },
    {
      requestAnimationFrame: enqueue(frames),
      cancelAnimationFrame: (fn) => frames.delete(fn),
      window: { setTimeout: enqueue(timers) },
      clearTimeout: (fn) => timers.delete(fn),
      IntersectionObserver: class {
        constructor(fn) {
          this.fn = fn;
        }
        observe(node) {
          observers.set(node, this.fn);
        }
        disconnect() {
          for (const [node, fn] of observers) if (fn === this.fn) observers.delete(node);
        }
      },
    },
  );
  const main = document.querySelector("main");
  const root = createRoot(main);
  const list = (key, primary = false) =>
    React.createElement(
      ResultList,
      { key, primary, className: "grid" },
      Array.from({ length: 6 }, (_, i) => React.createElement("button", { key: i }, i)),
    );
  const counts = () => Array.from(main.children, (el) => el.children.length);
  try {
    await React.act(async () => root.render([list("distant"), list("near"), list("movies", true)]));
    await React.act(async () => observers.get(main.children[1])([{ isIntersecting: true }]));
    assert.deepEqual(counts(), [0, 0, 3]);
    await tick(frames);
    assert.deepEqual(counts(), [0, 0, 6]);
    await tick(frames);
    await tick(frames);
    assert.deepEqual(counts(), [0, 6, 6]);
    assert.equal(frames.size, 0);
    await tick(timers);
    await tick(frames);
    assert.deepEqual(counts(), [3, 6, 6]);
    assert.equal(timers.size, 1);
  } finally {
    await React.act(async () => root.unmount());
    window.close();
  }
  assert.equal(observers.size + timers.size + frames.size, 0);
});

test("Big Picture includes enabled Music and eBook results with the same actions on both renderers", () => {
  const music = [{ id: "track:1", title: "Dune", subtitle: "Composer", kind: "track" }];
  const ebooks = [{ id: "library:9", title: "Dune", authors: ["Author"] }];
  const results = { ...NOTHING.tmdb, music, ebooks };
  const features = { music: true, ebook: true };
  const { useBpSearch, bpSectionItems } = load("src/views/big-picture/use-bp-search.ts", {
    react: React,
    "@/lib/search-context": {
      useSearch: () => ({ query: "dune", status: "done", results, addonQueries: [] }),
    },
    "@/lib/search-display-state": {
      getSearchDisplayState: () => ({ currentResults: results, hasResults: true }),
    },
    "@/lib/settings": { useSettings: () => ({ settings: { hideContent: {} } }) },
    "@/lib/features/install": {
      useInstallFeatures: () => features,
      useInstallFeaturesReady: () => true,
    },
    "@/lib/iptv/playlists-store": { usePlaylists: () => [] },
    "@/lib/parental": { useParental: () => ({ hiddenTabs: {} }) },
    "@/lib/i18n": { useUiLanguage: () => "en" },
    "@/lib/search-top-match": { matchPersonForQuery: () => null },
    "@/components/search/use-collection-hits": { useCollectionHits: () => [] },
    "./bp-i18n": { useBpT: () => (key) => key },
  });
  function search(filter) {
    let state;
    function Probe() {
      state = useBpSearch(filter);
      return null;
    }
    require("react-dom/server").renderToStaticMarkup(React.createElement(Probe));
    return state;
  }
  assert.equal(search("all").total, 2);
  const events = [];
  const navigation = load(
    "src/lib/music/navigation.ts",
    { "../spooktober-navigation": {} },
    { window: { dispatchEvent() {} } },
  );
  const { bpSearchCellReader } = load("src/views/big-picture/search/bp-search-cells.tsx", {
    "../use-bp-search": { bpSectionItems },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "./bp-search-face": { searchTemplate: () => () => null },
    "../bp-tile-face": {},
    "@/lib/music/navigation": navigation,
    "@/lib/sfx": { SFX: { click() {} } },
    "@/components/addon-logo": {},
    "@/lib/addon-url": {},
    "@/lib/big-picture": { exitBigPicture: () => events.push("exit") },
    "@/lib/search-manga-resolve": {},
    "../bp-result-card": {},
    "../bp-tile": {},
    "../bp-search-rows": { BpSearchCard: () => null },
  });
  for (const filter of ["music", "ebooks"]) {
    const { chips, slots, total } = search(filter);
    assert.equal(total, 1);
    assert.equal(chips.find((c) => c.id === filter).count, 1);
    const readCells = bpSearchCellReader({
      onCommit: () => events.push("commit"),
      openMusic: () => events.push(navigation.takeMusicSearchRequest()),
      openEBook: (book) => events.push(book),
    });
    const [cell] = readCells(slots[0]);
    const copy = { ...slots[0], [filter]: [...slots[0][filter]], pending: false };
    assert.equal(readCells(copy)[0], cell);
    const revised = { ...copy, [filter]: [{ ...copy[filter][0], title: "Updated" }] };
    assert.notEqual(readCells(revised)[0], cell);
    assert.notEqual(bpSearchCellReader({})(slots[0])[0], cell);
    assert.equal(cell.node.props.activate, cell.scene.activate);
    cell.scene.activate();
  }
  assert.deepEqual(events, ["commit", "Dune Composer", "exit", "commit", ebooks[0], "exit"]);
  features.music = false;
  features.ebook = false;
  assert.ok(!search("all").slots.some((s) => s.group === "music" || s.group === "ebooks"));
});

test("title search distinguishes unavailable providers from empty answers on retry", async (t) => {
  const search = await mountSearch(t);
  await search.search("dune");
  for (const name of QUERIED_ALWAYS) {
    if (name === "tmdb") await search.answer(name, null);
    else if (name === "cinemeta") await search.answer(name, { ...NOTHING.cinemeta, failed: true });
    else await search.answer(name);
  }
  assert.equal(search.status(), "done");
  assert.equal(search.failed(), true);
  await search.retry();
  await search.pauseTyping();
  for (const name of QUERIED_ALWAYS) await search.answer(name);
  assert.equal(search.status(), "done");
  assert.equal(search.failed(), false);
});

test("a search that times out on every source offers retry", async (t) => {
  const search = await mountSearch(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await search.search("offline");
  assert.equal(search.failed(), false);
  await React.act(async () => t.mock.timers.tick(60_000));
  assert.equal(search.status(), "done");
  assert.equal(search.failed(), true);
});
