/** Fractions of the source page removed at its four edges. */
export type BorderCrop = { left: number; top: number; right: number; bottom: number };
export type PageBorderCrop = { crop: BorderCrop; sourceWidth: number; sourceHeight: number };

/** Conservative scan-margin detection: a border must be neutral, contiguous
 * and blank across the entire line. Never erase an isolated dark mark. */
export function detectBlankBorders(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  preserveVerticalGaps = false,
): BorderCrop | null {
  if (width < 48 || height < 48 || rgba.length !== width * height * 4) return null;
  function pixel(x: number, y: number): number {
    const i = (y * width + x) * 4;
    if (rgba[i + 3] < 8) return 1;
    const lo = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    const hi = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
    return lo >= 238 && hi - lo <= 12 ? 1 : hi <= 18 ? -1 : 0;
  }
  function side(horizontal: boolean, reverse: boolean) {
    const axis = horizontal ? height : width;
    const cross = horizontal ? width : height;
    const at = (line: number, p: number) => {
      const v = reverse ? axis - 1 - line : line;
      return horizontal ? pixel(p, v) : pixel(v, p);
    };
    const kind = at(0, Math.floor(cross / 2));
    if (kind === 0) return 0;
    const max = Math.floor(axis * 0.12);
    const minimum = Math.max(6, Math.ceil(axis * 0.008));
    const safety = Math.max(2, Math.ceil(axis * 0.002));
    for (let line = 0; line <= max; line++) {
      for (let p = 0; p < cross; p++) {
        if (at(line, p) !== kind) {
          return line >= minimum ? Math.max(0, line - safety) / axis : 0;
        }
      }
    }
    // A very broad blank area may be intentional art, not a scan margin.
    return 0;
  }
  const keepRows = preserveVerticalGaps || height / width > 2.25;
  const crop = {
    left: side(false, false),
    right: side(false, true),
    top: keepRows ? 0 : side(true, false),
    bottom: keepRows ? 0 : side(true, true),
  };
  return Object.values(crop).some((n) => n > 0) ? crop : null;
}

export function cropPixels(width: number, height: number, crop: BorderCrop) {
  const x = Math.round(width * crop.left),
    y = Math.round(height * crop.top);
  return {
    x,
    y,
    width: Math.max(1, width - x - Math.round(width * crop.right)),
    height: Math.max(1, height - y - Math.round(height * crop.bottom)),
  };
}

const cropCache = new Map<string, Promise<PageBorderCrop | null>>();
const MAX_CROP_PIXELS = 12_000_000;

/** Cache only crop metadata, never a second copy of a source image. */
export function pageBorderCrop(
  key: string,
  source: () => Promise<Blob | null>,
  preserveVerticalGaps = false,
): Promise<PageBorderCrop | null> {
  const cacheKey = JSON.stringify([key, preserveVerticalGaps]);
  const cached = cropCache.get(cacheKey);
  if (cached) return cached;
  const pending = (async () => {
    const blob = await source();
    if (!blob) return null;
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width * bitmap.height > MAX_CROP_PIXELS) return null;
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const crop = detectBlankBorders(
        ctx.getImageData(0, 0, bitmap.width, bitmap.height).data,
        bitmap.width,
        bitmap.height,
        preserveVerticalGaps,
      );
      canvas.width = canvas.height = 1;
      return crop ? { crop, sourceWidth: bitmap.width, sourceHeight: bitmap.height } : null;
    } finally {
      bitmap.close();
    }
  })().catch(() => {
    cropCache.delete(cacheKey);
    return null;
  });
  cropCache.set(cacheKey, pending);
  while (cropCache.size > 256) {
    const oldest = cropCache.keys().next().value;
    if (oldest === undefined) break;
    cropCache.delete(oldest);
  }
  return pending;
}

/** A lossless display-only derivative. The original download and upscale
 * cache keys/bytes are never changed. */
export async function croppedPageBlob(blob: Blob, crop: BorderCrop): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const p = cropPixels(bitmap.width, bitmap.height, crop);
    const canvas = new OffscreenCanvas(p.width, p.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Crop canvas unavailable");
    ctx.drawImage(bitmap, p.x, p.y, p.width, p.height, 0, 0, p.width, p.height);
    return await canvas.convertToBlob({ type: "image/png" });
  } finally {
    bitmap.close();
  }
}
