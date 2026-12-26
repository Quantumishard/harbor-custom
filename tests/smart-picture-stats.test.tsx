import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { StatsOverlay } from "@/components/player/stats-overlay";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import { smartPicturePlan, SMART_PACKS, type SmartPlanInput } from "@/lib/player/smart-picture";
import { setSmartPictureStatus } from "@/lib/player/smart-picture-status";

const dirs = Object.fromEntries(Object.keys(SMART_PACKS).map((id) => [id, `C:/shaders/${id}`]));

const input = (over: Partial<SmartPlanInput>): SmartPlanInput => ({
  anime: true,
  width: 1920,
  height: 1080,
  look: "faithful",
  level: 0,
  sharpen: true,
  lineThinner: true,
  dirs,
  ...over,
});

const snap = {
  audioTracks: [],
  subtitleTracks: [],
  videoWidth: 1920,
  videoHeight: 1080,
  rate: 1,
  volume: 1,
  muted: false,
} as unknown as PlayerSnapshot;

/** The stats box as the viewer reads it: label to value. */
function stats(over: Partial<SmartPlanInput> | null): Record<string, string> {
  setSmartPictureStatus(over ? smartPicturePlan(input(over)) : null);
  const markup = renderToStaticMarkup(<StatsOverlay snap={snap} engine="html5" />);
  setSmartPictureStatus(null);
  const dom = new JSDOM(markup);
  const rows = Object.fromEntries(
    [...dom.window.document.querySelectorAll("dl > div")].map((row) => [
      row.querySelector("dt")!.textContent,
      row.querySelector("dd")!.textContent,
    ]),
  );
  // A long pick ("Film or series · 1080p · Lighter upscaler") is wider than the box.
  for (const row of dom.window.document.querySelectorAll("dl > div")) {
    const label = row.querySelector("dt")!.textContent;
    if (label === "Smart picture" || label === "Shaders")
      assert.ok(!row.querySelector("dd")!.className.includes("truncate"), `${label} is cut`);
  }
  dom.window.close();
  return rows;
}

test("the stats box says what Smart picture picked, its upscaler and every shader file", () => {
  const anime = stats({});
  assert.equal(anime["Smart picture"], "Anime · 1080p · Full chain");
  assert.equal(anime["Upscaler"], "FSRCNNX 16");
  assert.match(anime["Shaders"], /^FSRCNNX_x2_16-0-4-1, /);
  assert.ok(!anime["Shaders"].includes("C:/"), "names, not paths");
  assert.ok(!anime["Shaders"].includes(".glsl"));

  const lighter = stats({ level: 1 });
  assert.equal(lighter["Smart picture"], "Anime · 1080p · Lighter upscaler");
  assert.equal(lighter["Upscaler"], "FSRCNNX 8 LineArt");
  assert.match(lighter["Shaders"], /^FSRCNNX_x2_8-0-4-1_LineArt, /);

  const film = stats({ anime: false, width: 854, height: 480, level: 1 });
  assert.equal(film["Smart picture"], "Film or series · SD · Lighter upscaler");
  assert.equal(film["Upscaler"], "NNEDI3 64");
  assert.equal(
    film["Shaders"],
    [
      "nnedi3-nns64-win8x4",
      "KrigBilateral",
      "SSimSuperRes",
      "SSimDownscaler",
      "adaptive-sharpen-modern-SD",
    ].join(", "),
  );
});

test("without an upscaler or a chain the stats box does not invent one", () => {
  const sharpen = stats({ level: 3 });
  assert.equal(sharpen["Smart picture"], "Anime · 1080p · Sharpen only");
  assert.equal(sharpen["Upscaler"], "None");
  assert.equal(sharpen["Shaders"], "adaptive-sharpen-anime-1080p");

  const off = stats({ level: 4 });
  assert.equal(off["Smart picture"], "Anime · 1080p · Off");
  assert.equal("Upscaler" in off, false);
  assert.equal("Shaders" in off, false);

  const stylized = stats({ look: "stylized" });
  assert.equal(stylized["Smart picture"], "Anime · 1080p · Anime4K");
  assert.equal(stylized["Upscaler"], "Anime4K");
  assert.equal("Shaders" in stylized, false);
});

test("while Smart picture is not in charge the stats box has no line for it", () => {
  const rows = stats(null);
  assert.equal("Smart picture" in rows, false);
  assert.equal("Upscaler" in rows, false);
  assert.equal(rows["Engine"], "HTML5");
});
