import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildNuvioPlaybackItems,
  getPlaybackItemsKey,
  nuvioNextUpNeedsVerification,
  publishableNuvioPlaybackItems,
  readCachedNuvioPlaybackItems,
  reconcileNuvioNextUpTarget,
  reuseVerifiedNextUpTargets,
  writeCachedNuvioPlaybackItems,
} from "../src/lib/nuvio/nuvio-playback";
import type { NuvioWatchedItem, NuvioWatchProgress } from "../src/lib/nuvio/nuvio-types";
import { clearLocalCw, clearLocalCwEpisode, localCwEntry, saveLocalCw } from "../src/lib/local-cw";
import type { LibraryItem } from "../src/lib/stremio";
import type { PlayEpisode } from "../src/lib/view";

const ep = (season: number, episode: number, airDate?: string): PlayEpisode => ({
  season,
  episode,
  airDate,
});
const nextSeasonPremiere = (): PlayEpisode => ep(2, 1, "2026-01-01T00:00:00.000Z");

function watchedThrough(lastEpisode: number, contentId = "tt1234567"): NuvioWatchedItem[] {
  const now = Date.now();
  return Array.from({ length: lastEpisode }, (_, index) => ({
    profile_id: 0,
    content_id: contentId,
    content_type: "series" as const,
    title: "Ten Episode Show",
    season: 1,
    episode: index + 1,
    watched_at: now - (lastEpisode - index) * 1000,
  }));
}

function nextUpCard(lastEpisode: number): LibraryItem {
  const items = buildNuvioPlaybackItems([], 0, watchedThrough(lastEpisode));
  assert.equal(items.length, 1, "one Next Up card is seeded");
  return items[0];
}

function seasonOne(count: number): PlayEpisode[] {
  return Array.from({ length: count }, (_, index) => ep(1, index + 1));
}

test("Nuvio Next Up: seed-derived target is provisional and records its seed", () => {
  const card = nextUpCard(10);
  assert.equal(card.state?.episode, 11, "the builder still seeds seed + 1");
  assert.equal(nuvioNextUpNeedsVerification(card), true);
  assert.deepEqual((card as Record<string, unknown>).nextUpSeed, { season: 1, episode: 10 });
});

test("Nuvio Next Up: finale target is dropped once the complete list ends at the seed", () => {
  const card = nextUpCard(10);
  assert.equal(
    reconcileNuvioNextUpTarget(card, seasonOne(10)),
    null,
    "S01E11 must not survive a ten-episode list",
  );
});

test("Nuvio Next Up: an existing target is verified and published", () => {
  const card = nextUpCard(9);
  const verified = reconcileNuvioNextUpTarget(card, seasonOne(10));
  assert.ok(verified);
  assert.equal(verified.state?.episode, 10);
  assert.equal(nuvioNextUpNeedsVerification(verified), false);
  assert.equal((verified as Record<string, unknown>).nextUpVerified, true);
  assert.equal(publishableNuvioPlaybackItems([verified]).length, 1);
});

test("Nuvio Next Up: a season boundary resolves to the real first episode of the next season", () => {
  // The guess was S01E11, but the real next episode is S02E01.
  const card = nextUpCard(10);
  const verified = reconcileNuvioNextUpTarget(card, [...seasonOne(10), nextSeasonPremiere()]);
  assert.ok(verified);
  assert.deepEqual(
    { season: verified.state?.season, episode: verified.state?.episode },
    { season: 2, episode: 1 },
  );
  assert.equal(verified.state?.video_id, "tt1234567:2:1");
  assert.equal(verified.state?.timeOffset, 0);
});

test("Nuvio Next Up: a future-dated episode is not a playable Up Next card", () => {
  const card = nextUpCard(10);
  const future = ep(2, 1, "2100-01-01T00:00:00.000Z");
  assert.equal(reconcileNuvioNextUpTarget(card, [...seasonOne(10), future]), null);
});

test("Nuvio Next Up: an undated next-season placeholder is withheld", () => {
  const card = nextUpCard(10);
  assert.equal(reconcileNuvioNextUpTarget(card, [...seasonOne(10), ep(2, 1)]), null);
});

test("Nuvio Next Up: a target that merely repeats the seed advances to the real follow-up", () => {
  const card = nextUpCard(10);
  const repeatsSeed = {
    ...card,
    state: { ...card.state!, episode: 10, video_id: "tt1234567:1:10" },
  };
  const verified = reconcileNuvioNextUpTarget(repeatsSeed, [
    ...seasonOne(10),
    nextSeasonPremiere(),
  ]);
  assert.ok(verified);
  assert.deepEqual(
    { season: verified.state?.season, episode: verified.state?.episode },
    { season: 2, episode: 1 },
  );
});

test("Nuvio Next Up: a newly listed episode is preferred over an older verified retarget", () => {
  const card = nextUpCard(10); // seed S01E10, guess S01E11
  // A previous pass had resolved S02E01; now S01E11 appears in the list.
  const withSeasonTwo = {
    ...card,
    state: { ...card.state!, season: 2, episode: 1, video_id: "tt1234567:2:1" },
  };
  const verified = reconcileNuvioNextUpTarget(withSeasonTwo, [
    ...seasonOne(10),
    ep(1, 11),
    nextSeasonPremiere(),
  ]);
  assert.ok(verified);
  assert.deepEqual(
    { season: verified.state?.season, episode: verified.state?.episode },
    { season: 1, episode: 11 },
  );
});

test("Nuvio Next Up: a seedless local target is only accepted when it is listed", () => {
  const local = nextUpCard(10) as LibraryItem & Record<string, unknown>;
  delete local.nextUpSeed;
  local.state = { ...local.state!, episode: 12 };
  assert.equal(reconcileNuvioNextUpTarget(local, seasonOne(10)), null);
  assert.ok(reconcileNuvioNextUpTarget(local, seasonOne(12)));
});

test("Nuvio Next Up: unavailable metadata keeps the card provisional instead of proving it finished", () => {
  const card = nextUpCard(10);
  const unchanged = reconcileNuvioNextUpTarget(card, null);
  assert.ok(unchanged);
  assert.equal(nuvioNextUpNeedsVerification(unchanged), true);
  assert.equal(reconcileNuvioNextUpTarget(card, [])?.state?.episode, 11);
});

test("Nuvio Next Up: a provisional card turned into a paused card is still verified", () => {
  const paused = {
    ...nextUpCard(10),
    upNext: false,
    state: { ...nextUpCard(10).state!, timeOffset: 60_000 },
  };
  assert.equal(nuvioNextUpNeedsVerification(paused), true);
  assert.equal(reconcileNuvioNextUpTarget(paused, seasonOne(10)), null);
});

test("Nuvio Next Up: an unverified card is withheld from the tray", () => {
  const card = nextUpCard(10);
  assert.deepEqual(publishableNuvioPlaybackItems([card]), []);
});

test("Nuvio Next Up: a metadata outage reuses the last verified presentation", () => {
  const card = nextUpCard(9);
  const verified = reconcileNuvioNextUpTarget(card, seasonOne(10));
  assert.ok(verified);
  const staleBuild = nextUpCard(9); // rebuilt provisional card for the same series
  assert.deepEqual(publishableNuvioPlaybackItems([staleBuild], [verified]), [verified]);
  const finaleBuild = nextUpCard(10); // a newer seed: the old target must not stand in
  assert.deepEqual(publishableNuvioPlaybackItems([finaleBuild], [verified]), []);
});

test("Nuvio Next Up: an unchanged verified target is reused without another lookup", () => {
  const verified = reconcileNuvioNextUpTarget(nextUpCard(9), seasonOne(10));
  assert.ok(verified);
  const rebuilt = nextUpCard(9);
  const [reused] = reuseVerifiedNextUpTargets([rebuilt], [verified]);
  assert.equal(reused.name, rebuilt.name, "the fresh build's metadata is kept");
  assert.equal(reused._mtime, rebuilt._mtime);
  assert.equal(nuvioNextUpNeedsVerification(reused), false);
  assert.equal((reused as Record<string, unknown>).nextUpVerified, true);
});

test("Nuvio Next Up: a newer seed is verified again instead of reusing an older target", () => {
  const verified = reconcileNuvioNextUpTarget(nextUpCard(9), seasonOne(10));
  assert.ok(verified);
  const rebuilt = nextUpCard(10); // now the finale seeds E11
  const [notReused] = reuseVerifiedNextUpTargets([rebuilt], [verified]);
  assert.equal(nuvioNextUpNeedsVerification(notReused), true);
});

test("Nuvio Next Up: a zero-progress hint cannot outlive a finished finale", () => {
  const now = Date.now();
  const records: NuvioWatchProgress[] = [
    {
      profile_id: 0,
      content_id: "tt1234567",
      season: 1,
      episode: 10,
      progress_seconds: 2600,
      duration_seconds: 2640,
      last_watched: now,
      name: "Ten Episode Show",
    },
    {
      profile_id: 0,
      content_id: "tt1234567",
      season: 1,
      episode: 11,
      progress_seconds: 0,
      duration_seconds: 2640,
      last_watched: now - 5000,
      name: "Ten Episode Show",
    },
  ];
  const items = buildNuvioPlaybackItems(records, 0, watchedThrough(10));
  // The finished S01E10 is the seed; the zero-progress S01E11 row is only a retained hint and must not become the card.
  assert.equal(items.length, 1);
  const card = items[0];
  assert.equal(card.state?.episode, 10);
  assert.equal(nuvioNextUpNeedsVerification(card), true);
  assert.equal(reconcileNuvioNextUpTarget(card, seasonOne(10)), null);
});

test("Nuvio Next Up: a metadata outage keeps the compatible S02E01 proof", () => {
  const verified = reconcileNuvioNextUpTarget(nextUpCard(10), [
    ...seasonOne(10),
    nextSeasonPremiere(),
  ]);
  assert.ok(verified);
  assert.equal(verified.state?.season, 2);
  const rebuilt = nextUpCard(10); // the rebuild guesses S01E11 again
  assert.deepEqual(publishableNuvioPlaybackItems([rebuilt], [verified]), [verified]);
});

test("Nuvio Next Up: reusing a proof keeps an active countdown", () => {
  const prior = nextUpCard(9) as LibraryItem & Record<string, unknown>;
  delete prior.nextUpProvisional;
  prior.nextUpVerified = true;
  prior.nextUpVerifiedAt = Date.now();
  prior.waitingForAir = true;
  prior.nextAirDate = "2100-01-01T00:00:00.000Z";
  const [reused] = reuseVerifiedNextUpTargets([nextUpCard(9)], [prior]);
  assert.equal(reused.waitingForAir, true);
  assert.equal(reused.nextAirDate, prior.nextAirDate);
});

test("Nuvio Next Up: an expired proof is verified again", () => {
  const verified = reconcileNuvioNextUpTarget(nextUpCard(9), seasonOne(10));
  assert.ok(verified);
  (verified as Record<string, unknown>).nextUpVerifiedAt = Date.now() - 31 * 60_000;
  const [notReused] = reuseVerifiedNextUpTargets([nextUpCard(9)], [verified]);
  assert.equal(nuvioNextUpNeedsVerification(notReused), true);
});

test("Nuvio Next Up: a retargeted episode honours its dismissal", () => {
  const card = nextUpCard(10);
  assert.equal(
    reconcileNuvioNextUpTarget(card, [...seasonOne(10), nextSeasonPremiere()], {
      isDismissed: (season, episode) => season === 2 && episode === 1,
    }),
    null,
  );
});

test("Nuvio Next Up: unrelated rebuilds preserve the verified cache card", () => {
  localStorage.clear();
  const verified = reconcileNuvioNextUpTarget(nextUpCard(9), seasonOne(10));
  assert.ok(verified);
  writeCachedNuvioPlaybackItems(1, [verified], "acc");
  writeCachedNuvioPlaybackItems(1, [nextUpCard(9)], "acc");
  const cached = JSON.parse(localStorage.getItem(getPlaybackItemsKey(1, "acc"))!) as LibraryItem[];
  assert.equal(cached.length, 1);
  assert.equal((cached[0] as Record<string, unknown>).nextUpVerified, true);
});

test("Nuvio Next Up: coordinate-scoped repair keeps another alias's active pause", () => {
  localStorage.clear();
  const base = {
    type: "series" as const,
    name: "Show",
    positionMs: 0,
    durationMs: 2_640_000,
    external: "nuvio" as const,
    t: Date.now(),
  };
  saveLocalCw({ ...base, id: "tt1234567", season: 1, episode: 11 }, "nuvio-0");
  saveLocalCw(
    {
      ...base,
      id: "series:tt1234567",
      season: 1,
      episode: 11,
      positionMs: 90_000,
    },
    "nuvio-0",
  );
  clearLocalCwEpisode("tt1234567", 1, 11, "nuvio-0");
  assert.equal(localCwEntry("tt1234567", false, "nuvio-0"), null);
  const alias = localCwEntry("series:tt1234567", false, "nuvio-0");
  assert.equal(alias?.episode, 11);
  assert.equal(alias?.positionMs, 90_000, "a real pause at the same episode survives");
});

test("Nuvio Next Up: the cache never persists a provisional card", () => {
  localStorage.clear();
  // The last fixture leaves a real local pause under an alias; remove it so this test sees an unguarded guessed target.
  clearLocalCw("tt1234567", "nuvio-0");
  clearLocalCw("series:tt1234567", "nuvio-0");
  writeCachedNuvioPlaybackItems(1, [nextUpCard(10)], "acc");
  assert.deepEqual(readCachedNuvioPlaybackItems(1, "acc"), []);
});

test("Nuvio Next Up: non-provisional (timer or locally resolved) cards are untouched", () => {
  localStorage.clear();
  const wholeSeriesWatched: NuvioWatchedItem[] = [
    ...watchedThrough(10, "tt7654321"),
    {
      profile_id: 0,
      content_id: "tt7654321",
      content_type: "series",
      title: "Ten Episode Show",
      season: null,
      episode: null,
      watched_at: Date.now(),
    },
  ];
  const timer = buildNuvioPlaybackItems([], 0, wholeSeriesWatched, undefined, true).find(
    (item) => item._id === "tt7654321",
  );
  assert.ok(timer);
  assert.equal(timer.waitingForAir, true);
  assert.equal(nuvioNextUpNeedsVerification(timer), false);
  assert.equal(reconcileNuvioNextUpTarget(timer, seasonOne(10)), timer);
  assert.deepEqual(publishableNuvioPlaybackItems([timer]), [timer]);
});
