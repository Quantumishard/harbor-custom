const STANDARD_FRAMES: ReadonlyArray<readonly [label: string, width: number, height: number]> = [
  ["4K", 3840, 2160],
  ["1440p", 2560, 1440],
  ["1080p", 1920, 1080],
  ["720p", 1280, 720],
  ["480p", 854, 480],
];

// An encode that cuts the black bars off often trims a few pixels from the other sides too, so a
// 4K scope film can be 3832x1600 and reach neither 3840 nor 2160. A picture is named after a
// standard once it comes this close to its width or height; ultrawide 3440x1440 stays below 4K.
const NEAR_FULL_FRAME = 0.95;

export function realQualityLabel(width: number, height: number): string | null {
  const w = Math.round(width);
  const h = Math.round(height);
  if (w <= 0 && h <= 0) return null;
  for (const [label, frameWidth, frameHeight] of STANDARD_FRAMES) {
    if (w >= frameWidth * NEAR_FULL_FRAME || h >= frameHeight * NEAR_FULL_FRAME) return label;
  }
  return "SD";
}

const DV_TOKEN = /dolby\s*vision|\bdovi\b|\bdv\b/;
const HDR_TOKEN = /\bhdr10\+?\b|hdr10plus|\bhdr\b|\bhlg\b/;

export function hdrFormatLabel(
  hdrGamma: string,
  ...formats: Array<string | null | undefined>
): string | null {
  const q = formats.filter(Boolean).join(" ").toLowerCase();
  const isDv = DV_TOKEN.test(q);
  const isHdr10Plus = /hdr10\s*\+|hdr10plus/.test(q);
  if (hdrGamma === "pq" || hdrGamma === "hlg") return isDv ? "DV" : isHdr10Plus ? "HDR10+" : "HDR";
  if (hdrGamma) return null;
  if (isDv) return "DV";
  if (isHdr10Plus) return "HDR10+";
  if (HDR_TOKEN.test(q)) return "HDR";
  return null;
}
