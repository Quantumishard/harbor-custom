// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

type Shown = {
  cardBadges: { kind: string; source?: string; value: string | number }[];
  ratingPending: boolean;
  ratingMissing: boolean;
};
type Card = {
  meta?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  /** What the session's look-ups have answered before the card is drawn. */
  known?: Record<string, number | null>;
  answer?: () => Promise<number | null>;
  simkl?: number;
  /** Cinemeta's rating, null (as when it is left out) for none, undefined before its answer. */
  cinemeta?: string | null;
  /** Holds the look-ups back, to be run by the test: the queue is full. */
  queue?: (() => void)[];
  /** Whether TMDB still has to be asked for the title's IMDb id. */
  idPending?: boolean;
  imdbId?: string;
  animeImdbId?: string;
  animeRating?: string;
};

/** Draws a card's score hook in a page; `shown` holds what each render returned. */
async function card(given: Card, run: (c: ReturnType<typeof tools>) => Promise<void> | void) {
  const shown: Shown[] = [];
  const asked: string[] = [];
  const settled: (() => void)[] = [];
  let redraw = () => {};
  const { useCardScoreState } = evaluateModule("src/components/use-card-score-state.ts", {
    "@/lib/providers/omdb": { useOmdbScores: () => null, omdbPrefetch: async () => null },
    "@/lib/providers/cinemeta-rating": {
      useCinemetaRating: (tt?: string) =>
        tt ? ("cinemeta" in given ? given.cinemeta : null) : undefined,
      cinemetaRatingPrefetch: () => {},
    },
    "@/lib/providers/mdblist-batch": {
      useMdblistCardScores: () => null,
      mdblistCardPrefetch: () => {},
    },
    "@/lib/providers/tmdb": {
      tmdbIdFromImdb: async () => null,
      tmdbImdbId: async () => null,
      tmdbImdbPending: (key: string, id: string) =>
        given.idPending === true && key === "key" && id === "tmdb:movie:1",
      useTmdbVote: () => undefined,
    },
    "@/lib/providers/rpdb": { needsImdbForPoster: () => false, needsTmdbForPoster: () => false },
    "@/lib/simkl/ratings": {
      useSimklCardScores: () => ({ score: given.simkl ?? null }),
      useSimklCardScoresByAnimeId: () => ({ score: given.simkl ?? null }),
    },
    "@/lib/providers/harbor-imdb": {
      harborImdbTitle: (tt: string) => {
        asked.push(tt);
        return given.answer?.() ?? Promise.resolve(null);
      },
      harborImdbTitleCached: (tt: string) => given.known?.[tt],
    },
    "@/lib/card-anime": { isCardAnimeId: (id: string) => id.startsWith("kitsu:") },
    "@/lib/visibility": {
      observe: () => () => {},
      observeSettled: (_element: Element, task: () => void) => {
        settled.push(task);
        return () => {};
      },
    },
    "@/components/profiled": {
      useProfiledEffect: (_id: string, run: React.EffectCallback, deps: React.DependencyList) =>
        React.useEffect(run, deps),
    },
    "@/lib/request-scheduler": {
      createRequestScheduler: () => ({
        schedule: (_key: string, task: () => Promise<unknown>) =>
          given.queue ? new Promise((done) => given.queue!.push(() => done(task()))) : task(),
      }),
    },
    "@/lib/scroll-activity": { runAfterScroll: (task: () => void) => task() },
  });
  const settings = {
    showImdbBadge: true,
    showMalBadge: true,
    showSimklBadge: true,
    animeCardRating: "mal",
    tmdbKey: "key",
    ...given.settings,
  };
  const meta = { id: "tmdb:movie:1", type: "movie", name: "Dune", ...given.meta };
  let cards = 1;
  function Card() {
    const cardRef = React.useRef<HTMLDivElement>(null);
    const [, setDrawn] = React.useState(0);
    redraw = () => setDrawn((n) => n + 1);
    const imdbId = "imdbId" in given ? given.imdbId : "tt1";
    const { animeImdbId, animeRating } = given;
    shown.push(useCardScoreState({ meta, settings, imdbId, animeImdbId, animeRating, cardRef }));
    return React.createElement("div", { ref: cardRef });
  }
  const Cards = () =>
    Array.from({ length: cards }, (_, i) => React.createElement(Card, { key: i }));
  const tools = (
    act: (run: () => void | Promise<void>) => Promise<void>,
    render: (element: React.ReactElement) => Promise<void>,
  ) => ({
    shown,
    asked,
    score: () => shown.at(-1)?.cardBadges[0]?.value,
    pending: () => shown.at(-1)?.ratingPending,
    missing: () => shown.at(-1)?.ratingMissing,
    /** How many cards of this title the page shows. */
    show: async (count: number) => {
      cards = count;
      await render(React.createElement(Cards));
    },
    /** The queue gets to the look-ups that wait in it. */
    next: () => act(async () => given.queue?.splice(0).forEach((run) => run())),
    /** The card has come to rest in the window: its look-ups start. */
    settle: () => act(async () => settled.splice(0).forEach((task) => task())),
    /** Draws the card again for another reason than an answer to its look-up. */
    redraw: () => act(() => redraw()),
  });
  await withDomPage(async ({ render, act }) => {
    await render(React.createElement(Cards));
    await run(tools(act, render));
  });
}

test("a rating this session knows is there from the first frame, without a look-up", async () => {
  await card({ known: { tt1: 8.5 } }, async (c) => {
    assert.deepEqual(c.shown[0].cardBadges, [{ kind: "rating", source: "imdb", value: "8.5" }]);
    assert.equal(c.shown.length, 1);
    await c.settle();
    assert.deepEqual(c.asked, []);
  });
});

test("an unknown rating is looked up once the card has come to rest", async () => {
  await card({ answer: async () => 8 }, async (c) => {
    assert.equal(c.score(), undefined);
    assert.deepEqual(c.asked, []);
    await c.settle();
    assert.deepEqual(c.asked, ["tt1"]);
    assert.equal(c.score(), "8.0");
  });
});

test("a title known to have no rating is not looked up again", async () => {
  await card({ known: { tt1: null } }, async (c) => {
    await c.settle();
    assert.deepEqual(c.asked, []);
    assert.equal(c.score(), undefined);
  });
});

test("a card that brings its own IMDb rating keeps it", async () => {
  const meta = { id: "tt1", imdbRating: "7.9" };
  await card({ meta, known: { tt1: 8.5 } }, async (c) => {
    await c.settle();
    assert.deepEqual(c.asked, []);
    assert.deepEqual([...new Set(c.shown.map((s) => s.cardBadges[0]?.value))], ["7.9"]);
  });
});

test("with the IMDb badge off no rating is shown, nor asked for", async () => {
  for (const known of [{ tt1: 8.5 }, {}]) {
    await card({ settings: { showImdbBadge: false }, known }, async (c) => {
      await c.settle();
      assert.deepEqual(c.asked, []);
      assert.deepEqual(c.shown.at(-1)?.cardBadges, []);
    });
  }
});

test("an anime's known IMDb rating is used only where IMDb is chosen for anime", async () => {
  const anime = {
    meta: { id: "kitsu:1", type: "series", imdbRating: "8.1" },
    known: { tt2: 8.5 },
    imdbId: undefined,
    animeImdbId: "tt2",
    animeRating: "8.1",
  };
  await card({ ...anime, settings: { animeCardRating: "imdb" } }, (c) => {
    assert.deepEqual(c.shown[0].cardBadges, [{ kind: "rating", source: "imdb", value: "8.5" }]);
  });
  await card({ ...anime, known: {} }, async (c) => {
    await c.settle();
    assert.deepEqual(c.asked, []);
    assert.deepEqual(c.shown[0].cardBadges, [{ kind: "rating", source: "mal", value: "8.1" }]);
  });
});

test("the card says when its IMDb rating is still being looked up", async () => {
  await card({ simkl: 7.4, answer: async () => 5.9 }, async (c) => {
    assert.deepEqual([c.score(), c.pending()], [7.4, true]);
    await c.settle();
    assert.deepEqual([c.score(), c.pending()], ["5.9", false]);
  });
});

test("an answer that waits for a scroll to end counts as soon as the card is drawn", async () => {
  const given: Card = { known: {} };
  await card(given, async (c) => {
    assert.equal(c.pending(), true);
    given.known = { tt1: 9.4 };
    given.cinemeta = "7.9";
    await c.redraw();
    assert.deepEqual([c.score(), c.pending()], ["9.4", false]);
  });
});

test("the wait for a rating includes the wait for the title's IMDb id", async () => {
  const unknown = { imdbId: undefined, idPending: true };
  await card(unknown, (c) => assert.equal(c.pending(), true));
  const off = { settings: { showImdbBadge: false } };
  await card({ ...unknown, ...off }, (c) => assert.equal(c.pending(), false));
});

test("a title's IMDb id is pending until TMDB has answered, also when it has none", async () => {
  await withDomPage(async () => {
    const { tmdbImdbId, tmdbImdbPending } = evaluateModule(
      "src/lib/providers/tmdb/tmdb-imdb-resolve.ts",
      {
        "../../cache": {
          lruSet: (map: Map<string, unknown>, id: string, value: unknown) => map.set(id, value),
        },
        "./tmdb-client": {
          get: async (_key: string, path: string) =>
            path.startsWith("movie/1/") ? { imdb_id: "tt1" } : null,
        },
      },
    );
    for (const id of ["tmdb:movie:1", "tmdb:tv:2"]) {
      assert.equal(tmdbImdbPending("key", id), true, id);
      await tmdbImdbId("key", id);
      assert.equal(tmdbImdbPending("key", id), false, id);
    }
    // Without a key nobody can ask, and only TMDB's own titles have an id to look up.
    assert.equal(tmdbImdbPending("", "tmdb:movie:3"), false);
    for (const id of ["tt3", "kitsu:3", "tmdb:person:3"]) {
      assert.equal(tmdbImdbPending("key", id), false, id);
    }
  });
});

test("the look-up is over when it brings no rating, or fails", async () => {
  for (const answer of [async () => null, async () => Promise.reject(new Error("offline"))]) {
    await card({ simkl: 7.4, answer }, async (c) => {
      assert.equal(c.pending(), true);
      await c.settle();
      assert.deepEqual([c.score(), c.pending()], [7.4, false]);
    });
  }
});

test("nothing is pending when no look-up will be made", async () => {
  const cases: Card[] = [
    { known: { tt1: 8.5 } },
    { known: { tt1: null } },
    { settings: { showImdbBadge: false } },
    { imdbId: undefined },
    { meta: { id: "tt1", imdbRating: "7.9" } },
    { meta: { id: "kitsu:1", type: "series" }, animeImdbId: "tt2", animeRating: "8.1" },
    // An anime card shows the rating it came with until IMDb's replaces it.
    {
      meta: { id: "kitsu:1", type: "series", imdbRating: "8.1" },
      animeImdbId: "tt2",
      settings: { animeCardRating: "imdb" },
    },
  ];
  for (const given of cases) {
    await card({ simkl: 7.4, ...given }, (c) => assert.equal(c.pending(), false));
  }
});

test("an IMDb rating from another source ends the wait", async () => {
  await card({ simkl: 7.4, cinemeta: "8.4" }, (c) => {
    assert.deepEqual([c.score(), c.pending()], ["8.4", false]);
  });
});

test("a title without a rating of Harbor's waits for Cinemeta's too", async () => {
  for (const [cinemeta, score] of [
    ["6.1", "6.1"],
    [null, 7.4],
  ] as const) {
    const given: Card = { simkl: 7.4, known: { tt1: null }, cinemeta: undefined };
    await card(given, async (c) => {
      assert.equal(c.pending(), true);
      given.cinemeta = cinemeta;
      await c.redraw();
      assert.deepEqual([c.score(), c.pending()], [score, false]);
    });
  }
});

test("the card says when a rating was looked for and none was found", async () => {
  await card({ answer: async () => null }, async (c) => {
    assert.deepEqual([c.pending(), c.missing()], [true, false]);
    await c.settle();
    assert.deepEqual([c.pending(), c.missing()], [false, true]);
  });
  const found: Card[] = [
    { known: { tt1: 8.5 } },
    { known: { tt1: null }, simkl: 7.4 },
    { known: { tt1: null }, cinemeta: "6.1" },
    // Not looked for: the badge is off, or an anime has none where its rating comes from.
    { settings: { showImdbBadge: false } },
    { meta: { id: "kitsu:1", type: "series" }, imdbId: undefined },
  ];
  for (const given of found) {
    await card(given, (c) => assert.deepEqual([c.pending(), c.missing()], [false, false]));
  }
});

test("a rating that no card waits for any more is not looked up", async () => {
  await card({ queue: [], answer: async () => 8 }, async (c) => {
    await c.settle();
    await c.show(0);
    await c.next();
    assert.deepEqual(c.asked, []);
  });
  // One of two cards of the same title is gone: the other one still waits.
  await card({ queue: [], answer: async () => 8 }, async (c) => {
    await c.show(2);
    await c.settle();
    await c.show(1);
    await c.next();
    assert.ok(c.asked.length > 0);
    assert.deepEqual([c.score(), c.pending()], ["8.0", false]);
  });
});
