import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SMART_GUARD_START,
  SMART_PACKS,
  SMART_GUARD,
  smartGuardStep,
  smartRestReason,
  smartLevel,
  smartPicturePlan,
  smartStepKey,
  smartTier,
  withoutUserKeys,
  type SmartPlanInput,
} from "../src/lib/player/smart-picture";

const DIRS: Record<string, string> = Object.fromEntries(
  Object.keys(SMART_PACKS).map((id) => [id, `D:/shaders/${id}`]),
);

function plan(over: Partial<SmartPlanInput>) {
  return smartPicturePlan({
    anime: false,
    width: 1920,
    height: 1080,
    look: "faithful",
    level: 0,
    sharpen: true,
    lineThinner: true,
    dirs: DIRS,
    ...over,
  });
}

/** File names only, so the table below reads like the build's own. */
function names(chain: string[]): string[] {
  return chain.map((p) => p.slice(p.lastIndexOf("/") + 1));
}

const KRIG = "KrigBilateral.glsl";
const SSIM_SR = "SSimSuperRes.glsl";
const SSIM_DS = "SSimDownscaler.glsl";
const SOFT_S = "Anime4K_Restore_CNN_Soft_S.glsl";
const FSRCNNX_16 = "FSRCNNX_x2_16-0-4-1.glsl";
const FSRCNNX_8 = "FSRCNNX_x2_8-0-4-1.glsl";
const LINE_ART = "FSRCNNX_x2_8-0-4-1_LineArt.glsl";

test("the resolution tier follows the build's limits", () => {
  assert.equal(smartTier(0, 0), null);
  assert.equal(smartTier(720, 480), "SD");
  assert.equal(smartTier(1024, 576), "SD");
  assert.equal(smartTier(1280, 720), "HD");
  assert.equal(smartTier(1920, 1080), "FHD");
  assert.equal(smartTier(2560, 1440), "2K");
  assert.equal(smartTier(3840, 2160), "4K");
  assert.equal(smartTier(7680, 4320), "8K");
});

test("cropped and wide pictures land in the tier of their source", () => {
  assert.equal(smartTier(1920, 800), "FHD");
  // A 720p film cut to the cinema's shape is still a 720p film: the build
  // calls it SD by its height alone, and its SD chain is the heaviest there is.
  assert.equal(smartTier(1280, 534), "HD");
  assert.equal(smartTier(1280, 536), "HD");
  assert.equal(smartTier(1280, 544), "HD");
  assert.equal(smartTier(960, 540), "SD");
  assert.equal(smartTier(768, 576), "SD");
  assert.equal(smartTier(960, 720), "HD");
  assert.equal(smartTier(2560, 1080), "FHD");
  assert.equal(smartTier(3840, 1600), "4K");
  assert.equal(smartTier(4096, 2160), "4K");
  assert.equal(smartTier(5120, 2880), "8K");
  // A picture on its side is as heavy as the same picture upright.
  assert.equal(smartTier(1080, 1920), "FHD");
  assert.equal(smartTier(480, 854), "SD");
  assert.equal(smartTier(720, 1280), "HD");
  assert.equal(smartTier(2160, 3840), "4K");
});

test("live action gets the build's chain for each tier", () => {
  assert.deepEqual(names(plan({ width: 720, height: 480 }).chain), [
    "nnedi3-nns256-win8x4.hook",
    KRIG,
    SSIM_SR,
    SSIM_DS,
    "adaptive-sharpen-modern-SD.glsl",
  ]);
  assert.deepEqual(names(plan({ width: 1280, height: 720 }).chain), [
    "nnedi3-nns64-win8x4.hook",
    KRIG,
    SSIM_SR,
    SSIM_DS,
    "adaptive-sharpen-modern-HD.glsl",
  ]);
  const fhd = [FSRCNNX_16, KRIG, SSIM_SR, SSIM_DS, "adaptive-sharpen-modern-1080p.glsl"];
  assert.deepEqual(names(plan({ width: 1920, height: 1080 }).chain), fhd);
  assert.deepEqual(names(plan({ width: 2560, height: 1440 }).chain), fhd);
  assert.deepEqual(names(plan({ width: 3840, height: 2160 }).chain), [
    SSIM_DS,
    "adaptive-sharpen-modern-4K.glsl",
  ]);
});

test("faithful anime gets the build's chain for each tier, with the sharper upscaler on top", () => {
  assert.deepEqual(names(plan({ anime: true, width: 720, height: 480 }).chain), [
    FSRCNNX_16,
    KRIG,
    SSIM_SR,
    SSIM_DS,
    "adaptive-sharpen-anime-SD.glsl",
    SOFT_S,
    "Anime-Line-Thinner-SD.glsl",
  ]);
  assert.deepEqual(names(plan({ anime: true, width: 1280, height: 720 }).chain), [
    FSRCNNX_16,
    KRIG,
    SSIM_SR,
    SSIM_DS,
    "adaptive-sharpen-anime-720p.glsl",
    SOFT_S,
    "Anime-Line-Thinner-HD.glsl",
  ]);
  const fhd = [
    FSRCNNX_16,
    KRIG,
    SSIM_SR,
    SSIM_DS,
    "adaptive-sharpen-anime-1080p.glsl",
    SOFT_S,
    "Anime-Line-Thinner-FHD.glsl",
  ];
  assert.deepEqual(names(plan({ anime: true }).chain), fhd);
  assert.deepEqual(names(plan({ anime: true, width: 2560, height: 1440 }).chain), fhd);
  assert.deepEqual(names(plan({ anime: true, width: 3840, height: 2160 }).chain), [
    SSIM_DS,
    "adaptive-sharpen-anime-4K.glsl",
    SOFT_S,
    "Anime-Line-Thinner-4K.glsl",
  ]);
});

test("every path is the pack's folder and the file, with forward slashes", () => {
  const chain = plan({ dirs: { ...DIRS, fsrcnnx: "C:\\Users\\a b\\shaders\\fsrcnnx\\" } }).chain;
  assert.equal(chain[0], `C:/Users/a b/shaders/fsrcnnx/${FSRCNNX_16}`);
  assert.equal(chain[1], `D:/shaders/krig/${KRIG}`);
});

test("8K and an unknown size get no shaders and no properties", () => {
  for (const size of [
    { width: 7680, height: 4320 },
    { width: 0, height: 0 },
  ]) {
    const p = plan(size);
    assert.deepEqual(p.chain, []);
    assert.deepEqual(p.props, {});
    assert.deepEqual(p.missing, []);
  }
  assert.equal(plan({ width: 0, height: 0 }).tier, null);
});

test("anime turns deband on and live action turns it off, both on spline64", () => {
  const anime = plan({ anime: true }).props;
  assert.equal(anime.deband, "yes");
  assert.equal(anime["deband-threshold"], "40");
  assert.equal(anime["deband-range"], "20");
  assert.equal(anime["deband-grain"], "6");
  assert.equal(anime["deband-iterations"], "2");
  const live = plan({}).props;
  assert.equal(live.deband, "no");
  for (const props of [anime, live]) {
    assert.equal(props.scale, "spline64");
    assert.equal(props.cscale, "spline64");
    assert.equal(props.dscale, "spline64");
    assert.equal(props["correct-downscaling"], "yes");
  }
});

test("each level down is lighter, in the order of the build's fallback profiles", () => {
  assert.deepEqual(
    names(plan({ width: 720, height: 480, level: 1 }).chain)[0],
    "nnedi3-nns64-win8x4.hook",
  );
  assert.deepEqual(
    names(plan({ width: 1280, height: 720, level: 1 }).chain)[0],
    "nnedi3-nns32-win8x4.hook",
  );
  assert.deepEqual(names(plan({ level: 1 }).chain), [
    FSRCNNX_8,
    KRIG,
    SSIM_SR,
    SSIM_DS,
    "adaptive-sharpen-modern-1080p.glsl",
  ]);
  // The build's own pick for anime from 720p to 1440p is the notch below the top.
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
  ]) {
    assert.equal(names(plan({ anime: true, width, height, level: 1 }).chain)[0], LINE_ART);
    assert.equal(names(plan({ anime: true, width, height }).chain)[0], FSRCNNX_16);
  }
  assert.deepEqual(names(plan({ level: 2 }).chain), [KRIG, "adaptive-sharpen-modern-1080p.glsl"]);
  assert.deepEqual(names(plan({ anime: true, level: 2 }).chain), [
    KRIG,
    "adaptive-sharpen-anime-1080p.glsl",
    SOFT_S,
    "Anime-Line-Thinner-FHD.glsl",
  ]);
  assert.deepEqual(names(plan({ level: 3 }).chain), ["adaptive-sharpen-modern-1080p.glsl"]);
  assert.deepEqual(names(plan({ anime: true, level: 3 }).chain), [
    "adaptive-sharpen-anime-1080p.glsl",
  ]);
  const off = plan({ anime: true, level: 4 });
  assert.deepEqual(off.chain, []);
  assert.deepEqual(off.props, {});
});

test("a level never adds a pass the level above it did not have", () => {
  const sizes = [
    [720, 480],
    [1280, 720],
    [1920, 1080],
    [3840, 2160],
  ];
  for (const anime of [true, false]) {
    for (const [width, height] of sizes) {
      let previous = plan({ anime, width, height, level: 0 }).chain.length;
      for (const level of [1, 2, 3, 4] as const) {
        const now = plan({ anime, width, height, level }).chain.length;
        assert.ok(now <= previous, `${anime} ${width}x${height} level ${level}`);
        previous = now;
      }
    }
  }
});

test("sharpen and the line thinner can be left out", () => {
  const p = names(plan({ anime: true, sharpen: false, lineThinner: false }).chain);
  assert.deepEqual(p, [FSRCNNX_16, KRIG, SSIM_SR, SSIM_DS, SOFT_S]);
  // Nothing to run is nothing to set either: mpv keeps its own values.
  const bare = plan({ level: 3, sharpen: false });
  assert.deepEqual(bare.chain, []);
  assert.deepEqual(bare.props, {});
  assert.equal(bare.what, "none");
});

test("stylized anime hands the chain to Anime4K and keeps the anime properties", () => {
  const p = plan({ anime: true, look: "stylized" });
  assert.deepEqual(p.chain, []);
  assert.equal(p.anime4k, "configured");
  assert.equal(p.props.deband, "yes");
  assert.equal(plan({ anime: true, look: "stylized", level: 1 }).anime4k, "configured");
  assert.equal(plan({ anime: true, look: "stylized", level: 2 }).anime4k, "fast");
  assert.equal(plan({ anime: true, look: "stylized", level: 3 }).anime4k, "fast");
  assert.equal(plan({ anime: true, look: "stylized", level: 4 }).anime4k, null);
  assert.equal(plan({ anime: false, look: "stylized" }).anime4k, null);
  assert.equal(plan({ anime: true, look: "stylized", width: 7680, height: 4320 }).anime4k, null);
});

test("a missing pack gives no chain and names the pack, never a partial chain", () => {
  const { krig: _gone, ...rest } = DIRS;
  const p = plan({ dirs: rest });
  assert.deepEqual(p.chain, []);
  assert.deepEqual(p.props, {});
  assert.deepEqual(p.missing, ["krig"]);
  const fine = plan({ dirs: rest, width: 3840, height: 2160 });
  assert.deepEqual(fine.missing, []);
  assert.equal(fine.chain.length, 2);
});

test("the plan says what it picked", () => {
  const p = plan({ anime: true });
  assert.equal(p.tier, "FHD");
  assert.equal(p.level, 0);
  assert.equal(p.content, "anime");
  assert.equal(plan({}).content, "live");
});

test("the plan names what runs from the chain, not from the level's number", () => {
  assert.equal(plan({}).what, "full");
  assert.equal(plan({ level: 1 }).what, "lighter");
  assert.equal(plan({ level: 2 }).what, "no-upscaler");
  assert.equal(plan({ level: 3 }).what, "sharpen");
  assert.equal(plan({ level: 4 }).what, "none");
  assert.equal(plan({ anime: true }).what, "full");
  assert.equal(plan({ anime: true, level: 1 }).what, "lighter");
  // 4K has nothing to upscale; its first two levels are the build's whole 4K chain.
  assert.equal(plan({ width: 3840, height: 2160, level: 1 }).what, "full");
  assert.equal(plan({ width: 3840, height: 2160, level: 2 }).what, "sharpen");
  assert.equal(plan({ anime: true, width: 3840, height: 2160, level: 2 }).what, "no-upscaler");
  assert.equal(plan({ anime: true, look: "stylized" }).what, "anime4k");
  assert.equal(plan({ anime: true, look: "stylized", level: 2 }).what, "anime4k-fast");
  assert.equal(plan({ width: 7680, height: 4320 }).what, "none");
  assert.equal(plan({ dirs: {} }).what, "none");
});

test("a step down always changes the picture: levels that run the same are skipped", () => {
  assert.equal(plan({ level: 0 }).stepDown, 1);
  assert.equal(plan({ level: 3 }).stepDown, 1);
  assert.equal(plan({ level: 4 }).stepDown, 0);
  assert.equal(plan({ anime: true, level: 0 }).stepDown, 1);
  assert.equal(plan({ anime: true, level: 1 }).stepDown, 1);
  // 4K has no upscaler: Maximum and Balanced are one chain, one step has to reach level 2.
  assert.equal(plan({ width: 3840, height: 2160, level: 0 }).stepDown, 2);
  // Film at 4K: levels 2 and 3 are both the sharpen alone.
  assert.equal(plan({ width: 3840, height: 2160, level: 2 }).stepDown, 2);
  assert.equal(plan({ anime: true, look: "stylized", level: 0 }).stepDown, 2);
  assert.equal(plan({ anime: true, look: "stylized", level: 2 }).stepDown, 2);
  // Without the sharpen, level 3 runs nothing: level 2 steps straight to it, and there it ends.
  assert.equal(plan({ level: 2, sharpen: false }).stepDown, 1);
  assert.equal(plan({ level: 3, sharpen: false }).stepDown, 0);
  assert.equal(plan({ width: 7680, height: 4320 }).stepDown, 0);
});

test("Smart picture rests where another part of Harbor owns the picture", () => {
  const settings = { mpvQuality: "balanced", playerExternalMpv: false, playerRtxVsr: false };
  assert.equal(smartRestReason(settings, true), null);
  assert.equal(smartRestReason({ ...settings, mpvQuality: "performance" }, true), "profile");
  assert.equal(smartRestReason({ ...settings, playerExternalMpv: true }, true), "external-player");
  // RTX Video Super Resolution enlarges the frame before the shaders see it; the build stands back too.
  assert.equal(smartRestReason({ ...settings, playerRtxVsr: true }, true), "rtx-vsr");
  assert.equal(smartRestReason({ ...settings, playerRtxVsr: true }, false), null);
});

test("strength is the level Smart starts at and steps down from", () => {
  assert.equal(smartLevel("max", 0), 0);
  assert.equal(smartLevel("balanced", 0), 1);
  assert.equal(smartLevel("light", 0), 2);
  assert.equal(smartLevel("balanced", 2), 3);
  assert.equal(smartLevel("light", 9), 4);
  assert.equal(smartLevel("max", -3), 0);
  assert.equal(smartLevel("max", Number.NaN), 0);
  assert.equal(smartStepKey(true, "FHD"), "anime:FHD");
  assert.equal(smartStepKey(false, "SD"), "live:SD");
});

test("a key the user set themself is left alone", () => {
  const props = { scale: "spline64", deband: "yes", "deband-grain": "6" };
  assert.deepEqual(withoutUserKeys(props, new Set(["scale", "deband-grain"])), { deband: "yes" });
  assert.deepEqual(withoutUserKeys(props, new Set()), props);
});

function rustPackFiles(source: string): Map<string, Set<string>> {
  const packs = new Map<string, Set<string>>();
  for (const pack of source.matchAll(
    /Pack\s*\{\s*id:\s*"([^"]+)"[\s\S]*?files:\s*&\[([\s\S]*?)\],\s*\}/g,
  )) {
    const files = new Set<string>();
    for (const file of pack[2].matchAll(/\(\s*"[^"]*"\s*,\s*"([^"]+)"\s*,?\s*\)/g))
      files.add(file[1]);
    packs.set(pack[1], files);
  }
  return packs;
}

test("every file Smart can name is in a pack the app downloads", () => {
  const packs = rustPackFiles(
    readFileSync(new URL("../src-tauri/src/shaders.rs", import.meta.url), "utf8"),
  );
  const anime4k = readFileSync(new URL("../src-tauri/src/anime4k.rs", import.meta.url), "utf8");
  for (const [id, files] of Object.entries(SMART_PACKS)) {
    for (const file of files) {
      if (id === "anime4k") assert.ok(anime4k.includes(`"${file}"`), `${file} in anime4k.rs`);
      else assert.ok(packs.get(id)?.has(file), `${file} in the ${id} pack`);
    }
  }
});

test("every file of a chain is listed in its pack", () => {
  const listed = new Set(Object.values(SMART_PACKS).flat());
  for (const anime of [true, false]) {
    for (const [width, height] of [
      [720, 480],
      [1280, 720],
      [1920, 1080],
      [2560, 1440],
      [3840, 2160],
    ]) {
      for (const level of [0, 1, 2, 3] as const) {
        for (const file of names(plan({ anime, width, height, level }).chain)) {
          assert.ok(listed.has(file), file);
        }
      }
    }
  }
});

/** Feeds the guard one sample every two seconds; `lost` is frames dropped per second. */
function guardRun(lost: number[], fps = 24) {
  let state = SMART_GUARD_START;
  let drops = 0;
  const actions: string[] = [];
  lost.forEach((perSecond, i) => {
    drops += perSecond * 2;
    const step = smartGuardStep(state, { at: i * 2, pos: 100 + i * 2, drops }, fps);
    state = step.state;
    actions.push(step.action);
  });
  return { actions, state };
}

test("a chain that keeps up gets a rest, then is looked at again", () => {
  const { actions, state } = guardRun([0, 0, 0, 0, 0]);
  assert.deepEqual(actions, ["continue", "continue", "continue", "continue", "rest"]);
  assert.deepEqual(state, SMART_GUARD_START);
  assert.equal(guardRun([0, 1, 1, 1, 1]).actions.at(-1), "rest", "one in 24 is under the limit");
  assert.ok(SMART_GUARD.restMs >= 10000, "a clean chain is not asked every two seconds for ever");
});

test("frames the decoder lost are not the chain's", () => {
  let state = SMART_GUARD_START;
  let action = "";
  const feed = (i: number, decoderDrops: number) => {
    const step = smartGuardStep(state, { at: i * 2, pos: i * 2, drops: i * 20, decoderDrops }, 24);
    state = step.state;
    action = step.action;
  };
  for (let i = 0; i <= 3; i++) feed(i, 0);
  feed(4, 9);
  assert.equal(action, "continue");
  assert.equal(state.samples.length, 1, "the window starts again");
  assert.equal(state.slowWindows, 0);
});

test("only two slow windows in a row step the chain down", () => {
  const slow = guardRun([0, 6, 6, 6, 6, 6, 6, 6, 6]);
  assert.equal(slow.actions.indexOf("step-down"), 8);
  assert.equal(
    slow.actions.slice(0, 8).every((a) => a === "continue"),
    true,
  );

  // The first run of a chain: mpv compiles it, then plays clean.
  const compile = guardRun([0, 12, 12, 0, 0, 0, 0, 0, 0]);
  assert.equal(compile.actions.includes("step-down"), false);
  assert.equal(compile.actions.at(-1), "rest");
});

test("a seek, a pause, a new file and an unreadable sample break the window", () => {
  let state = SMART_GUARD_START;
  const feed = (sample: Parameters<typeof smartGuardStep>[1], fps: number | null = 24) => {
    const step = smartGuardStep(state, sample, fps);
    state = step.state;
    return step.action;
  };
  feed({ at: 0, pos: 10, drops: 0 });
  feed({ at: 2, pos: 12, drops: 40 });
  assert.equal(feed({ at: 4, pos: 300, drops: 80 }), "continue");
  assert.equal(state.samples.length, 1, "a seek starts the window again");
  feed({ at: 6, pos: 302, drops: 80 });
  assert.equal(feed({ at: 8, pos: 302, drops: 80 }), "continue");
  assert.equal(state.samples.length, 1, "so does a pause");
  assert.equal(feed({ at: 10, pos: 304, drops: 3 }), "continue");
  assert.equal(state.samples.length, 1, "and a counter that went back");
  feed(null);
  assert.equal(state.samples.length, 0);
  feed({ at: 12, pos: 306, drops: 3 }, null);
  assert.equal(state.samples.length, 0, "without a frame rate there is nothing to compare with");
});

test("a broken window does not forget a slow one before it", () => {
  let state = SMART_GUARD_START;
  let action = "";
  const feed = (at: number, pos: number, drops: number) => {
    const step = smartGuardStep(state, { at, pos, drops }, 24);
    state = step.state;
    action = step.action;
  };
  for (let i = 0; i <= 4; i++) feed(i * 2, i * 2, i * 20);
  assert.equal(state.slowWindows, 1);
  feed(10, 500, 100);
  for (let i = 1; i <= 4; i++) feed(10 + i * 2, 500 + i * 2, 100 + i * 20);
  assert.equal(action, "step-down");
});
