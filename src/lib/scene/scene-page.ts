import { createContext, useEffect, useLayoutEffect, type RefObject } from "react";
import type { useSettings } from "@/lib/settings";
import { isTvBuild } from "@/lib/platform";
import { supportsSceneCss } from "./theme-css";
import { getThemeById } from "@/lib/theme";
import type { CustomTheme } from "@/lib/custom-themes";
import { freezeSceneBackdrop } from "./scene-backdrop";

// When the sidebar replaces a root, the old page can retain its data
// while its WebGL context is passed to the next catalog.
export const SuspendScene = createContext(false);

export function sceneHomeEnabled() {
  return (
    import.meta.env.HARBOR_TV &&
    isTvBuild() &&
    (new URLSearchParams(location.search).get("sceneHome") ?? import.meta.env.VITE_TV_SCENE) !== "0"
  );
}

export function supportsSceneTheme(settings: ReturnType<typeof useSettings>["settings"]) {
  const theme = getThemeById(settings.theme.preset) as CustomTheme | null;
  return !(
    !supportsSceneCss(theme?.css) ||
    theme?.html ||
    theme?.js ||
    !supportsSceneCss(settings.customCss) ||
    settings.customJs ||
    settings.customHtml ||
    document.dir === "rtl"
  );
}

// A component's local revision starts over after leaving a tab. Resolve
// the same style inputs across mounts, without embedding raw CSS in DOM
// attributes or in every poster's texture key.
const appearances: {
  appearance: string;
  tokens?: CustomTheme["tokens"];
  presetCss?: string;
  customCss?: string;
  key: string;
}[] = [];
let serial = 0;
export function sceneThemeKey(
  settings: Parameters<typeof supportsSceneTheme>[0],
  appearance: string,
) {
  const preset = getThemeById(settings.theme.preset);
  const presetCss = preset?.css;
  const tokens = preset?.tokens;
  const { customCss } = settings;
  const hit = appearances.find(
    (entry) =>
      entry.appearance === appearance &&
      entry.tokens === tokens &&
      entry.presetCss === presetCss &&
      entry.customCss === customCss,
  );
  if (hit) return hit.key;
  const key = String(++serial);
  if (appearances.length >= 4) appearances.shift();
  appearances.push({ appearance, tokens, presetCss, customCss, key });
  return key;
}

// Inserting a new first child after layout restyles the entire page on
// older Blink. Reserve the canvas host during React's initial commit. The
// scroll scene takes ownership only when it has something to draw.
function reserveScenePort(
  page: HTMLElement | null,
  settings: Parameters<typeof supportsSceneTheme>[0],
) {
  if (
    !sceneHomeEnabled() ||
    !page?.matches("[data-catalog-page],[data-bp-detail-scroll]") ||
    page.firstElementChild?.matches("[data-scene-reserved],[data-scene-scroll]") ||
    !supportsSceneTheme(settings)
  )
    return;
  const port = document.createElement("div");
  port.dataset.sceneReserved = "";
  port.hidden = true;
  page.prepend(port);
  return () => {
    if (port.hasAttribute("data-scene-reserved")) port.remove();
  };
}

// Reserve the canvas slot before the first layout. The catalog scene takes
// ownership of it once it has something to draw.
export function useScenePort(
  ref: RefObject<HTMLElement | null>,
  settings: Parameters<typeof supportsSceneTheme>[0],
  { active = true, key }: { active?: boolean; key?: string } = {},
) {
  useLayoutEffect(() => {
    if (active) return reserveScenePort(ref.current, settings);
  }, [
    ref,
    active,
    key,
    settings.theme,
    settings.customCss,
    settings.customHtml,
    settings.customJs,
  ]);
}

// Blur one still of the page behind an overlay instead of reblurring the
// live canvas on every frame the overlay scrolls.
export function useFrozenBackdrop(
  ref: RefObject<HTMLElement | null>,
  settings: Parameters<typeof supportsSceneTheme>[0],
  active: boolean,
) {
  useEffect(() => {
    if (!active || !sceneHomeEnabled() || !supportsSceneTheme(settings)) return;
    if (ref.current) return freezeSceneBackdrop(ref.current);
  }, [ref, active, settings.theme, settings.customCss, settings.customHtml, settings.customJs]);
}
