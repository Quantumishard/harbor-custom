import {
  normalizeListName,
  type FeaturedItem,
  type FeaturedList,
  type PickableList,
} from "./featured-lists";

const KEY = "harbor.featured.links.v1";
// An account shows six lists at most, so this is room for ten accounts on one PC.
const MAX_LINKS = 60;

/** `list`: the list on this PC a public one was made from. `seen`: what was public back then. */
type Link = { list: string; seen: string };
type Links = Record<string, Link>;

export function itemsSignature(items: FeaturedItem[]): string {
  return items.map((i) => `${i.id}\u0000${i.name}`).join("|");
}

function read(): Links {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Links) : {};
  } catch {
    return {};
  }
}

function write(links: Links): void {
  const newest = Object.fromEntries(Object.entries(links).slice(-MAX_LINKS));
  try {
    localStorage.setItem(KEY, JSON.stringify(newest));
  } catch {
    /* a public list that is not linked stays as it is */
  }
}

const sameName = (a: { name: string }, b: { name: string }) =>
  normalizeListName(a.name) === normalizeListName(b.name);

function sameContent(served: FeaturedList, local: PickableList): boolean {
  return (
    sameName(served, local) &&
    (served.description ?? "").trim() === (local.description ?? "").trim() &&
    served.items.length === local.items.length &&
    served.items.every((item, i) => item.id === local.items[i].id)
  );
}

/** Takes public lists that equal one on this PC as made from it. A link that is not in the answer
 *  stays: it can be of somebody else who signs in here, and only a link says what a list follows. */
export function linkEqualLists(served: FeaturedList[], local: PickableList[]): void {
  const links = read();
  for (const shown of served) {
    if (!shown.id) continue;
    const equal = local.find((l) => sameContent(shown, l));
    const link = equal ? { list: equal.id, seen: itemsSignature(shown.items) } : links[shown.id];
    if (!link) continue;
    // Set anew, so that the ones in use are the last to go when there are too many.
    delete links[shown.id];
    links[shown.id] = link;
  }
  write(links);
}

/** Remembers which lists of this PC have just been published: `saved` is the account's answer. */
export function linkSavedLists(saved: FeaturedList[], published: PickableList[]): void {
  const links = read();
  for (const shown of saved) {
    const from = published.find((l) => sameName(shown, l));
    if (shown.id && from) links[shown.id] = { list: from.id, seen: itemsSignature(shown.items) };
  }
  write(links);
}

/** The list on this PC a public one follows: none when another device changed the public one since. */
export function followedList(shown: FeaturedList, local: PickableList[]): PickableList | undefined {
  const link = read()[shown.id];
  if (link?.seen !== itemsSignature(shown.items)) return undefined;
  return local.find((l) => l.id === link.list && sameName(shown, l));
}
