import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";

test("public reviews default on independently of legacy account settings", () => {
  assert.equal(parseStoredSettings(null).settings.showLetterboxdReviews, true);
  for (const enabled of [true, false]) {
    const legacy = { letterboxd: { enabled, encodedConfig: "fixture" }, showLetterboxdCard: true };
    const { settings } = parseStoredSettings(JSON.stringify(legacy));
    assert.equal(settings.showLetterboxdReviews, true);
    assert.equal("letterboxd" in settings, false);
    assert.equal("showLetterboxdCard" in settings, false);
  }
});

test("the independent review opt-out survives a settings reload", () => {
  const { settings } = parseStoredSettings('{"showLetterboxdReviews":false}');
  assert.equal(settings.showLetterboxdReviews, false);
});
