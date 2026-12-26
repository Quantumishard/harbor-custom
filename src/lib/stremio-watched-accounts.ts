import { setItemWithRecoveryDetailed } from "./storage-recovery";
import { isMadeUpAccount } from "./stremio-session";

/**
 * What was watched in a profile, of which Stremio has only a part. The profile's id follows each
 * name. Beside it stands the store whose entries undo those of this one.
 */
const WATCHED: Record<string, string | null> = {
  "harbor.manualwatched.v1": "harbor.manualunwatched.v1",
  "harbor.manualwatched.at.v1": "harbor.manualunwatched.v1",
  "harbor.manualwatched.fromremote.v1": "harbor.manualunwatched.v1",
  "harbor.manualunwatched.v1": "harbor.manualwatched.v1",
  "harbor.manualunwatched.at.v1": "harbor.manualwatched.v1",
  "harbor.manualunwatched.told.v1": null,
  "harbor.manualwatched.unsent.v1": null,
  "harbor.manualwatched.meta.v1": null,
  "harbor.manualwatched.dismissed.v1": "harbor.manualwatched.meta.v1",
  "harbor.watchedFlag.v1": null,
  "harbor.moviewatched.v1": null,
  "harbor.localcw.v1": "harbor.moviewatched.v1",
  "harbor.localcw.private.v1": "harbor.moviewatched.v1",
  "harbor.resume.v1": "harbor.moviewatched.v1",
  "harbor.resume.private.v1": "harbor.moviewatched.v1",
  "harbor.cw.dismissed.private.v1": null,
  "harbor.newEpisodes.dismissed.stremio": null,
  "harbor.watchevents.v1": null,
  "harbor.playback-history.v1": null,
  "harbor.watchlist.v1": null,
};

/** Whoever is next in that profile gets those things back. */
const UNKNOWN = "unknown";

type Store = { here: string; aside: string; undoneBy: string | null };

function storesOf(profileId: string, accountId: string): Store[] {
  const owner = `${profileId}.of.${isMadeUpAccount(accountId) ? UNKNOWN : accountId}`;
  return Object.entries(WATCHED).map(([name, undoneBy]) => ({
    here: `${name}.${profileId}`,
    aside: `${name}.${owner}`,
    undoneBy: undoneBy && `${undoneBy}.${profileId}`,
  }));
}

function read(key: string | null): unknown {
  try {
    return JSON.parse((key && localStorage.getItem(key)) || "null");
  } catch {
    return null;
  }
}

const asList = (store: unknown): unknown[] => (Array.isArray(store) ? store : []);
const asMap = (store: unknown): object => (Array.isArray(store) ? {} : (store ?? {}));

function nameOf(entry: unknown): string {
  if (typeof entry !== "object" || !entry) return String(entry);
  const { id, season, episode } = entry as { id?: string; season?: number; episode?: number };
  return [id, season, episode].join("|");
}

/** What is here came later than what lies aside: where the two differ, it counts. */
function joined({ here, aside, undoneBy }: Store): string {
  const [since, before, undoing] = [read(here), read(aside), read(undoneBy)];
  const settled = new Set([
    ...[...asList(since), ...asList(undoing)].map(nameOf),
    ...Object.keys({ ...asMap(since), ...asMap(undoing) }),
  ]);
  if (Array.isArray(since ?? before)) {
    const back = asList(before).filter((entry) => !settled.has(nameOf(entry)));
    // The oldest are the first to go when a list gets too long. Names begin with them, and
    // events end with them.
    const isNames = typeof back[0] === "string";
    return JSON.stringify(isNames ? [...back, ...asList(since)] : [...asList(since), ...back]);
  }
  const back = Object.entries(asMap(before)).filter(([name]) => !settled.has(name));
  return JSON.stringify({ ...Object.fromEntries(back), ...asMap(since) });
}

function move(from: string, to: string, value: string): void {
  const held = [from, to].map((key) => [key, localStorage.getItem(key)] as const);
  // Out first: a storage that is almost full has room for it only once.
  for (const [key] of held) localStorage.removeItem(key);
  if (setItemWithRecoveryDetailed(to, value).ok) return;
  for (const [key, text] of held) if (text != null) localStorage.setItem(key, text);
}

function carry(profileId: string, accountId: string, to: "here" | "aside"): void {
  const from = to === "here" ? "aside" : "here";
  const moves = storesOf(profileId, accountId)
    .filter((store) => localStorage.getItem(store[from]) != null)
    .map((store) => [store[from], store[to], joined(store)] as const);
  for (const [source, target, value] of moves) move(source, target, value);
}

/**
 * Another Stremio account signs in to a profile, or none is any more. What was watched with the
 * one before waits out of sight until that one is back. What was watched without any stays.
 */
export function changeWatchedAccount(
  profileId: string,
  before: string | null,
  now: string | null,
): void {
  if (before && before !== now) carry(profileId, before, "aside");
  if (!now) return;
  carry(profileId, UNKNOWN, "here");
  carry(profileId, now, "here");
}
