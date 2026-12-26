import type { CSSProperties } from "react";
import { MANGA_READER_PREFS_KEY } from "@/lib/manga/private-reading";
import type { ReaderBg, ReaderFit, ReaderPrefs } from "./reader-types";

export const PREFS_KEY = MANGA_READER_PREFS_KEY;

export const DEFAULT_PREFS: ReaderPrefs = {
  mode: "long",
  fit: "width",
  bg: "dark",
  zoom: 1,
  rtl: true,
  autoNextChapter: true,
  navPos: "stack-br",
  doubleGap: 0,
  smartSpreads: true,
  singleCover: false,
  flipSound: true,
  focusMode: false,
  cropBorders: false,
  privateReading: false,
  hideChapterEndHint: false,
  enablePageDownload: false,
};

export function loadPrefs(key = PREFS_KEY): ReaderPrefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

export const BG: Record<ReaderBg, string> = {
  dark: "bg-[#0b0b0d]",
  gray: "bg-neutral-800",
  light: "bg-neutral-100",
};

export const BG_HEX: Record<ReaderBg, string> = {
  dark: "#0b0b0d",
  gray: "#262626",
  light: "#f5f5f5",
};

export function pageStyle(fit: ReaderFit, zoom: number): CSSProperties {
  if (fit === "height")
    return { height: `${Math.round(94 * zoom)}vh`, width: "auto", maxWidth: "100%" };
  if (fit === "original") return { width: `${Math.round(zoom * 100)}%`, maxWidth: "none" };
  return { width: "100%", maxWidth: `${Math.round(880 * zoom)}px` };
}

export function doublePageStyle(
  fit: ReaderFit,
  zoom: number,
  gap = DEFAULT_PREFS.doubleGap,
): CSSProperties {
  // Each page gets its own width budget. Do not halve the single-page cap:
  // wide displays have room for two full-size pages. Reserve the reader's
  // horizontal padding, spread gap and a scrollbar allowance.
  const available = `max(1px, calc((100vw - ${32 + Math.max(0, gap) + 8}px) / 2))`;
  if (fit === "width")
    return { width: `min(${Math.round(880 * zoom)}px, ${available})`, maxWidth: "100%" };
  if (fit === "original") return { width: `${Math.round(zoom * 100)}%`, maxWidth: available };
  return { maxHeight: `${Math.round(92 * zoom)}vh`, maxWidth: available, width: "auto" };
}
