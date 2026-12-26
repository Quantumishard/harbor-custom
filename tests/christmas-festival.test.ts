import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FESTIVAL,
  festivalFilms,
  festivalMeta,
  NIGHT_MOODS,
  planChristmasNight,
  christmasNightPlans,
  runtimeMinutes,
} from "../src/lib/christmas-festival.ts";

test("every festival film and series has a valid IMDb ID and usable provider artwork", () => {
  for (const m of FESTIVAL.media) {
    const meta = festivalMeta(m.id)!;
    assert.match(meta.id, /^tt\d+$/);
    assert.ok(meta.poster?.includes(meta.id));
    assert.ok(meta.background?.includes(meta.id));
    assert.ok(meta.name);
  }
  for (const p of [...FESTIVAL.people, ...FESTIVAL.stars]) {
    assert.ok(festivalMeta(p.lead));
    assert.equal(festivalFilms(p.ids).length, p.ids.length);
    assert.match(p.portrait, /^https:\/\//);
  }
});

test("the Christmas night planner always respects the runtime and does not repeat titles", () => {
  for (const mood of NIGHT_MOODS) {
    const candidates = festivalFilms(mood.ids);
    for (const [limit, count] of [
      [120, 1],
      [150, 1],
      [240, 2],
      [300, 3],
      [360, 3],
    ]) {
      const picks = planChristmasNight(candidates, limit, count);
      assert.ok(picks.length > 0);
      assert.ok(picks.length <= count);
      assert.ok(picks.reduce((n, m) => n + runtimeMinutes(m), 0) <= limit);
      assert.equal(new Set(picks.map((m) => m.id)).size, picks.length);
    }
  }
  assert.deepEqual(planChristmasNight(festivalFilms(["tt0099785"]), 5, 2), []);
});
test("the reading selection links to real covers and uses distinct titles", () => {
  for (const group of [FESTIVAL.books, FESTIVAL.manga]) {
    assert.equal(new Set(group.map((x) => x.title)).size, group.length);
    for (const item of group) assert.match(item.cover, /^https:\/\//);
  }
});

test("the expanded festival shows more than its original six series and preserves unique titles", () => {
  const shows = festivalFilms(FESTIVAL.shows);
  assert.ok(shows.length >= 18);
  assert.ok(shows.every((m) => m.type === "series"));
  assert.equal(new Set(shows.map((m) => m.id)).size, shows.length);
  assert.ok(FESTIVAL.media.length >= 90);
});

test("the planner exposes varied, distinct alternatives within every time budget", () => {
  assert.ok(NIGHT_MOODS.length >= 5);
  for (const mood of NIGHT_MOODS) {
    const candidates = festivalFilms(mood.ids);
    assert.ok(candidates.length >= 6);
    for (const [limit, count] of [
      [120, 1],
      [150, 1],
      [240, 2],
      [300, 3],
      [360, 3],
    ]) {
      const plans = christmasNightPlans(candidates, limit, count);
      assert.ok(plans.length > 1);
      const keys = plans.map((p) =>
        p
          .map((m) => m.id)
          .sort()
          .join(":"),
      );
      assert.equal(new Set(keys).size, keys.length);
      for (const plan of plans) {
        assert.ok(plan.length <= count);
        assert.ok(plan.reduce((sum, m) => sum + runtimeMinutes(m), 0) <= limit);
        assert.equal(new Set(plan.map((m) => m.id)).size, plan.length);
      }
      assert.ok(new Set(plans.flatMap((p) => p.map((m) => m.id))).size > 2);
    }
  }
  assert.deepEqual(christmasNightPlans(festivalFilms(["tt0099785"]), 120, 0), []);
});

test("long movie nights prefer distinct triples when they fit and fall back otherwise", () => {
  const candidates = festivalFilms(NIGHT_MOODS[1].ids);
  for (const limit of [300, 360]) {
    const plans = christmasNightPlans(candidates, limit, 3);
    assert.ok(plans.length > 1);
    assert.ok(plans.every((plan) => plan.length === 3));
  }
  const two = candidates.slice(0, 2);
  assert.deepEqual(christmasNightPlans(two, 360, 3), christmasNightPlans(two, 360, 2));
  assert.equal(christmasNightPlans(two.slice(0, 1), 360, 3)[0]?.length, 1);
});
