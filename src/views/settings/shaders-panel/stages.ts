import { Maximize2, Palette, Sparkles, Sun, Wand2, type LucideIcon } from "../icons";
import type { ShaderStage } from "@/lib/player/shader-catalog";

export { CONTENT_LABEL, STAGE_LABEL, TIER_LABEL } from "./stage-labels";

export const STAGE_SEQUENCE: ShaderStage[] = [
  "prescale",
  "restore",
  "chroma",
  "sharpen",
  "tonemap",
];

export const STAGE_ICON: Record<ShaderStage, LucideIcon> = {
  prescale: Maximize2,
  restore: Wand2,
  chroma: Palette,
  sharpen: Sparkles,
  tonemap: Sun,
};
