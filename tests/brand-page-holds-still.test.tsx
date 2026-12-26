import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom.ts";
import { WHITE, logoMemory } from "./helpers/logo-memory.ts";
import { NoSizes, titleLogoParts, waits } from "./helpers/title-logo.ts";

Object.assign(globalThis, { ResizeObserver: NoSizes });

const words = { useT: () => (text: string) => text, useUiLanguage: () => "en" };
const later = <T,>() => {
  let answer: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => (answer = resolve));
  return { promise, answer };
};

/** Pictures that load or fail when the test says so. */
async function withPictures(
  run: (page: DomPage, picture: (src: string, end: "load" | "error") => Promise<void>) => unknown,
) {
  const g = globalThis as Record<string, unknown>;
  const before = g.Image;
  const asked: Array<{
    src?: string;
    onload?: (() => void) | null;
    onerror?: (() => void) | null;
  }> = [];
  g.Image = class {
    constructor() {
      asked.push(this);
    }
  };
  try {
    await withDomPage(async (page) => {
      await run(page, (src, end) =>
        page.act(() => {
          for (const image of asked) if (image.src === src) image[`on${end}`]?.();
        }),
      );
    });
  } finally {
    g.Image = before;
  }
}

const art = { logo: "logo.png", backdrop: "wide.jpg", count: 82, span: "1947 to 2026" };

function heroPage(tmdbKey: string, memory?: Parameters<typeof titleLogoParts>[0]) {
  const answer = later<typeof art>();
  const hero = evaluateModule("src/views/filter/brand-hero.tsx", {
    "@/lib/i18n": words,
    "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey } }) },
    "@/lib/providers/tmdb": { tmdbCompanyArt: () => answer.promise },
    ...titleLogoParts(memory),
  });
  function Page() {
    const found = hero.useBrandArt(174, "movie", "studio");
    return (
      <hero.BrandHero art={found} kicker="Studio" title="Warner" subtitle="Words">
        <b />
      </hero.BrandHero>
    );
  }
  return { Page, answer };
}

/** What gives the picture at the top its height. */
const room = (document: Document) => {
  const hero = document.querySelector(".brand-hero")!;
  return {
    size: hero.className,
    lines: [...hero.querySelector(".brand-hero-body")!.children]
      .map((line) => line.classList[0])
      .filter((name) => !/title|logo/.test(name)),
  };
};
const logo = (document: Document) =>
  document.querySelector(".brand-hero-logo")?.getAttribute("src");
/** The small word above the name moves when a logo takes the name's place, so it waits for that. */
const kickerWaits = (document: Document) =>
  document.querySelector(".brand-hero-kicker")!.classList.contains("is-waiting");
const name = (document: Document) => document.querySelector("h1")?.textContent;

test("the top of a studio keeps its height while its picture, facts and logo come", async () => {
  await withPictures(async ({ document, render, act }, picture) => {
    const { Page, answer } = heroPage("a key");
    await render(<Page />);
    const first = room(document);
    assert.match(first.size, /is-held/);
    assert.equal(name(document), "Warner");
    await act(() => answer.answer(art));
    assert.deepEqual(room(document), first);
    assert.equal(name(document), "Warner", "the name stands in until the logo is there");
    assert.ok(kickerWaits(document));
    await picture("logo.png", "load");
    assert.deepEqual(room(document), first);
    assert.equal(logo(document), "logo.png");
    assert.equal(name(document), undefined);
    assert.ok(!kickerWaits(document));
  });
});

test("a studio's logo that is slow to be measured is waited for once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { memory } = logoMemory(
    { "logo.png": WHITE },
    { slow: { "logo.png": new Promise(() => {}) } },
  );
  await withPictures(async ({ document, window, render, act }, picture) => {
    const { Page, answer } = heroPage("a key", memory);
    await render(<Page />);
    await act(() => answer.answer(art));
    await picture("logo.png", "load");
    assert.equal(name(document), "Warner");
    await act(() => t.mock.timers.tick(1300));
    const shown = document.querySelector(".brand-hero-logo")!;
    await act(() => void shown.dispatchEvent(new window.Event("load")));
    assert.ok(!waits(shown), "the logo stands there as soon as the name is gone");
  });
});

test("a studio's logo that cannot be loaded leaves the name", async () => {
  await withPictures(async ({ document, render, act }, picture) => {
    const { Page, answer } = heroPage("a key");
    await render(<Page />);
    await act(() => answer.answer(art));
    await picture("logo.png", "error");
    assert.equal(logo(document), undefined);
    assert.equal(name(document), "Warner");
    assert.ok(!kickerWaits(document));
  });
});

test("a studio without a logo shows the word above its name once that is known", async () => {
  await withPictures(async ({ document, render, act }) => {
    const { Page, answer } = heroPage("a key");
    await render(<Page />);
    assert.ok(kickerWaits(document));
    await act(() => answer.answer({ ...art, logo: null as never }));
    assert.ok(!kickerWaits(document));
  });
});

test("without a TMDB key no room is held for a picture that never comes", async () => {
  await withPictures(async ({ document, render }) => {
    const { Page } = heroPage("");
    await render(<Page />);
    assert.equal(room(document).size.trim(), "brand-hero");
    assert.ok(!document.querySelector(".brand-hero-facts"));
    assert.ok(!kickerWaits(document));
  });
});

const work = (title: string) => ({ meta: { id: "tt1", name: title }, year: 1950, rating: 8 });
const numbers = {
  first: work("First"),
  totalGross: 5,
  grossing: [{ ...work("Big"), revenue: 5 }],
  titles: [work("Big")],
  longest: [],
  onAir: 0,
  mostAcclaimed: work("Best"),
  genres: ["Drama"],
};

function factsPage(tmdbKey: string) {
  const details = later<unknown>();
  const stats = later<unknown>();
  const facts = evaluateModule("src/views/filter/brand-facts.tsx", {
    "@/lib/i18n": words,
    "@/lib/providers/cinemeta-rating": { useCinemetaRating: () => null },
    "@/lib/feed/tags": { MOVIE_GENRES: { Drama: 18 }, TV_GENRES: { Drama: 18 } },
    "@/lib/providers/tmdb/tmdb-brands": {
      tmdbBrandDetails: () => details.promise,
      tmdbBrandStats: () => stats.promise,
    },
    "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey } }) },
    "@/lib/view": { useView: () => ({}) },
    "@/lib/window": { openUrl() {} },
    "./brand-rails": { compactMoney: String },
    "./browsed": { browsedId: () => 174 },
  });
  const filter = { kind: "studio", mediaType: "movie", name: "Warner", id: 174 };
  function Page() {
    return <facts.BrandFacts filter={filter} {...facts.useBrandStats(filter)} />;
  }
  return { Page, details, stats };
}

const rows = (document: Document) => [...(document.querySelector("section")?.children ?? [])];

test("the numbers and labels of a studio come into places that are held for them", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const { Page, details, stats } = factsPage("a key");
    await render(<Page />);
    const held = rows(document).map((row) => row.className);
    const cards = rows(document)[0].children;
    assert.equal(held.length, 2);
    assert.equal(cards.length, 4);
    const card = cards[0].className;
    assert.ok(cards[0].closest("[aria-hidden]"), "nothing to read out yet");
    await act(() => details.answer(null));
    assert.deepEqual(
      rows(document).map((row) => row.className),
      held,
    );
    await act(() => stats.answer(numbers));
    assert.deepEqual(
      rows(document).map((row) => row.className),
      held,
    );
    assert.equal(rows(document)[0].children[0].className, card);
    assert.ok(!document.querySelector("[aria-hidden] button"));
  });
});

test("a studio TMDB knows nothing about has no empty places in the end", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const { Page, details, stats } = factsPage("a key");
    await render(<Page />);
    await act(() => details.answer(null));
    await act(() =>
      stats.answer({
        ...numbers,
        first: null,
        totalGross: 0,
        grossing: [],
        titles: [],
        mostAcclaimed: null,
        genres: [],
      }),
    );
    assert.ok(!document.querySelector("section"));
  });
});

test("without a TMDB key no place is held for numbers", async () => {
  await withDomPage(async ({ document, render }) => {
    const { Page } = factsPage("");
    await render(<Page />);
    assert.ok(!document.querySelector("section"));
  });
});
