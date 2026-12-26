import assert from "node:assert/strict";
import test from "node:test";
import * as reactDom from "react-dom";
import { createContext, type ReactElement } from "react";
import * as slideWindow from "../src/components/anime-hero/slide-window.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

// The marks that pick a slide are 6px high: easy to see, hard to hit. They take a click 24px high.
const SMALLEST = 24;

const noop = () => {};
const nothing = () => null;
const quiet = new Proxy({}, { get: () => nothing, has: () => true });
const everywhere: Record<string, unknown> = {
  "react-dom": reactDom,
  "@/lib/i18n": { useT: () => (text: string) => text, isRtl: () => false, useUiLanguage: nothing },
  "@/lib/view": {
    useView: () => ({ openMeta: noop, openPicker: noop }),
    useViewActions: () => ({ openMeta: noop, openPicker: noop }),
  },
  "@/lib/keyboard-navigation": { captureFocusReturn: () => noop },
  "@/components/anime-hero/slide-window": slideWindow,
  "./catalog/catalog-faces": { FeedFaces: createContext(null) },
  "@/lib/visibility": { observe: () => noop, usePageVisible: () => false },
  "@/lib/settings": { useSettings: () => ({ settings: {} }) },
  "@/lib/use-trailer-video": { useTrailerVideo: () => ({ slot: null, ready: false }) },
  "@/lib/manga-favorites": {
    useMangaFavorites: () => ({ toggle: noop }),
    useIsMangaFavorite: noop,
  },
  "@/lib/use-manga-context": { useMangaContext: () => ({ ref: noop }) },
  "@/components/anime-hero/use-hero-logos": { useHeroLogos: () => ({}) },
  "./anime-hero-art-fallback": { useArtFallback: () => ({}) },
  "@/views/home/hooks/use-pinned-rows": { usePinnedCatalogRows: () => [] },
  "@/lib/anilist/browse": { fetchAnilistTrendingAnime: async () => films },
  "../anime/anime-rows": { SPECS: [], TOP_PICKS_KEY: "top", EMPTY_ROW: {} },
  "../anime/hero-build": {
    buildHeroSelection: () => ({ metas: films, trending: {} }),
    resolveHeroSlides: async () => {},
  },
  "./mobile-remote": { useMobileRemote: () => ({ playOnHost: noop, openOnHost: noop }) },
};
/** The listed stand-ins; everything else a module imports draws and does nothing. */
const imports = new Proxy(everywhere, {
  get: (known, name: string) => known[name] ?? quiet,
  has: () => true,
});

const films = Array.from({ length: 4 }, (_, i) => ({
  id: `tt000000${i}`,
  type: "movie",
  name: `Title ${i}`,
  logo: "https://art.test/logo.png",
  background: "https://art.test/back.jpg",
}));
const images = films.map((film) => film.background);
const gallery = { images, startIndex: 0, title: "Title", onClose: noop };

const rows: [file: string, part: string, props: Record<string, unknown>][] = [
  ["components/anime-hero/hero-pips.tsx", "HeroPips", { total: 4, active: 0, onSelect: noop }],
  ["components/cinema-hero.tsx", "CinemaHero", { slides: films }],
  ["components/featured-banner/stepper.tsx", "Dots", { count: 4, active: 0, onJump: noop }],
  ["components/hero-carousel.tsx", "HeroCarousel", { slides: films.map((meta) => ({ meta })) }],
  ["components/image-lightbox.tsx", "Lightbox", gallery],
  ["components/onboarding/dots.tsx", "Dots", { count: 4, active: 0, onJump: noop }],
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
  ["views/mobile/mobile-anime.tsx", "MobileAnime", {}],
  ["views/mobile/mobile-featured.tsx", "MobileFeatured", { items: films, onOpen: noop }],
  ["views/mobile/mobile-hero.tsx", "MobileHero", { slides: films }],
];

/** The px a spacing class with this start stands for, 0 without one. */
function px(el: Element, start: string): number {
  const size = [...el.classList].find((name) => name.startsWith(start))?.slice(start.length) ?? "0";
  return size.startsWith("[") ? Number.parseFloat(size.slice(1)) : Number(size) * 4;
}

const g = globalThis as Record<string, unknown>;
test.before(() => {
  g.Image = class {};
  g.cancelAnimationFrame = noop;
});
test.after(() => {
  delete g.Image;
  delete g.cancelAnimationFrame;
});

for (const [file, part, props] of rows) {
  test(`${file}: the marks can be hit`, async () => {
    const Part = evaluateModule(`src/${file}`, imports)[part] as () => ReactElement;
    await withDomPage(async (dom) => {
      Object.assign(dom.window.HTMLDialogElement.prototype, { showModal: noop, close: noop });
      await dom.render(<Part {...props} />);
      const marks = [...dom.document.querySelectorAll("button")].filter((el) => px(el, "h-") === 6);
      assert.equal(marks.length, 4);
      for (const mark of marks) {
        const high = px(mark, "h-") + 2 * px(mark, "before:-inset-y-");
        assert.ok(high >= SMALLEST, `${high}px high`);
        assert.ok(["relative", "before:absolute"].every((name) => mark.classList.contains(name)));
        // Half the gap to each side: no strip between two marks does nothing, and none has two owners.
        assert.equal(2 * px(mark, "before:-inset-x-"), px(mark.parentElement!, "gap-"));
      }
    });
  });
}

test("the marks of the manga are buttons as large as the click they take", async () => {
  const { MangaHero } = evaluateModule("src/views/manga/manga-hero.tsx", imports);
  await withDomPage(async (dom) => {
    await dom.render(<MangaHero featured={films} onOpen={noop} />);
    const marks = [...dom.document.querySelectorAll("button")].filter((el) =>
      el.getAttribute("aria-label")?.startsWith("Slide"),
    );
    assert.equal(marks.length, 4);
    for (const mark of marks) {
      assert.ok(px(mark, "h-") >= SMALLEST);
      assert.ok(px(mark, "min-w-") >= SMALLEST);
    }
  });
});

test("the row below reaches up to the marks on Anime, so their line lies above it", async () => {
  const { AnimeHero } = evaluateModule(
    "src/components/anime-hero.tsx",
    new Proxy(everywhere, {
      get: (known, name: string) =>
        name === "./anime-hero/hero-pips"
          ? evaluateModule("src/components/anime-hero/hero-pips.tsx", imports)
          : name === "./feed-shelf"
            ? { FeedShelf: () => <div data-row="" /> }
            : (known[name.replace("./anime-hero/", "@/components/anime-hero/")] ?? quiet),
      has: () => true,
    }),
  );
  await withDomPage(async (dom) => {
    await dom.render(<AnimeHero slides={films} topPicks={films} trendingSource={() => ""} />);
    const row = dom.document.querySelector("[data-row]")!;
    const line = row.previousElementSibling!;
    assert.equal(line.querySelectorAll("button").length, 4);
    // As in Row, whose own heading lies above its cards in the same way.
    assert.ok(["relative", "z-20"].every((name) => line.classList.contains(name)));
  });
});
