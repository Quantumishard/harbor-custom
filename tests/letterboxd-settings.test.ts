import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";

test("public reviews default on and discard legacy account credentials", () => {
  assert.equal(parseStoredSettings(null).settings.letterboxd.enabled, true);
  for (const enabled of [true, false]) {
    const legacy = { letterboxd: { enabled, encodedConfig: "fixture" }, showLetterboxdCard: true };
    const { settings } = parseStoredSettings(JSON.stringify(legacy));
    assert.equal(settings.letterboxd.enabled, enabled);
    assert.equal("encodedConfig" in settings.letterboxd, false);
  }
});

test("the independent review opt-out survives a settings reload", () => {
  const { settings } = parseStoredSettings('{"showLetterboxdReviews":false}');
  assert.equal(settings.letterboxd.enabled, false);
});
