import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { isCwAdvanceSource, isCwMember, isFinishedSeriesCheckpoint } from "../src/lib/stremio";
import type { LibraryItem } from "../src/lib/stremio";

const now = Date.now();
const iso = (offset = 0) => new Date(now + offset).toISOString();

function checkpoint(
  overrides: Partial<LibraryItem> = {},
  state: Partial<LibraryItem["state"]> = {},
) {
  const lastWatched = state?.lastWatched ?? iso(-60_000);
  return {
    _id: "tt100",
    type: "series",
    name: "Fixture series",
    removed: false,
    temp: false,
    _ctime: lastWatched,
    _mtime: lastWatched,
    state: {
      season: 1,
      episode: 1,
      video_id: "tt100:1:1",
      timeOffset: 1_000_000,
      duration: 1_000_000,
      flaggedWatched: 0,
      lastWatched,
      ...state,
    },
    ...overrides,
  } as LibraryItem;
}

test("a finished episode is an advancement source for every viewing source", () => {
  for (const external of ["simkl", "trakt", "publicmetadb", "nuvio"] as const) {
    const item = checkpoint({ external });
    assert.equal(isFinishedSeriesCheckpoint(item), true, external);
    assert.equal(isCwAdvanceSource(item), true, external);
    // Display eligibility is separate: the finished row is no resume card, but it must reach the worker.
    assert.equal(isCwMember(item), external === "nuvio");
  }
  const local = checkpoint({ local: true });
  assert.equal(isCwAdvanceSource(local), true);
  assert.equal(isCwMember(local), true, "an active local offset is still a display row");
});

test("a synthetic tracker anchor with no duration is finished and advanceable", () => {
  const item = checkpoint({ external: "simkl" }, { timeOffset: 0, duration: 0, flaggedWatched: 1 });
  assert.equal(isFinishedSeriesCheckpoint(item), true);
  assert.equal(isCwAdvanceSource(item), true);
});

test("an almost-finished episode (provider cutoffs 90-99%) is advanceable", () => {
  for (const ratio of [0.9, 0.95, 0.98, 0.999]) {
    const item = checkpoint(
      { external: "trakt" },
      { timeOffset: ratio * 2_640_000, duration: 2_640_000 },
    );
    assert.equal(isCwAdvanceSource(item), true, `${ratio}`);
  }
});

test("in-progress, unplaced, movie and stale checkpoints are not advance sources", () => {
  assert.equal(
    isCwAdvanceSource(
      checkpoint({ external: "simkl" }, { timeOffset: 500_000, duration: 2_640_000 }),
    ),
    false,
  );
  assert.equal(
    isCwAdvanceSource(
      checkpoint({ external: "simkl" }, { season: 0, episode: 0, video_id: "tt100:0:0" }),
    ),
    false,
  );
  assert.equal(
    isCwAdvanceSource(
      checkpoint({ type: "movie", external: "trakt" }, { season: undefined, episode: undefined }),
    ),
    false,
  );
  assert.equal(
    isCwAdvanceSource(checkpoint({ external: "simkl" }, { lastWatched: iso(-46 * 864e5) })),
    false,
  );
  assert.equal(isCwAdvanceSource(checkpoint({ removed: true, temp: false })), false);
  assert.equal(isCwAdvanceSource(checkpoint({ removed: true, temp: true })), true);
});

test("an explicit manual-unwatched episode is still kept visible by the display layer", () => {
  // The display layer applies this override itself; the pool predicate must not drop the checkpoint before that.
  const item = checkpoint({ external: "simkl" }, { flaggedWatched: 1, timeOffset: 0, duration: 0 });
  assert.equal(isCwAdvanceSource(item), true);
});
