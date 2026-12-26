import { syncDurableStore } from "@/lib/durable-store";
import { getNuvioAccountId } from "./nuvio-client";
import {
  getPendingSyncKey,
  remapPendingChangesProfileId,
  writeCachedNuvioAddons,
} from "./nuvio-sync";

const ACCOUNT_ID = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi;

/** "….nuvio-2", "….nuvio-2.bucket.7", "….nuvio.slot.2", "harbor.nuvio.kid.2" */
const inName = (slot: number) =>
  new RegExp(`[.:]nuvio(?:-${slot}(?=[.:]|$)|\\.(?:[^/]*\\.)?${slot}$)`);

/** The names under which this PC keeps something for one slot of the account that is signed in. */
function namesOf(slot: number): string[] {
  const ofSlot = inName(slot);
  const account = getNuvioAccountId();
  const names: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (!name || !ofSlot.test(name)) continue;
    if ((name.match(ACCOUNT_ID) ?? []).every((id) => id === account)) names.push(name);
  }
  return names;
}

/**
 * Whose things are here when nothing else says so: before Harbor wrote down the account itself, one
 * without a profile was nobody once its sign-in ran out. `likely` when any of it is theirs.
 */
export function nuvioAccountInNames(likely: string): string | null {
  const found = new Set<string>();
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i) ?? "";
    if (/[.:]nuvio[.:]/.test(name)) name.match(ACCOUNT_ID)?.forEach((id) => found.add(id));
  }
  return found.has(likely) ? likely : ([...found][0] ?? null);
}

/** Writes all of it, `null` for a name that goes. One that has no room does not stop the others. */
function store(entries: ReadonlyMap<string, string | null>): void {
  let failed: unknown;
  // Everything out first: a storage that is almost full has room for it only once.
  for (const name of entries.keys()) localStorage.removeItem(name);
  for (const [name, value] of entries)
    try {
      if (value !== null) localStorage.setItem(name, value);
    } catch (err) {
      failed ??= err;
    }
  syncDurableStore();
  // As another window would hear it, for those that keep a copy in memory.
  for (const key of entries.keys()) window.dispatchEvent(new StorageEvent("storage", { key }));
  if (failed) throw failed;
}

/**
 * Removes what this PC keeps for one profile slot of the account that is signed in. A new profile
 * takes the first free slot, so whatever stayed there would be the next person's.
 */
export function clearNuvioSlot(slot: number): void {
  writeCachedNuvioAddons(slot, []);
  try {
    store(new Map(namesOf(slot).map((name) => [name, null])));
  } catch {
    /* Storage that cannot be read has nothing to give to the next profile either. */
  }
}

/** Copies of the library, which the cloud leaves with the slot when two profiles change theirs. */
const STAYS = /^harbor\.(?:nuvio\.library|watchlist)\./;

/**
 * Two profiles change slots. What this PC keeps for them is read now; `move` gives each its own
 * under the new slot, or throws when there is no room for it, and `undo` puts back what was read.
 */
export function changeOfNuvioSlots(a: number, b: number): { move: () => void; undo: () => void } {
  const account = getNuvioAccountId();
  const before = new Map<string, string | null>();
  const after = new Map<string, string | null>();
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    for (const name of namesOf(from)) {
      if (STAYS.test(name)) continue;
      const moved = name.replace(inName(from), (found) => found.slice(0, -1) + to);
      const value = localStorage.getItem(name);
      before.set(name, value);
      if (!before.has(moved)) before.set(moved, null);
      if (!after.has(name)) after.set(name, null);
      // Changes that still wait for the cloud name their slot inside, too.
      const waits = account !== null && name === getPendingSyncKey(from, account);
      after.set(moved, waits ? remapPendingChangesProfileId(value, to) : value);
    }
  }
  const undo = () => {
    try {
      store(before);
    } catch (err) {
      console.error("[nuvio] something had no room any more where it was before", err);
    }
  };
  return { move: () => store(after), undo };
}
