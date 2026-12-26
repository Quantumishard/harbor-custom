/** Display-only restoration. Never modify the inference cache or export pixels. */
export function sharpenDisplayPixels(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
): void {
  if (width < 3 || height < 3 || strength <= 0) return;
  const luminance = new Float32Array(width * height);
  for (let p = 0, i = 0; p < luminance.length; p++, i += 4)
    luminance[p] = pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const c = luminance[p];
      const l = luminance[p - 1],
        r = luminance[p + 1];
      const t = luminance[p - width],
        b = luminance[p + width];
      const detail = c - (l + r + t + b) / 4;
      const low = Math.min(c, l, r, t, b),
        high = Math.max(c, l, r, t, b);
      const range = high - low;
      // Leave flat areas and low-amplitude compression noise alone. Limit
      // correction to the existing local luminance range to avoid halos.
      if (range < 6 || Math.abs(detail) < 1.5) continue;
      const weight = Math.min(1, (range - 6) / 18);
      const delta = Math.max(
        low - c,
        Math.min(high - c, Math.max(-12, Math.min(12, detail * strength * weight))),
      );
      const i = p * 4;
      // A shared, gamut-limited RGB offset preserves hue.
      const bounded = Math.max(
        -Math.min(pixels[i], pixels[i + 1], pixels[i + 2]),
        Math.min(255 - Math.max(pixels[i], pixels[i + 1], pixels[i + 2]), delta),
      );
      pixels[i] += bounded;
      pixels[i + 1] += bounded;
      pixels[i + 2] += bounded;
    }
  }
}

export function displaySharpenStrength(model: string | undefined, scale: number): number {
  // Only compensate for detail lost during reduction of the enhanced image.
  const reduction = Math.max(0, Math.min(1, (1 - scale) * 2));
  return reduction * (model === "best" ? 0.45 : 0.2);
}
