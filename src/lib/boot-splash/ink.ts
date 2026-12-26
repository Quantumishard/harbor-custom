/**
 * How a logo is painted: its color as CSS, the pixel that color paints (one color written two
 * ways, rgba and oklab, compares equal there), that color's alpha, the element's own opacity, and
 * its glow (its CSS filter, empty without one).
 */
export type Ink = { color: string; pixel: string; alpha: number; opacity: number; glow: string };

export type Painter = (color: string) => ArrayLike<number> | null;

export function readInk(
  element: Element,
  styleOf: (element: Element) => { color: string; opacity: string; filter?: string },
  paint: Painter,
): Ink {
  const style = styleOf(element);
  const shown = Number.parseFloat(style.opacity);
  const opacity = shown >= 0 && shown <= 1 ? shown : 1;
  const glow = !style.filter || style.filter === "none" ? "" : style.filter;
  let rgba: ArrayLike<number> | null = null;
  try {
    rgba = paint(style.color);
  } catch {
    // No canvas: colors are compared as written.
  }
  if (!rgba) return { color: style.color, pixel: style.color, alpha: 1, opacity, glow };
  return {
    color: style.color,
    pixel: Array.from(rgba).join(","),
    alpha: rgba[3] / 255,
    opacity,
    glow,
  };
}

const UNSET = "#010203";

/**
 * Paints a color into one pixel of a canvas made on first use; null without a canvas or for a
 * color the canvas does not know.
 */
export function canvasPainter(doc: Document): Painter {
  let context: CanvasRenderingContext2D | null | undefined;
  return (color) => {
    if (context === undefined) {
      const canvas = doc.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      context = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!context) return null;
    // A canvas keeps its old fillStyle when it does not know the color.
    context.fillStyle = UNSET;
    context.fillStyle = color;
    if (context.fillStyle === UNSET && color !== UNSET) return null;
    context.clearRect(0, 0, 1, 1);
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data;
  };
}
