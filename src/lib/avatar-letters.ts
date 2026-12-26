import { parseColor, relLum } from "@/lib/theme-import/color-math";

/** White letters on an avatar's colour, or black ones where white would not reach 3 to 1. */
export function avatarLetters(background: string): "text-white" | "text-black" {
  const color = parseColor(background);
  return color && 1.05 / (relLum(color) + 0.05) < 3 ? "text-black" : "text-white";
}
