import { normalizeLang } from "./language";
import type { SubResult } from "./types";

/** One subtitle as one addon offers it, without its place in the reply ("OpenSubtitles V3 #2" or an id). */
export function subtitleRowKey(row: SubResult): string {
  const title = (row.title || "").replace(/ #\d+$/, "");
  return `${normalizeLang(row.lang)}|${row.url}|${title}|${row.format || ""}`;
}

/** The rows of a newer search first, then the ones on screen that it did not bring back. */
export function mergeSubtitleRows(
  found: readonly SubResult[],
  shown: readonly SubResult[],
): SubResult[] {
  const keys = new Set(found.map(subtitleRowKey));
  return [...found, ...shown.filter((row) => !keys.has(subtitleRowKey(row)))];
}
