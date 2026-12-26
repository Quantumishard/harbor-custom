import { useCallback, useMemo, useSyncExternalStore } from "react";
import { getUiLanguage, LANGUAGES, type UiLanguage } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { aiIsGroq, aiKey } from "@/lib/ai-models";
import { readMusicPreference, writeMusicPreference } from "./preferences";
import { translateLyrics } from "./lyrics-translation";
import { prepareLyricTranslation, type LyricLine } from "./lyrics";
import type { MusicTrack } from "./types";

const LYRIC_TARGET_KEY = "harbor.lyrics.translate-to.v1";
type Entry = {
  key: string;
  lines: (string | null)[] | null;
  visible: boolean;
  pending: boolean;
  failed: boolean;
};
type Snapshot = { target: UiLanguage; entry: Entry | null };
let snapshot: Snapshot | undefined;
const listeners = new Set<() => void>();

function getSnapshot(): Snapshot {
  if (!snapshot) {
    const saved = readMusicPreference(LYRIC_TARGET_KEY);
    snapshot = {
      target: LANGUAGES.some(({ code }) => code === saved)
        ? (saved as UiLanguage)
        : getUiLanguage(),
      entry: null,
    };
  }
  return snapshot;
}

function publish(next: Snapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function lyricTranslationTrackKey(track: MusicTrack | null | undefined): string {
  return track
    ? JSON.stringify([track.connectorId ?? "", track.id, track.title, track.artist])
    : "";
}

export function visibleLyricTranslation(
  text: string | null | undefined,
  original: string,
): string | null {
  return text?.trim() && original.trim() && text.trim() !== original.trim() ? text : null;
}

function setTarget(next: UiLanguage) {
  if (!LANGUAGES.some(({ code }) => code === next) || next === getSnapshot().target) return;
  writeMusicPreference(LYRIC_TARGET_KEY, next);
  // Changing language invalidates even a pending result from the previous language.
  publish({ target: next, entry: null });
}

/** Shared session state across Now Playing, compact lyrics and full-page lyrics.
 * Only an explicit Translate action starts a request; closing a view never cancels
 * it. The exact track and original line sequence prevent stale/misaligned results. */
export function useLyricTranslation(
  track: MusicTrack | null | undefined,
  lyrics: LyricLine[] | null,
  enabled: boolean,
) {
  const { settings } = useSettings();
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const trackKey = lyricTranslationTrackKey(track);
  const key = useMemo(
    () =>
      enabled && trackKey && lyrics?.length
        ? JSON.stringify([trackKey, lyrics.map((line) => line.text)])
        : "",
    [enabled, trackKey, lyrics],
  );
  const entry = key && state.entry?.key === key ? state.entry : null;
  const toggle = useCallback(async () => {
    if (!key || !track || !lyrics?.length) return;
    const current = getSnapshot();
    const existing = current.entry?.key === key ? current.entry : null;
    if (existing?.pending) return;
    if (existing?.visible || (existing?.lines && !existing.failed)) {
      publish({
        ...current,
        entry: {
          ...existing,
          visible:
            !existing.visible &&
            !!existing.lines?.some((text, index) =>
              visibleLyricTranslation(text, lyrics[index]?.text ?? ""),
            ),
        },
      });
      return;
    }
    const pending: Entry = { key, lines: null, pending: true, visible: false, failed: false };
    publish({ ...current, entry: pending });
    try {
      const secret = aiKey(settings).trim();
      const input = await prepareLyricTranslation(track, lyrics);
      if (getSnapshot().entry !== pending) return;
      const result = await translateLyrics(
        input,
        current.target,
        secret ? { key: secret, model: settings.aiSearchModel, groq: aiIsGroq(settings) } : null,
      );
      if (getSnapshot().entry !== pending) return;
      const visible = result.some(
        (text, index) => !!visibleLyricTranslation(text, lyrics[index]?.text ?? ""),
      );
      const failed =
        !visible && lyrics.some((line, index) => line.text.trim() && !result[index]?.trim());
      publish({ ...getSnapshot(), entry: { key, lines: result, pending: false, visible, failed } });
    } catch {
      if (getSnapshot().entry === pending) {
        publish({ ...getSnapshot(), entry: { ...pending, pending: false, failed: true } });
      }
    }
  }, [key, lyrics, settings, track]);
  return {
    target: state.target,
    setTarget,
    toggle,
    visible: !!entry?.visible,
    pending: !!entry?.pending,
    failed: !!entry?.failed,
    lines: entry?.visible ? entry.lines : null,
  };
}
export type LyricTranslationController = ReturnType<typeof useLyricTranslation>;
