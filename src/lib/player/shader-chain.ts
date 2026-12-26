import type { Settings } from "@/lib/settings";
import { isWindowsDesktop } from "@/lib/platform";
import { SHADER_CATALOG, STAGE_ORDER, type ShaderCatalogEntry } from "./shader-catalog";

function selectedFiles(entry: ShaderCatalogEntry, variant?: string): string[] {
  if (!entry.variants || entry.variants.length === 0) return entry.files;
  const v = entry.variants.find((x) => x.id === variant) ?? entry.variants[0];
  return v.files;
}

function normDir(dir: string): string {
  return dir.replace(/\\/g, "/").replace(/\/+$/, "");
}

export function conflictBlocked(entry: ShaderCatalogEntry, settings: Settings): boolean {
  if (!entry.conflictsWith) return false;
  return entry.conflictsWith.some((c) => {
    if (c === "hdrToSdr") return settings.playerHdrToSdr;
    if (c === "rtxHdr") return settings.playerRtxHdr;
    return false;
  });
}

function selectedStages(
  settings: Settings,
  sourceGamma?: string,
): Array<{ order: number; paths: string[] }> {
  const stages: Array<{ order: number; paths: string[] }> = [];
  for (const entry of SHADER_CATALOG) {
    const st = settings.playerShaders?.[entry.id];
    if (!st?.enabled || !st.dir) continue;
    if (conflictBlocked(entry, settings)) continue;
    // This pack uses pq_inv; do not send SDR/HLG or unprobed sources through PQ.
    if (entry.id === "hdr-toys" && sourceGamma !== "pq" && sourceGamma !== "smpte2084") continue;
    const dir = normDir(st.dir);
    const paths = selectedFiles(entry, st.variant).map((f) => `${dir}/${f}`);
    stages.push({ order: STAGE_ORDER[entry.stage], paths });
  }
  stages.sort((a, b) => a.order - b.order);
  return stages;
}

export function generalShaderChain(settings: Settings, sourceGamma?: string): string[] {
  return selectedStages(settings, sourceGamma).flatMap((s) => s.paths);
}

/**
 * Splits the catalog shaders around an upscaler that owns the whole middle of
 * the chain. Anime4K restores and upscales itself, so anything that feeds an
 * upscale has to run before it and anything that finishes the picture after.
 */
export function splitShaderChainAroundUpscaler(
  settings: Settings,
  sourceGamma?: string,
): {
  before: string[];
  after: string[];
} {
  const before: string[] = [];
  const after: string[] = [];
  for (const stage of selectedStages(settings, sourceGamma)) {
    if (stage.order <= STAGE_ORDER.chroma) before.push(...stage.paths);
    else after.push(...stage.paths);
  }
  return { before, after };
}

/**
 * The tone-mapping passes alone. Smart picture picks every pass that changes
 * how sharp the picture is, but a tone-mapping pipeline decides whether HDR
 * shows right at all, so it stays where the user put it.
 */
export function tonemapShaderChain(settings: Settings, sourceGamma?: string): string[] {
  return selectedStages(settings, sourceGamma)
    .filter((stage) => stage.order === STAGE_ORDER.tonemap)
    .flatMap((stage) => stage.paths);
}

export function shaderCompanionProps(
  settings: Settings,
  sourceGamma?: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of SHADER_CATALOG) {
    const st = settings.playerShaders?.[entry.id];
    if (!st?.enabled || !st.dir || !entry.companionProps) continue;
    if (conflictBlocked(entry, settings)) continue;
    // This pack uses pq_inv; do not send SDR/HLG or unprobed sources through PQ.
    if (entry.id === "hdr-toys" && sourceGamma !== "pq" && sourceGamma !== "smpte2084") continue;
    Object.assign(out, entry.companionProps);
    if (entry.id === "hdr-toys" && isWindowsDesktop()) {
      // The bundled player keeps source subtitles before OUTPUT hooks in both
      // play and pause, without changing video timing, interpolation or samplers.
      Object.assign(out, { "blend-subtitles": "yes", "force-render-cache": "yes" });
    }
  }
  return out;
}

export function shaderCompanionOptions(settings: Settings): string {
  const props = shaderCompanionProps(settings);
  return Object.entries(props)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

export function generalShaderKey(settings: Settings): string {
  const map = settings.playerShaders ?? {};
  return SHADER_CATALOG.filter((e) => map[e.id]?.enabled && map[e.id]?.dir)
    .map((e) => `${e.id}:${map[e.id]?.variant ?? ""}`)
    .join(",");
}
