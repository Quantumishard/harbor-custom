import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as icons from "lucide-react";
import { createRoot } from "react-dom/client";
import * as leave from "../src/lib/player/leave-confirm";
import * as justCame from "../src/lib/player/just-came";
import * as loadIdentity from "../src/lib/player/load-identity";
import * as playbackEnd from "../src/lib/player/playback-end";
import { stepBack } from "../src/lib/app-back";
import * as back from "../src/lib/back-intercept";
import * as pickerReturn from "../src/lib/picker-return";
import * as phonePlayback from "../src/lib/remote/phone-playback";
import * as dockedNavigation from "../src/lib/player/docked-navigation";
import { isBackKey } from "../src/lib/keyboard-navigation/geometry";
import { findHotkeyMatch, shouldHandleGlobalKeyboardEvent } from "../src/lib/hotkeys";
import * as filterNames from "../src/views/filter/filter-key";

function harness() {
  const dom = new JSDOM("<body><div id='app'></div>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    CustomEvent: dom.window.CustomEvent,
    localStorage: dom.window.localStorage,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const calls: unknown[] = [];
  let fullscreen = false;
  const dependencies: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": icons,
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/social/open-profile": {
      registerProfileDestination: () => () => {},
      subscribeOpenProfile: () => () => {},
    },
    "@/lib/social/user-discovery-open": { requestOpenUserDiscovery: () => calls.push("discovery") },
    "@/lib/social/open-group": { subscribeOpenGroup: () => () => {} },
    "./discover": { trackEvent: () => {}, profileFromMeta: () => ({}) },
    "./settings": { useSettings: () => ({ settings: {} }) },
    "./smooth-scroll": {},
    "./platform": { isWebOsTv: () => false, isTvBuild: () => false },
    "./scene/scene-page": { useScenePort: () => {} },
    "./scroll-activity": { noteScrollActivity: () => {} },
    "./together/provider": { useTogether: () => ({ snapshot: { state: "idle" } }) },
    "./fullscreen-state": { beginMarathonAdvance: () => calls.push("advance") },
    "./back-intercept": back,
    "./section-back": { useSectionBackActive: () => false },
    "@/lib/big-picture": { useBigPictureActive: () => false },
    "@/lib/profiles": { useProfiles: () => ({ activeProfile: { id: "fixture-profile" } }) },
    "./picker-return": pickerReturn,
    "@/views/filter/filter-key": filterNames,
    "./player/docked-navigation": dockedNavigation,
    "./remote/phone-playback": phonePlayback,
    "@/lib/keyboard-navigation": { captureFocusReturn: () => () => {} },
    "@/lib/keyboard-navigation/geometry": { isBackKey },
    // Navigation must remain independent of the player confirmation store.
    "./player/leave-confirm": new Proxy(
      {},
      {
        get: () => () => assert.fail("ordinary navigation invoked a player departure interceptor"),
      },
    ),
    "@/lib/player/leave-confirm": leave,
    "@/lib/picker-cache": { clearOnePickerCache: () => {} },
    "@/lib/playback-history": {
      clearPlayback: () => {},
      readPlayback: () => null,
      savePlayback: (...args: unknown[]) => calls.push(["playback", ...args]),
      streamMatchesEntry: () => false,
    },
    "@/lib/player/just-came": justCame,
    "@/lib/player/load-identity": loadIdentity,
    "@/lib/player/playback-clock": { getPlaybackPosition: () => 42 },
    "@/lib/player/playback-end": playbackEnd,
    "@/lib/resume": { saveResumeMs: (...args: unknown[]) => calls.push(["resume", ...args]) },
    "@/lib/fullscreen-state": {
      isAnyFullscreen: async () => fullscreen,
      exitAnyFullscreen: async () => calls.push("exit-fullscreen"),
      exitWindowFullscreenOnPlayerClose: async () => calls.push("fullscreen"),
    },
    "../player-utils": { MAX_AUTORETRY_ATTEMPTS: 3 },
    "@/lib/theme-auth": {
      authToken: () => null,
      currentAuthor: () => null,
      subscribeAuthor: () => () => {},
    },
    "@/lib/active-profile-id": { isNuvioProviderActive: () => false },
    "@/lib/settings": {
      useSettings: () => ({
        settings: { animeWatchedThreshold: 85, nonAnimeWatchedThreshold: 85 },
      }),
    },
    "@/lib/watched-threshold": { isAnimePlayback: () => false, watchedThreshold: () => 85 },
    "@/lib/nuvio/nuvio-client": {
      getNuvioAccountId: () => null,
      isNuvioProviderActive: () => false,
      loadNuvioState: () => ({ profiles: [], activeProfileIndex: 1 }),
    },
  };
  const load = (path: string): any => {
    const module = { exports: {} };
    const output = ts.transpileModule(
      readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText;
    new Function("require", "module", "exports", output)(
      (id: string) => {
        assert.ok(id in dependencies, `Unexpected dependency ${id}`);
        return dependencies[id];
      },
      module,
      module.exports,
    );
    return module.exports;
  };
  const root = createRoot(document.querySelector("#app")!);
  return {
    dom,
    root,
    calls,
    load,
    dependencies,
    setFullscreen: (value: boolean) => {
      fullscreen = value;
    },
    async dispose() {
      await React.act(() => leave.closeLeaveConfirm());
      await React.act(() => root.unmount());
      dom.window.close();
    },
  };
}

test("Settings and ordinary routes use the existing view stack without a player leave interceptor", async () => {
  const h = harness();
  const { ViewProvider, useView } = h.load("src/lib/view.tsx");
  let view: any;
  function Probe() {
    view = useView();
    return null;
  }
  try {
    await React.act(() => h.root.render(jsx.jsx(ViewProvider, { children: jsx.jsx(Probe, {}) })));
    const source = {
      url: "fixture://video",
      meta: { id: "fixture", name: "Fixture", type: "movie" },
    };
    await React.act(() => view.openPlayer(source));
    await React.act(() => view.openSettings("player"));
    assert.equal(view.topKind, "settings");
    assert.equal(leave.getLeaveConfirm().open, false);
    await React.act(() => view.goBack());
    assert.equal(view.player, source, "Settings retains the official return-to-player stack");
    await React.act(() => view.goForward());
    assert.equal(view.topKind, "settings");
    await React.act(() => view.goBack());
    await React.act(() => view.setView("library"));
    assert.equal(view.topKind, "library");
    await React.act(() => view.openPlayer(source));
    await React.act(() => view.openProfile("another-person"));
    assert.equal(view.topKind, "profile");
    assert.equal(leave.getLeaveConfirm().open, false);
    const stack = [...view.stackKinds];
    await React.act(() => view.openUserDiscovery());
    assert.deepEqual(view.stackKinds, stack, "discovery opens over the current page");
    assert.ok(h.calls.includes("discovery"));
  } finally {
    await h.dispose();
  }
});

// In strict mode like the app: React hands every change of the stack over twice there.
async function openApp(h: ReturnType<typeof harness>) {
  const { ViewProvider, useView } = h.load("src/lib/view.tsx");
  let view: any;
  function Probe() {
    view = useView();
    return null;
  }
  await React.act(() =>
    h.root.render(
      jsx.jsx(React.StrictMode, {
        children: jsx.jsx(ViewProvider, { children: jsx.jsx(Probe, {}) }),
      }),
    ),
  );
  return () => view;
}

const place = (fallback: number) => ({ delta: 0, fallback });
const person = () => (view: any) => view.openPerson(287);
const genre = () => (view: any) =>
  view.openFilter({ kind: "genre", mediaType: "movie", name: "Drama", id: 18 });
const dockedPlayer = () => ({
  url: "http://a/b",
  meta: { id: "x", type: "movie" },
  pipDocked: true,
});

test("a page one opens begins at its top, Back and Forward find its place", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    const pages: ((view: any) => void)[] = [
      person(),
      genre(),
      (view) => view.openFilter({ kind: "year", mediaType: "tv", value: 2008 }),
      (view) => view.openGrid({ title: "Popular", fetcher: async () => [] }),
      (view) => view.openBrands("studio"),
      (view) => view.openAward("oscar"),
      (view) => view.openAnimeAward("crunchyroll"),
      (view) => view.openCuratedList("criterion"),
      (view) => view.openCollection(10),
      (view) =>
        view.openMeta({ id: "addon:list", type: "movie", name: "List", isCollection: true }),
      (view) => view.openCollections(),
      (view) => view.openService("netflix"),
      (view) => view.openFolderHub({ id: "folder" }, "source"),
      (view) => view.openEpisodeDetail("tt0903747", 3, 7),
      (view) => view.openPeople(),
      (view) => view.openProfile("somebody"),
      (view) => view.setView("downloads"),
    ];
    now().rememberRowScroll("home:popular", 560);
    for (const open of pages) {
      await React.act(() => open(now()));
      const key = now().topPath;
      now().rememberScroll(key, place(6000));
      now().rememberRowScroll(`${key}:first`, 900);
      await React.act(() => now().goBack());
      assert.equal(now().topPath, "home");
      await React.act(() => now().goForward());
      assert.equal(now().topPath, key);
      assert.deepEqual(now().recallScroll(key), place(6000), key);
      assert.equal(now().recallRowScroll(`${key}:first`), 900, key);
      await React.act(() => now().goBack());
      await React.act(() => open(now()));
      assert.equal(now().recallScroll(key), null, key);
      assert.equal(now().recallRowScroll(`${key}:first`), null, key);
      await React.act(() => now().goBack());
    }
    assert.equal(now().recallRowScroll("home:popular"), 560);
  } finally {
    await h.dispose();
  }
});

// Draws a view with stand-ins for all it imports. onPlace hears the name it keeps its place under.
function draw(
  file: string,
  view: string,
  props: object,
  onPlace: (name: string, ref?: unknown, active?: boolean) => void,
  state: unknown = null,
  known: Record<string, unknown> = {},
) {
  const anything: any = new Proxy(() => anything, {
    get: (_, part) => (part === Symbol.toPrimitive ? () => "" : anything),
  });
  const parts: Record<string, unknown> = {
    react: {
      ...React,
      useRef: (current: unknown) => ({ current }),
      useState: (first: any) => [
        (typeof first === "function" ? first() : first) ?? state,
        () => {},
      ],
      useMemo: (make: () => unknown) => make(),
      useCallback: (run: unknown) => run,
      useContext: () => anything,
      useId: () => "id",
      useSyncExternalStore: (_: unknown, now: () => unknown) => now(),
      useEffect: () => {},
      useLayoutEffect: () => {},
    },
    "react/jsx-runtime": jsx,
    "@/lib/view": { useView: () => anything, useScrollMemory: onPlace },
    "./filter/filter-key": filterNames,
    "@/lib/sports/hub-cache": {
      gameKey: (game: any) => `${game.source ?? "espn"}:${game.league}:${game.id}`,
    },
    "@/lib/sports/legacy-esports-match": { legacyEsportsMatch: () => null },
    ...known,
  };
  const module = { exports: {} as any };
  new Function(
    "require",
    "module",
    "exports",
    ts.transpileModule(readFileSync(new URL(`../src/views/${file}`, import.meta.url), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
  )((id: string) => parts[id] ?? anything, module, module.exports);
  const drawn = module.exports[view](props);
  return { drawn, further: () => drawn.type(drawn.props) };
}

/** A part of a view that is drawn from its own file as well, not by a stand-in. */
const real = (
  file: string,
  view: string,
  onPlace: Parameters<typeof draw>[3],
  known?: Record<string, unknown>,
) => ({
  [view]: (props: object) => {
    const { drawn, further } = draw(file, view, props, onPlace, null, known);
    return typeof drawn.type === "function" ? further() : drawn;
  },
});

function placeName(
  file: string,
  view: string,
  props: object,
  known: (heard: Parameters<typeof draw>[3]) => Record<string, unknown> = () => ({}),
): string {
  let name = "";
  const heard = (key: string, _ref?: unknown, active = true) => {
    name = key;
    // A view with several pages in it goes on to the one that is open.
    if (active) throw new Error("far enough");
  };
  try {
    draw(file, view, props, heard, null, known(heard)).further();
  } catch (error) {
    if (!name) throw error;
  }
  return name;
}

function rowNames(node: any): string[] {
  if (Array.isArray(node)) return node.flatMap(rowNames);
  if (!node || typeof node !== "object") return [];
  const { scrollKey, children } = node.props;
  return [...(scrollKey ? [scrollKey] : []), ...rowNames(children)];
}

test("a click sends the rows to their start, too: their names begin with the page's", async () => {
  const h = harness();
  try {
    const { frameKey } = h.load("src/lib/view.tsx");
    const france = { kind: "country", mediaType: "movie", name: "France", iso: "FR" };
    const year = { kind: "year", mediaType: "movie", value: 2008 };
    const folder = { id: "folder", title: "Folder", catalogSources: [{ catalogId: "one" }] };
    for (const [frame, file, view, props, state] of [
      [
        { kind: "filter", filter: france },
        "filter/country-canon.tsx",
        "CountryCanon",
        { name: "France", mediaType: "movie", titles: null },
      ],
      [
        { kind: "filter", filter: year },
        "filter/year-top-ten.tsx",
        "YearTopTen",
        { year: 2008 },
        Array.from({ length: 5 }, () => ({ awardYear: 2008 })),
      ],
      [
        { kind: "folder-hub", folder, sourceId: "source" },
        "folder-hub.tsx",
        "FolderHubView",
        { folder, sourceId: "source" },
      ],
      [
        { kind: "profile", handle: "somebody" },
        "profile/ratings-card.tsx",
        "RatingsCard",
        { handle: "somebody", ratings: { count: 1, avg: 8, recent: [] } },
      ],
      [
        { kind: "profile", handle: "somebody" },
        "profile/favorites-showcase.tsx",
        "FavoritesRow",
        { handle: "somebody", kind: "game", items: [] },
      ],
    ] as [object, string, string, object, unknown?][]) {
      const names = rowNames(draw(file, view, props, () => {}, state).drawn);
      assert.equal(names.length, 1, file);
      assert.ok(names[0].startsWith(`${frameKey(frame)}:`), names[0]);
    }
  } finally {
    await h.dispose();
  }
});

test("a page keeps its place under the name that a click forgets", async () => {
  const h = harness();
  try {
    const { frameKey } = h.load("src/lib/view.tsx");
    const folder = { id: "folder", name: "Folder", items: [], sources: [] };
    const filter = { kind: "genre", mediaType: "movie", name: "Drama", id: 18 };
    const year = { kind: "year", mediaType: "tv", value: 2008 };
    const studio = { kind: "studio", mediaType: "movie", name: "Studio", id: 7 };
    const grid = { title: "Popular", fetcher: async () => [] };
    const game = { source: "espn", league: "nba", id: "7" };
    const on = (view: object) => (heard: unknown) => ({
      "@/lib/view": { useView: () => view, useScrollMemory: heard },
    });
    const list = { id: "addon:list", type: "movie", name: "List", isCollection: true };
    for (const [frame, file, view, props, known] of [
      [{ kind: "person", id: 287 }, "person.tsx", "PersonView", { personId: 287 }],
      [{ kind: "filter", filter }, "filter.tsx", "FilterView", { filter }],
      [{ kind: "filter", filter: year }, "filter.tsx", "FilterView", { filter: year }],
      [{ kind: "filter", filter: studio }, "filter.tsx", "FilterView", { filter: studio }],
      [{ kind: "grid", grid }, "grid.tsx", "GridView", { grid }],
      [{ kind: "brands", brand: "studio" }, "brands.tsx", "BrandsView", { brand: "studio" }],
      [{ kind: "award", awardType: "oscar" }, "award.tsx", "AwardView", { awardType: "oscar" }],
      [
        { kind: "anime-award", sourceId: "crunchyroll" },
        "anime-award.tsx",
        "AnimeAwardView",
        { sourceId: "crunchyroll" },
      ],
      [
        { kind: "curated-list", listId: "criterion" },
        "curated-list.tsx",
        "CuratedListView",
        { listId: "criterion" },
      ],
      [{ kind: "collection", id: 10 }, "collection.tsx", "CollectionView", { collectionId: 10 }],
      [
        { kind: "addon-collection", meta: list },
        "addon-collection.tsx",
        "AddonCollectionView",
        { meta: list },
      ],
      [{ kind: "collections" }, "collections.tsx", "CollectionsView", {}],
      [
        { kind: "service", service: "netflix" },
        "service.tsx",
        "ServiceView",
        { service: "netflix" },
      ],
      [
        { kind: "folder-hub", folder, sourceId: "source" },
        "folder-hub.tsx",
        "FolderHubView",
        { folder, sourceId: "source" },
      ],
      [
        { kind: "episode-detail", seriesId: "tt1", season: 3, episode: 7 },
        "episode-detail.tsx",
        "EpisodeDetailView",
        { seriesId: "tt1", season: 3, episode: 7 },
      ],
      [{ kind: "people", nonce: 1 }, "people.tsx", "PeopleView", {}],
      [
        { kind: "profile", handle: "somebody" },
        "profile/profile.tsx",
        "ProfileView",
        { handle: "somebody" },
      ],
      [{ kind: "downloads" }, "downloads.tsx", "DownloadsView", {}],
      [
        { kind: "match-detail", game, eventGames: [game] },
        "sports/hub-event-page.tsx",
        "HubEventPage",
        { game, games: [game] },
      ],
      [
        { kind: "match-detail", game, eventGames: [game] },
        "sports/hub-event-page.tsx",
        "HubEventPage",
        { game, games: [game] },
        (heard) => {
          // The feed knows the match under a name of its own.
          const legacy = {
            "@/lib/sports/legacy-esports-match": {
              legacyEsportsMatch: () => ({ game: "dota2", id: "7" }),
            },
          };
          return {
            ...legacy,
            "./legacy-esports-event": real(
              "sports/legacy-esports-event.tsx",
              "LegacyEsportsEvent",
              heard,
              {
                ...legacy,
                "./esports-match": real("sports/esports-match.tsx", "EsportsMatchView", heard),
              },
            ),
          };
        },
      ],
      [
        { kind: "manga", mangaId: "one" },
        "manga.tsx",
        "MangaView",
        {},
        on({ mangaId: "one", topKind: "manga" }),
      ],
      [
        { kind: "picker", meta: list, episode: { season: 3, episode: 7 }, attempt: 2 },
        "play-picker.tsx",
        "PlayPicker",
        { meta: list, episode: { season: 3, episode: 7 }, attempt: 2 },
      ],
    ] as [object, string, string, object, Parameters<typeof placeName>[3]?][])
      assert.equal(placeName(file, view, props, known), frameKey(frame), file);
  } finally {
    await h.dispose();
  }
});

test("a title and the streams to pick from open where one left them", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    const title = { id: "tt0133093", type: "movie", name: "The Matrix" };
    for (const open of [() => now().openMeta(title), () => now().openPicker(title)]) {
      await React.act(open);
      const key = now().topPath;
      now().rememberScroll(key, place(6000));
      await React.act(() => now().goBack());
      await React.act(open);
      assert.deepEqual(now().recallScroll(key), place(6000), key);
      await React.act(() => now().goBack());
    }
  } finally {
    await h.dispose();
  }
});

test("two studios of one name are two pages", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    const studio = (id: number) => ({ kind: "studio", mediaType: "movie", name: "Studio", id });
    await React.act(() => now().openFilter(studio(7)));
    const first = now().topPath;
    await React.act(() => now().openFilter(studio(7)));
    assert.equal(now().topPath, first);
    await React.act(() => now().openFilter(studio(8)));
    assert.notEqual(now().topPath, first);
    await React.act(() => now().goBack());
    assert.equal(now().topPath, first);
  } finally {
    await h.dispose();
  }
});

test("a page is where it was once the player over it is closed", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    await React.act(() => genre()(now()));
    const key = now().topPath;
    now().rememberScroll(key, place(6000));
    await React.act(() =>
      now().openPlayer({ url: "http://a/b", meta: { id: "x", type: "movie" } }),
    );
    await React.act(() => now().exitPlayer());
    assert.equal(now().topPath, key);
    assert.deepEqual(now().recallScroll(key), place(6000));
  } finally {
    await h.dispose();
  }
});

test("a page that is open twice has a place for each time", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    await React.act(() => genre()(now()));
    const key = now().topPath;
    now().rememberScroll(key, place(6000));
    await React.act(() => person()(now()));
    for (const second of [300, 400]) {
      await React.act(() => genre()(now()));
      assert.equal(now().recallScroll(key), null);
      now().rememberScroll(key, place(second));
      await React.act(() => now().goBack());
    }
    await React.act(() => now().goBack());
    assert.equal(now().topPath, key);
    assert.deepEqual(now().recallScroll(key), place(6000));
    now().rememberScroll(key, place(6500));
    await React.act(() => person()(now()));
    await React.act(() => now().goBack());
    assert.deepEqual(now().recallScroll(key), place(6500));
  } finally {
    await h.dispose();
  }
});

for (const docked of [false, true])
  test(`Forward finds the second of two equal pages where it was${docked ? ", a player beside it" : ""}`, async () => {
    const h = harness();
    try {
      const now = await openApp(h);
      await React.act(() => genre()(now()));
      const key = now().topPath;
      now().rememberScroll(key, place(6000));
      await React.act(() => person()(now()));
      await React.act(() => genre()(now()));
      now().rememberScroll(key, place(300));
      if (docked) await React.act(() => now().openPlayer(dockedPlayer()));
      const go = async (way: "goBack" | "goForward") => {
        await React.act(() => now()[way]());
        await React.act(() => now()[way]());
        assert.equal(now().topPath, key);
      };
      await go("goBack");
      assert.deepEqual(now().recallScroll(key), place(6000));
      now().rememberScroll(key, place(6500));
      await go("goForward");
      assert.deepEqual(now().recallScroll(key), place(300));
      now().rememberScroll(key, place(450));
      await go("goBack");
      assert.deepEqual(now().recallScroll(key), place(6500));
      await go("goForward");
      assert.deepEqual(now().recallScroll(key), place(450));
    } finally {
      await h.dispose();
    }
  });

test("the way back from a book finds the books where one left them", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    await React.act(() => now().setView("ebook"));
    now().rememberScroll("ebook", place(2000));
    now().rememberRowScroll("ebook:first", 640);
    await React.act(() => now().openEBook("dune"));
    const book = now().topPath;
    assert.notEqual(book, "ebook");
    now().rememberScroll(book, place(900));
    await React.act(() => now().openEBook());
    assert.equal(now().topPath, "ebook");
    assert.deepEqual(now().recallScroll("ebook"), place(2000));
    assert.equal(now().recallRowScroll("ebook:first"), 640);
    await React.act(() => now().openEBook("dune"));
    assert.equal(now().recallScroll(book), null);
  } finally {
    await h.dispose();
  }
});

test("a page opened under a docked player begins at its top too", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    await React.act(() => genre()(now()));
    const key = now().topPath;
    await React.act(() => now().goBack());
    await React.act(() => now().openPlayer(dockedPlayer()));
    now().rememberScroll("home", place(700));
    now().rememberScroll(key, place(6000));
    await React.act(() => genre()(now()));
    assert.equal(now().topPath, key);
    assert.equal(now().recallScroll(key), null);
    assert.deepEqual(now().recallScroll("home"), place(700));
  } finally {
    await h.dispose();
  }
});

test("a film in a window of its own leaves the pages before it, not the search for its source", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    const film = { id: "tt1", type: "movie", name: "One" };
    const src = { url: "http://a/one", meta: film };
    await React.act(() => now().openMeta(film));
    const title = now().topPath;
    now().rememberScroll(title, place(800));
    await React.act(() => now().openPicker(film, undefined, { autoPlay: true }));
    await React.act(() => now().openPlayer(src));
    await React.act(() => now().setPipDocked(true));
    assert.equal(now().topPath, title);
    assert.deepEqual(now().recallScroll(title), place(800));
    await React.act(() => now().replacePlayerSrc({ url: "http://a/two", meta: film }));
    assert.deepEqual([now().topPath, now().player.url], [title, "http://a/two"]);
    await React.act(() => now().setPipDocked(false));
    assert.equal(now().topKind, "player");
    await React.act(() => now().goBack());
    assert.equal(now().topPath, title);
  } finally {
    await h.dispose();
  }
});

// Files on the disk that Harbor knows no title of have an id each, and with it a player each.
test("a film that gets a player of its own begins in Harbor, not in the window of the one before", async () => {
  const h = harness();
  try {
    const now = await openApp(h);
    const file = (id: string) => ({ url: `C:/${id}`, meta: { id, type: "movie", name: id } });
    await React.act(() => now().openPlayer(file("local:1")));
    await React.act(() => now().setPipDocked(true));
    assert.equal(now().topKind, "home");
    await React.act(() => now().replacePlayerSrc(file("local:2")));
    assert.deepEqual([now().topKind, now().player.url], ["player", "C:/local:2"]);
  } finally {
    await h.dispose();
  }
});

test("handing visibility to the TV shell suspends the desktop idle timer and input handlers", async () => {
  const h = harness();
  try {
    const noop = () => {};
    h.dependencies["@/lib/player/playback-clock"] = {
      getSeekHovering: () => false,
      subscribeSeekHovering: () => noop,
    };
    h.dependencies["@/lib/player/jump-marks"] = {
      jumpMarksVisible: () => false,
      subscribeJumpMarks: () => noop,
    };
    h.dependencies["../player-utils"] = { CHROME_HIDE_MS_PLAYING: 2000 };
    const { useChromeVisibility } = h.load("src/views/player/hooks/use-chrome-visibility.ts");
    let changes = 0;
    let timers = 0;
    const setChromeHidden = () => {
      changes++;
    };
    window.setTimeout = () => ++timers;
    function Probe({ external }: { external: boolean }) {
      useChromeVisibility({
        external,
        phonePlayer: false,
        playing: true,
        drawMode: false,
        pipMode: false,
        setChromeHidden,
        keyboardPauseShowsControls: true,
      });
      return null;
    }
    const render = (external: boolean) =>
      React.act(() => h.root.render(React.createElement(Probe, { external })));
    await render(true);
    const root = document.documentElement;
    assert.equal(root.hasAttribute("data-player-chrome-mounted"), true);
    assert.equal(root.hasAttribute("data-player-chrome-visible"), false);
    await React.act(() => {
      window.dispatchEvent(new window.MouseEvent("mousemove"));
    });
    assert.equal(changes, 0);
    assert.equal(timers, 0);
    await render(false);
    assert.equal(root.hasAttribute("data-player-chrome-visible"), true);
    assert.ok(timers > 0);
    await render(true);
    const before = changes;
    await React.act(() => {
      window.dispatchEvent(new window.MouseEvent("mousemove"));
    });
    assert.equal(changes, before);
    assert.equal(root.hasAttribute("data-player-chrome-visible"), false);
  } finally {
    await h.dispose();
  }
});

test("HTML captions follow the transport without waking native subtitle styling", async () => {
  const h = harness();
  try {
    const { useReportPlayerControlsInset, useSubtitleLiftCover } = h.load(
      "src/lib/player/controls-inset.ts",
    );
    const bar = document.createElement("div");
    bar.getBoundingClientRect = () => new window.DOMRect(0, window.innerHeight * 0.8, 300, 100);
    const ref = { current: bar };
    const updates: number[] = [];
    let overlay = 0;
    const Media = React.memo(function Media({ native }: { native: boolean }) {
      updates.push(useSubtitleLiftCover(true, 10, native));
      return null;
    });
    function Overlay({ margin }: { margin: number }) {
      overlay = useSubtitleLiftCover(true, margin);
      return null;
    }
    function Report({ visible }: { visible: boolean }) {
      useReportPlayerControlsInset(ref, visible);
      return null;
    }
    const render = (visible: boolean, margin = 10, native = false) =>
      React.act(() =>
        h.root.render(
          React.createElement(
            React.Fragment,
            null,
            React.createElement(Media, { native }),
            React.createElement(Overlay, { margin }),
            React.createElement(Report, { visible }),
          ),
        ),
      );
    await render(false);
    await render(true);
    assert.equal(overlay, 0.2);
    assert.deepEqual(updates, [0]);
    await render(true, 15);
    assert.equal(overlay, 0, "manual movement pauses the lift");
    await render(false, 15);
    await render(true, 15);
    assert.equal(overlay, 0.2);
    assert.deepEqual(updates, [0]);
    await render(true, 15, true);
    await render(false, 15, true);
    assert.deepEqual(updates, [0, 0.2, 0]);
  } finally {
    await h.dispose();
  }
});

test("player controls only wake navigation when they affect visible app chrome", async () => {
  for (const mode of ["big-picture", "webos", "desktop", "docked", "together"]) {
    const h = harness();
    try {
      h.dependencies["./platform"] = {
        isWebOsTv: () => mode !== "desktop",
        isTvBuild: () => mode !== "desktop",
      };
      h.dependencies["@/lib/big-picture"] = { useBigPictureActive: () => mode === "big-picture" };
      if (mode === "together") {
        h.dependencies["./together/provider"] = {
          useTogether: () => ({ snapshot: { state: "joined" } }),
        };
      }
      const { ViewProvider, useView } = h.load("src/lib/view.tsx");
      let view: any;
      let renders = 0;
      function Probe() {
        view = useView();
        renders++;
        return null;
      }
      await React.act(() => h.root.render(jsx.jsx(ViewProvider, { children: jsx.jsx(Probe, {}) })));
      const source = {
        url: "fixture://video",
        meta: { id: "fixture", name: "Fixture", type: "movie" },
        sportsDocked: mode === "docked",
      };
      await React.act(() => view.openPlayer(source));
      const hidden = mode === "big-picture" || mode === "webos";
      const before = renders;
      await React.act(() => view.setChromeHidden(true));
      assert.equal(view.chromeHidden, true, mode);
      await React.act(() => view.setChromeHidden(false));
      assert.equal(view.chromeHidden, hidden, mode);
      assert.equal(renders - before, hidden ? 0 : 2, mode);
      await React.act(() => view.goBack());
      assert.equal(view.chromeHidden, mode === "big-picture", mode);
    } finally {
      await h.dispose();
    }
  }
});

test("card and row actions stay stable across navigation while view consumers update", async () => {
  const h = harness();
  try {
    const { ViewProvider, useView, useViewActions } = h.load("src/lib/view.tsx");
    let view: any;
    let actions: any;
    let renders = 0;
    const RowConsumer = React.memo(function RowConsumer() {
      actions = useViewActions();
      renders++;
      return null;
    });
    function ViewConsumer() {
      view = useView();
      return null;
    }
    await React.act(() =>
      h.root.render(
        React.createElement(
          ViewProvider,
          null,
          React.createElement(RowConsumer),
          React.createElement(ViewConsumer),
        ),
      ),
    );
    const original = actions;
    const before = renders;
    actions.rememberRowScroll("fixture-row", 123);
    await React.act(() => view.setView("library"));
    assert.equal(view.topKind, "library");
    assert.equal(actions, original);
    assert.equal(renders, before, "navigation must not wake every card and row");
    actions.rememberRowScroll("fixture-row", 456);
    assert.equal(actions.recallRowScroll("fixture-row"), 456);
  } finally {
    await h.dispose();
  }
});

test("Back on a main page is left to the navigation, and used where there is something to go back to", async () => {
  const h = harness();
  const { ViewProvider, useView } = h.load("src/lib/view.tsx");
  let view: any;
  function Probe() {
    view = useView();
    return null;
  }
  const press = async () => {
    let used: boolean | undefined;
    await React.act(() => {
      used = stepBack(view.canGoBack, view.goBack, new EventTarget());
    });
    return used;
  };
  try {
    await React.act(() => h.root.render(jsx.jsx(ViewProvider, { children: jsx.jsx(Probe, {}) })));
    for (const page of ["home", "movies", "library", "games", "live", "kids"]) {
      await React.act(() => view.setView(page));
      assert.equal(await press(), false, page);
      assert.equal(view.topKind, page);

      await React.act(() => view.openMeta({ id: "tt1", name: "Fixture", type: "movie" }));
      assert.equal(await press(), true, `a title over ${page}`);
      assert.equal(view.topKind, page);

      await React.act(() => view.openSettings("player"));
      assert.equal(await press(), true, `the settings over ${page}`);
      assert.equal(view.topKind, page);
    }

    let closed = 0;
    const remove = back.pushBackHandler(() => {
      closed++;
      return true;
    });
    assert.equal(await press(), true, "a menu that is open on the page");
    assert.equal(closed, 1);
    remove();
    assert.equal(await press(), false);
  } finally {
    await h.dispose();
  }
});

test("only slides playing trailers follow Home coverage by details, picker and player", async () => {
  const h = harness();
  try {
    const { ViewProvider, useView, useViewActions, useHomeTrailerAllowed } =
      h.load("src/lib/view.tsx");
    let view: any;
    const history: boolean[] = [];
    let inactive = 0;
    function Probe() {
      view = useView();
      return null;
    }
    function Slide({ play }: { play: boolean }) {
      useViewActions();
      const allowed = useHomeTrailerAllowed(play);
      if (play) history.push(allowed);
      else {
        assert.equal(allowed, false);
        inactive++;
      }
      return null;
    }
    await React.act(() =>
      h.root.render(
        React.createElement(
          ViewProvider,
          null,
          jsx.jsx(Probe, {}),
          jsx.jsx(Slide, { play: false }),
          jsx.jsx(Slide, { play: true }),
        ),
      ),
    );
    const before = inactive;
    const meta = { id: "tt10", name: "Fixture", type: "movie" };
    await React.act(() => view.openMeta(meta));
    await React.act(() => view.openPicker(meta));
    await React.act(() => view.openPlayer({ meta, url: "fixture://movie" }));
    assert.deepEqual(history, [true, false]);
    await React.act(() => view.setView("home"));
    await React.act(() => view.openPlayer({ meta, url: "fixture://movie" }));
    await React.act(() => view.setView("home"));
    await React.act(() => view.openPicker(meta));
    await React.act(() => view.setView("library"));
    assert.deepEqual(history, [true, false, true, false, true, false]);
    assert.equal(inactive, before);
  } finally {
    await h.dispose();
  }
});

test("push, Back, and Forward save scroll before changing the active view", async () => {
  const h = harness();
  const { ViewProvider, useView } = h.load("src/lib/view.tsx");
  let view: any;
  const savedFrom: string[] = [];
  function Probe() {
    view = useView();
    return null;
  }
  try {
    await React.act(() => h.root.render(jsx.jsx(ViewProvider, { children: jsx.jsx(Probe, {}) })));
    const unregister = view.registerScrollSave(() => savedFrom.push(view.topKind));
    await React.act(() => view.openMeta({ id: "tt1", name: "Fixture", type: "movie" }));
    await React.act(() => view.goBack());
    await React.act(() => view.goForward());
    assert.deepEqual(savedFrom, ["home", "meta", "home"]);
    assert.equal(view.topKind, "meta");
    unregister();
    await React.act(() => view.goBack());
    assert.equal(savedFrom.length, 3);
  } finally {
    await h.dispose();
  }
});

test("webOS tabs keep the current page selected until the next catalog commits", async () => {
  const h = harness();
  h.dependencies["./platform"] = { isWebOsTv: () => true, isTvBuild: () => true };
  const { ViewProvider, useView } = h.load("src/lib/view.tsx");
  let finish!: () => void;
  const loading = new Promise<void>((resolve) => {
    finish = resolve;
  });
  function Tabs() {
    const { view, setView } = useView();
    return jsx.jsx("nav", {
      "data-active": view,
      children: ["anime", "movies"].map((tab) =>
        jsx.jsx("button", { id: tab, onClick: () => setView(tab) }, tab),
      ),
    });
  }
  function Page() {
    const { view } = useView();
    if (view === "anime") React.use(loading);
    return jsx.jsx("main", { "data-page": view });
  }
  const state = () => [
    document.querySelector("nav")?.dataset.active,
    document.querySelector("main")?.dataset.page,
  ];
  try {
    await React.act(() =>
      h.root.render(
        jsx.jsx(ViewProvider, {
          children: jsx.jsxs(React.Fragment, { children: [jsx.jsx(Tabs, {}), jsx.jsx(Page, {})] }),
        }),
      ),
    );
    assert.deepEqual(state(), ["home", "home"]);
    const anime = document.getElementById("anime")!;
    anime.focus();
    assert.deepEqual(state(), ["home", "home"]);
    await React.act(() => anime.click());
    assert.deepEqual(state(), ["home", "home"]);
    assert.equal(document.activeElement, anime);
    await React.act(() => document.getElementById("movies")!.click());
    assert.deepEqual(state(), ["movies", "movies"]);
    await React.act(async () => finish());
    assert.deepEqual(state(), ["movies", "movies"]);
  } finally {
    await h.dispose();
  }
});

test("catalog stays mounted behind detail but unmounts on a sidebar root switch", async () => {
  const h = harness();
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const start = app.indexOf("function useIdleEvict(");
  const end = app.indexOf("\nexport function App(", start);
  const output = ts.transpileModule(app.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let pressure: ((value: boolean) => void) | undefined;
  const timers = new Map<number, () => void>();
  const CatalogLifetime = new Function(
    "useState",
    "useEffect",
    "subscribeMemoryPressure",
    "IDLE_EVICT_MS",
    "PRESSURE_EVICT_MS",
    "STACKED_EVICT_MS",
    "setTimeout",
    "clearTimeout",
    output + "\nreturn CatalogLifetime;",
  )(
    React.useState,
    React.useEffect,
    (listener: (value: boolean) => void) => {
      pressure = listener;
      listener(false);
      return () => {
        pressure = undefined;
      };
    },
    10000,
    1500,
    300000,
    (callback: () => void, ms: number) => {
      timers.set(ms, callback);
      return ms;
    },
    (id: number) => timers.delete(id),
  );
  const { ViewProvider, useView } = h.load("src/lib/view.tsx");
  let view: any;
  let mounts = 0;
  let commits = 0;
  let renders = 0;
  function Catalog() {
    React.useEffect(() => {
      mounts++;
    }, []);
    return jsx.jsx("div", { id: "catalog" });
  }
  function Probe() {
    view = useView();
    renders++;
    React.useLayoutEffect(() => {
      commits++;
    });
    return jsx.jsx(CatalogLifetime, {
      active: view.topKind === "movies",
      keepInactive: view.stackKinds.includes("movies"),
      stacked: true,
      children: jsx.jsx(Catalog, {}),
    });
  }
  try {
    await React.act(() => h.root.render(jsx.jsx(ViewProvider, { children: jsx.jsx(Probe, {}) })));
    const before = commits;
    const initialRenders = renders;
    await React.act(() => view.setView("movies"));
    assert.equal(renders - initialRenders, 1, "tab activation should render the shell once");
    assert.equal(commits - before, 1, "tab activation should commit once");
    const original = document.querySelector("#catalog");
    assert.ok(original);
    await React.act(() => view.openMeta({ id: "tt1", name: "Fixture", type: "movie" }));
    assert.equal(document.querySelector("#catalog"), original);
    assert.deepEqual([...timers.keys()], [300000], "Back leads here, so it stays longer");
    pressure?.(true);
    assert.deepEqual([...timers.keys()], [1500]);
    await React.act(() => view.goBack());
    assert.equal(timers.size, 0);
    assert.equal(pressure, undefined);
    assert.equal(document.querySelector("#catalog"), original);
    await React.act(() => view.setView("discover"));
    assert.equal(document.querySelector("#catalog"), null);
    await React.act(() => view.setView("movies"));
    assert.equal(mounts, 2);
    await React.act(() => view.openMeta({ id: "tt2", name: "Fixture", type: "movie" }));
    const beforeEviction = renders;
    await React.act(() => timers.get(300000)?.());
    assert.equal(renders, beforeEviction, "eviction should only render the catalog boundary");
    assert.equal(document.querySelector("#catalog"), null);
    assert.equal(timers.size, 0);
  } finally {
    await h.dispose();
  }
});

test("the original Settings shortcut ignores playback and respects remapping outside playback", async () => {
  const h = harness();
  document.body.tabIndex = -1;
  document.body.focus();
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const marker = app.indexOf('"globalSettingsOpen"');
  const effect = ts.transpileModule(
    app.slice(
      app.lastIndexOf("  useEffect(() => {", marker),
      app.indexOf("\n  useEffect(() => {", marker),
    ),
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  let opens = 0;
  let dispose = () => {};
  const install = (player: unknown, hotkeys = {}) => {
    dispose();
    new Function(
      "useEffect",
      "window",
      "document",
      "settings",
      "player",
      "openSettings",
      "findHotkeyMatch",
      "shouldHandleGlobalKeyboardEvent",
      "playsInHarbor",
      effect,
    )(
      (callback: () => () => void) => {
        dispose = callback();
      },
      window,
      document,
      { hotkeys },
      player,
      () => {
        opens++;
      },
      findHotkeyMatch,
      shouldHandleGlobalKeyboardEvent,
      dockedNavigation.playsInHarbor,
    );
  };
  const press = (key: string, extra = {}) => {
    const event = new h.dom.window.KeyboardEvent("keydown", {
      key,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
      ...extra,
    });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    install({ url: "fixture://video" });
    assert.equal(press("s"), true, "native Save is consumed during playback");
    assert.equal(opens, 0);
    install(null);
    press("s");
    assert.equal(opens, 1);
    press("s", { repeat: true });
    assert.equal(opens, 1);
    install(null, { globalSettingsOpen: "alt+p" });
    assert.equal(press("s"), false);
    press("p", { ctrlKey: false, altKey: true });
    assert.equal(opens, 2);
  } finally {
    dispose();
    await h.dispose();
  }
});

test("cast browser retains its independent original details confirmation and remembered preference", async () => {
  const h = harness();
  const target = { id: "cast-target", name: "Cast target", type: "movie" };
  const opened: unknown[] = [];
  const empty = () => null;
  Object.assign(h.dependencies, {
    "@/components/icons/search-icon": { Search: empty },
    "@/components/tv-modal-close": { TvMenuKeys: empty, TvModalClose: empty },
    "@/components/ui-icon": { UiIcon: empty },
    "@/lib/queue": { useQueue: () => [] },
    "./cast-modal/episode-picker": { EpisodePicker: empty },
    "./cast-modal/genre-backdrop": { GenreBackdrop: empty },
    "./cast-modal/genre-panel": { GenrePanel: empty },
    "./cast-modal/person-panel": { PersonPanel: empty },
    "./cast-modal/queue-panel": { QueuePanel: empty },
    "./cast-modal/search-panel": { SearchPanel: empty },
    "./cast-modal/title-panel": {
      TitlePanel: ({ onOpenDetail }: any) =>
        jsx.jsx("button", {
          onClick: () => onOpenDetail(target),
          children: "Details",
        }),
    },
  });
  const confirmation = h.load("src/components/player/cast-modal/exit-confirm.tsx");
  h.dependencies["./cast-modal/exit-confirm"] = confirmation;
  const { CastModal } = h.load("src/components/player/cast-modal.tsx");
  const click = (text: string) =>
    React.act(() => {
      const button = [...document.querySelectorAll("button")].find(
        (item) => item.textContent === text,
      );
      assert.ok(button, `expected ${text}`);
      button.click();
    });
  try {
    await React.act(() =>
      h.root.render(
        jsx.jsx(CastModal, {
          open: true,
          onClose: empty,
          meta: target,
          tmdbKey: null,
          onOpenDetail: (meta: unknown) => opened.push(meta),
        }),
      ),
    );
    await click("Details");
    assert.equal(document.querySelector("h3")?.textContent, "Exit this video?");
    assert.deepEqual(opened, []);
    await click("Keep watching");
    assert.deepEqual(opened, []);
    await click("Details");
    await click("Don't ask me again");
    await click("Exit");
    assert.deepEqual(opened, [target]);
    assert.equal(localStorage.getItem(confirmation.SKIP_EXIT_CONFIRM_KEY), "1");
    await click("Details");
    assert.deepEqual(opened, [target, target]);
    assert.equal(document.querySelector("h3"), null);
    assert.equal(
      leave.getLeaveConfirm().open,
      false,
      "cast preference remains independent of Esc preference",
    );
  } finally {
    await h.dispose();
  }
});

test("the original close flow saves progress before PiP, casting, fullscreen and room cleanup", async () => {
  const h = harness();
  const { usePlayerExit } = h.load("src/views/player/hooks/use-player-exit.ts");
  let hook: any;
  function Probe() {
    hook = usePlayerExit({
      src: {
        url: "fixture://episode",
        historyUrl: "fixture://source",
        meta: { id: "show", name: "Show" },
      },
      season: 2,
      episode: 3,
      // A playable episode, not a finished close that should clear its resume.
      snap: { status: "playing", positionSec: 42, durationSec: 3600 },
      bridgeRef: { current: null },
      liveUrl: "fixture://episode",
      liveStreamRef: { title: "Episode" },
      inRoom: true,
      isHost: true,
      instantPlay: false,
      captureExitSnapshot: async () => h.calls.push("snapshot"),
      exitPip: async () => h.calls.push("pip"),
      castActiveRef: { current: true },
      stopCast: async () => h.calls.push("cast"),
      publishState: (state: unknown) => h.calls.push(["party-state", state]),
      notifyHostLeaving: () => h.calls.push("party-leave"),
      clearInvite: () => h.calls.push("invite"),
      exitPlayback: () => h.calls.push("exit"),
      openPicker: () => {},
    });
    return null;
  }
  try {
    await React.act(() => h.root.render(jsx.jsx(Probe, {})));
    await hook.closePlayer();
    assert.deepEqual(
      h.calls.map((call) => (Array.isArray(call) ? call[0] : call)),
      [
        "resume",
        "playback",
        "snapshot",
        "pip",
        "cast",
        "fullscreen",
        "party-state",
        "party-leave",
        "invite",
        "exit",
      ],
    );
    assert.deepEqual(h.calls[0], [
      "resume",
      "show",
      42000,
      2,
      3,
      undefined,
      undefined,
      undefined,
      "fixture-profile",
    ]);
    assert.deepEqual(h.calls[1], [
      "playback",
      "show",
      { title: "Show", url: "fixture://source" },
      2,
      3,
    ]);
    assert.deepEqual(h.calls[6], [
      "party-state",
      {
        mediaId: null,
        mediaTitle: null,
        episode: null,
        posterUrl: null,
        positionSeconds: 0,
        playing: false,
      },
    ]);
  } finally {
    await h.dispose();
  }
});

test("official Back confirmation keeps cancellation, remembered preference and fullscreen priority", async () => {
  const h = harness();
  const { requestPlayerClose } = h.load("src/views/player/request-player-close.ts");
  const { LeaveConfirmModal } = h.load("src/components/player/leave-confirm-modal.tsx");
  let exits = 0;
  let remembers = 0;
  const options = {
    drawMode: false,
    setDrawMode: (value: boolean) => h.calls.push(["draw", value]),
    closePlayer: () => {
      exits++;
    },
    playerEscExitsFullscreen: true,
    playerConfirmLeave: true,
    onRememberConfirmLeave: () => {
      remembers++;
    },
  };
  const button = (label: string) =>
    [...document.querySelectorAll("button")].find((el) => el.textContent === label)!;
  try {
    await React.act(() => h.root.render(jsx.jsx(LeaveConfirmModal, {})));
    await React.act(() => requestPlayerClose({ ...options, drawMode: true }));
    assert.deepEqual(h.calls, [["draw", false]]);
    assert.equal(exits, 0);
    h.setFullscreen(true);
    await React.act(() => requestPlayerClose(options));
    assert.deepEqual(h.calls, [["draw", false], "exit-fullscreen"]);
    assert.equal(leave.getLeaveConfirm().open, false);
    h.setFullscreen(false);
    await React.act(() => requestPlayerClose(options));
    assert.equal(exits, 0);
    assert.ok(button("Keep watching"));
    await React.act(() => button("Keep watching").click());
    assert.equal(exits, 0);
    assert.equal(leave.getLeaveConfirm().open, false);
    await React.act(() => requestPlayerClose(options));
    await React.act(() => document.querySelector<HTMLInputElement>("input")!.click());
    await React.act(() => button("Leave").click());
    assert.equal(exits, 1);
    assert.equal(remembers, 1);
    assert.equal(leave.getLeaveConfirm().open, false);
    await React.act(() => requestPlayerClose({ ...options, playerConfirmLeave: false }));
    assert.equal(exits, 2);
    assert.equal(leave.getLeaveConfirm().open, false);
  } finally {
    await h.dispose();
  }
});

test("the question whether to leave goes when the same player gets another episode", async () => {
  const h = harness();
  const { usePlayerExit } = h.load("src/views/player/hooks/use-player-exit.ts");
  function Probe({ url }: { url: string }) {
    const src = { url, meta: { id: "show", name: "Show" } };
    usePlayerExit({ src, snap: { status: "playing", durationSec: 3600 } });
    return null;
  }
  const plays = (url: string) => React.act(() => h.root.render(jsx.jsx(Probe, { url })));
  try {
    await plays("fixture://one");
    leave.openLeaveConfirm(() => {});
    await plays("fixture://one");
    assert.equal(leave.getLeaveConfirm().open, true);
    await plays("fixture://two");
    assert.equal(leave.getLeaveConfirm().open, false);
  } finally {
    await h.dispose();
  }
});

test("paired playback preserves the browsing stack and never redirects downloads", async () => {
  const h = harness();
  const { ViewProvider, useView } = h.load("src/lib/view.tsx");
  let view: any;
  function Probe() {
    view = useView();
    return null;
  }
  const sent: unknown[] = [];
  const stop = phonePlayback.bindPhonePlayback((...args) => sent.push(args));
  try {
    await React.act(() => h.root.render(jsx.jsx(ViewProvider, { children: jsx.jsx(Probe, {}) })));
    const meta = { id: "tt123", type: "series", name: "Test" };
    const episode = { season: 2, episode: 4 };
    await React.act(() => view.setView("library"));
    await React.act(() => view.openPicker(meta, episode, { resume: false }));
    await React.act(() => view.openPlayer({ meta, episode, url: "fixture://private" }));
    const streamRef = { infoHash: "a".repeat(40), fileIdx: 0, title: "private" };
    await React.act(() =>
      view.openPlayer({ meta, episode, streamRef, url: "fixture://private", startFromZero: true }),
    );
    assert.equal(view.topKind, "library");
    assert.deepEqual(sent, [
      [meta, episode, false],
      [meta, episode, true],
      [meta, episode, false, { infoHash: streamRef.infoHash, fileIdx: 0 }, undefined],
    ]);
    await React.act(() => view.openPicker(meta, episode, { intent: "download" }));
    assert.equal(view.topKind, "picker");
    assert.equal(sent.length, 3);
  } finally {
    stop();
    await h.dispose();
  }
});
