import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, type ReactElement, type ReactNode } from "react";
import { contrast, over, rgb } from "./helpers/colors.ts";
import { cssRules, cssValue } from "./helpers/css-rules.ts";
import {
  evaluateModule,
  quietImports as page,
  withDomPage,
  type DomPage,
} from "./helpers/module-dom.ts";
import * as slideWindow from "../src/components/anime-hero/slide-window.ts";
import * as awardWords from "../src/lib/award-words.ts";
import * as i18n from "../src/lib/i18n/translate.ts";
import { THEME_PRESETS } from "../src/lib/theme.ts";

// The quiet greys are made for the nearly black ground. The words on a large picture are drawn with
// them too, and over a light picture nobody can read them. Those words are marked, for every look.
const PART = "[data-harbor-over-art]";
const QUIET = '[class*="text-ink-muted"], [class*="text-ink-subtle"]';

const noop = () => {};
const speech = {
  "@/lib/award-words": awardWords,
  "@/lib/i18n": {
    useT: () => i18n.t,
  },
};
const nothing = () => null;

const everywhere = {
  "@/components/facts": evaluateModule("src/components/facts.tsx", {}),
  "@/lib/i18n": { useT: () => (text: string) => text },
  "@/lib/view": {
    useView: () => ({ openMeta: noop, openManga: noop, openPicker: noop }),
    useViewActions: () => ({ openMeta: noop, openManga: noop, openPicker: noop }),
    useHomeTrailerAllowed: () => false,
  },
  "./anime-hero/slide-window": slideWindow,
  "./catalog/catalog-faces": { FeedFaces: createContext(null) },
  "@/lib/visibility": { observe: () => noop, usePageVisible: () => false },
  "@/lib/settings": {
    useSettings: () => ({ settings: { showImdbBadge: true, heroShadow: 100 } }),
  },
};
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer });

function homePicture(): ReactElement {
  const { Hero } = evaluateModule(
    "src/components/hero.tsx",
    page({
      ...everywhere,
      "@/lib/profiles": { useProfiles: () => ({ pickerOpen: false }) },
      "@/lib/use-localized-overview": { useLocalizedOverview: () => "What it is about." },
      "@/lib/imdb-rating": { useImdbRating: () => "7.5" },
      "@/lib/use-trailer-video": { useTrailerVideo: () => ({ slot: null, ready: false }) },
      "@/lib/logo": { peekCachedLogo: () => "https://art.test/logo.png" },
      "@/lib/hero-mute": {
        subscribeHeroMuted: () => noop,
        getHeroMuted: () => true,
        syncHeroMutedFromSetting: noop,
      },
    }),
  );
  return <Hero meta={film(0)} />;
}

const film = (n: number) => ({
  id: `tt000000${n}`,
  type: "movie",
  name: `Title ${n}`,
  logo: "https://art.test/logo.png",
  background: "https://art.test/back.jpg",
  description: "What it is about.",
  releaseInfo: "2026",
  runtime: "100 min",
  genres: ["Drama"],
});

function animePicture(slides: number): ReactElement {
  const pips = evaluateModule("src/components/anime-hero/hero-pips.tsx", page(everywhere));
  const manga = evaluateModule(
    "src/components/anime-hero/hero-manga-adaptation.tsx",
    page({
      ...everywhere,
      "@/lib/manga/anime-adaptation": {
        resolveAnimeSourceReading: async () => ({
          kind: "manga",
          node: { title: "The manga", poster: "https://art.test/manga.jpg", anilistId: 1 },
        }),
      },
    }),
  );
  const { AnimeHero } = evaluateModule(
    "src/components/anime-hero.tsx",
    page({
      ...everywhere,
      "./anime-hero/hero-pips": pips,
      "./anime-hero/hero-manga-adaptation": manga,
      "./anime-hero/use-hero-logos": { useHeroLogos: () => ({}) },
      "./anime-hero-art-fallback": { useArtFallback: () => ({}) },
      "./row": { Row: ({ children }: { children: ReactNode }) => <div>{children}</div> },
      "./feed-shelf": { FeedShelf: () => <i data-card="" /> },
      "@/lib/mal-rating": { useMalRating: () => "7.5" },
      "@/lib/feed": { isSaved: () => false, toggleSaved: noop },
      "@/lib/anime-awards": { findTopAward: nothing, parseAwardYear: noop },
    }),
  );
  const all = Array.from({ length: slides }, (_, i) => film(i));
  return <AnimeHero slides={all} topPicks={[film(1)]} trendingSource={() => ""} />;
}

function moviesPicture(): ReactElement {
  const { CinemaHero } = evaluateModule(
    "src/components/cinema-hero.tsx",
    page({
      ...everywhere,
      "@/lib/use-localized-overview": { useLocalizedOverview: () => "What it is about." },
      "@/lib/imdb-rating": { useImdbRating: () => "7.5" },
      "@/lib/use-trailer-video": { useTrailerVideo: () => ({ slot: null, ready: false }) },
    }),
  );
  return <CinemaHero slides={[film(0)]} eyebrow="Featured tonight" />;
}

function peoplePicture(): ReactElement {
  const { PeopleHero } = evaluateModule(
    "src/views/people/people-hero.tsx",
    page({
      ...everywhere,
      "@/lib/people-rankings": { isHarborExplanation: () => true },
      "./people-utils": { bandImage: noop, profilePhoto: noop, DEPT_LABEL: { Acting: "Actor" } },
    }),
  );
  const person = {
    id: 1,
    name: "Somebody",
    department: "Acting",
    country: "GB",
    score: 90,
    avgRating: 7.9,
    profilePath: null,
    topTitles: [],
  };
  return (
    <PeopleHero
      person={person}
      source="harbor"
      total={100}
      onOpenPerson={noop}
      onOpenMeta={noop}
      onExplain={noop}
    />
  );
}

const css = ["words-on-pictures.css", "themes/harbor/harbor.css"]
  .map((file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"))
  .join("\n");
const rules = cssRules(css).filter((rule) => !rule.media);
/** What our stylesheets say about one property of an element. */
const says = (el: Element, property: string) => cssValue(rules, el, property);
const wear = ({ document }: DomPage, look: string, bigPicture = false) => {
  document.documentElement.setAttribute("data-theme-card", look);
  document.documentElement.setAttribute("data-big-picture", String(bigPicture));
};

const pictures: [string, () => ReactElement][] = [
  ["Home", homePicture],
  ["Anime", () => animePicture(9)],
  ["Movies", moviesPicture],
  ["People", peoplePicture],
];

for (const [name, draw] of pictures) {
  test(`${name}: every quiet word on the large picture is marked`, async () => {
    await withDomPage(async ({ document, render }) => {
      await render(draw());
      const words = [...document.querySelectorAll(QUIET)].filter((el) => el.textContent?.trim());
      assert.ok(words.length >= 3, `${words.length} quiet words found`);
      const missed = words.filter((el) => !el.closest(PART)).map((el) => el.textContent);
      assert.deepEqual(missed, []);
      // The cards under the picture stand on the dark ground and keep their greys.
      assert.equal(document.querySelectorAll(`${PART} [data-card]`).length, 0);
    });
  });
}

for (const look of ["harbor", "cool-grey"] as const) {
  test(`marked words can be read over a light picture (${look})`, async () => {
    const ink = rgb((THEME_PRESETS[look].tokens as Record<string, string>)["--color-ink"]);
    // The lightest ground behind the story on the Anime page, measured on eleven of its pictures
    // with the page's own shade over them.
    const ground = rgb("#636363");
    await withDomPage(async (dom) => {
      await dom.render(<p data-harbor-over-art />);
      const part = dom.document.querySelector(PART);
      assert.ok(part);
      wear(dom, look);
      for (const name of ["--color-ink-muted", "--color-ink-subtle"]) {
        const value = says(part, name) ?? "";
        const through = /^var\((--[\w-]+)\)$/.exec(value);
        const mix =
          /^color-mix\(in srgb, var\(--color-ink\) (\d+)%, transparent\)$/.exec(
            through ? (says(part, through[1]) ?? "") : value,
          ) ?? assert.fail(`${name}: ${value || "not set"}`);
        const got = contrast(over(ink, Number(mix[1]) / 100, ground), ground);
        assert.ok(got >= 4.5, `${name}: ${got.toFixed(2)}`);
      }
      wear(dom, look, true);
      assert.equal(says(part, "--color-ink-muted"), undefined, "the TV view has its own");
      assert.equal(says(part, "text-shadow"), undefined, "the TV view has its own");
    });
  });
}

test("where the page's shade ends before the words do, they bring some of it", async () => {
  await withDomPage(async (dom) => {
    await dom.render(
      <div data-harbor-over-art>
        <button type="button">Play</button>
        <svg>
          <text>IMDb</text>
        </svg>
      </div>,
    );
    wear(dom, "harbor");
    assert.match(says(dom.document.querySelector(PART)!, "text-shadow") ?? "", /--color-canvas/);
    // Buttons and badges have a ground of their own, often a light one: there it would be a smudge.
    for (const own of ["button", "svg"]) {
      assert.equal(says(dom.document.querySelector(own)!, "text-shadow"), "none", own);
    }
  });
});

test("Anime: the way to the manga has a ground of its own, and no count of the slides", async () => {
  await withDomPage(async (dom) => {
    await dom.render(animePicture(618));
    const text = (words: string) =>
      [...dom.document.querySelectorAll("span")].find((el) => el.textContent === words);
    const link = text("Read the Manga")?.closest("button");
    const label = text("Read the Manga");
    const count = text("1 / 618");
    assert.ok(link && label && count);
    wear(dom, "harbor");
    assert.match(says(link, "background") ?? "", /var\(--color-canvas\)/);
    // The link comes and goes with the slides. Its line keeps room for it, 48px of cover and the
    // ground around it, or the rows below would move each time.
    const ground = says(link, "padding-block") ?? "";
    assert.match(ground, /^\d+px$/);
    const room = says(link.parentElement!, "min-height") ?? "";
    assert.equal(parseFloat(room), 48 + 2 * parseFloat(ground), `room: ${room}, ground: ${ground}`);
    assert.ok(parseFloat(says(label, "font-size") ?? "0") >= 11);
    assert.equal(says(count, "display"), "none");
    wear(dom, "cool-grey");
    assert.equal(says(link, "background"), undefined);
    assert.equal(says(count, "display"), undefined);
  });
});

const oscar = { type: "oscar", wins: 1, nominations: 2 };
const awardCorners: [string, () => ReactElement][] = [
  [
    "a large picture",
    () => {
      const wikidata = {
        useAwards: () => [],
        awardSummary: () => [],
        pickHeroAwards: () => [oscar],
      };
      const { MetaAwardsCorner } = evaluateModule(
        "src/components/meta-awards-corner.tsx",
        page({ ...speech, "@/lib/providers/wikidata": wikidata }),
      );
      return <MetaAwardsCorner meta={film(1)} imdbId="tt0000001" />;
    },
  ],
  [
    "a title page",
    () => {
      const { HeroAwardsCorner } = evaluateModule("src/views/detail/hero-awards.tsx", page(speech));
      return <HeroAwardsCorner summary={[oscar]} inline />;
    },
  ],
];

for (const [place, draw] of awardCorners) {
  test(`what a title has won can be read on ${place}`, async () => {
    await withDomPage(async (dom) => {
      await dom.render(draw());
      const label = [...dom.document.querySelectorAll("span.uppercase")].find((el) =>
        el.textContent?.includes("Winner"),
      );
      assert.ok(label, "the line is drawn");
      wear(dom, "harbor");
      assert.ok(parseFloat(says(label, "font-size") ?? "0") >= 11, "large enough");
      assert.match(
        says(label, "color") ?? "",
        /^color-mix\(in srgb, var\(--color-ink\) 9\d%, transparent\)$/,
      );
      wear(dom, "cool-grey");
      assert.equal(says(label, "color"), undefined);
    });
  });
}

test("Home: how many more awards an anime has won can be read on its picture", async () => {
  const win = { source: "crunchyroll", year: 2025, categoryName: "Best Director" };
  const { MetaAwardsCorner } = evaluateModule(
    "src/components/meta-awards-corner.tsx",
    page({
      ...speech,
      "@/lib/anime-awards": {
        parseAwardYear: noop,
        findAnyAwardWins: () => [win, win, win],
        awardSourceMeta: () => ({ name: "Crunchyroll", shortName: "CR", iconSmall: "" }),
      },
    }),
  );
  await withDomPage(async (dom) => {
    Object.defineProperty(dom.document.defaultView!.HTMLElement.prototype, "clientWidth", {
      get: () => 1000,
    });
    await dom.render(<MetaAwardsCorner meta={{ ...film(1), id: "kitsu:1" }} />);
    const more = [...dom.document.querySelectorAll(QUIET)].find((el) =>
      el.textContent?.startsWith("+2"),
    );
    assert.ok(more, "the line is drawn");
    assert.ok(more.closest(PART), "and marked");
  });
});

test("Games: the ways over the picture have a ground of their own", async () => {
  const { GameNavigation } = evaluateModule(
    "src/views/games/game-navigation.tsx",
    page({
      ...everywhere,
      "@/lib/games/mods-availability": { MODS_UI_ENABLED: false },
      "@/lib/games/mod-workspace": { MOD_GAMES: [] },
      "@/lib/games/rom-discovery": { ROM_PLATFORMS: [] },
      "@/components/hover-tooltip": {
        HoverTooltip: ({ children }: { children: ReactNode }) => children,
      },
    }),
  );
  await withDomPage(async (dom) => {
    const ways = (place: string) => (
      <div className={place}>
        <header className="games-mast">
          <GameNavigation tab="explore" navigate={noop} openHacks={noop} />
        </header>
      </div>
    );
    // The three pages of Games that open with a large picture.
    for (const place of [
      "games-browser games-browser-home",
      "games-browser games-browser-roms",
      "games-atlas-page games-console-page",
    ]) {
      await dom.render(ways(place));
      const nav = dom.document.querySelector("nav");
      assert.ok(nav && nav.querySelectorAll("button:not([aria-current])").length >= 3);
      wear(dom, "harbor");
      assert.match(says(nav, "background") ?? "", /var\(--color-canvas\)/, place);
      assert.match(says(nav, "--color-ink-muted") ?? "", /var\(--color-ink\) 9\d%/, place);
      wear(dom, "cool-grey");
      assert.equal(says(nav, "background"), undefined, place);
    }
    await dom.render(ways("games-browser"));
    wear(dom, "harbor");
    assert.equal(says(dom.document.querySelector("nav")!, "background"), undefined);
  });
});
