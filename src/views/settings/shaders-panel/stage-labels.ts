import type { ShaderCatalogEntry, ShaderContent, ShaderStage } from "@/lib/player/shader-catalog";

// The texts of the shader screens, apart from stages.ts so that nothing here needs the icons.
export const STAGE_LABEL: Record<ShaderStage, string> = {
  prescale: "Upscaling",
  restore: "Detail recovery",
  chroma: "Color",
  sharpen: "Sharpening",
  tonemap: "HDR tone-mapping",
};

export const CONTENT_LABEL: Record<ShaderContent, string> = {
  all: "All video",
  anime: "Anime",
  hdr: "HDR only",
  live: "Live action",
};

// Ids, not plain words: the plain Light is translated as the colour word and the plain Quality as
// a stream's quality, and several languages read the plain Heavy as a font weight.
export const TIER_LABEL: Record<ShaderCatalogEntry["tier"], string> = {
  fast: "shaders.load.light",
  quality: "shaders.load.quality",
  heavy: "shaders.load.heavy",
};

export const TIER_LOAD: Record<ShaderCatalogEntry["tier"], string> = {
  fast: "Light on the graphics card.",
  quality: "Moderate load on the graphics card.",
  heavy: "Heavy on the graphics card.",
};

export function appliesLabel(content: ShaderContent): string {
  if (content === "hdr") return "Applies only to HDR sources when you play them.";
  if (content === "anime") return "Applies to anime when you play it.";
  if (content === "live") return "Applies to live action when you play it.";
  return "Applies when you play something. Only visibly changes the picture when the video is being scaled.";
}
