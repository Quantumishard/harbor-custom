import { useEffect, useRef, useState } from "react";
import { subscribeCustomThemes, type CustomTheme } from "@/lib/custom-themes";
import { isTvBuild } from "@/lib/platform";
import { useSettings } from "@/lib/settings";
import { getThemeById } from "@/lib/theme";

// The experimental engines share Harbor's navigation and theme gates.
export function PosterScene() {
  if (!import.meta.env.HARBOR_TV || !isTvBuild()) return null;
  const query = new URLSearchParams(location.search);
  const lightning = query.get("lightningHome") === "1";
  if (!lightning && query.get("posterScene") !== "1") return null;
  return <ThemedScene lightning={lightning} />;
}

function ThemedScene({ lightning }: { lightning: boolean }) {
  const { settings } = useSettings();
  const [, update] = useState(0);
  useEffect(() => subscribeCustomThemes(() => update((n) => n + 1)), []);
  const theme = getThemeById(settings.theme.preset) as CustomTheme | null;
  // An arbitrary selector or script can move or mask the image independently
  // of its box. Let the browser own the entire card in that case.
  if (
    theme?.css ||
    theme?.html ||
    theme?.js ||
    settings.customCss ||
    settings.customJs ||
    settings.customHtml
  )
    return null;
  return <Surface key={settings.theme.preset} lightning={lightning} />;
}

function Surface({ lightning }: { lightning: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || !import.meta.env.HARBOR_TV) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    const mount = lightning
      ? import("@/lib/lightning-shelves").then((m) => m.mountLightningShelves)
      : import("@/lib/poster-scene").then((m) => m.mountPosterScene);
    void mount
      .then(async (start) => {
        if (cancelled) return;
        const cleanup = await start(el);
        if (cancelled) cleanup?.();
        else dispose = cleanup;
      })
      .catch((error: unknown) => {
        console.warn("Home renderer unavailable", error);
      });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [lightning]);
  return (
    <div
      aria-hidden
      ref={host}
      data-poster-scene
      className={
        lightning
          ? "absolute inset-0 pointer-events-none"
          : "absolute inset-0 pointer-events-none overflow-hidden"
      }
    />
  );
}
