// Hangul, kana and CJK signs: each takes a full em of the control's 15px text, where a Latin
// letter takes about half of it.
const FULL_WIDTH = /[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/g;

// Whether a Segmented with these words is too wide to sit beside its row's label, so that the
// row puts it under the label. Give it the words as shown, not their keys.
export function segmentedWide(labels: readonly string[]): boolean {
  const n = labels.length;
  if (n === 0) return false;
  const chars = labels.reduce((sum, label) => sum + label.length, 0);
  const fullWidth = labels.reduce((sum, label) => sum + (label.match(FULL_WIDTH)?.length ?? 0), 0);
  return 8 + 2 * (n - 1) + 32 * n + 8.2 * (chars - fullWidth) * 1.3 + 15.5 * fullWidth > 320;
}
