import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import "./_localstorage-stub.ts";
import { cacheParts } from "./helpers/flaky-service.ts";
import * as slideWindow from "../src/components/anime-hero/slide-window.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";
import { NoSizes, titleLogoParts, waits } from "./helpers/title-logo.ts";

Object.assign(globalThis, { ResizeObserver: NoSizes });

type Slide = { id: string; type: string; name: string; background: string; logo?: string };

const slides = (count: number): Slide[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `kitsu:${i}`,
    type: "series",
    name: `Anime ${i}`,
    background: `https://art.test/back-${i}.jpg`,
  }));
const logoOf = (i: number) => `https://art.test/logo-${i}.png`;

const noop = () => {};
const nothing = () => null;

function animeHero(logos: Record<string, string>, picked: Record<string, string> = {}) {
  const artFallback = evaluateModule("src/components/anime-hero-art-fallback.ts", {
    "@/lib/art-host-health": {
      isArtHostDown: () => false,
      noteArtFailure: noop,
      noteArtSuccess: noop,
    },
  });
  const known: Record<string, unknown> = {
    ...titleLogoParts(),
    "./anime-hero-art-fallback": artFallback,
    "./anime-hero/use-hero-logos": { useHeroLogos: () => logos },
    "@/components/nav-arrow": {
      NavArrow: (props: { dir: string; onClick: () => void }) => (
        <button type="button" data-turn={props.dir} onClick={props.onClick} />
      ),
    },
    "@/lib/anime-awards": {
      awardSourceMeta: nothing,
      findTopAward: nothing,
      parseAwardYear: () => undefined,
    },
    "@/lib/feed": { isSaved: () => false, toggleSaved: noop },
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/settings": { useSettings: () => ({ settings: {} }) },
    "@/lib/title-logo": {
      getTitleLogo: (id: string) => picked[id],
      useTitleLogo: (id: string) => picked[id],
    },
    "@/lib/view": { useViewActions: () => ({ openMeta: noop }) },
    "./anime-hero/slide-window": slideWindow,
    "./catalog/catalog-faces": { FeedFaces: React.createContext(null) },
    "@/lib/visibility": { observe: () => noop },
  };
  // Everything else on the page has no part in the logo and draws nothing.
  const quiet = new Proxy({}, { get: () => nothing, has: () => true });
  const mocks = new Proxy(known, {
    get: (all, name: string) => all[name] ?? quiet,
    has: () => true,
  });
  const { AnimeHero } = evaluateModule("src/components/anime-hero.tsx", mocks);
  return (props: { slides: Slide[]; topPicks: Slide[] }) => (
    <AnimeHero trendingSource={() => ""} {...props} />
  );
}

test("the logo of one anime does not stand over the next one", async () => {
  const list = slides(3);
  const AnimeHero = animeHero(Object.fromEntries(list.map((m, i) => [m.id, logoOf(i)])));
  await withDomPage(async ({ document, window, render, act }) => {
    await render(<AnimeHero slides={list} topPicks={[]} />);
    const shown = () => document.querySelector<HTMLImageElement>('img[alt^="Anime"]');
    const loaded = (img: HTMLImageElement) =>
      act(() => void img.dispatchEvent(new window.Event("load")));

    const first = shown();
    assert.ok(first, "the first title has a logo");
    await loaded(first);
    assert.equal(first.style.opacity, "1");

    await act(() => document.querySelector<HTMLButtonElement>('[data-turn="right"]')?.click());
    const second = shown();
    assert.ok(second);
    assert.equal(second.alt, "Anime 1");
    assert.equal(second.style.opacity, "0", "nothing shows until the new logo has arrived");
    await loaded(second);
    assert.equal(second.style.opacity, "1");
  });
});

test("a title keeps its logo on screen while a better one for it loads", async () => {
  const [only] = slides(1);
  const logos: Record<string, string> = { [only.id]: logoOf(0) };
  const AnimeHero = animeHero(logos);
  await withDomPage(async ({ document, window, render, act }) => {
    await render(<AnimeHero slides={[only]} topPicks={[]} />);
    const logo = document.querySelector<HTMLImageElement>('img[alt="Anime 0"]');
    assert.ok(logo);
    await act(() => void logo.dispatchEvent(new window.Event("load")));

    logos[only.id] = logoOf(9);
    await render(<AnimeHero slides={[{ ...only }]} topPicks={[]} />);
    const shown = () => {
      const img = document.querySelector<HTMLImageElement>('img[alt="Anime 0"]');
      return img?.style.opacity === "1" && !waits(img) ? img.getAttribute("src") : null;
    };
    assert.equal(shown(), logoOf(0));
    const better = document.querySelector(`img[src="${logoOf(9)}"]:not([hidden])`);
    await act(() => void better?.dispatchEvent(new window.Event("load")));
    assert.equal(shown(), logoOf(9));

    const waited: (() => void)[] = [];
    window.setTimeout = ((run: () => void) => waited.push(run)) as unknown as typeof setTimeout;
    logos[only.id] = logoOf(8);
    await render(<AnimeHero slides={[{ ...only }]} topPicks={[]} />);
    assert.ok(waited.length > 0);
    await act(() => waited.forEach((run) => run()));
    assert.equal(shown(), logoOf(9), "one that is too slow leaves the one before");
    const late = document.querySelector(`img[src="${logoOf(8)}"]:not([hidden])`);
    await act(() => void late?.dispatchEvent(new window.Event("load")));
    assert.equal(shown(), logoOf(8), "and still takes its place when it comes");
  });
});

test("the logos of the next titles are fetched before their slide comes", async () => {
  const list = slides(9);
  const AnimeHero = animeHero(Object.fromEntries(list.map((m, i) => [m.id, logoOf(i)])));
  await withDomPage(async ({ document, render, act }) => {
    await render(<AnimeHero slides={list} topPicks={[]} />);
    // Hidden elements, not `new Image()`: some hosts forbid the browser to keep the file, so
    // only an element that stays on the page saves the second download.
    const ahead = (i: number) => document.querySelector(`img[hidden][src="${logoOf(i)}"]`);
    for (const i of [1, 2, 3]) assert.ok(ahead(i), `title ${i} comes soon`);
    assert.ok(!ahead(6), "a title far away waits");

    const third = ahead(3);
    await act(() => document.querySelector<HTMLButtonElement>('[data-turn="right"]')?.click());
    assert.ok(ahead(4));
    assert.ok(ahead(3) === third, "what is loaded stays when the slides move on");
  });
});

test("the logo a person picked for a title is the one fetched ahead", async () => {
  const list = slides(3);
  const AnimeHero = animeHero(Object.fromEntries(list.map((m, i) => [m.id, logoOf(i)])), {
    [list[1].id]: logoOf(77),
  });
  await withDomPage(async ({ document, render }) => {
    await render(<AnimeHero slides={list} topPicks={[]} />);
    assert.ok(document.querySelector(`img[hidden][src="${logoOf(77)}"]`));
    assert.ok(!document.querySelector(`img[hidden][src="${logoOf(1)}"]`), "not one nobody sees");
  });
});

test("while a logo loads its room stays as high as the title before it, with the name in it", async () => {
  const list = slides(4);
  const logos: Record<string, string> = { [list[1].id]: logoOf(1), [list[2].id]: logoOf(2) };
  const AnimeHero = animeHero(logos);
  await withDomPage(async ({ document, window, render, act }) => {
    // A page without a screen gives everything the height 0.
    const heights: Record<string, number> = { H1: 55, [logoOf(1)]: 80, [logoOf(2)]: 120 };
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", {
      get(this: HTMLElement) {
        return heights[this.getAttribute("src") ?? this.tagName] ?? 0;
      },
    });
    const logo = () => document.querySelector<HTMLImageElement>('img[alt^="Anime"]')!;
    const room = () => logo().parentElement!;
    const next = () =>
      act(() => document.querySelector<HTMLButtonElement>('[data-turn="right"]')?.click());
    const load = () => act(() => void logo().dispatchEvent(new window.Event("load")));

    await render(<AnimeHero slides={list} topPicks={[]} />);
    assert.ok(document.querySelector("h1"), "a title without a logo shows its name");
    await next();
    assert.equal(room().style.height, "55px", "as high as the name was");
    assert.equal(room().textContent, "Anime 1");
    await load();
    assert.equal(room().style.height, "", "now the logo itself makes the room");
    assert.equal(room().textContent, "");
    await next();
    assert.equal(room().style.height, "80px", "as high as the logo was");
    assert.equal(room().textContent, "Anime 2");

    // Paged on before it came: the logo that never stood there does not count.
    logos[list[3].id] = logoOf(3);
    await next();
    assert.equal(room().style.height, "80px");
  });
});

test.beforeEach(() => localStorage.clear());

/** The hook alone: the titles in the window, every lookup answered by hand. */
function logoLookups(list: Slide[]) {
  const asked: string[] = [];
  const answers = new Map<string, (url?: string) => void>();
  const { useHeroLogos } = evaluateModule("src/components/anime-hero/use-hero-logos.ts", {
    ...cacheParts,
    "@/lib/logo": {
      resolveLogo: (_key: string, m: Slide) => {
        asked.push(m.id);
        return new Promise((tell) => answers.set(m.id, tell));
      },
    },
    "@/lib/providers/anime-format": { animeArtworkKind: noop },
    "@/lib/providers/anime-hero-art-static": { staticHeroArt: async () => undefined },
    "@/lib/providers/tmdb/tmdb-image-lang": { imageLangParam: () => "en" },
  });
  const found: Record<string, string> = {};
  function Window({ from, tmdbKey = "" }: { from: number; tmdbKey?: string }) {
    const shown = React.useMemo(() => list.slice(from, from + 5), [from]);
    Object.assign(found, useHeroLogos(shown, { tmdbKey, fanartKey: "" }));
    return null;
  }
  return { asked, answers, found, Window };
}

test("a logo that arrives after one has paged on is kept", async () => {
  const { answers, found, Window } = logoLookups(slides(9));
  await withDomPage(async ({ render, act }) => {
    await render(<Window from={0} />);
    await render(<Window from={1} />);
    await act(() => answers.get("kitsu:2")?.(logoOf(2)));
    assert.equal(found["kitsu:2"], logoOf(2));
  });
});

test("paging on asks for the titles that were still waiting, and for none twice", async () => {
  const { asked, answers, Window } = logoLookups(slides(9));
  await withDomPage(async ({ render, act }) => {
    await render(<Window from={0} />);
    assert.deepEqual(asked, ["kitsu:0", "kitsu:1", "kitsu:2", "kitsu:3"], "four at a time");
    await render(<Window from={1} />);
    assert.deepEqual(asked.slice(4), ["kitsu:4", "kitsu:5"]);
    await act(() => answers.get("kitsu:0")?.());
    assert.equal(asked.length, 6, "the round before takes no more titles");
  });
});

test("a title without a logo is asked for again once there is a key", async () => {
  const { asked, answers, found, Window } = logoLookups(slides(1));
  await withDomPage(async ({ render, act }) => {
    await render(<Window from={0} />);
    await act(() => answers.get("kitsu:0")?.());
    await render(<Window from={0} tmdbKey="a key" />);
    assert.equal(asked.length, 2, "the same page asks again");
    await act(() => answers.get("kitsu:0")?.(logoOf(0)));
    assert.equal(found["kitsu:0"], logoOf(0));
  });
});

test("the next start of Harbor asks again for a logo that was not found, not for a found one", async () => {
  const visit = async (tmdbKey: string, logo?: string) => {
    const { asked, answers, Window } = logoLookups(slides(1));
    await withDomPage(async ({ render, act }) => {
      await render(<Window from={0} tmdbKey={tmdbKey} />);
      await act(() => answers.get("kitsu:0")?.(logo));
    });
    return asked.length;
  };
  assert.equal(await visit(""), 1);
  assert.equal(await visit(""), 1, "nobody may have answered the last time");
  assert.equal(await visit("a key", logoOf(0)), 1);
  assert.equal(await visit("a key"), 0, "now it is known");
  assert.equal(await visit(""), 0);
});

test("an answer without a key that comes late does not take a found logo away", async () => {
  const { answers, found, Window } = logoLookups(slides(1));
  await withDomPage(async ({ render, act }) => {
    await render(<Window from={0} />);
    const late = answers.get("kitsu:0")!;
    await render(<Window from={0} tmdbKey="a key" />);
    await act(() => answers.get("kitsu:0")?.(logoOf(0)));
    await act(() => late());
    assert.equal(found["kitsu:0"], logoOf(0));
    await render(<Window from={0} tmdbKey="a key" />);
    assert.match(localStorage.getItem("harbor.anime.herologos.v7")!, /logo-0/);
  });
});
