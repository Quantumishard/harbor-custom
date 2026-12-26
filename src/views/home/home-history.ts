import { animeCwIdsVersion, subscribeAnimeCwIds } from "@/lib/anime-cw-ids";
import { getPlaybackRevision, recentlyPlayed, subscribePlayback } from "@/lib/playback-history";
import { localCwVersion, subscribeLocalCw } from "@/lib/local-cw";

// Keep the profile-aware history listener alive while the page is parked.
// Only rebuild its watched index when the carousel can use it.
export function homeHistory() {
  let active = true;
  let revision = getPlaybackRevision();
  let current = {
    localWatched: recentlyPlayed(),
    localCwVer: localCwVersion(),
    animeIdsVersion: animeCwIdsVersion(),
  };
  const listeners = new Set<() => void>();
  function refresh() {
    if (!active) return;
    const next = getPlaybackRevision();
    const localCwVer = localCwVersion();
    const animeIdsVersion = animeCwIdsVersion();
    if (
      revision === next &&
      current.localCwVer === localCwVer &&
      current.animeIdsVersion === animeIdsVersion
    )
      return;
    const localWatched = revision === next ? current.localWatched : recentlyPlayed();
    revision = next;
    current = { localWatched, localCwVer, animeIdsVersion };
    for (const notify of listeners) notify();
  }
  return {
    snapshot: () => current,
    setActive(value: boolean) {
      active = value;
      if (active) refresh();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      const playback = subscribePlayback(refresh);
      const cw = subscribeLocalCw(refresh);
      const aliases = subscribeAnimeCwIds(refresh);
      refresh();
      return () => {
        listeners.delete(notify);
        playback();
        cw();
        aliases();
      };
    },
  };
}
