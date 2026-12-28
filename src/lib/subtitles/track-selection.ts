import { langScore } from "./language";
import { subtitleConfidenceRank, type SubtitleMatchConfidence } from "./release-match";
import type { SubtitleTimingStatus } from "./candidate-preflight";

type SelectableSubtitleTrack = {
  id: string;
  lang?: string;
  default?: boolean;
  external?: boolean;
  prepared?: boolean;
  autoSelectionEligible?: boolean;
  forced?: boolean;
  foreignOnly?: boolean;
  title?: string;
  label?: string;
  matchScore?: number;
  matchConfidence?: SubtitleMatchConfidence;
  timingStatus?: SubtitleTimingStatus;
};

export function isForcedTrack(track: SelectableSubtitleTrack): boolean {
  return (
    track.forced === true ||
    track.foreignOnly === true ||
    /\bforced\b/i.test(`${track.title ?? ""} ${track.label ?? ""}`)
  );
}

function sourceRank(track: SelectableSubtitleTrack, preferEmbedded: boolean): number {
  if (!track.external) return preferEmbedded ? 3 : 0;
  const text = `${track.title ?? ""} ${track.label ?? ""}`.toLowerCase();
  return text.includes("opensubtitles") ? 1 : 2;
}

function confidenceRank(track: SelectableSubtitleTrack, preferEmbedded: boolean): number {
  if (!track.external) return preferEmbedded ? 4 : 3;
  return subtitleConfidenceRank(track.matchConfidence ?? "low");
}

export function isAutoSelectableSubtitleTrack(track: SelectableSubtitleTrack): boolean {
  return (
    track.autoSelectionEligible !== false &&
    (!track.external || (track.prepared === true && track.autoSelectionEligible === true)) &&
    track.timingStatus !== "different-cut" &&
    track.timingStatus !== "invalid" &&
    track.matchConfidence !== "incompatible"
  );
}

export function subtitleAutoSelectionSignature(tracks: readonly SelectableSubtitleTrack[]): string {
  return tracks
    .map((track) =>
      JSON.stringify([
        track.id,
        track.lang,
        track.external,
        track.prepared,
        track.autoSelectionEligible,
        track.forced,
        track.foreignOnly,
        track.title,
        track.label,
        track.default,
        track.matchScore,
        track.matchConfidence,
        track.timingStatus,
      ]),
    )
    .join(",");
}

export function pickDesiredSubtitleTrack<T extends SelectableSubtitleTrack>(
  tracks: T[],
  preferredLanguages: string[],
  preferEmbedded: boolean,
  forcedOnly = false,
): T | null {
  const eligible = tracks.filter(
    (track) =>
      (isForcedTrack(track) === forcedOnly || (!forcedOnly && preferEmbedded && !track.external)) &&
      isAutoSelectableSubtitleTrack(track) &&
      langScore(track.lang ?? "", preferredLanguages) >= 0,
  );
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    const languageDelta =
      langScore(b.lang ?? "", preferredLanguages) - langScore(a.lang ?? "", preferredLanguages);
    if (languageDelta !== 0) return languageDelta;
    // Timing confidence must not override an explicit embedded-source preference.
    if (preferEmbedded) {
      const embeddedDelta = Number(!b.external) - Number(!a.external);
      if (embeddedDelta !== 0) return embeddedDelta;
    }
    // Prefer full dialogue within the same source and language unless forced-only was requested.
    const forcedDelta = Number(isForcedTrack(a)) - Number(isForcedTrack(b));
    if (forcedDelta !== 0) return forcedDelta;
    const timingDelta = Number(b.timingStatus === "aligned") - Number(a.timingStatus === "aligned");
    if (timingDelta !== 0) return timingDelta;
    const confidenceDelta = confidenceRank(b, preferEmbedded) - confidenceRank(a, preferEmbedded);
    if (confidenceDelta !== 0) return confidenceDelta;
    const matchDelta = (b.matchScore ?? 0) - (a.matchScore ?? 0);
    if (matchDelta !== 0) return matchDelta;
    const sourceDelta = sourceRank(b, preferEmbedded) - sourceRank(a, preferEmbedded);
    if (sourceDelta !== 0) return sourceDelta;
    return Number(b.default === true) - Number(a.default === true);
  });
  return eligible[0];
}

/**
 * True when the track preferences land on an embedded track. Autoloaded external
 * candidates must then not replace it automatically, even when they measure better.
 */
export function desiredSubtitleIsEmbedded<T extends SelectableSubtitleTrack>(
  tracks: readonly T[],
  preferredLanguages: string[],
  preferEmbedded: boolean,
): boolean {
  if (!preferEmbedded) return false;
  const desired = pickDesiredSubtitleTrack([...tracks], preferredLanguages, preferEmbedded);
  return desired != null && desired.external !== true;
}
