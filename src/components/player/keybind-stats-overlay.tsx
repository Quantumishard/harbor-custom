import { useEffect, useState, useRef, memo, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { redactUrl } from "@/lib/iptv/url-credentials";
import {
  parseString,
  parseNumber,
  pqEotf,
  formatCanvasResolution,
  formatVideoResolution,
  formatBytes,
  formatDuration,
  tokenizeStatsLine,
} from "@/lib/player/mpv-stats-format";

export const PAGE_METAS: Record<number, { title: string }> = {
  0: { title: "Internal Performance Info" },
  1: { title: "Overview" },
  2: { title: "Frame Timings" },
  3: { title: "Cache Info" },
  4: { title: "Active Key Bindings" },
  5: { title: "Selected Tracks Info" },
};

const STATS_TABS: Array<{ id: 0 | 1 | 2 | 3 | 4 | 5; label: string }> = [
  { id: 1, label: "Overview" },
  { id: 2, label: "Frame Timings" },
  { id: 3, label: "Cache Info" },
  { id: 4, label: "Key Bindings" },
  { id: 5, label: "Tracks Info" },
  { id: 0, label: "Internal" },
];

type FilterEntry = {
  name?: string;
  label?: string;
  enabled?: boolean;
  params?: Record<string, unknown> | string;
};

function formatFilters(raw: unknown): string[] {
  if (!raw) return ["none"];
  if (Array.isArray(raw)) {
    if (raw.length === 0) return ["none"];
    const out: string[] = [];
    for (const item of raw) {
      if (typeof item === "string") {
        const s = item.trim();
        if (s) out.push(s);
      } else if (typeof item === "object" && item !== null) {
        const f = item as FilterEntry;
        const name = f.name || "filter";
        const disabled = f.enabled === false ? " (disabled)" : "";
        const label = f.label ? `@${f.label}: ` : "";
        let params = "";
        if (f.params) {
          if (typeof f.params === "string") {
            params = ` [${f.params}]`;
          } else if (typeof f.params === "object") {
            const pObj = f.params as Record<string, unknown>;
            if (pObj.graph) {
              params = ` [graph=${pObj.graph}]`;
            } else {
              const entries = Object.entries(pObj).map(([k, v]) => `${k}=${v}`);
              if (entries.length > 0) {
                params = ` [${entries.join(" ")}]`;
              }
            }
          }
        }
        out.push(`${label}${name}${disabled}${params}`);
      }
    }
    return out.length > 0 ? out : ["none"];
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "none") return ["none"];
    return [trimmed];
  }
  return ["none"];
}

function formatStatsFileAndTitle(
  path: string | null | undefined,
  mediaTitle: string | null | undefined,
): { filename: string; cleanMediaTitle: string } {
  const isUrl = Boolean(path && /^[a-z][a-z0-9+.-]*:\/\//i.test(path));
  const isFileUrl = Boolean(path && /^file:\/\//i.test(path));
  const cleanPath = path ? (isUrl ? path.split(/[?#]/, 1)[0] : path) : "";
  const filename = (() => {
    if (!cleanPath) return "Unknown";
    if (isFileUrl) {
      try {
        const parsed = new URL(cleanPath);
        const seg = parsed.pathname.split("/").filter(Boolean).pop();
        if (seg) {
          try {
            return decodeURIComponent(seg);
          } catch {
            return seg;
          }
        }
      } catch {
        // Fall through to basename extraction
      }
      return cleanPath.replace(/^.*[\\/]/, "") || "Unknown";
    }
    if (isUrl) {
      try {
        const parsed = new URL(cleanPath);
        const rawSeg = parsed.pathname.split("/").filter(Boolean).pop();
        let seg = rawSeg;
        if (rawSeg) {
          try {
            seg = decodeURIComponent(rawSeg);
          } catch {
            seg = rawSeg;
          }
        }
        if (seg && /\.(?:mkv|mp4|webm|avi|mov|m3u8|mpd|ts|m4v|flac|mp3|opus|aac)$/i.test(seg)) {
          return seg;
        }
        return parsed.hostname || "stream";
      } catch {
        return "stream";
      }
    }
    return cleanPath.replace(/^.*[\\/]/, "") || "Unknown";
  })();

  const decodedFullUrl = (() => {
    if (!path) return "";
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  })();
  const decodedTail = decodedFullUrl ? decodedFullUrl.split("/").pop() || "" : "";
  const rawBasename = path ? path.replace(/^.*[\\/]/, "") : "";
  const isTitleUrl = Boolean(mediaTitle && /^[a-z][a-z0-9+.-]*:\/\//i.test(mediaTitle));
  const cleanMediaTitle = !mediaTitle
    ? ""
    : (rawBasename && mediaTitle === rawBasename) || (decodedTail && mediaTitle === decodedTail)
      ? filename
      : isUrl || isTitleUrl
        ? redactUrl(mediaTitle)
        : mediaTitle;
  return { filename, cleanMediaTitle };
}

async function getMpvProp<T>(name: string): Promise<T | null> {
  try {
    return await invoke<T>("mpv_get_property_node", { name });
  } catch {
    return null;
  }
}

async function getMpvPropWithFallback<T>(primary: string, fallback: string): Promise<T | null> {
  const val = await getMpvProp<T>(primary);
  if (val != null) return val;
  return getMpvProp<T>(fallback);
}

async function getMpvOsdProp(name: string): Promise<string | null> {
  try {
    return await invoke<string>("mpv_get_property_osd", { name });
  } catch {
    return null;
  }
}

type TrackEntry = {
  id: number;
  type: string;
  "src-id"?: number;
  title?: string;
  lang?: string;
  codec?: string;
  "codec-desc"?: string;
  "codec-profile"?: string;
  decoder?: string;
  "decoder-desc"?: string;
  "demux-w"?: number;
  "demux-h"?: number;
  "demux-fps"?: number;
  "demux-channels"?: number;
  "demux-channel-count"?: number;
  "demux-samplerate"?: number;
  "demux-bitrate"?: number;
  "dolby-vision-profile"?: number | string;
  "dolby-vision-level"?: number | string;
  "dovi-profile"?: number | string;
  "dovi-level"?: number | string;
  "dovi-rpu-present"?: boolean;
  selected?: boolean;
  default?: boolean;
  external?: boolean;
  "external-filename"?: string;
  "ff-index"?: number;
};

type DoviInfo = {
  detected: boolean;
  profile?: string;
  level?: string;
  rpu?: boolean;
};

function detectDolbyVision(
  vParams: Record<string, unknown> | null,
  directDoviProf: string | number | null | undefined,
  directDoviLvl: string | number | null | undefined,
  directDoviRpu: boolean | null | undefined,
  codecProfile: string | null,
  filteredMetadata: Record<string, unknown> | null,
  trackList?: TrackEntry[] | null,
): DoviInfo {
  // 1. Direct mpv video properties
  if (directDoviProf != null && String(directDoviProf).trim().length > 0) {
    return {
      detected: true,
      profile: `Profile ${directDoviProf}`,
      level:
        directDoviLvl != null && String(directDoviLvl).trim().length > 0
          ? String(directDoviLvl)
          : undefined,
      rpu: directDoviRpu === true,
    };
  }

  // 2. Check track-list video tracks (mpv native tracks)
  if (trackList) {
    const videoTrack = trackList.find(
      (t) => t.type === "video" && (t.selected || trackList.length === 1),
    );
    if (videoTrack) {
      const doviProf = videoTrack["dolby-vision-profile"] ?? videoTrack["dovi-profile"];
      const doviLvl = videoTrack["dolby-vision-level"] ?? videoTrack["dovi-level"];
      const doviRpu = videoTrack["dovi-rpu-present"] === true;
      if (doviProf != null && String(doviProf).trim().length > 0) {
        return {
          detected: true,
          profile: `Profile ${doviProf}`,
          level: doviLvl != null && String(doviLvl).trim().length > 0 ? String(doviLvl) : undefined,
          rpu: doviRpu,
        };
      }
      const desc = String(videoTrack["decoder-desc"] || videoTrack.codec || "").toLowerCase();
      if (
        desc.includes("dolby vision") ||
        desc.includes("dovi") ||
        desc.includes("dvhe") ||
        desc.includes("dvh1")
      ) {
        const match = desc.match(/(?:profile|dv|dovi|dvhe\.|dvh1\.)\s*([0-9]+(?:\.[0-9]+)?)/i);
        return { detected: true, profile: match ? `Profile ${match[1]}` : "Detected" };
      }
    }
  }

  // 3. Check video-params dictionary
  if (vParams) {
    const profile = vParams["dolby-vision-profile"] ?? vParams["dovi-profile"];
    const level = vParams["dolby-vision-level"] ?? vParams["dovi-level"];
    const rpu = vParams["dovi-rpu-present"] === true;
    if (profile != null && String(profile).trim().length > 0) {
      return {
        detected: true,
        profile: `Profile ${profile}`,
        level: level != null && String(level).trim().length > 0 ? String(level) : undefined,
        rpu,
      };
    }
    const matrix = String(vParams.colormatrix || "").toLowerCase();
    const gamma = String(vParams.gamma || "").toLowerCase();
    if (matrix.includes("dolby") || matrix.includes("dovi") || gamma.includes("dovi")) {
      return { detected: true, profile: "Detected" };
    }
  }

  // 4. Check codec profile (e.g. "Main 10 / Dolby Vision Profile 8.1" or "dvhe.08.06")
  if (codecProfile) {
    const cpLower = codecProfile.toLowerCase();
    if (
      cpLower.includes("dolby vision") ||
      cpLower.includes("dovi") ||
      cpLower.includes("dvhe") ||
      cpLower.includes("dvh1")
    ) {
      const match = codecProfile.match(
        /(?:profile|dv|dovi|dvhe\.|dvh1\.)\s*([0-9]+(?:\.[0-9]+)?)/i,
      );
      return {
        detected: true,
        profile: match ? `Profile ${match[1]}` : codecProfile,
      };
    }
  }

  // 5. Check metadata tags
  if (filteredMetadata) {
    for (const [k, v] of Object.entries(filteredMetadata)) {
      const kLower = k.toLowerCase();
      if (kLower.includes("dovi") || kLower.includes("dolby")) {
        return { detected: true, profile: String(v) };
      }
    }
  }

  return { detected: false };
}

type HdrInfo = {
  isHdr: boolean;
  type: string;
  maxCll?: number;
  maxFall?: number;
  minLuma?: number;
  maxLuma?: number;
  sigPeak?: number;
};

function detectHdr(
  vParams: Record<string, unknown> | null,
  _targetParams: Record<string, unknown> | null,
  outParams: Record<string, unknown> | null,
  dovi: DoviInfo,
  directHdrProps?: {
    maxCll?: number;
    maxFall?: number;
    minLuma?: number;
    maxLuma?: number;
    sigPeak?: number;
  },
): HdrInfo {
  const gamma = String(vParams?.gamma ?? outParams?.gamma ?? "").toLowerCase();
  const primaries = String(vParams?.primaries ?? outParams?.primaries ?? "").toLowerCase();
  const colormatrix = String(vParams?.colormatrix ?? outParams?.colormatrix ?? "").toLowerCase();

  const maxCll =
    directHdrProps?.maxCll ?? parseNumber(vParams?.["max-cll"] ?? outParams?.["max-cll"]);
  const maxFall =
    directHdrProps?.maxFall ?? parseNumber(vParams?.["max-fall"] ?? outParams?.["max-fall"]);
  const minLuma =
    directHdrProps?.minLuma ?? parseNumber(vParams?.["min-luma"] ?? outParams?.["min-luma"]);
  const maxLuma =
    directHdrProps?.maxLuma ?? parseNumber(vParams?.["max-luma"] ?? outParams?.["max-luma"]);
  const sigPeak =
    directHdrProps?.sigPeak ?? parseNumber(vParams?.["sig-peak"] ?? outParams?.["sig-peak"]);

  const hasPq = gamma === "pq" || gamma === "smpte2084";
  const hasHlg = gamma === "hlg" || gamma === "arib-std-b67";
  const hasBt2020 = primaries === "bt.2020" || colormatrix.includes("2020");
  const hasMetadata = (maxCll != null && maxCll > 0) || (maxLuma != null && maxLuma > 100);

  const isHdr = dovi.detected || hasPq || hasHlg || (hasBt2020 && hasMetadata);

  let type = "SDR";
  if (dovi.detected && hasPq) type = "Dolby Vision / HDR10";
  else if (dovi.detected) type = "Dolby Vision";
  else if (hasPq && hasMetadata) type = "HDR10";
  else if (hasPq) type = "PQ (HDR)";
  else if (hasHlg) type = "HLG";
  else if (isHdr) type = "HDR";

  return {
    isHdr,
    type,
    maxCll: maxCll && maxCll > 0 ? maxCll : undefined,
    maxFall: maxFall && maxFall > 0 ? maxFall : undefined,
    minLuma,
    maxLuma: maxLuma && maxLuma > 0 ? maxLuma : undefined,
    sigPeak: sigPeak && sigPeak > 0 ? sigPeak : undefined,
  };
}

// -------------------------------------------------------------
// PAGE 1: Overview
// -------------------------------------------------------------
async function fetchPage1(): Promise<string> {
  const [
    path,
    mediaTitle,
    chapterIndex,
    chapterCount,
    chapterTitle,
    fileSize,
    fileFormat,
    cacheDuration,
    cacheState,
    vo,
    currentGpuContext,
    gpuContext,
    displayNames,
    avsync,
    containerFps,
    estimatedFps,
    displayFps,
    decDrops,
    voDrops,
    mistimedDrops,
    delayedDrops,
    vTargetParams,
    osdDimensions,
    aspectNameProp,
    vParams,
    vOutParams,
    videoCodec,
    videoCodecProfile,
    hwdec,
    videoBitrate,
    vfRaw,
    vfOsd,
    targetPeak,
    displayPeak,
    toneMapping,
    audioCodec,
    audioCodecName,
    ao,
    audioDevice,
    aoVolume,
    aParams,
    aOutParams,
    audioBitrate,
    afRaw,
    afOsd,
    voPasses,
    trackList,
    filteredMetadata,
    directMaxCll,
    directMaxFall,
    directMinLuma,
    directMaxLuma,
    directSigPeak,
    outMaxCll,
    outMaxFall,
    outSigPeak,
    maxPqYVal,
    avgPqYVal,
    doviProfProp,
    doviLevelProp,
    doviRpuProp,
  ] = await Promise.all([
    getMpvProp<string>("path"),
    getMpvProp<string>("media-title"),
    getMpvProp<number>("chapter"),
    getMpvPropWithFallback<number>("chapter-list/count", "chapters"),
    getMpvPropWithFallback<string>("chapter-metadata/title", "chapter-list/by-current/title"),
    getMpvProp<number>("file-size"),
    getMpvProp<string>("file-format"),
    getMpvProp<number>("demuxer-cache-duration"),
    getMpvProp<Record<string, unknown>>("demuxer-cache-state"),
    getMpvPropWithFallback<string>("current-vo", "vo"),
    getMpvProp<unknown>("current-gpu-context"),
    getMpvProp<unknown>("gpu-context"),
    getMpvProp<unknown>("display-names"),
    getMpvProp<number>("avsync"),
    getMpvProp<number>("container-fps"),
    getMpvProp<number>("estimated-vf-fps"),
    getMpvProp<number>("display-fps"),
    getMpvPropWithFallback<number>("decoder-frame-drop-count", "drop-frame-count"),
    getMpvPropWithFallback<number>("frame-drop-count", "vo-drop-frame-count"),
    getMpvProp<number>("mistimed-frame-count"),
    getMpvPropWithFallback<number>("vo-delayed-frame-count", "delayed-frame-count"),
    getMpvProp<Record<string, unknown>>("video-target-params"),
    getMpvProp<Record<string, unknown>>("osd-dimensions"),
    getMpvPropWithFallback<string>("video-target-params/aspect-name", "video-params/aspect-name"),
    getMpvProp<Record<string, unknown>>("video-params"),
    getMpvProp<Record<string, unknown>>("video-out-params"),
    getMpvProp<string>("video-codec"),
    getMpvPropWithFallback<string>("video-codec-profile", "video-format"),
    getMpvPropWithFallback<string>("hwdec-current", "hwdec"),
    getMpvProp<number>("video-bitrate"),
    getMpvProp<unknown>("vf"),
    getMpvOsdProp("vf"),
    getMpvProp<number>("target-peak"),
    getMpvProp<number>("display-peak"),
    getMpvProp<string>("tone-mapping"),
    getMpvProp<string>("audio-codec"),
    getMpvProp<string>("audio-codec-name"),
    getMpvPropWithFallback<string>("current-ao", "ao"),
    getMpvProp<string>("audio-device"),
    getMpvProp<number>("ao-volume"),
    getMpvProp<Record<string, unknown>>("audio-params"),
    getMpvProp<Record<string, unknown>>("audio-out-params"),
    getMpvProp<number>("audio-bitrate"),
    getMpvProp<unknown>("af"),
    getMpvOsdProp("af"),
    getMpvProp<{
      fresh?: Array<{ last: number; avg: number; peak: number }>;
      redraw?: Array<{ last: number; avg: number; peak: number }>;
    }>("vo-passes"),
    getMpvProp<TrackEntry[]>("track-list"),
    getMpvProp<Record<string, unknown>>("filtered-metadata"),
    getMpvProp<number>("video-params/max-cll"),
    getMpvProp<number>("video-params/max-fall"),
    getMpvProp<number>("video-params/min-luma"),
    getMpvProp<number>("video-params/max-luma"),
    getMpvProp<number>("video-params/sig-peak"),
    getMpvProp<number>("video-out-params/max-cll"),
    getMpvProp<number>("video-out-params/max-fall"),
    getMpvProp<number>("video-out-params/sig-peak"),
    getMpvPropWithFallback<number>("video-out-params/max-pq-y", "video-params/max-pq-y"),
    getMpvPropWithFallback<number>("video-out-params/avg-pq-y", "video-params/avg-pq-y"),
    getMpvProp<string | number>("video-params/dovi-profile"),
    getMpvProp<string | number>("video-params/dovi-level"),
    getMpvProp<boolean>("video-params/dovi-rpu-present"),
  ]);

  const { filename, cleanMediaTitle } = formatStatsFileAndTitle(path, mediaTitle);
  const title = cleanMediaTitle && cleanMediaTitle !== filename ? cleanMediaTitle : "";
  const size = formatBytes(fileSize);
  const fmt = parseString(fileFormat, "stream");
  const cacheBytes =
    parseNumber(cacheState?.["total-bytes"]) ?? parseNumber(cacheState?.["fw-bytes"]);
  const totalCache = `${formatBytes(cacheBytes)} (${(cacheDuration || 0).toFixed(1)} sec)`;

  // Chapter line: e.g. "Chapter: Main Episode (3 / 4)"
  const chIndex = parseNumber(chapterIndex);
  const chCount = parseNumber(chapterCount);
  let chapterLine: string | null = null;
  if (chIndex != null && chIndex >= 0) {
    const chTitle = parseString(chapterTitle) || `Chapter ${chIndex + 1}`;
    if (chCount != null && chCount > 0) {
      chapterLine = `Chapter: ${chTitle} (${chIndex + 1} / ${chCount})`;
    } else {
      chapterLine = `Chapter: ${chTitle}`;
    }
  } else if (chapterTitle) {
    chapterLine = `Chapter: ${parseString(chapterTitle)}`;
  }

  // Clean context resolution: stringified, never [object Object]
  const contextName = parseString(currentGpuContext) || parseString(gpuContext) || "—";
  const displayStr = parseString(displayNames, "—");
  const voName = parseString(vo, "—");
  const display = `${voName} (${displayStr})  Context: ${contextName}`;

  // A-V sync matching native mpv: e.g. "A-V: +0"
  const av =
    avsync != null
      ? avsync >= 0
        ? `+${(avsync * 1000).toFixed(0)}`
        : `${(avsync * 1000).toFixed(0)}`
      : "+0";
  const refresh = displayFps ? `${displayFps.toFixed(0)} Hz` : "—";
  const decDropsCount = parseNumber(decDrops) || 0;
  const voDropsCount = parseNumber(voDrops) || 0;
  const mistimedCount = parseNumber(mistimedDrops) || 0;
  const delayedCount = parseNumber(delayedDrops) || 0;

  const dropParts: string[] = [`${decDropsCount} (decoder)`, `${voDropsCount} (output)`];
  if (mistimedCount > 0) {
    dropParts.push(`${mistimedCount} (mistimed)`);
  }
  if (delayedCount > 0) {
    dropParts.push(`${delayedCount} (delayed)`);
  }
  const drops = dropParts.join("  ");

  // Frame Timings formatted with aligned columns matching native mpv
  let freshSummary = "     0 /      0 /      0   Fresh";
  let redrawSummary = "     0 /      0 /      0   Redraw";
  if (voPasses?.fresh && voPasses.fresh.length > 0) {
    const fLast = Math.round(voPasses.fresh.reduce((acc, p) => acc + (p.last || 0), 0) / 1000);
    const fAvg = Math.round(voPasses.fresh.reduce((acc, p) => acc + (p.avg || 0), 0) / 1000);
    const fPeak = Math.round(voPasses.fresh.reduce((acc, p) => acc + (p.peak || 0), 0) / 1000);
    freshSummary = `${String(fLast).padStart(6, " ")} / ${String(fAvg).padStart(6, " ")} / ${String(fPeak).padStart(6, " ")}   Fresh`;
  }
  if (voPasses?.redraw && voPasses.redraw.length > 0) {
    const rLast = Math.round(voPasses.redraw.reduce((acc, p) => acc + (p.last || 0), 0) / 1000);
    const rAvg = Math.round(voPasses.redraw.reduce((acc, p) => acc + (p.avg || 0), 0) / 1000);
    const rPeak = Math.round(voPasses.redraw.reduce((acc, p) => acc + (p.peak || 0), 0) / 1000);
    redrawSummary = `${String(rLast).padStart(6, " ")} / ${String(rAvg).padStart(6, " ")} / ${String(rPeak).padStart(6, " ")}   Redraw`;
  }

  // Display / Output Canvas Resolution & Color pipeline (with aspect ratio name & crop rect matching stats.lua)
  const outRes = formatCanvasResolution(vTargetParams ?? vOutParams, osdDimensions, aspectNameProp);

  const outFormat = parseString(vTargetParams?.pixelformat ?? vOutParams?.pixelformat);
  const outLevels = parseString(vTargetParams?.colorlevels ?? vOutParams?.colorlevels);
  const outFmt = [
    outFormat ? `Format: ${outFormat}` : null,
    outLevels ? `Levels: ${outLevels}` : null,
  ]
    .filter(Boolean)
    .join("  ");

  const outColormatrix = parseString(vTargetParams?.colormatrix ?? vOutParams?.colormatrix);
  const outPrimaries = parseString(vTargetParams?.primaries ?? vOutParams?.primaries);
  const outTransfer = parseString(vTargetParams?.gamma ?? vOutParams?.gamma);
  const outColor = [
    outColormatrix ? `Colormatrix: ${outColormatrix}` : null,
    outPrimaries ? `Primaries: ${outPrimaries}` : null,
    outTransfer ? `Transfer: ${outTransfer}` : null,
  ]
    .filter(Boolean)
    .join("  ");

  const dispPeak =
    parseNumber(displayPeak) ??
    parseNumber(targetPeak) ??
    parseNumber(vTargetParams?.["target-peak"]);
  const tMap = parseString(toneMapping);
  const showToneMap = tMap && tMap !== "no" && tMap !== "auto";

  // Video Stream Codec & Metrics (track codec-desc + [profile] in brackets)
  const selectedVTrack = trackList?.find(
    (t) =>
      t.type === "video" &&
      (t.selected || trackList.filter((x) => x.type === "video").length === 1),
  );
  const vCodecDesc = parseString(selectedVTrack?.["codec-desc"]) || parseString(videoCodec);
  const vProfile = parseString(selectedVTrack?.["codec-profile"]) || parseString(videoCodecProfile);
  const vDecoder = parseString(selectedVTrack?.decoder);
  const vCodecShort = parseString(selectedVTrack?.codec);
  let vCodecDisplay = vCodecDesc || "Video";
  if (vProfile) {
    vCodecDisplay += ` [${vProfile}]`;
  }
  if (vDecoder && vCodecShort && vDecoder !== vCodecShort) {
    vCodecDisplay += ` [${vDecoder}]`;
  }

  const hwdecName = parseString(hwdec);
  const hwText = hwdecName && hwdecName !== "no" ? hwdecName : "no";

  const fps = parseNumber(containerFps) ?? parseNumber(estimatedFps);
  const vFps = fps != null ? `${fps.toFixed(3)} fps` : "—";

  // Video resolution with aspect ratio tag: e.g. "3840 x 2160  1.78:1 (16:9)"
  const vRes = formatVideoResolution(vOutParams ?? vParams);

  // In native mpv stats.lua: append_img_params(s, r, ro) sets `r = ro or r`
  // ro is video-out-params, r is video-params. Filtered output properties take precedence!
  const activeVParams = vOutParams && Object.keys(vOutParams).length > 0 ? vOutParams : vParams;

  const vFmtName =
    parseString(activeVParams?.["hw-pixelformat"]) ||
    parseString(activeVParams?.pixelformat) ||
    parseString(vParams?.["hw-pixelformat"]) ||
    parseString(vParams?.pixelformat);
  const vLevels = parseString(activeVParams?.colorlevels) || parseString(vParams?.colorlevels);
  const vChroma =
    parseString(activeVParams?.["chroma-location"]) || parseString(vParams?.["chroma-location"]);
  const vFmt = [
    vFmtName ? `Format: ${vFmtName}` : null,
    vLevels ? `Levels: ${vLevels}` : null,
    vChroma && vChroma !== "unknown" ? `Chroma Loc: ${vChroma}` : null,
  ]
    .filter(Boolean)
    .join("  ");

  const vMatrix = parseString(activeVParams?.colormatrix) || parseString(vParams?.colormatrix);
  const vPrim = parseString(activeVParams?.primaries) || parseString(vParams?.primaries);
  const vTrc = parseString(activeVParams?.gamma) || parseString(vParams?.gamma);
  const vColor = [
    vMatrix ? `Colormatrix: ${vMatrix}` : null,
    vPrim ? `Primaries: ${vPrim}` : null,
    vTrc ? `Transfer: ${vTrc}` : null,
  ]
    .filter(Boolean)
    .join("  ");

  const vBitrate = videoBitrate ? `${(videoBitrate / 1000).toFixed(0)} kbps` : "—";

  // Video Filters: formatted with labels and graph params matching native mpv
  const vFiltersList = formatFilters(vfRaw ?? vfOsd);
  const vFiltersFormatted =
    vFiltersList.length === 1 && vFiltersList[0] === "none"
      ? "Filters: none"
      : `Filters:\n  ${vFiltersList.join("\n  ")}`;

  // Dynamic Dolby Vision & HDR Detection across direct properties, dictionaries & tracks
  const dovi = detectDolbyVision(
    vParams,
    doviProfProp,
    doviLevelProp,
    doviRpuProp,
    videoCodecProfile,
    filteredMetadata,
    trackList,
  );
  const hdr = detectHdr(vParams, vTargetParams, vOutParams, dovi, {
    maxCll: parseNumber(directMaxCll ?? outMaxCll),
    maxFall: parseNumber(directMaxFall ?? outMaxFall),
    minLuma: parseNumber(directMinLuma),
    maxLuma: parseNumber(directMaxLuma),
    sigPeak: parseNumber(directSigPeak ?? outSigPeak),
  });

  // Audio Stream Metrics (track codec-desc + [profile] in brackets + ASCII arrow)
  const selectedATrack = trackList?.find(
    (t) =>
      t.type === "audio" &&
      (t.selected || trackList.filter((x) => x.type === "audio").length === 1),
  );
  const aCodecDesc =
    parseString(selectedATrack?.["codec-desc"]) ||
    parseString(audioCodecName) ||
    parseString(audioCodec, "Audio");
  const aProfile = parseString(selectedATrack?.["codec-profile"]);
  const aCodecDisplay = aProfile ? `${aCodecDesc} [${aProfile}]` : aCodecDesc;

  const aoText = parseString(ao, "wasapi");
  const aDev = parseString(audioDevice, "Autoselect device");
  const volText = aoVolume != null ? `${Math.round(aoVolume)}%` : "100%";
  const aChCount =
    parseNumber(selectedATrack?.["demux-channel-count"]) ??
    parseNumber(aParams?.["channel-count"]) ??
    parseNumber(aParams?.channels);
  const aCh = aChCount != null ? String(aChCount) : parseString(aParams?.channels, "—");

  const aInFmt = parseString(aParams?.format);
  const aOutFmt = parseString(aOutParams?.format);
  const aFmt =
    aInFmt && aOutFmt && aInFmt !== aOutFmt ? `${aInFmt} -> ${aOutFmt}` : aOutFmt || aInFmt || "—";

  const aRate = parseNumber(aParams?.samplerate) ?? parseNumber(aOutParams?.samplerate);
  const aRateText = aRate ? `${aRate} Hz` : "—";
  const aBitrate = audioBitrate ? `${(audioBitrate / 1000).toFixed(0)} kbps` : "—";

  // Audio Filters
  const aFiltersList = formatFilters(afRaw ?? afOsd);
  const aFiltersFormatted =
    aFiltersList.length === 1 && aFiltersList[0] === "none"
      ? "Filters: none"
      : `Filters:\n  ${aFiltersList.join("\n  ")}`;

  // Construct Page 1
  const displayLines: string[] = [
    `Display: ${display}`,
    `A-V: ${av}`,
    `Refresh Rate: ${refresh}`,
    `Dropped Frames: ${drops}`,
    `Frame Timings: (last/average/peak µs)`,
    `  ${freshSummary}`,
    `  ${redrawSummary}`,
  ];
  if (outRes) displayLines.push(`Resolution: ${outRes}`);
  if (outFmt) displayLines.push(outFmt);
  if (outColor) displayLines.push(outColor);
  if (dispPeak != null && dispPeak > 0 && (outTransfer === "pq" || outTransfer === "hlg")) {
    displayLines.push(`HDR10: Display: 0 / ${Math.round(dispPeak)} cd/m²`);
  }
  if (showToneMap) {
    displayLines.push(`Tone Mapping: ${tMap}`);
  }

  const videoLines: string[] = [
    `Video: ${vCodecDisplay}  HW: ${hwText}`,
    `Frame Rate: ${vFps}`,
    `Resolution: ${vRes}`,
  ];
  if (vFmt) videoLines.push(vFmt);
  if (vColor) videoLines.push(vColor);

  // Dolby Vision: On Page 1, only rendered when stream is actually outputting Dolby Vision (not stripped to HDR10 via dolbyvision=no). Demuxer track details are on Page 5.
  if (dovi.detected && (vMatrix === "dolbyvision" || vMatrix?.includes("dolby"))) {
    const doviParts = [
      dovi.profile ? `Profile: ${dovi.profile}` : null,
      dovi.level ? `Level: ${dovi.level}` : null,
      dovi.rpu ? "RPU: present" : null,
    ].filter(Boolean);
    videoLines.push(`Dolby Vision: ${doviParts.length > 0 ? doviParts.join("  ") : "Detected"}`);
  }

  // HDR Metadata: Formatted on a single unified line matching native mpv
  if (hdr.isHdr) {
    if (hdr.type && !dovi.detected && hdr.type !== "HDR10") {
      videoLines.push(`HDR Format: ${hdr.type}`);
    }

    const hasDml =
      (hdr.minLuma != null && Math.abs(hdr.minLuma - 0.203) > 1e-4) ||
      (hdr.maxLuma != null && Math.abs(hdr.maxLuma - 203) > 1e-4);
    const hasCll = hdr.maxCll != null && hdr.maxCll > 0;
    const hasFall = hdr.maxFall != null && hdr.maxFall > 0;

    if (hasDml || hasCll || hasFall) {
      const parts: string[] = [];
      if (hasDml) {
        const minL = hdr.minLuma != null && hdr.minLuma <= 1e-6 ? 0 : hdr.minLuma;
        const minStr =
          minL != null ? (minL === 0 ? "0" : minL < 0.01 ? minL.toFixed(4) : minL.toFixed(2)) : "0";
        const maxStr = hdr.maxLuma != null ? Math.round(hdr.maxLuma).toString() : "1000";
        parts.push(`Mastering display: ${minStr} / ${maxStr} cd/m²`);
      }
      if (hasCll) {
        parts.push(`MaxCLL: ${Math.round(hdr.maxCll!)} cd/m²`);
      }
      if (hasFall) {
        parts.push(`MaxFALL: ${Math.round(hdr.maxFall!)} cd/m²`);
      }
      videoLines.push(`HDR10: ${parts.join("  ")}`);
    }

    // Dynamic PQ(Y) Frame Luminance
    const maxPq = parseNumber(maxPqYVal ?? vOutParams?.["max-pq-y"] ?? vParams?.["max-pq-y"]);
    const avgPq = parseNumber(avgPqYVal ?? vOutParams?.["avg-pq-y"] ?? vParams?.["avg-pq-y"]);
    if (maxPq != null && avgPq != null && maxPq > 0) {
      const maxNit = pqEotf(maxPq);
      const avgNit = pqEotf(avgPq);
      videoLines.push(
        `PQ(Y): Max: ${maxNit.toFixed(2)} cd/m² (${(maxPq * 100).toFixed(2)}% PQ)  Avg: ${avgNit.toFixed(2)} cd/m² (${(avgPq * 100).toFixed(2)}% PQ)`,
      );
    } else if (hdr.sigPeak != null && hdr.sigPeak > 0) {
      videoLines.push(`Signal Peak: ${hdr.sigPeak.toFixed(1)} cd/m²`);
    }
  }

  videoLines.push(`Bitrate: ${vBitrate}`);
  videoLines.push(vFiltersFormatted);

  const audioLines: string[] = [
    `Audio: ${aCodecDisplay}  AO: ${aoText}`,
    `Device: ${aDev}  AO Volume: ${volText}`,
    `Channels: ${aCh}  Format: ${aFmt}`,
    `Sample Rate: ${aRateText}`,
    `Bitrate: ${aBitrate}`,
    aFiltersFormatted,
  ];

  return `File: ${filename}
${title ? `Title: ${title}\n` : ""}${chapterLine ? `${chapterLine}\n` : ""}Size: ${size}  Format/Protocol: ${fmt}
Total Cache: ${totalCache}

${displayLines.join("\n")}

${videoLines.join("\n")}

${audioLines.join("\n")}`;
}

// -------------------------------------------------------------
// PAGE 2: Frame Timings & Shader Passes
// -------------------------------------------------------------
type VoPassEntry = {
  desc: string;
  last: number;
  avg: number;
  peak: number;
  count?: number;
};

function ppUs(ns: number | undefined): string {
  const us = Math.round((ns || 0) / 1000);
  return String(us).padStart(6, " ");
}

async function fetchPage2(): Promise<string> {
  const [passes, shaders] = await Promise.all([
    getMpvProp<{ fresh?: VoPassEntry[]; redraw?: VoPassEntry[] }>("vo-passes"),
    getMpvProp<string | string[]>("glsl-shaders"),
  ]);

  const lines: string[] = ["Frame Timings: (last/average/peak µs) (hint: scroll with UP/DOWN)"];

  // Active GLSL Shaders chain
  const shaderList = Array.isArray(shaders)
    ? shaders
    : typeof shaders === "string" && shaders.trim()
      ? shaders
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  if (shaderList.length > 0) {
    lines.push(`\nActive Shaders (${shaderList.length}):`);
    for (const sh of shaderList) {
      lines.push(`  • ${sh}`);
    }
  }

  if (passes?.fresh && passes.fresh.length > 0) {
    lines.push("\nFresh:");
    const fTotalLast = passes.fresh.reduce((sum, p) => sum + (p.last || 0), 0);
    const fTotalAvg = passes.fresh.reduce((sum, p) => sum + (p.avg || 0), 0);
    const fTotalPeak = passes.fresh.reduce((sum, p) => sum + (p.peak || 0), 0);

    for (const p of passes.fresh) {
      const pct = fTotalAvg > 0 ? Math.round(((p.avg || 0) / fTotalAvg) * 100) : 0;
      const timing = `${ppUs(p.last)} / ${ppUs(p.avg)} / ${ppUs(p.peak)}`;
      lines.push(`  ${timing}   ${pct.toString().padStart(3)}%  ${p.desc}`);
    }
    const totalTiming = `${ppUs(fTotalLast)} / ${ppUs(fTotalAvg)} / ${ppUs(fTotalPeak)}`;
    lines.push(`  ${totalTiming}   Total`);
  }

  if (passes?.redraw && passes.redraw.length > 0) {
    lines.push("\nRedraw:");
    const rTotalLast = passes.redraw.reduce((sum, p) => sum + (p.last || 0), 0);
    const rTotalAvg = passes.redraw.reduce((sum, p) => sum + (p.avg || 0), 0);
    const rTotalPeak = passes.redraw.reduce((sum, p) => sum + (p.peak || 0), 0);

    for (const p of passes.redraw) {
      const pct = rTotalAvg > 0 ? Math.round(((p.avg || 0) / rTotalAvg) * 100) : 0;
      const timing = `${ppUs(p.last)} / ${ppUs(p.avg)} / ${ppUs(p.peak)}`;
      lines.push(`  ${timing}   ${pct.toString().padStart(3)}%  ${p.desc}`);
    }
    const totalTiming = `${ppUs(rTotalLast)} / ${ppUs(rTotalAvg)} / ${ppUs(rTotalPeak)}`;
    lines.push(`  ${totalTiming}   Total`);
  }

  if (lines.length === 1) {
    lines.push("\nNo active video passes or shaders reported.");
  }

  return lines.join("\n");
}

// -------------------------------------------------------------
// PAGE 3: Cache Info
// -------------------------------------------------------------
type CacheState = {
  "reader-pts"?: number;
  "cache-end"?: number;
  "bof-cached"?: boolean;
  "eof-cached"?: boolean;
  "total-bytes"?: number;
  "fw-bytes"?: number;
  "file-cache-bytes"?: number;
  "raw-input-rate"?: number;
  "seekable-ranges"?: Array<{ start: number; end: number }>;
};

async function fetchPage3(): Promise<string> {
  const [cache, readahead, timePos, bufferingState, cacheSpeed] = await Promise.all([
    getMpvProp<CacheState>("demuxer-cache-state"),
    getMpvProp<number>("demuxer-cache-duration"),
    getMpvProp<number>("time-pos"),
    getMpvProp<number>("cache-buffering-state"),
    getMpvProp<number>("cache-speed"),
  ]);

  const pos = timePos || 0;
  const startPts = cache?.["reader-pts"] != null ? cache["reader-pts"] : pos;
  const endPts = cache?.["cache-end"] != null ? cache["cache-end"] : pos + (readahead || 0);

  const speedVal = cache?.["raw-input-rate"] ?? cacheSpeed;
  const speed =
    speedVal != null && speedVal > 0
      ? `${(speedVal / (1024 * 1024)).toFixed(2)} MB/s (${speedVal.toFixed(0)} B/s)`
      : "0.00 B/s";
  const ram = formatBytes(cache?.["total-bytes"]);
  const fwRam = formatBytes(cache?.["fw-bytes"]);
  const disk = cache?.["file-cache-bytes"] ? formatBytes(cache["file-cache-bytes"]) : "(disabled)";
  const state = cache?.["eof-cached"]
    ? "eof"
    : bufferingState != null && bufferingState < 100
      ? `buffering (${bufferingState}%)`
      : readahead && readahead > 0
        ? "buffering / ready"
        : "idle";

  const ranges = cache?.["seekable-ranges"] || [];
  const rangeLines =
    ranges.length > 0
      ? ranges.map(
          (r, i) => `  Range ${i + 1}: ${formatDuration(r.start)} - ${formatDuration(r.end)}`,
        )
      : [`  Range 1: ${formatDuration(startPts)} - ${formatDuration(endPts)}`];

  return `Cache Info:
Packet-Queue: ${formatDuration(startPts)} - ${formatDuration(endPts)}
Readahead: ${formatDuration(readahead || 0)}
State: ${state}
Speed: ${speed}
Total RAM: ${ram}
Forward RAM: ${fwRam}
Disk Cache: ${disk}
Ranges:
  Start Cached: ${cache?.["bof-cached"] ? "yes" : "no"}
  End Cached: ${cache?.["eof-cached"] ? "yes" : "no"}
${rangeLines.join("\n")}`;
}

// -------------------------------------------------------------
// PAGE 4: Active Key Bindings
// -------------------------------------------------------------
type BindingEntry = {
  key: string;
  cmd: string;
  comment?: string;
  priority?: number;
};

async function fetchPage4(): Promise<string> {
  const [inputBinds, bindingList] = await Promise.all([
    getMpvProp<BindingEntry[]>("input-bindings"),
    getMpvProp<BindingEntry[]>("binding-list"),
  ]);

  const rawList: BindingEntry[] = [];
  if (Array.isArray(inputBinds) && inputBinds.length > 0) {
    rawList.push(...inputBinds);
  } else if (Array.isArray(bindingList) && bindingList.length > 0) {
    rawList.push(...bindingList);
  }

  // Display only real active bindings reported by mpv (input-default-bindings=no in Harbor)
  const keyMap = new Map<string, BindingEntry>();
  for (const b of rawList) {
    if (b.key && b.cmd) keyMap.set(b.key, b);
  }

  const list = Array.from(keyMap.values());
  if (list.length === 0) {
    return "Active Key Bindings: (hint: scroll with UP/DOWN and search with /)\n\nNo active mpv key bindings found.";
  }

  // Group bindings by category (first word of command)
  const groups: Record<string, BindingEntry[]> = {};
  for (const b of list) {
    if (!b.cmd || !b.key) continue;
    const cat = b.cmd.trim().split(/\s+/)[0].toLowerCase() || "misc";
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(b);
  }

  const sortedCats = Object.keys(groups).sort();
  const lines: string[] = ["Active Key Bindings: (hint: scroll with UP/DOWN and search with /)"];

  for (const cat of sortedCats) {
    lines.push(`\n${cat}`);
    for (const b of groups[cat]) {
      const comment = b.comment ? ` # ${b.comment}` : "";
      lines.push(`  ${b.key.padEnd(16)} ${b.cmd}${comment}`);
    }
  }

  return lines.join("\n");
}

// -------------------------------------------------------------
// PAGE 5: Selected Tracks Info
// -------------------------------------------------------------
async function fetchPage5(): Promise<string> {
  const [path, mediaTitle, duration, chapter, fileSize, fileFormat, trackList] = await Promise.all([
    getMpvProp<string>("path"),
    getMpvProp<string>("media-title"),
    getMpvProp<number>("duration"),
    getMpvPropWithFallback<string>("chapter-metadata/title", "chapter-list/by-current/title"),
    getMpvProp<number>("file-size"),
    getMpvProp<string>("file-format"),
    getMpvProp<TrackEntry[]>("track-list"),
  ]);

  const { filename, cleanMediaTitle } = formatStatsFileAndTitle(path, mediaTitle);
  const title = cleanMediaTitle || filename;
  const dur = formatDuration(duration);
  const size = formatBytes(fileSize);
  const fmt = parseString(fileFormat, "stream");

  const lines: string[] = [
    "Tracks Info: (hint: scroll with UP/DOWN)",
    `File: ${filename}`,
    `Title: ${title}`,
    `Duration: ${dur}`,
  ];
  if (chapter) lines.push(`Chapter: ${chapter}`);
  lines.push(`Size: ${size}  Format/Protocol: ${fmt}`);

  const tracks = trackList || [];
  const videos = tracks.filter((t) => t.type === "video");
  const audios = tracks.filter((t) => t.type === "audio");
  const subs = tracks.filter((t) => t.type === "sub");

  if (videos.length > 0) {
    lines.push("\nVideo:");
    for (const t of videos) {
      lines.push(
        `  ID: ${t.id}  Demuxer ID: ${t["src-id"] ?? t.id}  FFmpeg Index: ${t["ff-index"] ?? 0}`,
      );
      const flags = [
        t.default ? "default" : "",
        t.external ? "external" : "original",
        t.selected ? "selected" : "",
      ]
        .filter(Boolean)
        .join(", ");
      if (flags) lines.push(`  Flags: ${flags}`);
      lines.push(`  Codec: ${t["decoder-desc"] || t.codec || "—"}`);
      const doviP = t["dolby-vision-profile"] ?? t["dovi-profile"];
      const doviL = t["dolby-vision-level"] ?? t["dovi-level"];
      if (doviP != null) {
        lines.push(`  Dolby Vision: Profile ${doviP}${doviL != null ? `  Level: ${doviL}` : ""}`);
      }
      if (t["demux-bitrate"])
        lines.push(`  Bitrate: ${(t["demux-bitrate"] / 1000).toFixed(2)} kbps`);
      if (t["demux-w"] && t["demux-h"])
        lines.push(`  Resolution: ${t["demux-w"]} x ${t["demux-h"]}`);
      if (t["demux-fps"]) lines.push(`  Frame Rate: ${t["demux-fps"].toFixed(3)} fps`);
    }
  }

  if (audios.length > 0) {
    lines.push("\nAudio:");
    for (const t of audios) {
      const heading = [t.lang, t.title].filter(Boolean).join(" - ");
      lines.push(
        `  ${heading ? `${heading} ` : ""}ID: ${t.id}  Demuxer ID: ${t["src-id"] ?? t.id}  FFmpeg Index: ${t["ff-index"] ?? 1}`,
      );
      const flags = [
        t.default ? "default" : "",
        t.external ? "external" : "original",
        t.selected ? "selected" : "",
      ]
        .filter(Boolean)
        .join(", ");
      if (flags) lines.push(`  Flags: ${flags}`);
      lines.push(`  Codec: ${t["decoder-desc"] || t.codec || "—"}`);
      if (t.lang) lines.push(`  Language: ${t.lang}`);
      const ch = t["demux-channel-count"] || t["demux-channels"];
      if (ch) lines.push(`  Channels: ${ch}`);
      if (t["demux-samplerate"]) lines.push(`  Sample Rate: ${t["demux-samplerate"]} Hz`);
      if (t["demux-bitrate"])
        lines.push(`  Bitrate: ${(t["demux-bitrate"] / 1000).toFixed(2)} kbps`);
    }
  }

  if (subs.length > 0) {
    lines.push("\nSub:");
    for (const t of subs) {
      const safeTitle = t.title ? redactUrl(t.title) : "";
      const heading = [t.lang, safeTitle].filter(Boolean).join(" - ");
      lines.push(
        `  ${heading ? `${heading} ` : ""}ID: ${t.id}  FFmpeg Index: ${t["ff-index"] ?? 0}`,
      );
      if (t["external-filename"]) lines.push(`  File: ${redactUrl(t["external-filename"])}`);
      const flags = [
        t.default ? "default" : "",
        t.external ? "external" : "original",
        t.selected ? "selected" : "",
      ]
        .filter(Boolean)
        .join(", ");
      if (flags) lines.push(`  Flags: ${flags}`);
      lines.push(`  Codec: ${t["decoder-desc"] || t.codec || "—"}`);
      if (t.lang) lines.push(`  Language: ${t.lang}`);
    }
  }

  return lines.join("\n");
}

// -------------------------------------------------------------
// PAGE 0: Internal Performance Info & Loaded Scripts
// -------------------------------------------------------------
type PerfEntry = {
  name?: string;
  text?: string;
  value?: number;
};

async function fetchPage0(): Promise<string> {
  const [perfList, scriptsOpt] = await Promise.all([
    getMpvProp<PerfEntry[]>("perf-info"),
    getMpvProp<string[] | string>("options/scripts"),
  ]);

  const lines: string[] = [];
  lines.push("Internal Performance Info: (hint: scroll with UP/DOWN)\n");

  let hasEntries = false;
  if (Array.isArray(perfList) && perfList.length > 0) {
    hasEntries = true;
    for (let i = 0; i < perfList.length; i++) {
      const item = perfList[i];
      const name = item.name || `entry_${i + 1}`;
      const val = item.text ?? (item.value != null ? `${item.value} µs` : "");
      lines.push(`  [${i + 1}] ${name}: ${val}`);
    }
  }

  // Loaded Scripts section
  const loadedScripts: string[] = [];
  if (Array.isArray(scriptsOpt)) {
    loadedScripts.push(...scriptsOpt.filter(Boolean));
  } else if (typeof scriptsOpt === "string" && scriptsOpt.trim()) {
    loadedScripts.push(
      ...scriptsOpt
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );
  }

  if (loadedScripts.length > 0) {
    lines.push("\nLoaded Scripts:");
    loadedScripts.forEach((s, idx) => {
      lines.push(`  [${idx + 1}] ${s}`);
    });
  }

  if (!hasEntries && loadedScripts.length === 0) {
    lines.push("  No internal performance counters registered yet.");
    lines.push("  (perf-info is populated during active playback and script execution)");
  }

  return lines.join("\n");
}

function renderFormattedValue(prevKey: string | null, text: string) {
  // 1. Dropped Frames: Highlight any positive drop counts in pure red text (no box)
  if (prevKey === "Dropped Frames:") {
    const parts: Array<{ abnormal: boolean; text: string }> = [];
    const regex = /(\b[1-9]\d*\s*\((?:decoder|output|mistimed|delayed)\))/g;
    let lastIdx = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      if (m.index > lastIdx) parts.push({ abnormal: false, text: text.slice(lastIdx, m.index) });
      parts.push({ abnormal: true, text: m[1] });
      lastIdx = regex.lastIndex;
    }
    if (lastIdx < text.length) parts.push({ abnormal: false, text: text.slice(lastIdx) });
    return (
      <>
        {parts.map((p, idx) =>
          p.abnormal ? (
            <span key={idx} className="font-bold text-red-400">
              {p.text}
            </span>
          ) : (
            <span key={idx} className="text-ink">
              {p.text}
            </span>
          ),
        )}
      </>
    );
  }

  // 2. A-V Sync Drift: Pure red text if above zero or in bad condition (>= 50ms)
  if (prevKey === "A-V:") {
    const n = parseInt(text.replace(/[^0-9+-]/g, ""), 10);
    const isBadAv = !isNaN(n) && (n > 0 || Math.abs(n) >= 50);
    if (isBadAv) {
      return <span className="font-bold text-red-400">{text}</span>;
    }
    return <span className="text-ink">{text}</span>;
  }

  // 3. Cache State: Buffering / stall in red text
  if (prevKey === "State:" && text.includes("buffering")) {
    return <span className="font-bold text-red-400">{text}</span>;
  }

  // 4. HW Acceleration: Software fallback in amber warning
  if (prevKey === "HW:" && text.trim() === "no") {
    return <span className="font-semibold text-amber-400/90">{text}</span>;
  }

  return <span className="text-ink">{text}</span>;
}

function FormattedStatsLine({ line, pageIndex }: { line: string; pageIndex: number }) {
  // Empty line gives clean vertical rhythm between sections
  if (!line || !line.trim()) {
    return <div className="h-2" />;
  }

  const trimmed = line.trim();

  // Error lines
  if (trimmed.startsWith("Error")) {
    return <div className="font-bold text-red-400">{line}</div>;
  }

  // Page 4: Active Key Bindings specialized styling
  if (pageIndex === 4) {
    if (trimmed.startsWith("Active Key Bindings:")) {
      return (
        <div className="mb-2 border-b border-edge-soft/60 pb-1 font-bold text-accent text-[12px] tracking-wide">
          {line}
        </div>
      );
    }
    // Category title (e.g. "audio", "video", "misc")
    if (/^[a-z0-9_-]+$/i.test(trimmed)) {
      return (
        <div className="mt-3 mb-1 border-b border-edge-soft/40 pb-0.5 font-bold uppercase tracking-wider text-accent text-[11px]">
          {trimmed}
        </div>
      );
    }
    // Binding row: "  SPACE            cycle pause # comment"
    const bindMatch = line.match(/^(\s*)([^\s]+)(\s{2,})([^#]+)(#.*)?$/);
    if (bindMatch) {
      const [, indent, key, space, cmd, comment] = bindMatch;
      return (
        <div className="leading-relaxed whitespace-pre-wrap">
          <span>{indent}</span>
          <span className="rounded border border-accent/30 bg-accent/15 px-1.5 py-0.5 font-bold text-accent text-[11px]">
            {key}
          </span>
          <span>{space.length > 2 ? space.slice(2) : " "}</span>
          <span className="font-medium text-ink">{cmd.trim()}</span>
          {comment && <span className="ml-2 italic text-ink-subtle">{comment}</span>}
        </div>
      );
    }
  }

  // Major section headings across all pages
  if (
    trimmed === "Video:" ||
    trimmed === "Audio:" ||
    trimmed === "Sub:" ||
    trimmed === "Fresh:" ||
    trimmed === "Redraw:" ||
    trimmed === "Cache Info:" ||
    trimmed === "Ranges:" ||
    trimmed.startsWith("Tracks Info:") ||
    trimmed.startsWith("Active Shaders") ||
    trimmed.startsWith("Frame Timings:") ||
    trimmed.startsWith("Internal Performance Info:") ||
    trimmed.startsWith("Loaded Scripts:")
  ) {
    if (
      trimmed.startsWith("Frame Timings:") ||
      trimmed.startsWith("Active Shaders") ||
      trimmed.startsWith("Internal Performance Info:")
    ) {
      const colonIdx = trimmed.indexOf(":");
      const title = colonIdx !== -1 ? trimmed.slice(0, colonIdx + 1) : trimmed;
      const hint = colonIdx !== -1 ? trimmed.slice(colonIdx + 1) : "";
      return (
        <div className="mt-3 mb-1 border-b border-edge-soft/40 pb-1 text-[10px] font-bold text-ink-subtle">
          <span className="uppercase tracking-[0.2em]">{title}</span>
          {hint && (
            <span className="ml-1.5 text-[10.5px] font-normal normal-case tracking-normal text-ink-subtle">
              {hint}
            </span>
          )}
        </div>
      );
    }
    return (
      <div className="mt-3 mb-1 border-b border-edge-soft/40 pb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
        {trimmed}
      </div>
    );
  }

  // Timing lines ending with Fresh, Redraw, or Total
  const timingMatch = line.match(
    /^(\s*)(\d+)(\s*\/\s*)(\d+)(\s*\/\s*)(\d+)(\s+)(Fresh|Redraw|Total)$/,
  );
  if (timingMatch) {
    const [, indent, last, s1, avg, s2, peak, space, suffix] = timingMatch;
    const nLast = Number(last);
    const nAvg = Number(avg);
    const nPeak = Number(peak);
    // Overrun threshold for whole frame timing summary: >= 25,000 µs (25ms) or peak >= 50,000 µs
    const isOverrun = (val: number) => val >= 25000;
    const isPeakOverrun = (val: number) => val >= 50000;
    return (
      <div className="leading-relaxed whitespace-pre-wrap">
        <span>{indent}</span>
        <span className={isOverrun(nLast) ? "font-bold text-red-400" : "text-ink"}>{last}</span>
        <span>{s1}</span>
        <span className={isOverrun(nAvg) ? "font-bold text-red-400" : "text-ink"}>{avg}</span>
        <span>{s2}</span>
        <span className={isPeakOverrun(nPeak) ? "font-bold text-red-400" : "text-ink"}>{peak}</span>
        <span>{space}</span>
        <span className="font-semibold text-ink-muted">{suffix}</span>
      </div>
    );
  }

  // Page 2: Individual pass timing row: "     570 /     483 /    1311     5%  map frame (hwdec)"
  const passMatch = line.match(/^(\s*)(\d+)(\s*\/\s*)(\d+)(\s*\/\s*)(\d+)(\s+)(\d+%)(\s+)(.*)$/);
  if (passMatch) {
    const [, indent, last, s1, avg, s2, peak, sp1, pct, sp2, desc] = passMatch;
    const nLast = Number(last);
    const nAvg = Number(avg);
    const nPeak = Number(peak);
    const nPct = parseInt(pct, 10);
    // An individual shader pass is abnormal only if it single-handedly consumes >= 16,666 µs (16.6ms) or >= 80% of frame time
    const isPassLag = (val: number) => val >= 16666;
    const isPassPeakLag = (val: number) => val >= 33333;
    return (
      <div className="leading-relaxed whitespace-pre-wrap">
        <span>{indent}</span>
        <span className={isPassLag(nLast) ? "font-bold text-red-400" : "text-ink"}>{last}</span>
        <span>{s1}</span>
        <span className={isPassLag(nAvg) ? "font-bold text-red-400" : "text-ink"}>{avg}</span>
        <span>{s2}</span>
        <span className={isPassPeakLag(nPeak) ? "font-bold text-red-400" : "text-ink"}>{peak}</span>
        <span>{sp1}</span>
        <span className={nPct >= 80 ? "font-bold text-red-400" : "text-ink"}>{pct}</span>
        <span>{sp2}</span>
        <span className="text-ink">{desc}</span>
      </div>
    );
  }

  // Tokenize parameter keys & values
  const tokens = tokenizeStatsLine(line);
  let currentKey: string | null = null;
  return (
    <div className="leading-relaxed whitespace-pre-wrap">
      {tokens.map((t, i) => {
        if (t.type === "key") {
          currentKey = t.text;
          return (
            <span key={i} className="font-medium text-ink-muted">
              {t.text}
            </span>
          );
        }
        return <span key={i}>{renderFormattedValue(currentKey, t.text)}</span>;
      })}
    </div>
  );
}

export const KeybindStatsOverlay = memo(function KeybindStatsOverlay({
  snap: _snap,
  engine: _engine,
  page,
  onPageChange,
  onClose,
  showStats,
}: {
  snap?: PlayerSnapshot;
  engine?: string;
  page?: 0 | 1 | 2 | 3 | 4 | 5;
  onPageChange?: (page: 0 | 1 | 2 | 3 | 4 | 5) => void;
  onClose?: () => void;
  showStats?: boolean;
}) {
  const tr = useT();
  const { settings } = useSettings();
  const [activePage, setActivePage] = useState<number | null>(showStats ? (page ?? 1) : null);
  const [pageContent, setPageContent] = useState<string>("");
  const pollTimerRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);
  const currentRequestIdRef = useRef(0);
  const activePageRef = useRef<number | null>(activePage);
  activePageRef.current = activePage;

  // Sync with player showStats / page props
  useEffect(() => {
    if (showStats !== undefined) {
      setActivePage(showStats ? (page ?? 1) : null);
    }
  }, [showStats, page]);

  const handleClose = useCallback(() => {
    setActivePage(null);
    onClose?.();
  }, [onClose]);

  const handleTabClick = useCallback(
    (id: 0 | 1 | 2 | 3 | 4 | 5) => {
      currentRequestIdRef.current++;
      inFlightRef.current = false;
      setActivePage(id);
      onPageChange?.(id);
    },
    [onPageChange],
  );

  const fetchCurrentPage = useCallback(async (page: number) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const reqId = ++currentRequestIdRef.current;
    let text = "";
    try {
      if (page === 0) text = await fetchPage0();
      else if (page === 1) text = await fetchPage1();
      else if (page === 2) text = await fetchPage2();
      else if (page === 3) text = await fetchPage3();
      else if (page === 4) text = await fetchPage4();
      else if (page === 5) text = await fetchPage5();
      else text = await fetchPage1();
    } catch (e) {
      text = `Error loading Page ${page}: ${String(e)}`;
    } finally {
      if (reqId === currentRequestIdRef.current) {
        inFlightRef.current = false;
      }
    }
    if (reqId === currentRequestIdRef.current && activePageRef.current === page) {
      setPageContent(text);
    }
  }, []);

  // Listen for explicit hide events
  useEffect(() => {
    const handleHide = () => {
      setActivePage(null);
      onClose?.();
    };

    window.addEventListener("harbor:stats-hide", handleHide);
    return () => {
      window.removeEventListener("harbor:stats-hide", handleHide);
    };
  }, [onClose]);

  // Polling loop while visible
  useEffect(() => {
    if (activePage == null || !settings.mpvDetailedStats) {
      setPageContent("");
      if (pollTimerRef.current != null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    void fetchCurrentPage(activePage);

    pollTimerRef.current = window.setInterval(() => {
      void fetchCurrentPage(activePage);
    }, 750);

    return () => {
      if (pollTimerRef.current != null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activePage, settings.mpvDetailedStats, fetchCurrentPage]);

  // Handle keyboard page switching (0-5) and Escape when open
  useEffect(() => {
    if (activePage == null || !settings.mpvDetailedStats) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) {
          return;
        }
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
        return;
      }
      const num = parseInt(e.key, 10);
      if (!isNaN(num) && num >= 0 && num <= 5 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        handleTabClick(num as 0 | 1 | 2 | 3 | 4 | 5);
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [activePage, settings.mpvDetailedStats, handleClose, handleTabClick]);

  if (!settings.mpvDetailedStats || activePage == null) return null;

  return (
    <div
      role="region"
      aria-label={tr("Playback stats · Page {page}", { page: activePage })}
      className="pointer-events-auto absolute start-6 top-20 z-30 flex w-[640px] max-w-[calc(100%-3rem)] select-none flex-col rounded-2xl border border-edge-soft bg-canvas/85 p-4 text-ink shadow-[0_18px_50px_-15px_rgba(0,0,0,0.7)] backdrop-blur-md animate-fade-in"
    >
      {/* Header & Page Tabs */}
      <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-edge-soft/60 pb-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {STATS_TABS.map((tab) => {
            const active = activePage === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabClick(tab.id)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? "bg-surface text-ink ring-1 ring-edge"
                    : "text-ink-muted hover:bg-surface/60 hover:text-ink"
                }`}
              >
                <span className="font-mono text-[10px] text-ink-subtle">{tab.id}</span>
                <span>{tr(tab.label)}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition-colors hover:bg-surface hover:text-ink"
          aria-label={tr("Close stats")}
        >
          <X size={14} strokeWidth={2.2} />
        </button>
      </div>

      {/* Stats Body */}
      <div
        key={activePage}
        className="max-h-[70vh] overflow-y-auto rounded-xl border border-edge-soft/50 bg-elevated/45 p-3.5 font-mono text-[11.5px] leading-relaxed text-ink select-text"
      >
        {pageContent ? (
          pageContent
            .split("\n")
            .map((line, idx) => <FormattedStatsLine key={idx} line={line} pageIndex={activePage} />)
        ) : (
          <div className="text-ink-subtle">{tr("Loading statistics...")}</div>
        )}
      </div>

      {/* Footer Hint */}
      <div className="mt-2.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
        <span>{tr("Playback stats · press I to hide")}</span>
        <span className="font-normal normal-case tracking-normal">
          {tr("Press 0–5 or click tabs to switch")}
        </span>
      </div>
    </div>
  );
});
