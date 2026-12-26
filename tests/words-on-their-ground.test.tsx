import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ComponentType, ReactElement } from "react";
import { contrast, over, rgb } from "./helpers/colors.ts";
import { cssRules, cssValue } from "./helpers/css-rules.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";
import * as awardWords from "../src/lib/award-words.ts";
import { THEME_PRESETS } from "../src/lib/theme.ts";
import { useStateOf } from "../src/lib/use-state-of.ts";

// Small words need a contrast of 4.5 with what is behind them. The grounds are the lightest ones
// measured behind these words on the running pages, at 1600 x 900 and at 1067 x 667.
const LOOKS = ["harbor", "cool-grey"] as const;
const noop = () => {};

type Paint = { color: number[]; share: number };
const token = (look: (typeof LOOKS)[number], name: string) =>
  rgb((THEME_PRESETS[look].tokens as Record<string, string>)[`--color-${name}`]);

/** The color an element gets from its classes or those around it, inside the marked parts too. */
function paint(el: Element, look: (typeof LOOKS)[number]): Paint {
  for (let at: Element | null = el; at; at = at.parentElement) {
    for (const name of at.classList) {
      const color = /^text-(ink|ink-muted|ink-subtle|canvas|white)(?:\/(\d+))?$/.exec(name);
      if (!color) continue;
      const share = Number(color[2] ?? 100) / 100;
      if (color[1] === "white") return { color: [255, 255, 255], share };
      if (color[1].startsWith("ink-") && el.closest("[data-harbor-over-art]"))
        return { color: token(look, "ink"), share: 0.9 * share };
      return { color: token(look, color[1]), share };
    }
  }
  return assert.fail(`no color found for "${el.textContent}"`);
}

const read = (el: Element, look: (typeof LOOKS)[number], ground: number[]) => {
  const { color, share } = paint(el, look);
  return contrast(over(color, share, ground), ground);
};

const quiet = (known: Record<string, unknown> = {}) =>
  quietImports({
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/bidi": { bidiIsolate: (text: string) => text },
    "@/lib/award-words": awardWords,
    "@/lib/visibility": { observe: () => noop, usePageVisible: () => false },
    "@/lib/view": {
      useView: () => ({ openMeta: noop, openPicker: noop, setNavStack: noop }),
      useScrollMemory: noop,
    },
    "@/lib/logo": { resolveLogo: async () => null },
    "@/lib/providers/tmdb": { tmdbCollection: async () => null, useTmdbImdbId: noop },
    "@/lib/settings": { useSettings: () => ({ settings: {} }) },
    "@/lib/use-state-of": { useStateOf },
    ...known,
  });

/** Draws something and gives the innermost elements whose text fits. */
async function words(
  draw: ReactElement,
  fits: RegExp,
  look: (found: Element[]) => void,
): Promise<void> {
  await withDomPage(async ({ document, window, render }) => {
    Object.defineProperty(window.HTMLElement.prototype, "clientWidth", { get: () => 1000 });
    await render(draw);
    const found = [...document.querySelectorAll("*")].filter(
      (el) =>
        fits.test(el.textContent?.trim() ?? "") &&
        ![...el.children].some((child) => fits.test(child.textContent?.trim() ?? "")),
    );
    assert.ok(found.length, `nothing like ${fits} is drawn`);
    look(found);
  });
}

class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer });

const shared = evaluateModule("src/views/library/shared.tsx", quiet());

test("My Library: the counts on the filters can be read, on the chosen one too", async () => {
  const FilterBar = shared.FilterBar as ComponentType<Record<string, unknown>>;
  const counts = { all: 150, movie: 75, series: 71 };
  const bar = (
    <FilterBar type="all" setType={noop} query="" setQuery={noop} counts={counts} collections={4} />
  );
  await words(bar, /^\d+$/, (found) => {
    assert.equal(found.length, 4);
    for (const look of LOOKS)
      for (const el of found) {
        const chosen = el.closest("button")!.classList.contains("bg-ink");
        const ground = chosen
          ? token(look, "ink")
          : over(token(look, "elevated"), 0.4, token(look, "canvas"));
        const got = read(el, look, ground);
        assert.ok(got >= 4.5, `${look}, ${el.textContent}: ${got.toFixed(1)}`);
      }
  });
});

const item = { key: "a", date: null, meta: { id: "tt1", type: "movie", name: "A" } };
const groups = [{ label: "Today", items: [item] }];
const lists: [string, () => ReactElement][] = [
  [
    "the watchlist",
    () => {
      const GroupedGrid = shared.GroupedGrid as ComponentType<Record<string, unknown>>;
      return <GroupedGrid groups={groups} />;
    },
  ],
  [
    "the favorites",
    () => {
      const film = { id: "tt1", type: "movie", name: "A", addedAt: 1 };
      const { FavoritesTab } = evaluateModule(
        "src/views/library/favorites-tab.tsx",
        quiet({
          "./shared": { ...shared, Grid: "div", WatchlistCard: () => null },
          "@/lib/media-favorites": { useMediaFavorites: () => ({ items: new Map([["a", film]]) }) },
          "@/lib/character-favorites": { useCharacterFavorites: () => ({ items: new Map() }) },
        }),
      );
      return <FavoritesTab />;
    },
  ],
  [
    "the history",
    () => {
      const { HistoryTab } = evaluateModule(
        "src/views/library/history-tab.tsx",
        quiet({
          "./shared": {
            ...shared,
            FilterBar: () => null,
            RefreshButton: () => null,
            countByType: noop,
            applyFilter: (items: unknown[]) => items,
            groupByDate: () => groups,
          },
          "./history-merge": { mergeHistory: () => [item], filterHistory: () => [] },
          "./history-episode-card": { HistoryEpisodeCard: () => null },
          "@/lib/auth": { useAuth: () => ({ authKey: null }) },
          "@/lib/trakt/provider": { useTrakt: () => ({ isConnected: true }) },
          "@/lib/trakt/history": { fetchWatchedHistory: async () => [] },
          "@/lib/settings": { useSettings: () => ({ settings: { librarySort: "recent" } }) },
          "@/lib/session-state": {
            useSessionState: (name: string) => [name.endsWith("view") ? "episodes" : "", noop],
          },
        }),
      );
      return <HistoryTab />;
    },
  ],
];
for (const [name, draw] of lists) {
  test(`My Library: the name and the count over a group of ${name} can be read`, () =>
    words(draw(), /^(1|(Today|Favorite Movies)\s*1)$/, (found) => {
      const heading = found[0].closest("h3")!;
      for (const look of LOOKS)
        for (const el of [heading, ...found]) {
          const got = read(el, look, token(look, "canvas"));
          assert.ok(got >= 4.5, `${look}, ${el.textContent}: ${got.toFixed(1)}`);
        }
    }));
}

test("what a title has won can be read at the light end of its picture", async () => {
  const oscar = { type: "oscar", wins: 1, nominations: 2 };
  const { MetaAwardsCorner } = evaluateModule(
    "src/components/meta-awards-corner.tsx",
    quiet({
      "@/lib/providers/wikidata": {
        useAwards: () => [],
        awardSummary: () => [],
        pickHeroAwards: () => [oscar],
      },
    }),
  );
  const { HeroAwardsCorner } = evaluateModule("src/views/detail/hero-awards.tsx", quiet());
  const kobe = { source: "kobe", year: 2020, categoryName: "1 of the year", categoryKey: "a" };
  const wins = [kobe, kobe, kobe, kobe];
  const { CrunchyrollAwardsCorner } = evaluateModule(
    "src/views/detail/crunchyroll-corner.tsx",
    quiet({
      "@/lib/award-icons": { useAwardPacks: noop, resolveAwardIcon: noop },
      "@/lib/anime-awards": {
        awardSourceMeta: () => ({ name: "Kobe", shortName: "Kobe", icon: "" }),
        findAnyAwardWins: () => wins,
        groupWinsBySource: () => [{ source: "kobe", wins }],
      },
    }),
  );
  const film = { id: "tt1", type: "movie", name: "A", releaseInfo: "2026" };
  for (const corner of [
    <MetaAwardsCorner meta={film} imdbId="tt1" />,
    <HeroAwardsCorner summary={[oscar]} inline />,
    <HeroAwardsCorner summary={[oscar]} inline onDark />,
    <CrunchyrollAwardsCorner name="A" inline />,
  ])
    await words(corner, /Winner|^\u2068?1 |2020|more$/, (found) => {
      assert.ok(found.length >= 2, "the line and what was won");
      for (const look of LOOKS)
        for (const el of found) {
          const got = read(el, look, rgb("#5f5f5f"));
          assert.ok(got >= 4.5, `${look}, ${el.textContent}: ${got.toFixed(1)}`);
        }
    });
});

test("Shows: the year and the kind on a large card can be read", async () => {
  const { PeekHero } = evaluateModule("src/components/peek-hero.tsx", quiet());
  const show = {
    id: "tt1",
    type: "series",
    name: "A",
    releaseInfo: "2011",
    genres: ["Animation"],
    background: "https://art.test/back.jpg",
    logo: "https://art.test/logo.png",
  };
  await words(<PeekHero slides={[show]} />, /^(2011|Animation)$/, (found) => {
    for (const el of found) {
      const got = read(el, "harbor", rgb("#606060"));
      assert.ok(got >= 4.5, `${el.textContent}: ${got.toFixed(1)}`);
    }
  });
});

test("Anime: the count of the pictures has a ground of its own", async () => {
  const { HeroPips } = evaluateModule("src/components/anime-hero/hero-pips.tsx", quiet());
  await words(<HeroPips total={618} active={0} onSelect={noop} />, /^1 \/ 618$/, ([count]) => {
    const own = /(?:^|\s)bg-canvas\/(\d+)(?:\s|$)/.exec(count.className);
    assert.ok(own, `no ground: ${count.className}`);
    // It lies at the light end, where a picture can be white.
    for (const look of LOOKS) {
      const ground = over(token(look, "canvas"), Number(own[1]) / 100, [255, 255, 255]);
      const got = read(count, look, ground);
      assert.ok(got >= 4.5, `${look}: ${got.toFixed(1)}`);
    }
  });
});

test('"Studio" and "Collection" above a name can be read on its picture', async (t) => {
  const ground = rgb("#2b2b2b");
  const sheet = cssRules(readFileSync("src/index.css", "utf8"));
  const { BrandHero } = evaluateModule("src/views/filter/brand-hero.tsx", quiet());
  const art = { logo: null, backdrop: null, count: 82, span: "1947", held: false, loading: false };
  await words(
    <BrandHero art={art} kicker="Studio" title="Warner" subtitle="" />,
    /^(Studio|82 titles.*|\{n\} titles.*)$/,
    (found) => {
      assert.equal(found.length, 2);
      for (const el of found) {
        const color = /^var\(--color-([\w-]+)\)$/.exec(cssValue(sheet, el, "color") ?? "");
        assert.ok(color, `${el.className} has a color of the theme`);
        for (const look of LOOKS) {
          const got = contrast(token(look, color[1]), ground);
          assert.ok(got >= 4.5, `${look}, ${el.textContent}: ${got.toFixed(1)}`);
        }
      }
    },
  );
  // This page writes down which collection it opens.
  t.mock.method(console, "log", noop);
  const meta = { id: "c", type: "movie", name: "A Name", isCollection: true };
  const pages: [string, string, Record<string, unknown>][] = [
    ["src/views/collection.tsx", "CollectionView", { collectionId: 1 }],
    ["src/views/addon-collection.tsx", "AddonCollectionView", { meta }],
  ];
  for (const [file, name, props] of pages) {
    const Page = evaluateModule(file, quiet())[name] as ComponentType<Record<string, unknown>>;
    assert.ok(Page, `${file} has ${name}`);
    await words(<Page {...props} />, /^Collection$/, ([el]) => {
      for (const look of LOOKS) {
        const got = read(el, look, ground);
        assert.ok(got >= 4.5, `${file}, ${look}: ${got.toFixed(1)}`);
      }
    });
  }
});
