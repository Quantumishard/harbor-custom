import assert from "node:assert/strict";
import test from "node:test";
import { bpResumeMark, savedAnimeEpisode } from "@/views/big-picture/detail/bp-resume-mark";
import type { Meta } from "@/lib/cinemeta";
import type { KitsuEpisode } from "@/lib/providers/kitsu";
import type { LibraryItem } from "@/lib/stremio";

const NO_IDS = { episodes: [], byKey: new Map() };

function entry(id: string, season: number, episode: number, videoId: string): LibraryItem {
  return {
    _id: id,
    type: "series",
    name: "Show",
    isAnime: true,
    state: { timeOffset: 1, duration: 100, season, episode, video_id: videoId },
  } as LibraryItem;
}

// Two seasons of three episodes each.
const show = {
  id: "tt1",
  type: "series",
  name: "Show",
  videos: [1, 2].flatMap((season) =>
    [1, 2, 3].map((episode) => ({ id: `tt1:${season}:${episode}`, season, episode })),
  ),
} as unknown as Meta;

test("an anime saved by its overall number resumes that episode", () => {
  const mark = bpResumeMark(show, entry("tt1", 2, 5, "kitsu:9:5"), NO_IDS);
  assert.equal(mark.resumed, true);
  assert.deepEqual([mark.ep?.season, mark.ep?.episode], [2, 2]);
});

test("an overall number outside the saved season is not guessed", () => {
  const mark = bpResumeMark(show, entry("tt1", 3, 5, "kitsu:9:5"), NO_IDS);
  assert.equal(mark.resumed, false);
});

const episodes = [1, 2, 3].map((number) => ({
  id: number,
  number,
  streamId: `kitsu:9:${number}`,
})) as unknown as KitsuEpisode[];

test("a saved anime episode wins over earlier unwatched ones", () => {
  const saved = savedAnimeEpisode(entry("kitsu:9", 2, 2, "kitsu:9:2"), episodes, () => false);
  assert.equal(saved?.number, 2);
});

test("a finished episode moves on to the next one", () => {
  const item = entry("kitsu:9", 2, 2, "kitsu:9:2");
  assert.equal(savedAnimeEpisode(item, episodes, (ep) => ep.number === 2)?.number, 3);
  assert.equal(
    savedAnimeEpisode(item, episodes, () => true),
    null,
  );
});
