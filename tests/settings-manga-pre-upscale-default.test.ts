import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import "./_localstorage-stub.ts";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";

test("automatic chapter preparation defaults on, but reader upscaling defaults off", () => {
  assert.equal(DEFAULT.mangaPreUpscaleDownloads, true);
  assert.equal(DEFAULT.mangaUpscaleEnabled, false);
  for (const raw of [null, "{}", JSON.stringify({ mangaUpscaleEnabled: true })])
    assert.equal(parseStoredSettings(raw).settings.mangaPreUpscaleDownloads, true);
});
test("explicit automatic pre-upscale opt-out survives reload", () => {
  for (const enabled of [false, true])
    assert.equal(
      parseStoredSettings(
        JSON.stringify({ mangaUpscaleEnabled: enabled, mangaPreUpscaleDownloads: false }),
      ).settings.mangaPreUpscaleDownloads,
      false,
    );
});
test("automatic queue policy and settings control are gated by master upscaling toggle", () => {
  const settings = readFileSync(new URL("../src/lib/settings.tsx", import.meta.url), "utf8");
  assert.match(
    settings,
    /enabled: settings\.mangaUpscaleEnabled && settings\.mangaPreUpscaleDownloads/,
  );
  const card = readFileSync(
    new URL("../src/views/settings/shaders-panel/manga-upscale-card.tsx", import.meta.url),
    "utf8",
  );
  assert.match(card, /lockReason=\{\s*settings\.mangaUpscaleEnabled/);
  assert.match(card, /onChange=\{\(v\) => update\(\{ mangaPreUpscaleDownloads: v \}\)\}/);
});

test("individual export retention defaults to enhanced only and explicit keep-both survives", () => {
  assert.equal(DEFAULT.mangaKeepUpscaledOnly, true);
  assert.equal(parseStoredSettings("{}").settings.mangaKeepUpscaledOnly, true);
  assert.equal(
    parseStoredSettings(JSON.stringify({ mangaKeepUpscaledOnly: false })).settings
      .mangaKeepUpscaledOnly,
    false,
  );
});
