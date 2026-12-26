// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import "./_localstorage-stub.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import { DEFAULT_THEME, resolveTokens, THEME_PRESETS } from "../src/lib/theme.ts";
import { TV_BUILTIN_THEME_IDS } from "../src/views/settings/tv-panel/model-lists.ts";

test("the default stays as it was, and Harbor Void is there to be chosen, on the TV too", () => {
  assert.equal(DEFAULT_THEME.preset, "cool-grey");
  assert.equal(DEFAULT_THEME.fontPair, "sentient-switzer");
  assert.equal(THEME_PRESETS["cool-grey"].name, "Harbor default");
  assert.equal(THEME_PRESETS.harbor.name, "Harbor Void");
  assert.ok(TV_BUILTIN_THEME_IDS.includes("harbor"));
  assert.equal(THEME_PRESETS["cool-grey"].tokens["--color-canvas"], "oklch(0.18 0.004 260)");
});

test("an unknown or missing preset shows the default's colours", () => {
  assert.deepEqual(
    resolveTokens({ ...DEFAULT_THEME, preset: "user:gone" }),
    THEME_PRESETS["cool-grey"].tokens,
  );
  assert.deepEqual(
    resolveTokens({ ...DEFAULT_THEME, preset: "custom", customColors: null }),
    THEME_PRESETS["cool-grey"].tokens,
  );
});

test("a saved profile with an unknown preset loads as the default", () => {
  const load = (theme: Record<string, unknown>) =>
    parseStoredSettings(JSON.stringify({ theme })).settings.theme;
  const lost = load({ preset: "no-such-theme", fontPair: "sentient-switzer", backgroundDim: 0.5 });
  assert.equal(lost.preset, "cool-grey");
  const kept = load({ preset: "cool-grey", fontPair: "sentient-switzer", backgroundDim: 0.65 });
  assert.equal(kept.preset, "cool-grey");
  assert.equal(kept.fontPair, "sentient-switzer");
  assert.equal(load({ preset: "harbor" }).preset, "harbor");
  // A new install has no blob.
  assert.equal(parseStoredSettings(null).settings.theme.preset, "cool-grey");
  assert.equal(parseStoredSettings(null).settings.theme.fontPair, "sentient-switzer");
  // A blob with a missing pair also falls back to that pair, not to harbor's.
  assert.equal(load({ preset: "nord" }).fontPair, "sentient-switzer");
});
