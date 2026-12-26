/** Red, green and blue (0 to 255) of a theme's color: `#rrggbb` or `oklch(L C H)`. */
export function rgb(color: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) return [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16));
  const lch = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(color.trim());
  if (!lch) throw new Error(`cannot read the color ${color}`);
  const [light, chroma, hue] = lch.slice(1).map(Number);
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => {
    const share = Math.min(1, Math.max(0, v));
    return 255 * (share <= 0.0031308 ? share * 12.92 : 1.055 * share ** (1 / 2.4) - 0.055);
  });
}

/** `color` drawn with this share (0 to 1) over `ground`. */
export const over = (color: number[], share: number, ground: number[]): number[] =>
  color.map((v, i) => v * share + ground[i] * (1 - share));

/** How well one color can be told from the other: 1 (not at all) to 21. Words need 4.5. */
export function contrast(one: number[], other: number[]): number {
  const [low, high] = [one, other]
    .map((color) => {
      const [r, g, b] = color.map((v) => {
        const share = v / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}
