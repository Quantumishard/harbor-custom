/** Conservative classification: a grayscale-only model must not erase color.
 * Sample more detail than the original 64px detector. Mild paper tint can
 * safely use a color model; the cost of a false monochrome is much worse. */
export function hasPageChroma(data: ArrayLike<number>): boolean {
  let weak = 0,
    strong = 0,
    subtle = 0,
    total = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const hi = Math.max(data[i], data[i + 1], data[i + 2]);
    const lo = Math.min(data[i], data[i + 1], data[i + 2]);
    const chroma = hi - lo;
    total++;
    if (chroma >= 8) subtle++;
    if (chroma >= 16) weak++;
    if (chroma >= 32) strong++;
  }
  return total === 0 || subtle >= total * 0.03 || weak >= total * 0.005 || strong >= total * 0.001;
}

export function isColorBitmap(bitmap: ImageBitmap): boolean {
  const canvas = new OffscreenCanvas(128, 128);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return true;
  context.drawImage(bitmap, 0, 0, 128, 128);
  return hasPageChroma(context.getImageData(0, 0, 128, 128).data);
}

export async function isColorPage(blob: Blob): Promise<boolean> {
  const bitmap = await createImageBitmap(blob);
  try {
    return isColorBitmap(bitmap);
  } finally {
    bitmap.close();
  }
}

export type MangaPageType = "color" | "smooth" | "mono";
const TILE = 12;
const GRID = 16;

/** Inspect unscaled patches: reducing a screentone to a thumbnail makes it
 * indistinguishable from smooth gray. Require substantial smooth midtones
 * and predominantly smooth rather than repeating contrast before routing a monochrome page to Fast. */
export function hasSmoothMonochromeShading(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
): boolean {
  let smooth = 0,
    textured = 0,
    total = 0;
  const gray = (x: number, y: number) => pixels[(y * width + x) * 4];
  for (let top = 0; top + TILE <= height; top += TILE) {
    for (let left = 0; left + TILE <= width; left += TILE) {
      let min = 255,
        max = 0,
        mid = 0,
        opaque = 0,
        reversals = 0;
      for (let y = top; y < top + TILE; y++) {
        for (let x = left; x < left + TILE; x++) {
          const v = gray(x, y);
          if (pixels[(y * width + x) * 4 + 3] < 128) continue;
          opaque++;
          min = Math.min(min, v);
          max = Math.max(max, v);
          if (v >= 30 && v <= 225) mid++;
          if (x > left && x < left + TILE - 1) {
            const a = v - gray(x - 1, y),
              b = gray(x + 1, y) - v;
            if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) >= 12) reversals++;
          }
          if (y > top && y < top + TILE - 1) {
            const a = v - gray(x, y - 1),
              b = gray(x, y + 1) - v;
            if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) >= 12) reversals++;
          }
        }
      }
      if (opaque < TILE * TILE * 0.95) continue;
      total++;
      if (mid >= opaque * 0.9 && max - min <= 18) smooth++;
      if (reversals >= opaque * 0.1) textured++;
    }
  }
  return (
    total >= 16 && smooth >= total * 0.12 && textured < total * 0.2 && smooth >= textured * 2.5
  );
}

export function classifyMangaBitmap(bitmap: ImageBitmap): MangaPageType {
  if (isColorBitmap(bitmap)) return "color";
  if (bitmap.width < TILE || bitmap.height < TILE) return "mono";
  const canvas = new OffscreenCanvas(TILE * GRID, TILE * GRID);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "mono";
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const sx = Math.round(((bitmap.width - TILE) * x) / (GRID - 1));
      const sy = Math.round(((bitmap.height - TILE) * y) / (GRID - 1));
      ctx.drawImage(bitmap, sx, sy, TILE, TILE, x * TILE, y * TILE, TILE, TILE);
    }
  }
  return hasSmoothMonochromeShading(
    ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    canvas.width,
    canvas.height,
  )
    ? "smooth"
    : "mono";
}

export async function classifyMangaPage(blob: Blob): Promise<MangaPageType> {
  const bitmap = await createImageBitmap(blob);
  try {
    return classifyMangaBitmap(bitmap);
  } finally {
    bitmap.close();
  }
}
