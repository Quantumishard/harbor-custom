// Preserve the original DOM stacking order at the wrap point without
// walking the full static pool on every carousel render.
export function heroSlideIndices(count: number, active: number, ahead: number) {
  const indices: number[] = [];
  for (let i = 0; i < Math.min(count, ahead + 2); i++)
    indices.push((active + count - 1 + i) % count);
  return indices.sort((a, b) => a - b);
}
