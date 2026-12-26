/**
 * Smart picture: one shader chain per video, picked from what the video is
 * (anime or not) and how large its picture is.
 *
 * The table is the one mpv-anime-build v5.6 by Chinna95P applies
 * (https://github.com/Chinna95P/mpv-anime-build, MIT), and the lighter levels
 * follow that build's own fallback profiles. This module only decides; the
 * shader hook applies what it returns.
 */

export type SmartTier = "SD" | "HD" | "FHD" | "2K" | "4K" | "8K";
export type SmartLook = "faithful" | "stylized";
export type SmartStrength = "light" | "balanced" | "max";
/** 0 is the build's full chain; 4 is nothing. */
export type SmartLevel = 0 | 1 | 2 | 3 | 4;
export type SmartContent = "anime" | "live";
/** What runs, read off the chain itself: two levels can run the same chain. */
export type SmartWhat =
  | "full"
  | "lighter"
  | "no-upscaler"
  | "sharpen"
  | "anime4k"
  | "anime4k-fast"
  | "none";

export type SmartPlanInput = {
  anime: boolean;
  /** The video's own size as mpv reports it, 0 while unknown. */
  width: number;
  height: number;
  look: SmartLook;
  level: SmartLevel;
  sharpen: boolean;
  lineThinner: boolean;
  /** Folder of each downloaded pack, by pack id. */
  dirs: Record<string, string | undefined>;
};

export type SmartPlan = {
  tier: SmartTier | null;
  content: SmartContent;
  level: SmartLevel;
  /** Full paths for `glsl-shaders`, in order. Empty when Anime4K or nothing runs. */
  chain: string[];
  /** Which Anime4K strength the stylized look asks for, if it does. */
  anime4k: "configured" | "fast" | null;
  props: Record<string, string>;
  /** Packs the chain needs that are not downloaded. With any, the chain is empty. */
  missing: string[];
  what: SmartWhat;
  /** Levels to the next one that runs something else; 0 when nothing lighter is left. */
  stepDown: number;
};

const fileOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** The chain's files by name, without folder and ending, for the stats box. */
export function smartShaderNames(plan: SmartPlan): string[] {
  return plan.chain.map((path) => fileOf(path).replace(/\.(glsl|hook)$/, ""));
}

/** The upscaler that runs, by the name people know it; null when none does. */
export function smartUpscalerName(plan: SmartPlan): string | null {
  if (plan.anime4k) return "Anime4K";
  for (const path of plan.chain) {
    const file = fileOf(path);
    const fsrcnnx = /^FSRCNNX_x2_(\d+)-[\d-]+(_LineArt)?\./.exec(file);
    if (fsrcnnx) return `FSRCNNX ${fsrcnnx[1]}${fsrcnnx[2] ? " LineArt" : ""}`;
    const nnedi3 = /^nnedi3-nns(\d+)-/.exec(file);
    if (nnedi3) return `NNEDI3 ${nnedi3[1]}`;
  }
  return null;
}

/** Every file Smart can name, by the pack that downloads it. */
export const SMART_PACKS: Record<string, string[]> = {
  fsrcnnx: ["FSRCNNX_x2_16-0-4-1.glsl", "FSRCNNX_x2_8-0-4-1.glsl"],
  krig: ["KrigBilateral.glsl"],
  ssimsuperres: ["SSimSuperRes.glsl"],
  ssimdownscaler: ["SSimDownscaler.glsl"],
  nnedi3: ["nnedi3-nns256-win8x4.hook", "nnedi3-nns64-win8x4.hook", "nnedi3-nns32-win8x4.hook"],
  "anime-build": [
    "FSRCNNX_x2_8-0-4-1_LineArt.glsl",
    "adaptive-sharpen-anime-SD.glsl",
    "adaptive-sharpen-anime-720p.glsl",
    "adaptive-sharpen-anime-1080p.glsl",
    "adaptive-sharpen-anime-4K.glsl",
    "adaptive-sharpen-modern-SD.glsl",
    "adaptive-sharpen-modern-HD.glsl",
    "adaptive-sharpen-modern-1080p.glsl",
    "adaptive-sharpen-modern-4K.glsl",
    "Anime-Line-Thinner-SD.glsl",
    "Anime-Line-Thinner-HD.glsl",
    "Anime-Line-Thinner-FHD.glsl",
    "Anime-Line-Thinner-4K.glsl",
  ],
  anime4k: ["Anime4K_Restore_CNN_Soft_S.glsl"],
};

type Ref = [pack: string, file: string];

/**
 * The build's limits, with three differences. It also reads "720p" and "1080p"
 * out of the file name; a stream's name is not the file's, so only the picture
 * counts here. It calls a picture SD by its height alone, which hands a 720p
 * film in the cinema's shape (1280 by 536) the heaviest chain there is; here a
 * picture is SD only when it is small both ways. And DCI 4K (4096 wide) stays
 * 4K, where the build calls anything wider than 3840 8K. The long and the short
 * side are compared, so a picture on its side lands where the upright one does.
 */
export function smartTier(width: number, height: number): SmartTier | null {
  if (!(width > 0) || !(height > 0)) return null;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  if (short < 577 && long < 1100) return "SD";
  if (short <= 720 || long <= 1280) return "HD";
  if (short <= 1080 || long <= 1920) return "FHD";
  if (short < 1450) return "2K";
  if (long > 4096 || short > 2160) return "8K";
  return "4K";
}

export type SmartRest = "profile" | "external-player" | "rtx-vsr";

/**
 * Why Smart stands back although its switch is on. The Performance profile asks
 * for the lightest picture there is; another player takes no shader list from
 * here; and RTX Video Super Resolution enlarges the frame before a shader sees
 * it, so the tier would be read off a size that is no longer the picture's.
 */
export function smartRestReason(
  settings: { mpvQuality: string; playerExternalMpv: boolean; playerRtxVsr: boolean },
  windows: boolean,
): SmartRest | null {
  if (settings.mpvQuality === "performance") return "profile";
  if (settings.playerExternalMpv) return "external-player";
  if (settings.playerRtxVsr && windows) return "rtx-vsr";
  return null;
}

const BASE_LEVEL: Record<SmartStrength, number> = { max: 0, balanced: 1, light: 2 };

/** Strength is where Smart starts; each step the slow-GPU guard took comes on top. */
export function smartLevel(strength: SmartStrength, stepsDown: number): SmartLevel {
  const steps = Number.isFinite(stepsDown) ? Math.max(0, Math.floor(stepsDown)) : 0;
  return Math.min(4, (BASE_LEVEL[strength] ?? 1) + steps) as SmartLevel;
}

/** What the guard remembers a step under: the same GPU load, so the same answer. */
export function smartStepKey(anime: boolean, tier: SmartTier): string {
  return `${anime ? "anime" : "live"}:${tier}`;
}

const SHARPEN_SIZE: Record<Exclude<SmartTier, "8K">, [anime: string, live: string]> = {
  SD: ["SD", "SD"],
  HD: ["720p", "HD"],
  FHD: ["1080p", "1080p"],
  "2K": ["1080p", "1080p"],
  "4K": ["4K", "4K"],
};

const THINNER_SIZE: Record<Exclude<SmartTier, "8K">, string> = {
  SD: "SD",
  HD: "HD",
  FHD: "FHD",
  "2K": "FHD",
  "4K": "4K",
};

const FSRCNNX_16: Ref = ["fsrcnnx", "FSRCNNX_x2_16-0-4-1.glsl"];
const FSRCNNX_8: Ref = ["fsrcnnx", "FSRCNNX_x2_8-0-4-1.glsl"];
const LINE_ART: Ref = ["anime-build", "FSRCNNX_x2_8-0-4-1_LineArt.glsl"];
const NNEDI3_256: Ref = ["nnedi3", "nnedi3-nns256-win8x4.hook"];
const NNEDI3_64: Ref = ["nnedi3", "nnedi3-nns64-win8x4.hook"];
const NNEDI3_32: Ref = ["nnedi3", "nnedi3-nns32-win8x4.hook"];

/**
 * The upscaler of the full chain and the one a notch lighter. 4K has none.
 * The build gives anime SD a retuned FSRCNNX 16 whose file carries no license
 * text, so igv's original stands in for it. Above SD its pick for anime is the
 * line art FSRCNNX 8; that is the lighter one here, under igv's FSRCNNX 16.
 */
function upscalers(anime: boolean, tier: Exclude<SmartTier, "8K">): [Ref, Ref] | null {
  if (tier === "4K") return null;
  if (anime) return [FSRCNNX_16, tier === "SD" ? FSRCNNX_8 : LINE_ART];
  if (tier === "SD") return [NNEDI3_256, NNEDI3_64];
  if (tier === "HD") return [NNEDI3_64, NNEDI3_32];
  return [FSRCNNX_16, FSRCNNX_8];
}

function chainRefs(
  input: SmartPlanInput,
  tier: Exclude<SmartTier, "8K">,
  level: SmartLevel,
): Ref[] {
  const { anime } = input;
  if (level >= 4) return [];
  const [animeSize, liveSize] = SHARPEN_SIZE[tier];
  const sharpen: Ref[] = input.sharpen
    ? [
        [
          "anime-build",
          `adaptive-sharpen-${anime ? `anime-${animeSize}` : `modern-${liveSize}`}.glsl`,
        ],
      ]
    : [];
  if (level === 3) return sharpen;

  const refs: Ref[] = [];
  const upscaler = level <= 1 ? upscalers(anime, tier) : null;
  if (upscaler) refs.push(upscaler[level === 0 ? 0 : 1]);
  // 4K has nothing to upscale, so the chroma and detail passes go with the
  // upscaler; only the downscaler and the finishing passes are left.
  if (tier !== "4K") {
    refs.push(["krig", "KrigBilateral.glsl"]);
    if (upscaler) refs.push(["ssimsuperres", "SSimSuperRes.glsl"]);
  }
  if (level <= 1) refs.push(["ssimdownscaler", "SSimDownscaler.glsl"]);
  refs.push(...sharpen);
  if (anime) {
    refs.push(["anime4k", "Anime4K_Restore_CNN_Soft_S.glsl"]);
    if (input.lineThinner) {
      refs.push(["anime-build", `Anime-Line-Thinner-${THINNER_SIZE[tier]}.glsl`]);
    }
  }
  return refs;
}

const SCALERS: Record<string, string> = {
  scale: "spline64",
  cscale: "spline64",
  dscale: "spline64",
  "correct-downscaling": "yes",
  "dither-depth": "auto",
  dither: "fruit",
};

const ANIME_PROPS: Record<string, string> = {
  ...SCALERS,
  deband: "yes",
  "deband-iterations": "2",
  "deband-threshold": "40",
  "deband-range": "20",
  "deband-grain": "6",
};

const LIVE_PROPS: Record<string, string> = { ...SCALERS, deband: "no" };

function normDir(dir: string): string {
  return dir.replace(/\\/g, "/").replace(/\/+$/, "");
}

type Pick = { refs: Ref[]; anime4k: SmartPlan["anime4k"]; what: SmartWhat };

const NOTHING: Pick = { refs: [], anime4k: null, what: "none" };

/** What one level runs for this video, before the folders are looked at. */
function pick(input: SmartPlanInput, tier: Exclude<SmartTier, "8K">, level: SmartLevel): Pick {
  if (level >= 4) return NOTHING;
  if (input.anime && input.look === "stylized") {
    return level >= 2
      ? { refs: [], anime4k: "fast", what: "anime4k-fast" }
      : { refs: [], anime4k: "configured", what: "anime4k" };
  }
  const refs = chainRefs(input, tier, level);
  if (refs.length === 0) return NOTHING;
  const full = upscalers(input.anime, tier)?.[0];
  const used = refs.find(([, file]) => /^(FSRCNNX|nnedi3)/.test(file));
  const what: SmartWhat = used
    ? used[1] === full?.[1]
      ? "full"
      : "lighter"
    : level <= 1
      ? "full"
      : refs.every(([, file]) => file.startsWith("adaptive-sharpen-"))
        ? "sharpen"
        : "no-upscaler";
  return { refs, anime4k: null, what };
}

const samePick = (a: Pick, b: Pick) =>
  a.anime4k === b.anime4k &&
  a.refs.map(([, file]) => file).join() === b.refs.map(([, file]) => file).join();

export function smartPicturePlan(input: SmartPlanInput): SmartPlan {
  const tier = smartTier(input.width, input.height);
  const content: SmartContent = input.anime ? "anime" : "live";
  const idle: SmartPlan = {
    tier,
    content,
    level: input.level,
    chain: [],
    anime4k: null,
    props: {},
    missing: [],
    what: "none",
    stepDown: 0,
  };
  if (tier === null || tier === "8K") return idle;

  const now = pick(input, tier, input.level);
  // Nothing to run is nothing to set either: mpv keeps its own values.
  if (now.what === "none") return idle;
  let stepDown = 1;
  while (samePick(now, pick(input, tier, Math.min(4, input.level + stepDown) as SmartLevel))) {
    stepDown++;
  }

  const needed = now.anime4k ? ["anime4k"] : [...new Set(now.refs.map(([pack]) => pack))];
  const missing = needed.filter((pack) => !input.dirs[pack]);
  // mpv drops a shader it cannot open without a word, and half a chain is a
  // picture nobody chose.
  if (missing.length > 0) return { ...idle, missing };

  return {
    ...idle,
    chain: now.refs.map(([pack, file]) => `${normDir(input.dirs[pack] as string)}/${file}`),
    anime4k: now.anime4k,
    props: { ...(input.anime ? ANIME_PROPS : LIVE_PROPS) },
    what: now.what,
    stepDown,
  };
}

/** Advanced (mpv.conf) and the mpv dials promise that the user's value wins. */
export function withoutUserKeys(
  props: Record<string, string>,
  userKeys: ReadonlySet<string>,
): Record<string, string> {
  return Object.fromEntries(Object.entries(props).filter(([key]) => !userKeys.has(key)));
}

/** One look at mpv while a chain runs: wall clock, playback position and dropped frames. */
export type SmartGuardSample = {
  at: number;
  pos: number;
  /** Frames the video output was too late for. */
  drops: number;
  /** Frames the decoder gave up on; they say nothing about a shader. */
  decoderDrops?: number;
};
export type SmartGuardState = { samples: SmartGuardSample[]; slowWindows: number };

/**
 * When a chain counts as too heavy for the graphics card. The share is a first
 * value, not a measured one: one frame in twenty lost is what a viewer starts
 * to see as stutter. Two windows have to fail in a row, because the first time
 * a chain runs mpv compiles it and loses frames that say nothing about speed.
 */
export const SMART_GUARD = {
  settleMs: 4000,
  sampleMs: 2000,
  /** After a clean window: the load can still change, with the window's size or a hot laptop. */
  restMs: 15000,
  windowSec: 8,
  dropShare: 0.05,
  slowWindows: 2,
} as const;

export const SMART_GUARD_START: SmartGuardState = { samples: [], slowWindows: 0 };

/**
 * Takes one more sample and says how to go on: keep looking, rest because the
 * chain keeps up, or step down. A sample that cannot be read, a seek, a pause
 * and a frame the decoder lost break the window: frames lost there are not the
 * chain's.
 */
export function smartGuardStep(
  state: SmartGuardState,
  sample: SmartGuardSample | null,
  fps: number | null,
): { state: SmartGuardState; action: "continue" | "rest" | "step-down" } {
  if (!sample || fps === null || !(fps > 0)) {
    return { state: { ...state, samples: [] }, action: "continue" };
  }
  const last = state.samples.at(-1);
  if (last) {
    const wall = sample.at - last.at;
    const played = sample.pos - last.pos;
    if (sample.drops < last.drops || Math.abs(played - wall) > 1) {
      return { state: { ...state, samples: [sample] }, action: "continue" };
    }
    if ((sample.decoderDrops ?? 0) !== (last.decoderDrops ?? 0)) {
      return { state: { ...state, samples: [sample] }, action: "continue" };
    }
  }
  const samples = [...state.samples, sample];
  const span = sample.at - samples[0].at;
  if (span < SMART_GUARD.windowSec) return { state: { ...state, samples }, action: "continue" };
  const share = (sample.drops - samples[0].drops) / (fps * span);
  if (share <= SMART_GUARD.dropShare) return { state: SMART_GUARD_START, action: "rest" };
  const slowWindows = state.slowWindows + 1;
  if (slowWindows >= SMART_GUARD.slowWindows) {
    return { state: SMART_GUARD_START, action: "step-down" };
  }
  return { state: { samples: [sample], slowWindows }, action: "continue" };
}
