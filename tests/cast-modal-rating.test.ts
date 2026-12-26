// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import { LATER, cacheParts } from "./helpers/flaky-service.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

type Answer = () => Promise<{ ok: boolean; json: () => Promise<{ rating: number }> }>;

const rated = (rating: number) => async () => ({ ok: true, json: async () => ({ rating }) });
const timeOut = async () => {
  throw new DOMException("The operation timed out.", "TimeoutError");
};

/** The scores of the player's cast window, over the real rating look-up. */
async function withScores(
  given: {
    rating: (tt: string) => Answer;
    tmdb: {
      tmdbImdbCached: (id: string) => unknown;
      tmdbImdbId: (key: string, id: string) => unknown;
    };
  },
  run: (scores: Record<string, any>) => Promise<void>,
) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) =>
    given.rating(url.split("/").at(-1)!)()) as unknown as typeof fetch;
  try {
    const ratings = evaluateModule("src/lib/providers/harbor-imdb.ts", {
      "@/lib/metadata-policy": { addonOnlyMetadata: () => false },
      ...cacheParts,
      "@/lib/config/endpoints": { HARBOR_API_BASE: "https://harbor.test" },
      "@/lib/safe-fetch": {},
      "@/lib/providers/csm": {},
    });
    await run(
      evaluateModule("src/components/player/cast-modal/use-card-imdb.ts", {
        "@/lib/providers/harbor-imdb": ratings,
        "@/lib/providers/tmdb": given.tmdb,
        "@/lib/settings": { useSettings: () => ({ settings: { tmdbKey: "key" } }) },
      }),
    );
  } finally {
    globalThis.fetch = realFetch;
  }
}

async function castWindow(
  given: { ratings: Answer[]; ids?: (string | null)[] },
  run: (window: {
    /** Opens a card for this title and gives the scores it showed, first frame first. */
    card: (id: string) => Promise<(string | null)[]>;
    asked: string[];
  }) => Promise<void>,
) {
  const asked: string[] = [];
  const known = new Map<string, string | null>();
  const rating = (tt: string) => {
    asked.push(tt);
    return given.ratings.shift()!;
  };
  const tmdb = {
    tmdbImdbCached: (id: string) => (id.startsWith("tt") ? id : known.get(id)),
    tmdbImdbId: async (_key: string, id: string) => {
      if (id.startsWith("tt")) return id;
      const answer = given.ids!.shift()!;
      known.set(id, answer);
      return answer;
    },
  };
  await withScores({ rating, tmdb }, async ({ useCardImdb }) => {
    await withDomPage(async ({ render }) => {
      const card = async (id: string) => {
        const shown: (string | null)[] = [];
        function Card() {
          shown.push(useCardImdb({ id }).imdb);
          return null;
        }
        await render(React.createElement(Card));
        return shown;
      };
      await run({ card, asked });
    });
  });
}

const PAGE = 20;

/** The genre list of the cast window with a least rating of 7, twenty titles a page. */
async function genreList(
  given: { rating: (title: { page: number; place: number }) => Answer | "no IMDb id" },
  run: (list: {
    /** The end of the list comes into view. */
    scrollOn: () => Promise<void>;
    pages: number[];
    shown: () => number;
    text: () => string;
  }) => Promise<void>,
) {
  const title = (id: string) => {
    const nr = Number(id.replace(/\D/g, ""));
    return { page: Math.floor(nr / 100), place: nr % 100 };
  };
  const rating = (tt: string) => given.rating(title(tt)) as Answer;
  const tmdb = {
    tmdbImdbCached: () => undefined,
    tmdbImdbId: async (_key: string, id: string) =>
      given.rating(title(id)) === "no IMDb id" ? null : `tt${id.split(":")[2]}`,
  };
  const pages: number[] = [];
  const endOfList = new Set<() => void>();
  const g = globalThis as Record<string, unknown>;
  const before = { style: g.getComputedStyle, observer: g.IntersectionObserver };
  g.getComputedStyle = () => ({ overflowY: "visible" });
  g.IntersectionObserver = class {
    private readonly seen: () => void;
    constructor(onSeen: (entries: { isIntersecting: boolean }[]) => void) {
      this.seen = () => onSeen([{ isIntersecting: true }]);
    }
    observe() {
      endOfList.add(this.seen);
    }
    disconnect() {
      endOfList.delete(this.seen);
    }
  };
  try {
    await withScores({ rating, tmdb }, async (scores) => {
      const { GenrePanel } = evaluateModule("src/components/player/cast-modal/genre-panel.tsx", {
        "lucide-react": { Loader2: () => null },
        "@/lib/i18n": { useT: () => (key: string) => key },
        "@/lib/providers/tmdb/tmdb-catalogs": {
          tmdbDiscover: async (_key: string, _type: string, params: { page: string }) => {
            const page = Number(params.page);
            pages.push(page);
            return Array.from({ length: PAGE }, (_, place) => ({
              id: `tmdb:movie:${page * 100 + place}`,
              poster: "poster",
            }));
          },
        },
        "./use-card-imdb": scores,
        "./genre-filter-model": {
          EMPTY_FILTERS: { minRating: "7" },
          buildDiscoverParams: () => ({}),
          genreIdFor: () => 18,
          initialBrowsePage: () => 1,
          remapGenre: () => null,
        },
        "./genre-toolbar": { GenreToolbar: () => null },
        "./rails": {
          PosterGrid: ({ items }: { items: unknown[] }) =>
            items.map((_, i) => React.createElement("img", { key: i })),
        },
      });
      await withDomPage(async ({ document, render, act }) => {
        await render(
          React.createElement(GenrePanel, {
            genreName: "Drama",
            mediaType: "movie",
            tmdbKey: "key",
            onOpenTitle: () => {},
          }),
        );
        await run({
          scrollOn: () => act(() => endOfList.forEach((seen) => seen())),
          pages,
          shown: () => document.querySelectorAll("img").length,
          text: () => document.body.textContent!,
        });
      });
    });
  } finally {
    g.getComputedStyle = before.style;
    g.IntersectionObserver = before.observer;
  }
}

test("a rating that did not arrive in time is asked for again a minute later", async (t: any) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  await castWindow({ ratings: [timeOut, rated(8.5)] }, async ({ card, asked }) => {
    assert.equal((await card("tt1")).at(-1), null);
    assert.equal((await card("tt1")).at(-1), null);
    t.mock.timers.tick(LATER);
    assert.equal((await card("tt1")).at(-1), "8.5");
    assert.deepEqual(asked, ["tt1", "tt1"]);
  });
});

test("an IMDb id that TMDB did not give in time is asked for again too", async () => {
  await castWindow({ ratings: [rated(7)], ids: [null, "tt2"] }, async ({ card, asked }) => {
    assert.equal((await card("tmdb:movie:2")).at(-1), null);
    assert.equal((await card("tmdb:movie:2")).at(-1), "7.0");
    assert.deepEqual(asked, ["tt2"]);
  });
});

test("a rating Harbor knows is there from the first frame, without a request", async () => {
  await castWindow({ ratings: [rated(6.9)] }, async ({ card, asked }) => {
    await card("tt3");
    assert.deepEqual([...new Set(await card("tt3"))], ["6.9"]);
    assert.deepEqual(asked, ["tt3"]);
  });
});

test("a genre list stops where the rating server answers for no title of a page", async () => {
  const rating = ({ page, place }: { page: number; place: number }) =>
    page === 1 ? rated(8) : place === 0 ? "no IMDb id" : timeOut;
  await genreList({ rating }, async ({ scrollOn, pages, shown }) => {
    for (let i = 0; i < 4; i++) await scrollOn();
    assert.deepEqual(pages, [1, 2]);
    assert.equal(shown(), PAGE);
  });
});

test("a genre list goes on past a page with a single answer", async () => {
  const rating = ({ page, place }: { page: number; place: number }) =>
    page === 1 ? rated(8) : place === 0 ? rated(5) : timeOut;
  await genreList({ rating }, async ({ scrollOn, pages }) => {
    for (let i = 0; i < 2; i++) await scrollOn();
    assert.deepEqual(pages, [1, 2, 3]);
  });
});

test("a genre list without any answer does not claim that no title matches", async () => {
  const said: string[] = [];
  for (const answer of [rated(5), timeOut]) {
    await genreList({ rating: () => answer }, async ({ text }) => void said.push(text()));
  }
  assert.ok(said[1]);
  assert.notEqual(said[1], said[0]);
});
