import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";

const load = (value: object | null) => parseStoredSettings(value && JSON.stringify(value)).settings;

test("auto sync is on for new installs and once for existing ones", () => {
  assert.equal(load(null).subtitleAutoSync, true);
  const upgraded = load({ subtitleAutoSync: false, autoSyncApplyStructural: false });
  assert.equal(upgraded.subtitleAutoSync, true);
  assert.equal(upgraded.autoSyncApplyStructural, true);
});

test("turning auto sync off lasts, on new and upgraded installs", () => {
  for (const settings of [DEFAULT, load({ subtitleAutoSync: false })]) {
    const off = { ...settings, subtitleAutoSync: false, autoSyncApplyStructural: false };
    const reloaded = load(off);
    assert.equal(reloaded.subtitleAutoSync, false);
    assert.equal(reloaded.autoSyncApplyStructural, false);
  }
});
