import { lastUnwatchedAt, manualEpisodeKeys, remoteWatchedKeys } from "@/lib/manual-watched";
import { isNuvioProviderActive, stremioProfileId } from "./active-profile-id";
import { setItemWithRecoveryDetailed } from "./storage-recovery";

const PREFIX = "harbor.manualunwatched.told.v1.";

/** For each title of the account the episodes that were taken back, and when that was. */
type Told = Record<string, Record<string, number>>;

function read(key: string): Told {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/**
 * The marks of which the account of whoever is there has to be told, for a title that it has as
 * `cid`. Here the title can have several `ids`: where their marks differ, the last one counts.
 */
export function openMarks(cid: string, ids: string[]) {
  const key = PREFIX + stremioProfileId();
  const before = read(key)[cid] ?? {};
  const watched = new Set<string>();
  /** With the time when each was taken back. */
  const unwatched = new Map<string, number>();
  for (const id of ids) {
    const marks = manualEpisodeKeys(id);
    // The account knows the marks that came from it, and another device can have taken them back.
    const came = remoteWatchedKeys(id);
    for (const episode of marks.watched) {
      if (came.has(episode)) continue;
      watched.add(episode);
      unwatched.delete(episode);
    }
    for (const episode of marks.unwatched) {
      const [season, number] = episode.split(":").map(Number);
      const at = lastUnwatchedAt(id, season, number);
      // Another device can have watched it since the account was told.
      if (at <= before[episode]) continue;
      watched.delete(episode);
      unwatched.set(episode, at);
    }
  }
  /** Says that the account knows by now what was taken back, or these episodes of it. */
  const told = (episodes: Iterable<string> = unwatched.keys()): void => {
    // Nothing is written to Stremio while Nuvio is in use, although it counts as done.
    if (isNuvioProviderActive()) return;
    const all = read(key);
    const title = { ...all[cid] };
    for (const episode of watched) delete title[episode];
    for (const episode of episodes) {
      const at = unwatched.get(episode);
      if (at !== undefined) title[episode] = at;
    }
    if (Object.keys(title).length > 0) all[cid] = title;
    else if (all[cid]) delete all[cid];
    else return;
    setItemWithRecoveryDetailed(key, JSON.stringify(all));
  };
  return { watched, unwatched, told };
}
