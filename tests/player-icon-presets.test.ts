import "./_localstorage-stub.ts";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import {
  CONTROL_META,
  DEFAULT_DEFAULT_CONFIG,
  iconKey,
  type CustomIconMap,
  type PlayerControlId,
} from "../src/lib/player-chrome.ts";
import { getIconPresets } from "../src/lib/player-icon-presets.ts";
import {
  createProfile,
  exportProfileJson,
  getActiveProfile,
  importProfileJson,
  updateActiveProfileConfig,
} from "../src/lib/player-chrome-profiles.ts";

const presetIcons: CustomIconMap = {};
for (const id of Object.keys(CONTROL_META) as PlayerControlId[]) {
  for (const preset of getIconPresets(id)) {
    for (const [state, url] of Object.entries(preset.icons)) {
      presetIcons[iconKey(id, state === "default" ? undefined : state)] = url;
    }
  }
}

const savedIcons = (customIcons: CustomIconMap) => {
  const saved = updateActiveProfileConfig("default", { ...DEFAULT_DEFAULT_CONFIG, customIcons });
  assert.equal(saved.ok, true);
  return getActiveProfile("default")?.config.customIcons;
};

test("every built-in icon preset survives saving and reading a layout", () => {
  assert.ok(Object.keys(presetIcons).length > 0);
  assert.deepEqual(savedIcons(presetIcons), presetIcons);
});

test("built-in icon presets survive exporting and importing a layout", () => {
  const created = createProfile("default", "Fixture", {
    ...DEFAULT_DEFAULT_CONFIG,
    customIcons: presetIcons,
  });
  assert.ok(created.ok);
  const imported = importProfileJson(exportProfileJson(created.profile.id)!);
  assert.ok(imported.ok);
  assert.deepEqual(imported.profile.config.customIcons, presetIcons);
});

test("uploaded images are kept and anything that is not an image is dropped", () => {
  const kept = {
    "seek-back": "data:image/png;base64,iVBORw0KGgo=",
    "seek-forward": "data:image/svg+xml;base64,PHN2Zy8+",
    "next-episode": "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
  };
  assert.deepEqual(savedIcons(kept), kept);
  for (const url of [
    "https://example.test/icon.svg",
    "data:text/html,%3Cb%3Ex%3C%2Fb%3E",
    "data:image/svg+xml",
    "data:image/svg+xmlx,%3Csvg%2F%3E",
    "javascript:alert(1)",
  ]) {
    assert.deepEqual(savedIcons({ "seek-back": url }), {}, url);
  }
});
