import { useLayoutEffect, useRef } from "react";
import { backgroundLayers, paintBackground, resolveAlphaStops } from "@/lib/scene/css-gradient";

type GradientCache = Map<string, HTMLCanvasElement>;
const caches = new WeakMap<object, GradientCache>();

export function gradientCache(theme: object) {
  let cache = caches.get(theme);
  if (!cache) caches.set(theme, (cache = new Map()));
  return cache;
}

// Soft, full-screen gradients contain no fine image detail. Resolve the real
// CSS stops once and retain a small texture for subsequent opacity changes.
export function CssGradientLayer({
  background,
  cache,
  className,
  opacity,
  stacked = true,
}: {
  background: string;
  cache: GradientCache;
  className: string;
  opacity?: number;
  stacked?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const layer = ref.current;
    if (!layer) return;
    let source = cache.get(background);
    if (!source || source.isConnected) {
      if (
        background.includes("color-mix(") &&
        !CSS.supports("color", "color-mix(in oklab, red, blue)")
      ) {
        const colors = new Map<string, string>();
        layer.style.background = resolveAlphaStops(background, (token) => {
          let color = colors.get(token);
          if (!color) {
            layer.style.color = token;
            color = getComputedStyle(layer).color;
            colors.set(token, color);
          }
          return color;
        });
        layer.style.removeProperty("color");
      } else layer.style.background = background;
      try {
        const computed = getComputedStyle(layer).backgroundImage;
        if (!computed || computed === "none") return;
        const canvas = document.createElement("canvas");
        canvas.width = 384;
        canvas.height = 216;
        canvas.style.cssText = "width:100%;height:100%;display:block";
        const c = canvas.getContext("2d");
        if (!c) return;
        const path = new Path2D();
        path.rect(0, 0, canvas.width, canvas.height);
        paintBackground(c, backgroundLayers(computed, canvas.width, canvas.height), path);
        if (!source) {
          if (cache.size >= 8) cache.delete(cache.keys().next().value!);
          cache.set(background, canvas);
        }
        source = canvas;
      } catch {
        // Retain the CSS layer for unsupported gradients.
        return;
      }
    }
    // Reparent the retained texture instead of making another canvas
    // backing store and copying every pixel during the page commit.
    layer.style.removeProperty("background");
    layer.append(source);
    return () => source.remove();
  }, [background, cache]);
  return (
    <span
      ref={ref}
      data-css-gradient={stacked ? "" : undefined}
      aria-hidden
      className={className}
      style={{ opacity, willChange: stacked ? "opacity" : undefined }}
    />
  );
}

// A canvas per gradient can promote several full-screen GPU layers on LG.
// Keep CSS responsible for transitions. Once settled, combine the authored
// gradients in paint order and leave artwork and video free to animate.
export function CssGradientStack({ cache, revision }: { cache: GradientCache; revision: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current,
      host = canvas?.parentElement;
    if (!canvas || !host) return;
    function combine(canvas: HTMLCanvasElement, host: HTMLElement) {
      const origin = host.getBoundingClientRect();
      if (!origin.width || !origin.height) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const sx = canvas.width / origin.width,
        sy = canvas.height / origin.height;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      try {
        for (const layer of host.querySelectorAll<HTMLElement>("[data-css-gradient]")) {
          const style = getComputedStyle(layer);
          const opacity = Number(style.opacity);
          if (!opacity) continue;
          const r = layer.getBoundingClientRect();
          const x = (r.left - origin.left) * sx,
            y = (r.top - origin.top) * sy,
            w = r.width * sx,
            h = r.height * sy;
          if (!w || !h) return;
          ctx.globalAlpha = opacity;
          const texture = layer.firstElementChild;
          if (texture instanceof HTMLCanvasElement) ctx.drawImage(texture, x, y, w, h);
          else {
            const layers = backgroundLayers(style.backgroundImage, w, h);
            if (!layers.length) return;
            const path = new Path2D();
            path.rect(x, y, w, h);
            paintBackground(ctx, layers, path, x, y, w, h);
          }
        }
        host.dataset.gradientReady = "";
      } catch {
        // Keep the source layers for CSS outside the supported subset.
      }
    }
    const timer = window.setTimeout(() => combine(canvas, host), 680);
    return () => {
      window.clearTimeout(timer);
      delete host.dataset.gradientReady;
    };
  }, [cache, revision]);
  return (
    <canvas
      ref={ref}
      aria-hidden
      data-css-stack
      className="absolute inset-0 h-full w-full"
      width={480}
      height={270}
    />
  );
}
