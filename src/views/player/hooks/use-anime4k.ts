import { useEffect, type RefObject } from "react";
import type { PlayerBridge } from "@/lib/player/bridge";
import { anime4kChain, type Anime4kMode, type Anime4kTier } from "@/lib/player/anime4k-modes";
import { metaIsAnime } from "@/lib/player/anime-src";
import { mpvExtraOptionKeys } from "@/lib/player/mpv-tuning";
import { isWindowsDesktop } from "@/lib/platform";
import {
  shaderCompanionProps,
  splitShaderChainAroundUpscaler,
  tonemapShaderChain,
} from "@/lib/player/shader-chain";
import {
  smartLevel,
  smartPicturePlan,
  smartRestReason,
  smartStepKey,
  smartTier,
  withoutUserKeys,
  type SmartPlan,
} from "@/lib/player/smart-picture";
import { applySmartPictureProps, noteSmartPictureChain } from "@/lib/player/smart-picture-props";
import { setSmartPictureStatus } from "@/lib/player/smart-picture-status";
import { useSettings, type Settings } from "@/lib/settings";
import type { PlayerSrc } from "@/lib/view";

export type Anime4kChoice = "auto" | "off" | Anime4kMode;

/** Anime4K may run for this title: enabled, and either unrestricted or actually anime. */
export function anime4kWantedFor(settings: Settings, src: PlayerSrc): boolean {
  return (
    settings.playerAnime4k &&
    (!settings.playerAnime4kAnimeOnly || !!src.isAnime || metaIsAnime(src.meta))
  );
}

type Anime4kDims = { srcWidth: number; displayWidth: number };
type VideoSize = { width: number; height: number };

/** Smart picture is in charge of the chain: switched on, and nothing makes it rest. */
export function smartPictureOn(settings: Settings): boolean {
  return settings.playerSmartPicture && smartRestReason(settings, isWindowsDesktop()) === null;
}

/** What Smart picks for this title, or null while the manual choices are in charge. */
export function smartPlanFor(
  settings: Settings,
  src: PlayerSrc,
  c: Anime4kChoice,
  size?: VideoSize,
): SmartPlan | null {
  if (!smartPictureOn(settings)) return null;
  const anime = !!src.isAnime || metaIsAnime(src.meta);
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const tier = smartTier(width, height);
  const steps = tier ? (settings.playerSmartStepDown?.[smartStepKey(anime, tier)] ?? 0) : 0;
  return smartPicturePlan({
    anime,
    width,
    height,
    look: settings.playerSmartLook,
    // Off in the player's menu is off for this title, whatever Smart would pick.
    level: c === "off" ? 4 : smartLevel(settings.playerSmartStrength, steps),
    sharpen: settings.playerSmartSharpen,
    lineThinner: settings.playerSmartLineThinner,
    dirs: settings.playerSmartDirs ?? {},
  });
}

/** Properties Smart sets next to its chain, minus every key the user set themself. */
export function smartPropsFor(settings: Settings, plan: SmartPlan | null): Record<string, string> {
  if (!plan) return {};
  const own = mpvExtraOptionKeys(settings.mpvExtraOptions);
  for (const [key, value] of Object.entries(settings.mpvTweaks ?? {})) {
    if (value !== "" && value != null) own.add(key.toLowerCase());
  }
  return withoutUserKeys(plan.props, own);
}

const SECONDARY_TO_PRIMARY: Partial<Record<Anime4kMode, Anime4kMode>> = {
  AA: "A",
  BB: "B",
  CA: "C",
};

/**
 * Pixel width the video is actually presented at. mpv's `dwidth` already
 * accounts for window size, panscan and aspect overrides, so it is the right
 * target to compare the source against. The screen width is only a fallback
 * before mpv has reported a display size.
 */
function displayWidthPx(fallbackVideoWidth: number): number {
  if (fallbackVideoWidth > 0) return fallbackVideoWidth;
  if (typeof window === "undefined") return 0;
  const dpr = window.devicePixelRatio || 1;
  return Math.round((window.screen?.width ?? window.innerWidth ?? 0) * dpr);
}

/**
 * Drops the second restore pass when the window cannot show the extra detail.
 * It compares the native source against the presented size, so fullscreen
 * playback on a display the size of the source keeps the requested mode
 * instead of being silently downgraded.
 */
function gatedMode(mode: Anime4kMode, dims?: Anime4kDims): Anime4kMode {
  if (!dims) return mode;
  const { srcWidth, displayWidth } = dims;
  if (srcWidth <= 0 || displayWidth <= 0) return mode;
  // Only step down when the source already fills the target: there is no
  // headroom left for a doubler to resolve anything into.
  if (srcWidth >= displayWidth) return SECONDARY_TO_PRIMARY[mode] ?? mode;
  return mode;
}

function gatedTier(settings: Settings): Anime4kTier {
  if (settings.mpvQuality === "performance") return "fast";
  return settings.playerAnime4kTier as Anime4kTier;
}

export function anime4kShadersFor(
  settings: Settings,
  src: PlayerSrc,
  c: Anime4kChoice,
  dims?: Anime4kDims,
): string[] {
  if (c === "off" || !anime4kWantedFor(settings, src)) return [];
  const tier = gatedTier(settings);
  if (c === "auto") {
    return anime4kChain(
      settings.playerAnime4kFolder,
      gatedMode(settings.playerAnime4kMode as Anime4kMode, dims),
      tier,
    );
  }
  return anime4kChain(settings.playerAnime4kFolder, gatedMode(c, dims), tier);
}

/**
 * Full `glsl-shaders` chain for the current configuration. Also used at mpv
 * start so the first frames render with the same chain the runtime effect
 * would apply.
 */
export function fullShaderChain(
  settings: Settings,
  src: PlayerSrc,
  choice: Anime4kChoice,
  dims?: Anime4kDims,
  size?: VideoSize,
  known?: SmartPlan | null,
  sourceGamma?: string,
): string[] {
  const custom = (settings.customGlslShaders || [])
    .filter((s) => s.enabled && s.path?.trim())
    .map((s) => s.path.replace(/\\/g, "/"));
  const plan = known === undefined ? smartPlanFor(settings, src, choice, size) : known;
  if (plan) {
    const picked = plan.anime4k
      ? anime4kChain(
          settings.playerSmartDirs?.anime4k ?? "",
          gatedMode(settings.playerAnime4kMode as Anime4kMode, dims),
          plan.anime4k === "fast" ? "fast" : gatedTier(settings),
        )
      : plan.chain;
    return [...picked, ...tonemapShaderChain(settings, sourceGamma), ...custom];
  }
  const { before, after } = splitShaderChainAroundUpscaler(settings, sourceGamma);
  return [...before, ...anime4kShadersFor(settings, src, choice, dims), ...after, ...custom];
}

export function useAnime4k(
  bridgeRef: RefObject<PlayerBridge | null>,
  srcKey: string,
  src: PlayerSrc,
  videoWidth = 0,
  videoSourceWidth = 0,
  bridgeReady = true,
  sourceGamma?: string,
  videoSourceHeight = 0,
  firstFrameReady = false,
) {
  const { settings, update } = useSettings();
  const choice = (settings.playerAnime4kOverride as Anime4kChoice) || "auto";
  const size: VideoSize = { width: videoSourceWidth, height: videoSourceHeight };
  const smart = smartPlanFor(settings, src, choice, size);
  const wanted = smart ? true : anime4kWantedFor(settings, src);
  const available = smart ? true : !!settings.playerAnime4kFolder && wanted;
  const dims: Anime4kDims = {
    srcWidth: videoSourceWidth,
    displayWidth: displayWidthPx(videoWidth),
  };
  // Depend on the resulting configuration so clock ticks and unrelated settings
  // don't recompile shaders, while folder, quality and override changes do.
  // Anime4K restores and upscales on its own, so the catalog shaders that feed
  // an upscale run in front of it and only finishers (sharpen, tonemap) follow.
  const shaderConfig = JSON.stringify({
    chain: fullShaderChain(settings, src, choice, dims, size, smart, sourceGamma),
    props: shaderCompanionProps(settings, sourceGamma),
    smartProps: smartPropsFor(settings, smart),
    smart: !!smart,
  });
  // mpv can be started anew for a file of the size the last one had; nothing
  // in the configuration changes then, and the new mpv would stay without a
  // chain. Its first frame is the sign to hand the chain over once more.
  const smartFrame = smart ? firstFrameReady : false;

  useEffect(() => {
    if (!bridgeReady) return;
    const { chain, props, smartProps, smart } = JSON.parse(shaderConfig) as {
      chain: string[];
      props: Record<string, string>;
      smartProps: Record<string, string>;
      smart: boolean;
    };
    bridgeRef.current?.setAnime4kShaders(chain);
    bridgeRef.current?.setShaderProps?.(props);
    // Only an mpv of this window can be asked what it held before; the values
    // it gets back are kept outside this hook, because that mpv outlives it.
    if (!bridgeRef.current?.readProp) return;
    noteSmartPictureChain(smart && chain.length > 0);
    // A shader the user switched on by hand brings its own values.
    const own = Object.entries(smartProps).filter(([name]) => !(name in props));
    void applySmartPictureProps(Object.fromEntries(own));
  }, [bridgeRef, bridgeReady, srcKey, shaderConfig, smartFrame]);

  const smartStatus = smart ? JSON.stringify(smart) : "";
  useEffect(() => {
    setSmartPictureStatus(smartStatus ? (JSON.parse(smartStatus) as SmartPlan) : null);
    return () => setSmartPictureStatus(null);
  }, [smartStatus]);

  // A menu choice applies to the title being watched; the next title starts from
  // the configured default instead of inheriting the last selection.
  useEffect(() => () => update({ playerAnime4kOverride: "auto" }), [update]);

  const setMode = (c: string) => {
    update({ playerAnime4kOverride: c });
  };

  const displayMode: Anime4kChoice = smart
    ? choice === "off"
      ? "off"
      : "auto"
    : !wanted
      ? "off"
      : choice === "auto"
        ? (settings.playerAnime4kMode as Anime4kMode)
        : choice;

  return { mode: displayMode, setMode, available };
}
