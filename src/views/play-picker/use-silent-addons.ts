import { useEffect, useMemo, useState } from "react";
import type { Addon } from "@/lib/addons";
import type { AddonProgress } from "@/lib/streams/addons";

/** Long enough for an add-on that is only slow today. */
const PATIENCE_MS = 5000;
const NOBODY: string[] = [];

/** The add-ons that have not answered after a few seconds, by name. */
export function useSilentAddons(
  addons: Addon[] | null,
  { queriedAddonIds, settledAddonIds }: AddonProgress,
  startedAt: number | null,
  done: boolean,
): string[] {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (startedAt == null || done) return;
    const id = window.setTimeout(() => setLate(true), PATIENCE_MS);
    return () => window.clearTimeout(id);
  }, [startedAt, done]);
  return useMemo(() => {
    if (!late || done) return NOBODY;
    const settled = new Set(settledAddonIds);
    const names = new Map(addons?.map((a) => [a.manifest.id, a.manifest.name]));
    const silent = queriedAddonIds.filter((id) => !settled.has(id)).map((id) => names.get(id));
    return [...new Set(silent.filter((name): name is string => !!name))];
  }, [late, done, addons, queriedAddonIds, settledAddonIds]);
}
