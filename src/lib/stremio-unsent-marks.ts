import type { Meta } from "@/lib/cinemeta";
import type { LibraryItem } from "@/lib/stremio";
import { isNuvioProviderActive, stremioProfileId } from "./active-profile-id";
import { setItemWithRecoveryDetailed } from "./storage-recovery";
import { stremioProfilesOf } from "./stremio-session";

const PREFIX = "harbor.manualwatched.unsent.v1.";
/** An answer can come late or get lost, and by then Harbor may have written again. */
const OWN_WRITES = 5;

/** A title with marks that the Stremio account has not confirmed. */
export type UnsentMarks = {
  /** Its id in the account. */
  cid: string;
  /** The title as it was marked last. */
  meta: Pick<Meta, "id" | "type" | "name" | "poster" | "background">;
  /** Every id under which it was marked, the last one at the end. */
  ids: string[];
  /** When it was marked last. */
  at: number;
  /** As what a film was marked. The marks of episodes stand in their own store. */
  watched?: boolean;
  /** When Harbor itself changed the title in the account since, for example with a place in it. */
  own?: number[];
  /** When another device changed it there last, and where that stands in the series. */
  elsewhere?: { at: number; season?: number; episode?: number };
};

const storeKey = () => PREFIX + stremioProfileId();

/** Whose list it is: that of whoever is there, if the account is theirs. Null when they are gone. */
function keyOf(authKey: string): string | null {
  const here = stremioProfileId();
  const owners = stremioProfilesOf(authKey);
  const owner = owners.includes(here) ? here : owners[0];
  return owner ? PREFIX + owner : null;
}

function read(key: string): Record<string, UnsentMarks> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function write(key: string, titles: Record<string, UnsentMarks>): void {
  if (Object.keys(titles).length > 0) setItemWithRecoveryDetailed(key, JSON.stringify(titles));
  else localStorage.removeItem(key);
}

const strikeOff =
  (key: string, { cid, at }: UnsentMarks) =>
  (): void => {
    // Nothing is written to Stremio while Nuvio is in use, although it counts as done.
    if (isNuvioProviderActive()) return;
    const titles = read(key);
    // Marked once more since: that is still on its way.
    if (titles[cid]?.at !== at) return;
    delete titles[cid];
    write(key, titles);
  };

/** The titles that wait for the account of whoever is there. What was marked last comes first. */
export const unsentMarks = (): UnsentMarks[] =>
  Object.values(read(storeKey())).sort((a, b) => b.at - a.at);

/** A title as it waits now for the account of whoever is there. */
export function unsentMarksOf(cid: string) {
  const key = storeKey();
  const title = read(key)[cid];
  if (!title) return null;
  return {
    ...title,
    /** Says that the account has its marks. */
    sent: strikeOff(key, title),
    /** What is known by now of a change on another device. */
    elsewhereNow: () => read(key)[cid]?.elsewhere,
  };
}

export type WaitingTitle = NonNullable<ReturnType<typeof unsentMarksOf>>;

/**
 * Notes a title as soon as it is marked. Its marks are sent again, also after a restart, until
 * `sent` says that the account has them.
 */
export function noteUnsent(authKey: string, meta: Meta, cid: string, watched?: boolean) {
  const { id, type, name, poster, background } = meta;
  const key = keyOf(authKey);
  // They have signed out since, and it is not for whoever signs in next.
  if (!key) return { ids: [id], sent: () => {} };
  const titles = read(key);
  const before = titles[cid];
  const ids = [...(before?.ids ?? []).filter((other) => other !== id), id];
  const at = Date.now();
  // What is known of changes in the account since the first mark still counts.
  const title = {
    ...before,
    cid,
    meta: { id, type, name, poster, background },
    ids,
    at,
    watched,
  };
  write(key, { ...titles, [cid]: title });
  return { ids, sent: strikeOff(key, title) };
}

/** What waits for a title of this account, also when somebody else is there by now. */
function waitingFor(authKey: string, cid: string) {
  return stremioProfilesOf(authKey).flatMap((id) => {
    const key = PREFIX + id;
    const titles = read(key);
    return titles[cid] ? [{ key, titles, title: titles[cid] }] : [];
  });
}

const timeOf = (item: LibraryItem) => new Date(item._mtime).getTime() || 0;

/** To be told of every title that is read from an account, and where that stands in the series. */
export function noteRecordRead(
  authKey: string,
  item: LibraryItem,
  place: { season: number; episode: number } | null,
): void {
  const at = timeOf(item);
  for (const { key, titles, title } of waitingFor(authKey, item._id)) {
    // Harbor's own change is no news.
    if (title.own?.includes(at) || title.elsewhere?.at === at) continue;
    title.elsewhere = { at, ...place };
    write(key, titles);
  }
}

/** To be told of every title that Harbor writes to an account, before it does. */
export function noteRecordWrite(authKey: string, item: LibraryItem): void {
  for (const { key, titles, title } of waitingFor(authKey, item._id)) {
    title.own = [...(title.own ?? []), timeOf(item)].slice(-OWN_WRITES);
    write(key, titles);
  }
}

/** What was marked of a title does not count any more. */
export function dropUnsent(authKey: string, cid: string): void {
  for (const { key, titles } of waitingFor(authKey, cid)) {
    delete titles[cid];
    write(key, titles);
  }
}
