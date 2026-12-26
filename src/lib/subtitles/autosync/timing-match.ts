import { invoke } from "@tauri-apps/api/core";
import type { SubCue } from "@/lib/subtitles/parser";
import { isDelayOnlyTransform, type SyncTransform } from "./fp-gate";
import type { PipelineOutcome } from "./pipeline";

/** Reply of the native `subsync_align_builtin` and `subsync_align_speech` commands. */
export type NativeAlignment = {
  status: "matched" | "different" | "unavailable";
  segments: Array<{ fromSec: number; toSec: number; offsetSec: number; ratio: number }>;
  score: number;
  lead: number;
  trackLanguage: string | null;
  heardSec: number;
  span: number;
};

type Media = {
  url: string;
  headers?: Record<string, string>;
  cues: SubCue[];
  durationSec: number;
  sessionId: string;
};

const PERCEPTIBLE_SEC = 0.25;
/** Speech places a subtitle to within about half a second, so a smaller change could make it worse. */
const SPEECH_PRECISION_SEC = 0.6;
/** With less of the film heard, a small speed difference cannot be told from a shift. */
const WHOLE_FILM_SPAN = 0.6;

const pairs = (cues: SubCue[]) => cues.map((cue) => [cue.start, cue.end] as [number, number]);

export function alignWithBuiltinSubtitles(media: Media): Promise<NativeAlignment> {
  return invoke<NativeAlignment>("subsync_align_builtin", {
    source: media.url,
    headers: media.headers ?? null,
    cues: pairs(media.cues),
    durationSec: media.durationSec,
    sessionId: media.sessionId,
  });
}

export function alignWithSpeech(
  media: Media & {
    mapSpec?: string;
    budgetSec: number;
    torrent?: { infoHash: string; fileIdx: number };
  },
): Promise<NativeAlignment> {
  return invoke<NativeAlignment>("subsync_align_speech", {
    url: media.url,
    headers: media.headers ?? null,
    cues: pairs(media.cues),
    durationSec: media.durationSec,
    mapSpec: media.mapSpec ?? null,
    budgetSec: media.budgetSec,
    torrent: media.torrent ?? null,
    sessionId: media.sessionId,
  });
}

export function alignmentTransform(result: NativeAlignment): SyncTransform | null {
  const { segments } = result;
  if (result.status !== "matched" || segments.length === 0) return null;
  if (segments.length === 1) {
    const { offsetSec, ratio } = segments[0];
    return { kind: "affine", offsetSec, ratio };
  }
  return {
    kind: "piecewise",
    segments: segments.map((segment, i) => ({
      ...segment,
      fromSec: i === 0 ? 0 : segment.fromSec,
      toSec: i === segments.length - 1 ? Infinity : segment.toSec,
    })),
  };
}

/** The furthest any line moves. */
export function largestShiftSec(cues: SubCue[], transform: SyncTransform): number {
  let most = 0;
  for (const { start } of cues) {
    const { offsetSec, ratio } =
      transform.kind === "affine"
        ? transform
        : (transform.segments.find((s) => start >= s.fromSec && start < s.toSec) ??
          transform.segments[transform.segments.length - 1]);
    most = Math.max(most, Math.abs(offsetSec + (ratio - 1) * start));
  }
  return most;
}

/** What to do with a native match. Null when it cannot be used, so other methods should run. */
export function alignmentOutcome(
  result: NativeAlignment,
  cues: SubCue[],
  source: "builtin" | "speech",
  /** The viewer's choice for corrections worked out from audio: apply them, or ask first. */
  applySpeech = true,
): PipelineOutcome | null {
  const candidate = alignmentTransform(result);
  if (!candidate) return null;
  const partial = source === "speech" && result.span < WHOLE_FILM_SPAN;
  if (partial && !isDelayOnlyTransform(candidate)) return null;
  const smallest = source === "builtin" ? PERCEPTIBLE_SEC : SPEECH_PRECISION_SEC;
  const aligned = largestShiftSec(cues, candidate) < smallest;
  return {
    decision: {
      decision: aligned ? "refuse" : source === "builtin" || applySpeech ? "apply" : "offer",
      reason: aligned ? "The subtitle already lines up." : "The subtitle was lined up.",
      bindingRule: aligned
        ? "already-good"
        : source === "builtin"
          ? "embedded-text-reference"
          : partial
            ? "speech-timing-partial"
            : "speech-timing",
      pCorrect: partial ? 0.6 : 0.95,
      transform: candidate,
    },
    candidate,
    evidence: [],
    tiersRun: [],
    ...(partial ? { bestEffort: true } : {}),
  };
}

export function coversWholeFilm(result: NativeAlignment): boolean {
  return result.status === "matched" && result.span >= WHOLE_FILM_SPAN;
}
