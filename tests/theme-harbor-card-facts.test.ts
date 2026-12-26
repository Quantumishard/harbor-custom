// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness.ts";

// The facts of the chart and spotlight cards come through the same hooks and lookup a poster
// card uses; this pins what the hook passes on, with those hooks replaced by recorders.
function setup(settingsPatch: Record<string, unknown> = {}, sharedPatch = {}) {
  const seen = { idLookup: [] as unknown[], score: [] as Record<string, unknown>[] };
  const settings = {
    animeCardRating: "mal",
    showMalBadge: true,
    showCardBadges: true,
    cardAwardDisplay: "badge",
    ...settingsPatch,
  };
  const hook = hookHarness("src/themes/harbor/use-card-facts.ts", "useHarborCardFacts", {
    "@/components/card-award": { useClassicAwardWin: () => ({ type: "oscar", wins: 1 }) },
    "@/components/pick-card/use-anime-card-ids": {
      useAnimeCardIds: (id: string, enabled: boolean) => {
        seen.idLookup.push([id, enabled]);
        return enabled ? { animeImdb: "tt0001" } : {};
      },
    },
    "@/components/use-card-score-state": {
      useCardScoreState: (args: Record<string, unknown>) => {
        seen.score.push(args);
        const cardBadges = [{ kind: "rating", source: "mal", value: "8.1" }];
        return { cardBadges, ratingPending: "asked", ratingMissing: "passed on" };
      },
    },
    "@/components/use-card-shared-state": {
      useCardSharedState: () => ({
        hasDub: true,
        newBadge: null,
        rerun: false,
        inCinema: false,
        watched: true,
        inWatchlist: false,
        inLocalLibrary: false,
        ...sharedPatch,
      }),
    },
    "@/lib/anime-awards": {
      findTopAward: () => ({ year: 2024, source: "crunchyroll", categoryName: "Best Score" }),
      parseAwardYear: () => 2024,
    },
    "@/lib/card-anime": { isCardAnimeId: (id: string) => id.startsWith("mal:") },
    "@/lib/providers/tmdb": { useTmdbImdbId: () => null },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "./poster-facts": {
      posterFactsFrom: (state: Record<string, unknown>) => ({ state }),
    },
  });
  return { hook, seen };
}

const anime = { id: "mal:5", type: "series", name: "Frieren", imdbRating: "9.0" };
const film = { id: "tt9", type: "movie", name: "Film", releaseInfo: "1999" };

test("an anime card looks up its IMDb id only for the IMDb rating and passes it on", () => {
  const mal = setup();
  mal.hook.render(anime);
  assert.deepEqual(mal.seen.idLookup.at(-1), ["mal:5", false]);
  assert.equal(mal.seen.score.at(-1)?.animeRating, "9.0");
  assert.equal(mal.seen.score.at(-1)?.animeImdbId, undefined);

  const imdb = setup({ animeCardRating: "imdb" });
  imdb.hook.render(anime);
  assert.deepEqual(imdb.seen.idLookup.at(-1), ["mal:5", true]);
  assert.equal(imdb.seen.score.at(-1)?.animeImdbId, "tt0001");
});

test("the MAL value is not given when MAL badges are off, nor for a film", () => {
  const off = setup({ showMalBadge: false });
  off.hook.render(anime);
  assert.equal(off.seen.score.at(-1)?.animeRating, undefined);
  const movie = setup();
  movie.hook.render(film);
  assert.equal(movie.seen.score.at(-1)?.animeRating, undefined);
  assert.deepEqual(movie.seen.idLookup.at(-1), ["tt9", false]);
});

test("the state the facts are built from: anime award, film award, rerun, marks", () => {
  const a = setup().hook.render(anime);
  assert.equal(a.facts.state.animeWin.categoryName, "Best Score");
  assert.equal(a.facts.state.classicWin, null);
  assert.equal(a.facts.state.hasDub, true);
  assert.equal(a.facts.state.ratingPending, "asked");
  assert.equal(a.facts.state.ratingMissing, "passed on");
  assert.deepEqual(a.marks, { watched: true, inWatchlist: false, inLocalLibrary: false });

  const f = setup({}, { rerun: true, inCinema: true }).hook.render(film);
  assert.equal(f.facts.state.animeWin, null);
  assert.deepEqual(f.facts.state.classicWin, { type: "oscar", wins: 1 });
  assert.equal(f.facts.state.rerun, true);
  assert.equal(f.facts.state.inCinema, false, "a rerun wins over in cinemas, as on the poster");
  assert.equal(f.facts.state.year, "1999");

  const none = setup({ cardAwardDisplay: "none" }).hook.render(anime);
  assert.equal(none.facts.state.animeWin, null);
});
