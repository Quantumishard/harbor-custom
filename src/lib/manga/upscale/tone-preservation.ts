// The Best model restores screentones and linework, but may change the broad
// shading of the scan. Match the source's local luminance without replacing
// the enhanced high-frequency detail or lifting ink / dimming white paper.
const RADIUS = 8;
const MAX_CORRECTION = 64;
const ENDPOINT_FADE = 24;

function luma(data: Uint8ClampedArray, i: number): number {
  return data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
}

function toneWeight(luminance: number): number {
  return Math.max(0, Math.min(1, luminance / ENDPOINT_FADE, (255 - luminance) / ENDPOINT_FADE));
}

/** Separable running-average blur in source-pixel coordinates. */
function blurAxis(
  input: Float32Array,
  output: Float32Array,
  width: number,
  height: number,
  vertical: boolean,
): void {
  const length = vertical ? height : width;
  const lines = vertical ? width : height;
  const stride = vertical ? width : 1;
  for (let line = 0; line < lines; line++) {
    const base = vertical ? line : line * width;
    let sum = 0;
    for (let i = -RADIUS; i <= RADIUS; i++)
      sum += input[base + Math.max(0, Math.min(length - 1, i)) * stride];
    for (let i = 0; i < length; i++) {
      output[base + i * stride] = sum / (2 * RADIUS + 1);
      sum -= input[base + Math.max(0, i - RADIUS) * stride];
      sum += input[base + Math.min(length - 1, i + RADIUS + 1) * stride];
    }
  }
}

/** Correct only the low-frequency model residual; keep the 2x image's detail.
 * Run on the padded inference tile, before its overlap is discarded, so the
 * blur samples across tile boundaries. Both buffers contain sRGB pixels.
 */
export function preserveBestTone(
  source: Uint8ClampedArray,
  enhanced: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  if (
    width < 1 ||
    height < 1 ||
    source.length !== width * height * 4 ||
    enhanced.length !== width * height * 16
  )
    return;
  const residual = new Float32Array(width * height);
  const scratch = new Float32Array(residual.length);
  const weight = new Float32Array(residual.length);
  const stride = width * 2 * 4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const i = y * 2 * stride + x * 8;
      const a = luma(enhanced, i),
        b = luma(enhanced, i + 4);
      const c = luma(enhanced, i + stride),
        d = luma(enhanced, i + stride + 4);
      residual[p] = luma(source, p * 4) - (a + b + c + d) / 4;
      weight[p] = (toneWeight(a) + toneWeight(b) + toneWeight(c) + toneWeight(d)) / 4;
    }
  }
  blurAxis(residual, scratch, width, height, false);
  blurAxis(scratch, residual, width, height, true);
  blurAxis(weight, scratch, width, height, false);
  blurAxis(scratch, weight, width, height, true);
  // Preserve endpoints while accounting for the fraction of pixels available
  // to correct. Otherwise white paper and dark linework dilute the correction
  // in textured or halftone regions, leaving a residual brightness lift.
  for (let i = 0; i < residual.length; i++) residual[i] /= Math.max(0.25, weight[i]);

  // Bilinear interpolation at pixel centers avoids 2x2 correction blocks.
  for (let y = 0; y < height * 2; y++) {
    const sy = Math.max(0, Math.min(height - 1, (y + 0.5) / 2 - 0.5));
    const y0 = Math.floor(sy),
      y1 = Math.min(height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width * 2; x++) {
      const sx = Math.max(0, Math.min(width - 1, (x + 0.5) / 2 - 0.5));
      const x0 = Math.floor(sx),
        x1 = Math.min(width - 1, x0 + 1);
      const fx = sx - x0;
      const top = residual[y0 * width + x0] * (1 - fx) + residual[y0 * width + x1] * fx;
      const bottom = residual[y1 * width + x0] * (1 - fx) + residual[y1 * width + x1] * fx;
      const delta = Math.max(
        -MAX_CORRECTION,
        Math.min(MAX_CORRECTION, top * (1 - fy) + bottom * fy),
      );
      const i = y * stride + x * 4;
      const luminance = luma(enhanced, i);
      // Taper at the black and white endpoints instead of washing out ink or
      // introducing a gray halo in white paper. Shared RGB offset keeps hue.
      const strength = toneWeight(luminance);
      const bounded = Math.max(
        -Math.min(enhanced[i], enhanced[i + 1], enhanced[i + 2]),
        Math.min(255 - Math.max(enhanced[i], enhanced[i + 1], enhanced[i + 2]), delta * strength),
      );
      enhanced[i] += bounded;
      enhanced[i + 1] += bounded;
      enhanced[i + 2] += bounded;
    }
  }
}
