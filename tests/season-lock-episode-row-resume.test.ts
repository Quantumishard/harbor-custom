// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import type { Meta } from "../src/lib/cinemeta.ts";
import { cinemetaEpisodesHarness } from "./helpers/cinemeta-episodes.ts";

// A click on a half watched episode in the Cinemeta list starts it where it was left, so the
// picker has to be told it is a resume, as the TMDB and anime lists do. Otherwise the season lock
// counts the start as a lost one for the kept source.

type Layout = "list" | "grid" | "strip";
const IMDB_ID = "tt0000002";

function harness(
  layout: Layout,
  {
    saved = [],
    watched = [],
    manual = {},
    season = 1,
    lastPlayed,
    imdbMarks = { watched: [], unwatched: [] },
    settings = { seasonSourceLock: true },
  }: {
    saved?: string[];
    watched?: string[];
    manual?: Record<string, boolean>;
    season?: number;
    lastPlayed?: number;
    imdbMarks?: { watched: string[]; unwatched: string[] };
    settings?: Record<string, any>;
  },
) {
  const resumeReads: string[] = [];
  const videos = [1, 2, 3].map((episode) => ({
    id: `tt0000001:${season}:${episode}`,
    season,
    episode,
    title: `Episode ${episode}`,
  }));
  const meta: Meta = { id: "tt0000001", type: "series", name: "A show", videos };
  const h = cinemetaEpisodesHarness({
    layout,
    meta,
    settings,
    props: {
      stremioWatched: new Set(watched),
      scrollRef: { current: null },
      imdbId: IMDB_ID,
      ...(lastPlayed ? { resumeSeason: season, resumeEpisode: lastPlayed } : {}),
    },
    mocks: {
      "@/lib/manual-watched": {
        // Marks kept on the show's IMDb id only reach the list when it asks with that id.
        manualEpisodeKeys: (_id: string, alt: Array<string | null | undefined> = []) =>
          alt.includes(IMDB_ID)
            ? { watched: new Set(imdbMarks.watched), unwatched: new Set(imdbMarks.unwatched) }
            : { watched: new Set(), unwatched: new Set() },
        manualWatchedState: (_id: string, season: number, episode: number) =>
          manual[`${season}:${episode}`],
      },
      "@/lib/resume": {
        readResumeEntry: (id: string, season?: number, episode?: number) => {
          resumeReads.push(`${id}:${season}:${episode}`);
          return saved.includes(`${season}:${episode}`) ? { ms: 600_000, t: 1 } : null;
        },
      },
    },
  });
  return {
    saved,
    resumeReads,
    shownWatched: (number: number) => h.shownWatched(number - 1),
    clickRow: h.clickRow,
    // What a click on episode `number` of the shown season hands to the picker.
    click: (number: number, cardResume = false) => h.click(number - 1, cardResume),
  };
}

for (const layout of ["list", "grid", "strip"] as const) {
  test(`${layout}: a half watched episode starts as a resume`, () => {
    const h = harness(layout, { saved: ["1:2"] });
    const input = h.click(2);
    assert.equal(input.episode.episode, 2);
    assert.equal(input.opts.resume, true);
    assert.equal(input.opts.autoPlay, true);
    assert.ok(h.resumeReads.includes("tt0000001:1:2"));
  });

  test(`${layout}: an episode with no saved position is no resume`, () => {
    const h = harness(layout, { saved: ["1:2"] });
    assert.ok(!h.click(3).opts.resume);
  });

  test(`${layout}: a watched episode is no resume, even with a position left over`, () => {
    const stremio = harness(layout, { saved: ["1:1"], watched: ["1:1"] });
    assert.ok(!stremio.click(1).opts.resume);
    const marked = harness(layout, { saved: ["1:1"], manual: { "1:1": true } });
    assert.ok(!marked.click(1).opts.resume);
  });

  test(`${layout}: a later season reads its own episode's position`, () => {
    const h = harness(layout, { season: 2, saved: ["2:2", "1:3"] });
    assert.equal(h.click(2).opts.resume, true);
    assert.ok(!h.click(3).opts.resume);
  });

  test(`${layout}: an episode marked unwatched by hand with a position left is a resume`, () => {
    const h = harness(layout, { saved: ["1:1"], watched: ["1:1"], manual: { "1:1": false } });
    assert.equal(h.click(1).opts.resume, true);
  });

  // The list ticks every episode before the last one played; a half watched one among them was
  // never marked and still resumes.
  test(`${layout}: an earlier half watched episode is a resume after a later one was played`, () => {
    const h = harness(layout, { saved: ["1:1", "1:3"], lastPlayed: 3 });
    assert.equal(h.shownWatched(1), true);
    assert.equal(h.click(1).opts.resume, true);
    assert.ok(!h.click(2).opts.resume);
    const marked = harness(layout, { saved: ["1:1"], watched: ["1:1"], lastPlayed: 3 });
    assert.ok(!marked.click(1).opts.resume);
  });

  // Marks set on the show's IMDb id come through the list's own key set.
  test(`${layout}: a mark on the IMDb id counts as watched for a resume`, () => {
    const marked = harness(layout, {
      saved: ["1:1"],
      lastPlayed: 3,
      imdbMarks: { watched: ["1:1"], unwatched: [] },
    });
    assert.ok(!marked.click(1).opts.resume);
    const unmarked = harness(layout, {
      saved: ["1:1"],
      watched: ["1:1"],
      imdbMarks: { watched: [], unwatched: ["1:1"] },
    });
    assert.equal(unmarked.click(1).opts.resume, true);
  });

  // The list stays on screen while an episode plays, so the position is read when it is clicked.
  test(`${layout}: a position saved after the list was shown is read on the click`, () => {
    const h = harness(layout, {});
    h.saved.push("1:2");
    assert.equal(h.click(2).opts.resume, true);
  });

  // The TMDB list passes the flag the same way, whatever the source settings are.
  test(`${layout}: a half watched episode is a resume with the season lock off too`, () => {
    const h = harness(layout, { saved: ["1:2"], settings: { seasonSourceLock: false } });
    const input = h.click(2);
    assert.equal(input.opts.resume, true);
    assert.equal(input.opts.autoPlay, false);
  });
}

for (const layout of ["grid", "strip"] as const) {
  test(`${layout}: a card's own resume flag is kept`, () => {
    const h = harness(layout, {});
    assert.equal(h.click(1, true).opts.resume, true);
  });
}

// Another list (the TMDB page's Cinemeta fallback) passes only `watched`, already its marks.
test("a row given only watched counts that as marked", () => {
  const h = harness("list", { saved: ["1:1"] });
  const ep = { id: "tt0000001:1:1", season: 1, episode: 1, title: "Episode 1" };
  assert.ok(!h.clickRow({ ep, watched: true, spoiler: {} }).opts.resume);
  assert.equal(h.clickRow({ ep, watched: false, spoiler: {} }).opts.resume, true);
});
