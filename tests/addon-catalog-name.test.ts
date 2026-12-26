import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { normalizeName } from "../src/lib/addons.ts";

test("catalog keys ignore standalone media labels but retain title words and type", () => {
  for (const label of ["movie", "movies", "TV", "TV shows", "SHOW", "shows", "series"]) {
    assert.equal(normalizeName("Trending: " + label + " / 2026", "anime"), "trending 2026::anime");
  }
  assert.equal(
    normalizeName("Shows: MovieLand • Showtimes | TV2", "series"),
    "movieland showtimes tv2::series",
  );
  assert.equal(normalizeName("tv_show", "movie"), "tv show::movie");
  assert.equal(normalizeName("Movies", "movie"), "::movie");
});
