import { useEffect, useMemo, useState } from "react";
import { useAnilist } from "./provider";
import { loadAnilistWatchedMap } from "./watched-map";

type Watches = Map<string, Set<string>>;

function reconcile(prev: Watches, next: Watches) {
  if (prev.size !== next.size) return next;
  for (const [id, watched] of next) {
    const old = prev.get(id);
    if (!old || old.size !== watched.size) return next;
    for (const episode of watched) if (!old.has(episode)) return next;
  }
  return prev;
}

// Recommendations, the hero and the library can resolve in any order.
// Keep their shared watch state stable as overlapping sets of IDs arrive.
export function useAnilistWatchedMap(ids: readonly string[]) {
  const { isConnected, session } = useAnilist();
  const key = useMemo(
    () => (isConnected ? [...new Set(ids)].sort().join("|") : ""),
    [ids, isConnected],
  );
  const [watches, setWatches] = useState<Watches>(() => new Map());
  useEffect(() => {
    if (!key) {
      setWatches((prev) => (prev.size ? new Map() : prev));
      return;
    }
    let cancelled = false;
    loadAnilistWatchedMap(key.split("|"))
      .then((next) => {
        if (!cancelled) setWatches((prev) => reconcile(prev, next));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key, session]);
  return watches;
}
