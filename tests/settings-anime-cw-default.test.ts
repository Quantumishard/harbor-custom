import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";

test("Home includes anime in Continue Watching by default", () => {
  for (const raw of [null, "{}"]) {
    const { settings } = parseStoredSettings(raw);
    assert.equal(settings.animeOnlyInAnimeRoom, false);
    assert.equal(settings.hideContent.anime, false);
  }
});

test("a saved preference to keep anime in the Anime room survives", () => {
  const raw = JSON.stringify({ animeOnlyInAnimeRoom: true });
  assert.equal(parseStoredSettings(raw).settings.animeOnlyInAnimeRoom, true);
});
