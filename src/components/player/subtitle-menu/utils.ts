import type { TrackInfo } from "@/lib/player/bridge";
import { subtitleTrackLanguageLabel, subtitleTrackTitle } from "@/lib/subtitles/track-label";
import type { SubtitleContentContext } from "./subtitle-context-store";
import type { Group, SubtitleMenuProps } from "./types";
import type { GeneratedSubtitleGroup } from "@/lib/subtitles/types";
import type { TranslationJob } from "@/lib/subtitles/translation-jobs";

export function buildOverlayState(
  props: SubtitleMenuProps,
  preferredLanguages: string[],
  subtitleContext: SubtitleContentContext | null,
  translationState?: {
    generated: GeneratedSubtitleGroup[];
    translations: TranslationJob[];
    addedUrls: string[];
  },
) {
  return {
    tracks: props.tracks,
    selectedId: props.selectedId,
    delaySec: props.delaySec,
    metaImdbId: props.metaImdbId ?? null,
    metaTitle: props.metaTitle ?? null,
    metaReleaseDate: props.metaReleaseDate ?? null,
    season: props.season ?? null,
    episode: props.episode ?? null,
    preferredLanguages,
    subtitleContext,
    ...translationState,
  };
}

export function groupByLang(tracks: TrackInfo[]): Group[] {
  const map = new Map<string, Group>();
  for (const t of tracks) {
    const display = subtitleTrackLanguageLabel(t);
    const key = display.toLowerCase();
    let g = map.get(key);
    if (!g) {
      g = { langKey: key, langDisplay: display, variants: [] };
      map.set(key, g);
    }
    g.variants.push(t);
  }
  return [...map.values()];
}

export type SourceGroup = { source: string; tracks: TrackInfo[] };

/** Sections keep the list's own order, so the source with the best match comes first. */
export function groupBySource(
  tracks: TrackInfo[],
  sourceOf: (track: TrackInfo) => string,
): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const track of tracks) {
    const source = sourceOf(track);
    const key = source.toLowerCase();
    const group = groups.get(key);
    if (group) group.tracks.push(track);
    else groups.set(key, { source, tracks: [track] });
  }
  return [...groups.values()];
}

const BY_SOURCE_KEY = "harbor.subtitles.bySource";

export function readBySource(): boolean {
  try {
    return localStorage.getItem(BY_SOURCE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeBySource(on: boolean): void {
  try {
    if (on) localStorage.setItem(BY_SOURCE_KEY, "1");
    else localStorage.removeItem(BY_SOURCE_KEY);
  } catch {
    // The choice still applies until the menu closes.
  }
}

export function variantTitle(t: TrackInfo): string {
  return subtitleTrackTitle(t);
}

export function variantSubtitle(t: TrackInfo): string {
  const parts: string[] = [];
  parts.push(t.external ? "External" : "Embedded");
  if (t.codec) parts.push(t.codec);
  if (t.forced) parts.push("Forced");
  if (t.hearingImpaired) parts.push("SDH");
  if (t.default) parts.push("Default");
  return parts.join(" · ");
}

export function isVeryNewRelease(date?: string | null): boolean {
  if (!date) return false;
  const t = Date.parse(date);
  if (Number.isNaN(t)) return false;
  const days = (Date.now() - t) / 86_400_000;
  return days < 14;
}
