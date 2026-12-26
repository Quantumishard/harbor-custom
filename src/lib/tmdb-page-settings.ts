import { useMemo, useSyncExternalStore } from "react";
import { isKeyRefused, subscribeRefusedKeys } from "@/lib/providers/tmdb/refused-key";
import { useSettings, type Settings } from "@/lib/settings";

export function useTmdbKeyRefused(): boolean {
  const { settings } = useSettings();
  return useSyncExternalStore(subscribeRefusedKeys, () => isKeyRefused(settings.tmdbKey));
}

/**
 * The settings for a page that is built from TMDB: a key TMDB refuses counts as none, so the page
 * shows what it has without one. Only for reading; the stored key stays as it was typed.
 */
export function useTmdbPageSettings(): Settings {
  const { settings } = useSettings();
  const refused = useTmdbKeyRefused();
  return useMemo(() => (refused ? { ...settings, tmdbKey: "" } : settings), [settings, refused]);
}
