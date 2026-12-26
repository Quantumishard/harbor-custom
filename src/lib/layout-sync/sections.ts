// Concrete modules, never the @/lib/profile-sync barrel. The barrel re-exports
// ProfileSyncRunner, which imports this layer's register module, so going through it
// would close a cycle whose only protection is evaluation order.
import { localIdFor, syncIdFor } from "@/lib/profile-sync/id-map";
import { registerSection } from "@/lib/profile-sync/sections";
import type { SectionAdapter } from "@/lib/profile-sync/types";
import {
  mergeWatchedBy,
  normalizeWatchedBy,
  type WatchedByMap,
} from "@/lib/profile-sync/watched-by-merge";
import { registerPrefsSections } from "@/lib/settings-sync/prefs-sections";
import { readWatchedByMap, replaceWatchedByMap } from "@/lib/watched-by";
import { registerStoreSections } from "./stores";

function mapWatchers(map: WatchedByMap, idOf: (id: string) => string | null): WatchedByMap {
  const out: WatchedByMap = {};
  for (const [mediaId, entry] of Object.entries(map)) {
    const p = idOf(entry.p);
    if (p) out[mediaId] = { ...entry, p };
  }
  return out;
}

/**
 * The one section that merges per key instead of replacing whole. Two devices writing
 * different mediaIds never collide, and two writing the same one genuinely do have a
 * later watcher. Profile ids differ on every device, so the account holds sync ids.
 */
const watchedBySection: SectionAdapter = {
  read: () => mapWatchers(readWatchedByMap(), syncIdFor),
  write: (_profileId, value) => {
    const incoming = mapWatchers(normalizeWatchedBy(value), localIdFor);
    // Entries of profiles the account does not know yet exist only here.
    const unsent = Object.fromEntries(
      Object.entries(readWatchedByMap()).filter(([, entry]) => !syncIdFor(entry.p)),
    );
    replaceWatchedByMap({ ...unsent, ...incoming });
    return true;
  },
  merge: (local, incoming) => mergeWatchedBy(local, incoming),
};

export function registerLayoutSections(): void {
  registerPrefsSections();
  registerStoreSections();
  registerSection("watchedby", watchedBySection);
}
