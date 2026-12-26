import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import "./_localstorage-stub.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import { serializeSettings } from "../src/lib/settings/profile-store.ts";

test("line-free is off for new profiles and old profiles migrate once", () => {
  assert.equal(DEFAULT.playerD3d11Flip, false);
  assert.equal(DEFAULT._lineFreeOptInV1, true);
  for (const raw of [
    null,
    "{}",
    JSON.stringify({ playerD3d11Flip: true }),
    JSON.stringify({ playerD3d11Flip: false }),
  ]) {
    const { settings } = parseStoredSettings(raw);
    assert.equal(settings.playerD3d11Flip, false);
    assert.equal(settings._lineFreeOptInV1, true);
  }
});

test("a manual opt-in after migration survives persistence and subsequent loads", () => {
  const { settings } = parseStoredSettings(JSON.stringify({ playerD3d11Flip: true }));
  for (const value of [true, false]) {
    const saved = serializeSettings({ ...settings, playerD3d11Flip: value });
    const restored = parseStoredSettings(saved).settings;
    assert.equal(restored._lineFreeOptInV1, true);
    assert.equal(restored.playerD3d11Flip, value);
  }
});

test("line-free stays in the Windows player engine panel and search targets its renamed section", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const panel = read("src/views/settings/player-panel/engine-section.tsx");
  assert.match(
    panel,
    /isWindowsDesktop\(\) && \(\s*<SettingGroup label=\{t\("Legacy compatibility option"\)\}>\s*<ToggleRow\s+label=\{t\("Line-free video mode"\)\}/,
  );
  const nav = read("src/views/settings/nav.tsx");
  assert.match(
    nav,
    /label: "Line-free video mode",\s*section: "player",\s*tab: "engine",\s*anchorTitle: "Legacy compatibility option"/,
  );
});
