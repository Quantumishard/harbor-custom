import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as modes from "../src/lib/player/anime4k-modes";
import * as anime from "../src/lib/player/anime-src";
import * as tuning from "../src/lib/player/mpv-tuning";
import * as general from "../src/lib/player/shader-chain";
import * as smart from "../src/lib/player/smart-picture";
import type { Settings } from "../src/lib/settings";
import type { PlayerSrc } from "../src/lib/view";

const ALL_MODES: Array<Parameters<typeof modes.anime4kChain>[1]> = [
  "A",
  "B",
  "C",
  "AA",
  "BB",
  "CA",
];
const ALL_TIERS: Array<Parameters<typeof modes.anime4kChain>[2]> = ["hq", "fast"];

/** Local shader names the Rust download manifest installs. */
function manifestFiles(): Set<string> {
  const rust = readFileSync(new URL("../src-tauri/src/anime4k.rs", import.meta.url), "utf8");
  const names = new Set<string>();
  for (const m of rust.matchAll(/\(\s*"[^"]*"\s*,\s*"([^"]+\.glsl)"\s*,?\s*\)/g)) names.add(m[1]);
  assert.ok(names.size > 0, "manifest parses");
  return names;
}

function fixture() {
  const settings = {
    playerAnime4k: true,
    playerAnime4kAnimeOnly: true,
    playerAnime4kFolder: "D:/shaders",
    playerAnime4kMode: "A",
    playerAnime4kTier: "hq",
    playerAnime4kOverride: "auto",
    mpvQuality: "balanced",
    playerShaders: {},
  } as Settings;
  let effectDeps: unknown[][] = [];
  let effectIndex = 0;
  const pending: Array<() => void> = [];
  const calls: string[][] = [];
  /** What the fake mpv holds; every write lands here and in `writes`. */
  const mpv: Record<string, string> = {};
  const writes: Array<Record<string, string>> = [];
  const status: Array<unknown> = [];
  const platform = { windows: false };
  let reads = 0;
  // The real module that gives mpv's values back, talking to the fake mpv.
  const props = {} as typeof import("../src/lib/player/smart-picture-props");
  new Function(
    "require",
    "exports",
    ts.transpileModule(
      readFileSync(new URL("../src/lib/player/smart-picture-props.ts", import.meta.url), "utf8"),
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
    ).outputText,
  )(
    (id: string) =>
      id === "@tauri-apps/api/core"
        ? {
            invoke: async (_command: string, args: { name: string; value: string }) => {
              writes.push({ [args.name]: args.value });
              mpv[args.name] = args.value;
            },
          }
        : { readMpvProp: async (name: string) => (reads++, mpv[name] ?? null) },
    props,
  );
  const update = (patch: Partial<Settings>) => Object.assign(settings, patch);
  const bridgeRef = {
    current: {
      setAnime4kShaders: (paths: string[]) => calls.push(paths),
      setShaderProps: (props: Record<string, string>) => {
        writes.push(props);
        Object.assign(mpv, props);
      },
      readProp: async (name: string) => mpv[name] ?? null,
    } as {
      setAnime4kShaders: (paths: string[]) => void;
      setShaderProps: (props: Record<string, string>) => void;
      readProp?: (name: string) => Promise<string | null>;
    },
  };
  const mocks: Record<string, unknown> = {
    react: {
      useEffect: (fn: () => void, deps: unknown[]) => {
        const index = effectIndex++;
        const previous = effectDeps[index];
        if (previous?.length === deps.length && deps.every((v, i) => Object.is(v, previous[i])))
          return;
        effectDeps[index] = deps;
        pending.push(fn);
      },
    },
    "@/lib/player/anime4k-modes": modes,
    "@/lib/player/anime-src": anime,
    "@/lib/player/mpv-tuning": tuning,
    "@/lib/platform": { isWindowsDesktop: () => platform.windows },
    "@/lib/player/smart-picture-props": props,
    "@/lib/player/shader-chain": general,
    "@/lib/player/smart-picture": smart,
    "@/lib/player/smart-picture-status": {
      setSmartPictureStatus: (plan: unknown) => status.push(plan),
    },
    "@/lib/settings": {
      useSettings: () => ({ settings, update }),
    },
  };
  const compiled = ts.transpileModule(
    readFileSync(new URL("../src/views/player/hooks/use-anime4k.ts", import.meta.url), "utf8"),
    {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    },
  ).outputText;
  const api = {} as typeof import("../src/views/player/hooks/use-anime4k");
  new Function("require", "exports", "window", compiled)(
    (id: string) => {
      assert.ok(id in mocks, id);
      return mocks[id];
    },
    api,
    { screen: { width: 2560 }, devicePixelRatio: 1 },
  );
  const source = {
    url: "fixture:anime",
    isAnime: true,
    meta: { id: "tt123", genres: [] },
  } as PlayerSrc;
  return {
    api,
    settings,
    source,
    calls,
    mpv,
    writes,
    status,
    bridgeRef,
    platform,
    props,
    reads: () => reads,
    render(ready = true, width = 1920, sourceWidth = 1280, sourceHeight = 0, firstFrame = false) {
      effectIndex = 0;
      const result = api.useAnime4k(
        bridgeRef as never,
        source.url,
        source,
        width,
        sourceWidth,
        ready,
        sourceHeight,
        firstFrame,
      );
      pending.splice(0).forEach((fn) => fn());
      return result;
    },
    /** Lets the queued property reads and writes run to their end. */
    async settle() {
      for (let i = 0; i < 40; i++) await Promise.resolve();
    },
  };
}

test("an explicit anime source uses shaders even when its catalog has no anime genre", () => {
  const h = fixture();
  assert.ok(h.api.anime4kShadersFor(h.settings, h.source, "auto").length > 0);
  h.source.isAnime = false;
  assert.deepEqual(h.api.anime4kShadersFor(h.settings, h.source, "auto"), []);
  h.source.meta.id = "anilist:123";
  assert.ok(h.api.anime4kShadersFor(h.settings, h.source, "auto").length > 0);
});

test("only-on-anime also gates an explicit mode and the startup chain", () => {
  const h = fixture();
  const liveAction = {
    ...h.source,
    isAnime: false,
    meta: { id: "tt777", genres: ["Drama"] },
  } as PlayerSrc;
  assert.deepEqual(h.api.anime4kShadersFor(h.settings, liveAction, "A"), []);
  assert.deepEqual(h.api.fullShaderChain(h.settings, liveAction, "A"), []);
  assert.ok(h.api.anime4kShadersFor(h.settings, h.source, "A").length > 0);
  h.settings.playerAnime4kAnimeOnly = false;
  assert.ok(h.api.anime4kShadersFor(h.settings, liveAction, "A").length > 0);
});

test("the player menu is unavailable on non-anime while only-on-anime is set", () => {
  const h = fixture();
  h.source.isAnime = false;
  h.source.meta = { id: "tt777", genres: ["Drama"] } as PlayerSrc["meta"];
  assert.equal(h.render().available, false);
  h.source.isAnime = true;
  assert.equal(h.render().available, true);
});

test("tier, folder and off/on changes replace the active shader chain without changing the source", () => {
  const h = fixture();
  h.source.meta.id = "kitsu:123";
  h.render();
  assert.ok(h.calls.at(-1)?.some((path) => path.includes("_VL.glsl")));
  h.settings.playerAnime4kTier = "fast";
  h.render();
  assert.ok(h.calls.at(-1)?.every((path) => !path.includes("_VL.glsl")));
  h.settings.playerAnime4kFolder = "E:/new shaders";
  h.render();
  assert.ok(h.calls.at(-1)?.every((path) => path.startsWith("E:/new shaders/")));
  h.settings.playerAnime4k = false;
  h.render();
  assert.deepEqual(h.calls.at(-1), []);
  h.settings.playerAnime4k = true;
  h.render();
  assert.ok(h.calls.at(-1)?.length);
});

test("external override and performance changes refresh playback, unrelated settings do not", () => {
  const h = fixture();
  h.source.meta.id = "kitsu:123";
  h.render();
  h.settings.playerAnime4kOverride = "off";
  h.render();
  assert.deepEqual(h.calls.at(-1), []);
  h.settings.playerAnime4kOverride = "B";
  h.render();
  assert.ok(h.calls.at(-1)?.some((path) => path.includes("Restore_CNN_Soft_VL")));
  h.settings.mpvQuality = "performance";
  h.render();
  assert.ok(h.calls.at(-1)?.some((path) => path.includes("Restore_CNN_Soft_M")));
  const count = h.calls.length;
  h.settings.playerAnime4kIndicator = false;
  h.render();
  h.render();
  assert.equal(h.calls.length, count);
});

test("shader commands wait for the bridge and reapply after replacing it", () => {
  const h = fixture();
  h.render(false);
  assert.equal(h.calls.length, 0);
  h.render(true);
  assert.equal(h.calls.length, 1);
  h.render(false);
  assert.equal(h.calls.length, 1);
  h.render(true);
  assert.equal(h.calls.length, 2);
});

test("turning Anime4K off preserves other shader effects and avoids duplicate mode applications", () => {
  const h = fixture();
  h.settings.playerShaders = { fsr: { enabled: true, dir: "D:/fsr" } } as Settings["playerShaders"];
  const otherShaders = general.generalShaderChain(h.settings);
  assert.ok(otherShaders.length, "fixture uses a real catalog shader");
  const controls = h.render();
  const before = h.calls.length;
  controls.setMode("off");
  h.render();
  assert.deepEqual(h.calls.at(-1), otherShaders);
  assert.equal(h.calls.length, before + 1);
});

test("secondary-mode downscale protection is retained", () => {
  const h = fixture();
  const src = { ...h.source, meta: { ...h.source.meta, id: "kitsu:123" } };
  assert.deepEqual(
    h.api.anime4kShadersFor(h.settings, src, "AA", { srcWidth: 3840, displayWidth: 2560 }),
    modes.anime4kChain(h.settings.playerAnime4kFolder, "A", "hq"),
  );
});

test("a source that fits the window keeps its secondary mode", () => {
  const h = fixture();
  const src = { ...h.source, meta: { ...h.source.meta, id: "kitsu:123" } };
  // 1080p presented on a 1080p window has no headroom left, so A+A falls back
  // to A.
  assert.deepEqual(
    h.api.anime4kShadersFor(h.settings, src, "AA", { srcWidth: 1920, displayWidth: 1920 }),
    modes.anime4kChain(h.settings.playerAnime4kFolder, "A", "hq"),
  );
  // Presented larger than the source, the doubler has something to resolve.
  assert.deepEqual(
    h.api.anime4kShadersFor(h.settings, src, "AA", { srcWidth: 1080, displayWidth: 3840 }),
    modes.anime4kChain(h.settings.playerAnime4kFolder, "AA", "hq"),
  );
});

test("the runtime gate uses the decoded size, not the display width", () => {
  const h = fixture();
  h.source.meta.id = "kitsu:123";
  // Fullscreen 1080p: source and window both 1920, which used to compare 1920
  // against the screen and quietly drop the second restore pass.
  h.render(true, 1920, 1920);
  assert.equal(
    h.calls.at(-1)?.filter((p) => p.includes("Restore_CNN")).length,
    modes.anime4kChain("D:/shaders", "A", "hq").filter((p) => p.includes("Restore_CNN")).length,
  );
  // A small source on a large display keeps the requested AA chain.
  h.settings.playerAnime4kOverride = "AA";
  h.render(true, 3840, 1280);
  assert.deepEqual(h.calls.at(-1), modes.anime4kChain("D:/shaders", "AA", "hq"));
});

test("upstream chain order is used for every mode", () => {
  const h = fixture();
  const files = (mode: Parameters<typeof modes.anime4kChain>[1], tier: "hq" | "fast") =>
    modes.anime4kChain("D:/shaders", mode, tier).map((p) => p.split("/").pop()!);
  const clamp = "Anime4K_Clamp_Highlights.glsl";
  const d2 = "Anime4K_AutoDownscalePre_x2.glsl";
  const d4 = "Anime4K_AutoDownscalePre_x4.glsl";
  // The soft restore belongs after both downscale probes.
  assert.deepEqual(files("BB", "hq"), [
    clamp,
    "Anime4K_Restore_CNN_Soft_VL.glsl",
    "Anime4K_Upscale_CNN_x2_VL.glsl",
    d2,
    d4,
    "Anime4K_Restore_CNN_Soft_S.glsl",
    "Anime4K_Upscale_CNN_x2_M.glsl",
  ]);
  // Upstream's low-end preset uses the light kernels for the second pass.
  assert.ok(files("A", "fast").includes("Anime4K_Upscale_CNN_x2_S.glsl"));
  assert.ok(files("AA", "fast").includes("Anime4K_Restore_CNN_S.glsl"));
  assert.equal(h.settings.playerAnime4kFolder, "D:/shaders");
});

test("every kernel a preset names is in the download manifest", () => {
  const installed = manifestFiles();
  const missing: string[] = [];
  for (const mode of ALL_MODES) {
    for (const tier of ALL_TIERS) {
      for (const path of modes.anime4kChain("D:/shaders", mode, tier)) {
        const name = path.split("/").pop()!;
        if (!installed.has(name)) missing.push(`${tier}/${mode}: ${name}`);
      }
    }
  }
  // mpv drops a shader file it cannot open, so a name the manifest never
  // installs degrades the chain with no visible error.
  assert.deepEqual(missing, []);
});

test("the pack is topped up once per run and only when it is incomplete", async () => {
  const calls: string[] = [];
  const mods: Record<string, unknown> = {
    "@tauri-apps/api/core": {
      invoke: (cmd: string, args?: { force?: boolean }) => {
        calls.push(cmd);
        if (cmd === "anime4k_dir") return Promise.resolve(null);
        assert.equal(args?.force, false, "top-up never re-downloads what exists");
        return Promise.resolve("D:/shaders");
      },
    },
  };
  const compiled = ts.transpileModule(
    readFileSync(new URL("../src/lib/anime4k.ts", import.meta.url), "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const api = {} as typeof import("../src/lib/anime4k");
  new Function("require", "exports", compiled)((id: string) => {
    assert.ok(id in mods, id);
    return mods[id];
  }, api);
  assert.equal(await api.anime4kPackComplete(), false);
  await api.repairAnime4kPack();
  // Both are memoized, so later players reuse the answer instead of re-probing.
  assert.equal(await api.anime4kPackComplete(), false);
  await api.repairAnime4kPack();
  assert.deepEqual(calls, ["anime4k_dir", "anime4k_download"]);
});

test("catalog shaders that feed an upscale run before Anime4K", () => {
  const h = fixture();
  h.settings.playerAnime4kFolder = "D:/shaders";
  h.settings.playerAnime4kOverride = "A";
  h.settings.playerShaders = {
    fsrcnnx: { enabled: true, dir: "D:/fsrcnnx" },
    ssimsuperres: { enabled: true, dir: "D:/ssim" },
    cas: { enabled: true, dir: "D:/cas" },
  } as Settings["playerShaders"];
  const chain = h.api.fullShaderChain(h.settings, h.source, "A", {
    srcWidth: 1080,
    displayWidth: 3840,
  });
  const idx = (needle: string) => chain.findIndex((p) => p.includes(needle));
  const clamp = idx("Clamp_Highlights");
  assert.ok(clamp > -1, `Anime4K is present: ${JSON.stringify(chain)}`);
  assert.ok(idx("FSRCNNX") < clamp, `prescale upscaler runs first: ${JSON.stringify(chain)}`);
  assert.ok(idx("SSimSuperRes") < clamp, `restore runs before Anime4K: ${JSON.stringify(chain)}`);
  assert.ok(idx("CAS.glsl") > clamp, `sharpen runs after Anime4K: ${JSON.stringify(chain)}`);
});

const SMART_DIRS = Object.fromEntries(
  Object.keys(smart.SMART_PACKS).map((id) => [id, `D:/s/${id}`]),
);

function smartFixture() {
  const h = fixture();
  Object.assign(h.settings, {
    playerAnime4k: false,
    playerSmartPicture: true,
    playerSmartLook: "faithful",
    playerSmartStrength: "max",
    playerSmartSharpen: true,
    playerSmartLineThinner: true,
    playerSmartDirs: SMART_DIRS,
    playerSmartStepDown: {},
    mpvExtraOptions: "",
    mpvTweaks: {},
  } as Partial<Settings>);
  Object.assign(h.mpv, { scale: "lanczos", cscale: "lanczos", dscale: "hermite", deband: "no" });
  Object.assign(h.mpv, { "correct-downscaling": "yes", "dither-depth": "auto", dither: "fruit" });
  Object.assign(h.mpv, { "deband-iterations": "1", "deband-threshold": "48" });
  Object.assign(h.mpv, { "deband-range": "16", "deband-grain": "32" });
  return h;
}

const names = (paths: string[]) => paths.map((p) => p.slice(p.lastIndexOf("/") + 1));

test("with Smart picture off the hook reads nothing from mpv and reports no plan", async () => {
  const h = fixture();
  h.render(true, 1920, 1280, 720, true);
  await h.settle();
  assert.equal(h.reads(), 0);
  assert.deepEqual(h.writes, [{}]);
  assert.equal(h.status.at(-1), null);
});

test("Smart picture waits for the video's size, then hands over its chain once", async () => {
  const h = smartFixture();
  h.render(true, 1920, 0, 0);
  await h.settle();
  assert.deepEqual(h.calls, [[]]);
  assert.equal(h.mpv.scale, "lanczos");

  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.equal(h.calls.length, 2);
  assert.deepEqual(names(h.calls[1]), [
    "FSRCNNX_x2_16-0-4-1.glsl",
    "KrigBilateral.glsl",
    "SSimSuperRes.glsl",
    "SSimDownscaler.glsl",
    "adaptive-sharpen-anime-1080p.glsl",
    "Anime4K_Restore_CNN_Soft_S.glsl",
    "Anime-Line-Thinner-FHD.glsl",
  ]);
  assert.equal(h.mpv.scale, "spline64");
  assert.equal(h.mpv.deband, "yes");
  assert.deepEqual((h.status.at(-1) as smart.SmartPlan).tier, "FHD");

  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.equal(h.calls.length, 2, "an unchanged plan is not applied again");
});

test("Off for this title gives back every value Smart picture wrote", async () => {
  const h = smartFixture();
  const before = { ...h.mpv };
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.notDeepEqual(h.mpv, before);

  h.settings.playerAnime4kOverride = "off";
  const state = h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.calls.at(-1), []);
  assert.deepEqual(h.mpv, before);
  assert.equal(state.mode, "off");

  h.settings.playerAnime4kOverride = "auto";
  const back = h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.equal(h.mpv.scale, "spline64");
  assert.equal(back.mode, "auto");
  assert.equal(back.available, true);
});

test("a film after an anime switches deband off and still remembers mpv's own value", async () => {
  const h = smartFixture();
  const before = { ...h.mpv };
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  h.source.isAnime = false;
  h.source.meta = { id: "tt777", genres: ["Drama"] } as PlayerSrc["meta"];
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.equal(h.mpv.deband, "no");
  assert.equal(names(h.calls.at(-1) ?? [])[0], "FSRCNNX_x2_16-0-4-1.glsl");
  h.settings.playerAnime4kOverride = "off";
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.mpv, before);
});

test("a key set in Advanced or in the mpv dials is never written by Smart picture", async () => {
  const h = smartFixture();
  h.settings.mpvExtraOptions = "scale=ewa_lanczossharp\n--deband-grain=0";
  h.settings.mpvTweaks = { dscale: "mitchell", cscale: "" } as Settings["mpvTweaks"];
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  const written = new Set(h.writes.flatMap((w) => Object.keys(w)));
  assert.equal(written.has("scale"), false);
  assert.equal(written.has("deband-grain"), false);
  assert.equal(written.has("dscale"), false);
  assert.equal(written.has("cscale"), true, "an empty dial is no choice");
  assert.equal(h.mpv.deband, "yes");
});

test("the manual shaders rest under Smart picture, a tone-mapping pipeline stays", async () => {
  const h = smartFixture();
  h.settings.playerShaders = {
    fsr: { enabled: true, dir: "D:/fsr" },
    cas: { enabled: true, dir: "D:/cas" },
    "hdr-toys": { enabled: true, dir: "D:/hdr" },
  } as Settings["playerShaders"];
  h.settings.playerHdrToSdr = false;
  h.settings.playerRtxHdr = false;
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  const chain = h.calls.at(-1) ?? [];
  assert.equal(
    chain.some((p) => p.startsWith("D:/fsr/") || p.startsWith("D:/cas/")),
    false,
  );
  const tone = chain.filter((p) => p.startsWith("D:/hdr/"));
  assert.ok(tone.length > 0);
  assert.deepEqual(chain.slice(-tone.length), tone, "tone mapping runs after the picture passes");
  assert.equal(h.mpv["tone-mapping"], "clip", "its own properties still apply");
});

test("the Performance preset rests Smart picture and the manual choice is back", async () => {
  const h = smartFixture();
  h.settings.playerAnime4k = true;
  h.settings.mpvQuality = "performance";
  assert.equal(h.api.smartPictureOn(h.settings), false);
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.ok((h.calls.at(-1) ?? []).every((p) => p.startsWith("D:/shaders/")));
  assert.equal(h.mpv.scale, "lanczos");
  assert.equal(h.status.at(-1), null);
});

test("the stylized look runs the chosen Anime4K mode from Smart picture's own folder", async () => {
  const h = smartFixture();
  h.settings.playerSmartLook = "stylized";
  h.settings.playerAnime4kMode = "B";
  h.settings.playerAnime4kFolder = "";
  h.render(true, 2560, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.calls.at(-1), modes.anime4kChain("D:/s/anime4k", "B", "hq"));
  assert.equal(h.mpv.deband, "yes");

  h.settings.playerSmartStrength = "light";
  h.render(true, 2560, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.calls.at(-1), modes.anime4kChain("D:/s/anime4k", "B", "fast"));

  h.source.isAnime = false;
  h.source.meta = { id: "tt777", genres: ["Drama"] } as PlayerSrc["meta"];
  h.render(true, 2560, 1920, 1080);
  await h.settle();
  assert.deepEqual(names(h.calls.at(-1) ?? []), [
    "KrigBilateral.glsl",
    "adaptive-sharpen-modern-1080p.glsl",
  ]);
});

test("a step the slow-GPU guard took counts for that content and size only", async () => {
  const h = smartFixture();
  h.settings.playerSmartStepDown = { "anime:FHD": 2 };
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.equal((h.status.at(-1) as smart.SmartPlan).level, 2);
  assert.equal(names(h.calls.at(-1) ?? [])[0], "KrigBilateral.glsl");

  h.render(true, 1920, 1280, 720);
  await h.settle();
  assert.equal((h.status.at(-1) as smart.SmartPlan).level, 0);
});

test("a missing pack leaves the picture alone and the plan names it", async () => {
  const h = smartFixture();
  const before = { ...h.mpv };
  h.settings.playerSmartDirs = { ...SMART_DIRS, krig: "" };
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.calls.at(-1), []);
  assert.deepEqual(h.mpv, before);
  assert.deepEqual((h.status.at(-1) as smart.SmartPlan).missing, ["krig"]);
});

test("the first frame of a file hands the chain over again, only under Smart picture", async () => {
  const h = smartFixture();
  h.render(true, 1920, 1920, 1080, false);
  await h.settle();
  h.render(true, 1920, 1920, 1080, true);
  await h.settle();
  assert.equal(h.calls.length, 2);
  assert.deepEqual(h.calls[1], h.calls[0]);

  const manual = fixture();
  manual.render(true, 1920, 1280, 720, false);
  manual.render(true, 1920, 1280, 720, true);
  assert.equal(manual.calls.length, 1);
});

test("the player closes and opens again on the same mpv: its own values are still the ones given back", async () => {
  const h = smartFixture();
  const before = { ...h.mpv };
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  // The view goes (the guard hook asks for this); on Windows mpv stays.
  await h.props.resetSmartPictureProps();
  assert.deepEqual(h.mpv, { ...before, "glsl-shaders": "" }, "and Smart's chain is taken off");
  delete h.mpv["glsl-shaders"];

  h.render(false, 1920, 1920, 1080);
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.equal(h.mpv.scale, "spline64");
  h.settings.playerAnime4kOverride = "off";
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.mpv, before, "not Smart's values of the first view");
});

test("Smart picture switched off while a video plays gives the picture back without a new mpv", async () => {
  const h = smartFixture();
  const before = { ...h.mpv };
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  h.settings.playerSmartPicture = false;
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.calls.at(-1), []);
  assert.deepEqual(h.mpv, before);
  assert.equal(h.status.at(-1), null);
});

test("RTX upscaling and an external player rest Smart picture", async () => {
  const h = smartFixture();
  h.settings.playerRtxVsr = true;
  assert.equal(h.api.smartPictureOn(h.settings), true, "RTX video is a Windows feature");
  h.platform.windows = true;
  assert.equal(h.api.smartPictureOn(h.settings), false);
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.deepEqual(h.calls.at(-1), []);
  assert.equal(h.mpv.scale, "lanczos");
  assert.equal(h.status.at(-1), null);

  h.settings.playerRtxVsr = false;
  h.settings.playerExternalMpv = true;
  assert.equal(h.api.smartPictureOn(h.settings), false);
});

test("a player that is not an mpv of this window is never asked or written", async () => {
  const h = smartFixture();
  delete h.bridgeRef.current.readProp;
  h.render(true, 1920, 1920, 1080);
  await h.settle();
  assert.equal(h.reads(), 0);
  assert.equal(h.mpv.scale, "lanczos");
});

test("the start of mpv gets no Smart chain: the size is not known yet", () => {
  const h = smartFixture();
  assert.deepEqual(h.api.fullShaderChain(h.settings, h.source, "auto"), []);
});

test("a plan the hook already has builds the chain, without working it out again", () => {
  const h = smartFixture();
  const size = { width: 1920, height: 1080 };
  const plan = h.api.smartPlanFor(h.settings, h.source, "auto", size);
  assert.ok(plan);
  const own = h.api.fullShaderChain(h.settings, h.source, "auto", undefined, size);
  assert.ok(own.length > 0);
  assert.deepEqual(
    h.api.fullShaderChain(h.settings, h.source, "auto", undefined, undefined, plan),
    own,
  );
  // No plan is an answer too: the manual choices are in charge.
  const manual = fixture();
  assert.deepEqual(
    h.api.fullShaderChain(h.settings, h.source, "auto", undefined, size, null),
    manual.api.fullShaderChain(
      { ...h.settings, playerSmartPicture: false },
      h.source,
      "auto",
      undefined,
      size,
    ),
  );
});

test("a file check that left a pack out is asked again, a whole one is kept", async () => {
  let fail = true;
  let passes = 0;
  const mods: Record<string, unknown> = {
    "@/lib/anime4k": {
      downloadAnime4k: () => {
        passes += 1;
        return fail ? Promise.reject("offline") : Promise.resolve("D:/anime4k");
      },
    },
    "@/lib/shaders": { downloadShader: (id: string) => Promise.resolve(`D:/${id}`) },
    "./smart-picture": { SMART_PACKS: smart.SMART_PACKS },
  };
  const compiled = ts.transpileModule(
    readFileSync(new URL("../src/lib/player/smart-packs.ts", import.meta.url), "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const api = {} as typeof import("../src/lib/player/smart-packs");
  new Function("require", "exports", compiled)((id: string) => {
    assert.ok(id in mods, id);
    return mods[id];
  }, api);

  const first = await api.smartPacksChecked();
  assert.deepEqual(first.failed, ["anime4k"]);
  assert.equal(first.error, "offline");
  await Promise.resolve();
  fail = false;
  const second = await api.smartPacksChecked();
  assert.deepEqual(second.failed, []);
  assert.equal(passes, 2);
  assert.equal(await api.smartPacksChecked(), second);
  assert.equal(passes, 2, "a whole pass is not run again");
});
