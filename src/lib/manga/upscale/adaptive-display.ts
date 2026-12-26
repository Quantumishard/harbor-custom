/** Conservative display-aware policy. A blurred edge is not the same as
 * compression damage. Preserve ambiguous/clean images at native size. */
export type AdaptivePageAction = "preserve" | "restore" | "fast";
export function adaptivePageAction(
  sourceWidth: number,
  sourceHeight: number,
  displayWidth: number,
  displayHeight: number,
  dpr: number,
  softEdges: boolean,
): AdaptivePageAction {
  if (sourceWidth < 200 || sourceHeight <= 0 || displayWidth <= 0 || displayHeight <= 0)
    return "preserve";
  const stretch =
    Math.max(displayWidth / sourceWidth, displayHeight / sourceHeight) * Math.max(1, dpr);
  if (stretch >= 1.15 && sourceWidth * sourceHeight <= 9_000_000) return "fast";
  return softEdges ? "restore" : "preserve";
}

/** Measure monotonic edge profiles at source resolution, not a thumbnail.
 * Require many consistent soft edges and very few sharp ones. */
export function hasConsistentlySoftEdges(pixels: Uint8ClampedArray, w: number, h: number): boolean {
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++)
    gray[i] = pixels[i * 4] * 0.2126 + pixels[i * 4 + 1] * 0.7152 + pixels[i * 4 + 2] * 0.0722;
  let count = 0,
    sharp = 0,
    soft = 0,
    ratioSum = 0;
  const stride = Math.max(2, Math.ceil(Math.sqrt((w * h) / 250000)));
  for (let y = 4; y < h - 4; y += stride)
    for (let x = 4; x < w - 4; x += stride) {
      const i = y * w + x;
      for (const step of [1, w]) {
        const a = gray[i - 2 * step],
          b = gray[i - step],
          c = gray[i],
          d = gray[i + step],
          e = gray[i + 2 * step];
        const span = Math.abs(e - a);
        if (span < 45) continue;
        const ab = Math.abs(b - a),
          bc = Math.abs(c - b),
          cd = Math.abs(d - c),
          de = Math.abs(e - d);
        const peak = Math.max(ab, bc, cd, de);
        if (ab + bc + cd + de > span * 1.12 || cd < peak * 0.85) continue;
        const ratio = peak / span;
        count++;
        ratioSum += ratio;
        if (ratio > 0.62) sharp++;
        if (ratio < 0.44) soft++;
      }
    }
  return count >= 120 && sharp / count < 0.06 && soft / count > 0.6 && ratioSum / count < 0.43;
}
export function analyzeAdaptiveBitmap(bitmap: ImageBitmap): boolean {
  // Don't resize before measuring edge softness. Skip oversized pages rather
  // than mistake resampling blur for damage.
  if (bitmap.width * bitmap.height > 2_500_000) return false;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(bitmap, 0, 0);
  return hasConsistentlySoftEdges(
    ctx.getImageData(0, 0, bitmap.width, bitmap.height).data,
    bitmap.width,
    bitmap.height,
  );
}
