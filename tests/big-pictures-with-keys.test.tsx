import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as reactDom from "react-dom";
import { useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { keysAreIn } from "../src/lib/keyboard-navigation/geometry.ts";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const noop = () => {};
const nothing = () => null;
/** What a picture hands to the menu of the right mouse button. */
const menus = new Set<Element>();
const forMenu = (el: Element | null) => void (el && menus.add(el));
const quiet = new Proxy({}, { get: () => nothing, has: () => true });
const button = ({ active }: { active: unknown }) => <button>{String(active)}</button>;
let searchIsOpen = false;
const watchers = new Set<() => void>();
const watch = (tell: () => void) => (watchers.add(tell), () => void watchers.delete(tell));
function openSearch(open: boolean) {
  searchIsOpen = open;
  watchers.forEach((tell) => tell());
}
const everywhere: Record<string, unknown> = {
  "react-dom": reactDom,
  "@/lib/i18n": { useT: () => (text: string) => text, isRtl: () => false, useUiLanguage: nothing },
  "@/lib/view": {
    useView: () => ({ openMeta: noop, openPicker: noop }),
    useViewActions: () => ({ openMeta: noop, openPicker: noop }),
  },
  "@/lib/visibility": {
    observe: () => noop,
    usePageVisible: () => true,
    useInViewport: () => true,
  },
  "@/lib/use-drag-scroll": { useDragScroll: () => ({ ref: { current: null }, handlers: {} }) },
  "@/lib/profiles": { useProfiles: () => ({}) },
  "@/lib/settings": { useSettings: () => ({ settings: { aiSearchKey: "", aiGroqKey: "" } }) },
  "@/lib/search-context": {
    useSearch: () => ({ open: true, query: "", setAiHold: noop }),
    useSearchOpen: () => useSyncExternalStore(watch, () => searchIsOpen),
  },
  "@/lib/search-display-state": { getSearchDisplayState: () => ({}) },
  "@/lib/use-exit-presence": { useExitPresence: () => ({ mounted: true, closing: false }) },
  "@/lib/use-trailer-video": { useTrailerVideo: () => ({ slot: null, ready: false }) },
  "@/lib/manga-favorites": {
    useMangaFavorites: () => ({ toggle: noop }),
    useIsMangaFavorite: noop,
  },
  "@/lib/use-manga-context": { useMangaContext: () => ({ ref: forMenu }) },
  "@/lib/context-menu": { useContextTarget: () => forMenu, useHeroContext: nothing },
  "./anime-hero-art-fallback": { useArtFallback: () => ({}) },
  "./anime-hero/use-hero-logos": { useHeroLogos: () => ({}) },
  "./featured-banner/big-card-stack": { BigCardStack: button },
  "@/lib/keyboard-navigation/geometry": { keysAreIn },
  "@/components/music/music-source-picker": { useMusicSourcePicker: () => ({}) },
  "@/components/music/music-item-menu": { useMusicItemMenu: () => ({ openFor: noop }) },
  "./use-hero-layers": { useHeroLayers: () => [] },
  "@/lib/manga/backdrop": { mangaBackdrop: async () => "https://art.test/back.jpg" },
  "@/lib/manga/character": { topCharacterImage: async () => "https://art.test/face.jpg" },
  "./hero": { Hero: button },
  "./game-access": { useGameAccess: () => ({ saved: [], save: noop }) },
  "@/lib/games/rom-presentation": { romConsoleNames: () => [], romPreview: nothing },
  "./sports-card": { SportsCard: () => <button data-game /> },
  "@/lib/sports/esports-catalog": { ESPORTS_GAMES: [] },
  "@/lib/sports/hub-cache": { gameKey: (game: { id: string }) => game.id },
  "./use-artwork": { useSportsArtwork: () => ({}) },
};
/** The listed stand-ins; everything else a module imports draws and does nothing. */
const imports = new Proxy(everywhere, {
  get: (known, name: string) => known[name] ?? quiet,
  has: () => true,
});

everywhere["@/lib/page-in-sight"] = evaluateModule("src/lib/page-in-sight.ts", imports);
everywhere["./anime-hero/slide-window"] = evaluateModule(
  "src/components/anime-hero/slide-window.ts",
  imports,
);
everywhere["@/lib/manga/universes"] = evaluateModule("src/lib/manga/universes.ts", imports);
everywhere["./use-hero-shuffle"] = evaluateModule("src/views/games/use-hero-shuffle.ts", imports);

/** One part of a source file, exported by it or not. */
function component(file: string, name: string, props: object) {
  const source = `${readFileSync(`src/${file}`, "utf8")}\nexport { ${name} as Part };`;
  const Part: ComponentType<object> = evaluateModule(`src/${file}`, imports, source).Part;
  return <Part {...props} />;
}

const films = Array.from({ length: 4 }, (_, i) => ({
  id: `tt000000${i}`,
  type: "movie",
  name: `Title ${i}`,
  title: `Title ${i}`,
  logo: "https://art.test/logo.png",
  background: "https://art.test/back.jpg",
  authors: [],
  genres: [],
}));

const sides = [
  { id: "a", name: "Side A" },
  { id: "b", name: "Side B" },
];
const matches = films.map(({ id }) => ({
  id,
  state: "live",
  event: { name: id },
  teams: sides,
  home: sides[0],
  away: sides[1],
  streams: [],
}));

const pictures: [file: string, part: string, props: Record<string, unknown>][] = [
  [
    "components/anime-hero.tsx",
    "AnimeHero",
    { slides: films, topPicks: films, trendingSource: () => "" },
  ],
  ["components/cinema-hero.tsx", "CinemaHero", { slides: films, eyebrow: "" }],
  ["components/featured-banner.tsx", "FeaturedBanner", { items: films }],
  ["components/hero-carousel.tsx", "HeroCarousel", { slides: films.map((meta) => ({ meta })) }],
  ["components/peek-hero.tsx", "PeekHero", { slides: films }],
  [
    "views/live/live-home/live-hero.tsx",
    "LiveHero",
    {
      items: films.map((channel) => ({ channel, current: null, progress: null })),
      hydrations: new Map(),
      nowMs: 0,
      onPlay: noop,
    },
  ],
  ["views/ebook.tsx", "EBookLibraryHero", { ebooks: films, onOpen: noop }],
  ["views/manga/manga-hero.tsx", "MangaHero", { featured: films, onOpen: noop }],
];
/** Those that no key can be in, or that have a rule of their own for the keys. */
const others: typeof pictures = [
  ["views/manga/manga-universes.tsx", "UniversesCta", {}],
  ["views/people/people-hero-backdrop.tsx", "PeopleHeroBackdrop", { stills: ["/a", "/b", "/c"] }],
  [
    "views/music/music-home-hero.tsx",
    "MusicHomeHero",
    { rows: [{ items: films.map((film) => ({ ...film, kind: "track" })) }], onOpen: noop },
  ],
  [
    "views/games/game-rom-hero.tsx",
    "RomHero",
    {
      games: films.map((film) => ({ ...film, hero: film.background, platformLinks: [] })),
      active: true,
      score: nothing,
    },
  ],
  ["views/sports/hub-carousel.tsx", "HubCarousel", { games: matches, active: true }],
  ["views/sports/hero-carousel.tsx", "SportsHeroCarousel", { games: matches }],
  ["views/sports/esports-hero.tsx", "EsportsHero", { matches, active: true }],
];
/** Longer than any of them shows one picture. */
const A_TURN = 30_000;

const g = globalThis as Record<string, unknown>;
const ofTheBrowser = {
  Image: class {
    async decode() {}
  },
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  /** Everything is on the screen. */
  IntersectionObserver: class {
    tell: (seen: { isIntersecting: boolean }[]) => void;
    constructor(tell: (seen: { isIntersecting: boolean }[]) => void) {
      this.tell = tell;
    }
    observe() {
      this.tell([{ isIntersecting: true }]);
    }
    disconnect() {}
  },
};
test.before(() => Object.assign(g, ofTheBrowser));
test.after(() => Object.keys(ofTheBrowser).forEach((name) => delete g[name]));

/** A picture with a button in it, and whether the keys are in the picture. */
const withPicture = (run: (page: DomPage & { play: HTMLElement; held: () => boolean }) => void) =>
  withDomPage(async (page) => {
    await page.render(
      <section>
        <button>Play</button>
      </section>,
    );
    const picture = page.document.querySelector("section")!;
    run({ ...page, play: picture.querySelector("button")!, held: () => keysAreIn(picture) });
  });

test("the keys are in a picture as long as one of its buttons has their focus", () =>
  withPicture(({ held, play }) => {
    assert.equal(held(), false);
    play.focus();
    assert.equal(held(), true);
    play.remove();
    assert.equal(held(), false);
  }));

test("a press of the mouse on its button does not hold a picture", () =>
  withPicture(({ held, play }) => {
    play.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    play.focus();
    assert.ok(document.activeElement === play);
    assert.equal(held(), false);
    // A gamepad on the same button: Harbor marks it, the browser still sees the mouse.
    play.setAttribute("data-tv-focused", "true");
    assert.equal(held(), true);
  }));

test("the keys let go of a picture when the mouse is used again", () =>
  withPicture(({ held, play }) => {
    play.focus();
    document.documentElement.setAttribute("data-input-modality", "pointer");
    assert.equal(held(), false);
    document.documentElement.setAttribute("data-input-modality", "keys");
    assert.equal(held(), true);
  }));

for (const [file, part, props] of pictures)
  test(`${file}: the picture waits while the keys are in it`, (t) =>
    withDomPage(async ({ act, document, render, window }) => {
      t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
      Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout });
      await render(component(file, part, props));
      const page = document.getElementById("root")!;
      const wait = () => act(() => t.mock.timers.tick(A_TURN));

      await act(() => page.querySelector("button")!.focus());
      const before = page.innerHTML;
      await wait();
      assert.ok(page.innerHTML === before, "it turned under the keys");

      await act(() => (document.activeElement as HTMLElement).blur());
      await wait();
      assert.ok(page.innerHTML !== before, "it did not turn on when the keys had left");
    }));

for (const [file, part, props] of [...pictures, ...others])
  test(`${file}: the picture waits behind the open search`, (t) =>
    withDomPage(async ({ act, document, render, window }) => {
      t.after(() => openSearch(false));
      t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
      Object.assign(window, { setInterval, clearInterval, setTimeout, clearTimeout });
      await render(component(file, part, props));
      const page = document.getElementById("root")!;
      const wait = () => act(() => t.mock.timers.tick(A_TURN));

      await act(() => openSearch(true));
      const before = page.innerHTML;
      await wait();
      assert.ok(page.innerHTML === before, "it turned behind the search");

      await act(() => openSearch(false));
      await wait();
      assert.ok(page.innerHTML !== before, "it did not turn on when the search was closed");
    }));

test("the row of games on Live TV waits while the keys are in it", (t) =>
  withDomPage(async ({ act, document, render, window }) => {
    t.mock.timers.enable({ apis: ["setInterval"] });
    Object.assign(window, { setInterval, clearInterval });
    let moves = 0;
    const move = () => void moves++;
    Object.assign(window.HTMLElement.prototype, { scrollBy: move, scrollTo: move });
    await render(
      component("views/live/live-home/sports/sports-marquee.tsx", "SportsMarquee", {
        games: films,
        leagues: [],
        selected: "all",
        selectedLeagues: [],
      }),
    );
    const wait = () => act(() => t.mock.timers.tick(A_TURN));
    const card = document.querySelector<HTMLElement>("[data-game]")!;
    await wait();
    assert.ok(moves > 0, "it moves by itself");

    await act(() => card.focus());
    moves = 0;
    await wait();
    assert.equal(moves, 0, "it moved away under the keys");

    await act(() => card.blur());
    await wait();
    assert.ok(moves > 0, "it did not go on when the keys had left");

    t.after(() => openSearch(false));
    await act(() => openSearch(true));
    moves = 0;
    await wait();
    assert.equal(moves, 0, "it moved behind the search");
  }));

const WITH_MENU = ["views/ebook.tsx", "views/manga/manga-hero.tsx"];
for (const [file, part, props] of pictures.filter(([name]) => WITH_MENU.includes(name)))
  test(`${file}: the menu of the right mouse button still knows the picture`, () =>
    withDomPage(async ({ document, render }) => {
      menus.clear();
      await render(component(file, part, props));
      const button = document.querySelector("button")!;
      assert.ok([...menus].some((picture) => picture.contains(button)));
    }));

const SLIDERS = ["components/cinema-hero.tsx", "components/hero-carousel.tsx"];
for (const [file, part, props] of pictures.filter(([name]) => SLIDERS.includes(name)))
  test(`${file}: the Tab key reaches only the slide that is shown`, () =>
    withDomPage(async ({ act, document, render, window }) => {
      await render(component(file, part, props));
      const slides = [...document.querySelectorAll("[aria-hidden]")].filter((el) =>
        el.querySelector("button"),
      );
      const reached = () => slides.map((slide) => !slide.closest("[inert]"));
      assert.deepEqual(reached(), [true, false]);
      // A press must still end on the button where it began.
      const press = new window.PointerEvent("pointerdown", { bubbles: true });
      await act(() => void slides[0]!.querySelector("button")!.dispatchEvent(press));
      assert.deepEqual(reached(), [true, false]);
    }));

// A frame that hides what sticks out of it can still be scrolled: a key that goes to a button at
// its edge pushes the picture away, and no wheel brings it back. A frame that clips cannot.
const UTILITIES = ".overflow-hidden { overflow: hidden } .overflow-clip { overflow: clip }";
const styles = (file: string) => readFileSync(`src/views/${file}`, "utf8");
const SEASON =
  styles("games/games-discovery-refinement.css") + styles("games/game-explore-polish.css");
const season = (look: string) => (
  <div className={`games-seasonal ${look}`}>
    <div className="games-season-event" />
  </div>
);
const star = { id: 1, name: "Somebody", department: "Acting", score: null, avgRating: null };
const frames: [name: string, css: string, frame: string, part: () => ReactNode][] = [
  [
    "the picture on People",
    UTILITIES,
    "section",
    () => component("views/people/people-hero.tsx", "PeopleHero", { person: star, total: 1 }),
  ],
  [
    "the search box",
    UTILITIES,
    "[role=dialog]",
    () => component("components/search/search-overlay.tsx", "SearchOverlay", {}),
  ],
  [
    "the picture on Games",
    styles("games/games.css"),
    ".games-showcase",
    () => <section className="games-showcase" />,
  ],
  ["the season on Games", SEASON, ".games-season-event", () => season("")],
  ["the season on Games at Halloween", SEASON, ".games-season-event", () => season("is-halloween")],
  [
    "the picture on Music",
    styles("music/music-home.css"),
    ".music-home-feature",
    () => <div className="music-home-feature" />,
  ],
];
for (const [name, css, frame, part] of frames)
  test(`no key can push ${name} out of its frame`, () =>
    withDomPage(async ({ document, render, window }) => {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.append(style);
      await render(part());
      const { overflow } = window.getComputedStyle(document.querySelector(frame)!);
      assert.equal(overflow, "clip");
    }));
