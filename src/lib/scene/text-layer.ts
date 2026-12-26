import type { CSSProperties } from "react";
import type { SceneProps } from "./jsx-runtime";

type Layer = NonNullable<SceneProps["textLayer"]>;

// Resolve CSS variables and calc() in the surface's own theme scope. Positions
// and text are excluded so every cell in a rail can reuse one style read.
function resolveInk(host: HTMLElement, classes: string, style: CSSProperties, width: number) {
  const probe = document.createElement("span");
  probe.className = classes;
  Object.assign(probe.style, style, {
    visibility: "hidden",
    position: "absolute",
    width: width + "px",
  });
  host.append(probe);
  try {
    const css = getComputedStyle(probe);
    return {
      font: [css.fontWeight, css.fontSize, css.fontFamily].join(" "),
      size: parseFloat(css.fontSize),
      spacing: parseFloat(css.letterSpacing) || 0,
      fill: css.color,
      stroke: css.webkitTextStrokeColor,
      rim: parseFloat(css.webkitTextStrokeWidth) || 0,
    };
  } finally {
    probe.remove();
  }
}

export function textMeasurements() {
  return {
    inks: new Map<string, ReturnType<typeof resolveInk>>(),
    colors: new Map<string, string>(),
  };
}

export function textLayers(host: HTMLElement, { inks, colors } = textMeasurements()) {
  return (classes: string, style: CSSProperties, layer: Layer) => {
    const { insetInlineStart, ...shared } = style;
    const key = JSON.stringify([classes, shared, layer.width]);
    let ink = inks.get(key);
    if (!ink) {
      ink = resolveInk(host, classes, shared, layer.width);
      inks.set(key, ink);
    }
    const runs = layer.runs.map((run) => {
      const token = run.color?.match(/^var\((--[\w-]+)\)$/);
      if (!token) return run;
      const name = token[1];
      let color = colors.get(name);
      if (color === undefined) {
        color = getComputedStyle(host).getPropertyValue(name).trim();
        colors.set(name, color);
      }
      return { ...run, color: color || undefined };
    });
    return textTexture(ink, { ...layer, runs }, insetInlineStart);
  };
}

// Let the renderer own the pixels and evict them with other artwork.
// A miss can recreate them from resolved paint values without keeping
// a canvas, a CSS probe or the outgoing page alive.
function textTexture(
  ink: ReturnType<typeof resolveInk>,
  { width, height, runs, mask, maxWidth }: Layer,
  insetInlineStart: CSSProperties["insetInlineStart"],
) {
  return {
    key:
      "harbor-text:" + JSON.stringify([ink, width, height, runs, mask, maxWidth, insetInlineStart]),
    src() {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const c = canvas.getContext("2d")!;
      c.font = ink.font;
      c.textBaseline = "middle";
      c.lineWidth = ink.rim;
      c.strokeStyle = ink.stroke;
      const start = parseFloat(String(insetInlineStart)) || 0;
      const left = String(insetInlineStart).endsWith("%") ? (width * start) / 100 : start;
      const measured = runs.reduce(
        (sum, run) =>
          sum + c.measureText(run.value).width + (run.offsetEm ?? 0) * ink.size + ink.spacing,
        0,
      );
      c.save();
      c.translate(left, 0);
      c.scale(Math.min(1, (width * maxWidth) / Math.max(1, measured)), 1);
      let x = 0;
      for (const run of runs) {
        x += (run.offsetEm ?? 0) * ink.size;
        c.fillStyle = run.color ?? ink.fill;
        c.fillText(run.value, x, height / 2);
        if (ink.rim) c.strokeText(run.value, x, height / 2);
        x += c.measureText(run.value).width + ink.spacing;
      }
      c.restore();
      if (mask.length) {
        const fade = c.createLinearGradient(0, 0, width, 0);
        for (const [offset, color] of mask) fade.addColorStop(offset / 100, color);
        c.globalCompositeOperation = "destination-in";
        c.fillStyle = fade;
        c.fillRect(0, 0, width, height);
      }
      return canvas;
    },
  };
}

// Yoga needs the dimensions during reconciliation. The renderer can share
// identical labels and recreate evicted pixels without retaining a canvas.
export function labelTexture(
  value: string,
  style: CSSProperties,
  width: number,
  measure: Pick<CanvasRenderingContext2D, "font" | "measureText">,
) {
  const size = Number(style.fontSize) || 16;
  const font = [style.fontWeight || 500, size + "px", style.fontFamily || "sans-serif"].join(" ");
  const fill = style.color || "white";
  const left = Number(style.paddingLeft) || 0;
  const right = Number(style.paddingRight) || 0;
  const top = Number(style.paddingTop) || 0;
  const bottom = Number(style.paddingBottom) || 0;
  measure.font = font;
  const w = Math.min(width, Math.ceil(measure.measureText(value).width + left + right) + 4);
  const h = Math.ceil(size * 1.45 + top + bottom);
  const y = (h + top - bottom) / 2;
  const max = Math.max(0, w - left - right);
  return {
    w,
    h,
    props: {
      key: "harbor-label:" + JSON.stringify([value, font, fill, w, h, left, y, max]),
      src() {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const c = canvas.getContext("2d")!;
        c.font = font;
        c.fillStyle = fill;
        c.textBaseline = "middle";
        c.fillText(value, left, y, max);
        return canvas;
      },
    },
  };
}
