import { MAX_GPU_PAGE_PIXELS } from "./eligibility";

export function needsSegmentedUpscale(width: number, height: number): boolean {
  return (
    width >= 200 &&
    height / width >= 3 &&
    (width * height > MAX_GPU_PAGE_PIXELS || height * 2 > 16384)
  );
}

export function stripSegments(width: number, height: number) {
  // Each input (including 32px context above/below) stays under ~1 MP,
  // even on CPU. Render only the central region to avoid visible tile seams.
  const step = Math.max(1, Math.min(1024, Math.floor(1_000_000 / width) - 64));
  return Array.from({ length: Math.ceil(height / step) }, (_, i) => {
    const top = i * step;
    const size = Math.min(step, height - top);
    const from = Math.max(0, top - 32);
    const end = Math.min(height, top + size + 32);
    return { top, size, from, inputHeight: end - from };
  });
}
