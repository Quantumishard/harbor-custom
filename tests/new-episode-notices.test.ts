import test from "node:test";
import assert from "node:assert/strict";
import {
  markNewEpisodesSeen,
  newEpisodeNotices,
  publishNewEpisodes,
} from "../src/lib/new-episode-notices.ts";
import { quotaStorage, withStorage } from "./helpers/quota-storage.ts";

const episode = (number: number) => ({
  key: `tt1:1:${number}`,
  seriesId: "tt1",
  seriesName: "Show",
  season: 1,
  episode: number,
  title: "",
  still: null,
  poster: null,
  released: number,
});

test("opening the bell marks known episodes read and leaves later ones unread", () => {
  withStorage(quotaStorage([], 1_000_000), () => {
    publishNewEpisodes([episode(1)]);
    assert.deepEqual(
      newEpisodeNotices().map((n) => [n.id, n.read]),
      [["episode:tt1:1:1", false]],
    );
    assert.equal(newEpisodeNotices(), newEpisodeNotices(), "the snapshot is stable");
    markNewEpisodesSeen();
    publishNewEpisodes([episode(2), episode(1)]);
    assert.deepEqual(
      newEpisodeNotices().map((n) => n.read),
      [false, true],
    );
    publishNewEpisodes([]);
    assert.equal(newEpisodeNotices().length, 0);
  });
});
