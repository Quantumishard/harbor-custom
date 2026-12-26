import { anilistRequest } from "./client";
import { activeProfileId, whoIsThere } from "@/lib/active-profile-id";
import { takingTurns } from "@/lib/in-turn";
import { getSession, subscribeSession } from "./session";
import type { MediaListStatus } from "./types";

// The detail button, episode progress and overflow menu often request the
// same entry simultaneously. Share those reads and briefly reuse the result,
// but never cache strict verification or writes.
const ENTRY_CACHE_MS = 15_000;
const entryCache = new Map<string, { at: number; info: ListEntryInfo }>();
const entryPending = new Map<string, Promise<ListEntryInfo>>();
let entryGeneration = 0;

function clearEntryCache(): void {
  entryGeneration++;
  entryCache.clear();
  entryPending.clear();
}
subscribeSession(clearEntryCache);

function entryKey(mediaId: number): string {
  return [activeProfileId(), getSession()?.userId ?? "anonymous", mediaId].join(":");
}

const SAVE_ENTRY = `mutation ($mediaId: Int, $status: MediaListStatus, $progress: Int, $private: Boolean, $customLists: [String]) {
  SaveMediaListEntry(mediaId: $mediaId, status: $status, progress: $progress, private: $private, customLists: $customLists) {
    id
    status
    progress
    private
    customLists
  }
}`;

const DELETE_ENTRY = `mutation ($id: Int) {
  DeleteMediaListEntry(id: $id) { deleted }
}`;

const LIST_ENTRY = `query ($mediaId: Int) {
  Media(id: $mediaId, type: ANIME) {
    episodes
    mediaListEntry { id status progress private customLists }
  }
  Viewer { mediaListOptions { animeList { customLists } } }
}`;

export type SavedEntry = {
  id: number;
  status: MediaListStatus;
  progress: number;
  private?: boolean;
  customLists?: unknown;
};

export type ListEntry = {
  id: number;
  status: MediaListStatus;
  progress: number;
  private: boolean;
  /** Null when AniList's answer does not say which. */
  customLists: string[] | null;
};

export type ListEntryInfo = {
  episodes: number | null;
  entry: ListEntry | null;
  /** The viewer's own custom list names, in their configured order. */
  customLists: string[];
};

/**
 * AniList gives an entry's lists as a map of booleans and the viewer's as an array, either of them
 * maybe as a JSON string. Null: nobody can say which lists are meant.
 */
export function parseAnilistListNames(value: unknown): string[] | null {
  let source: unknown = value ?? [];
  if (typeof source === "string") {
    try {
      source = JSON.parse(source.trim() || "[]") as unknown;
    } catch {
      return null;
    }
  }
  if (typeof source !== "object" || !source) return null;
  const names = Array.isArray(source)
    ? source
    : Object.entries(source).flatMap(([name, isOn]) => (isOn === true ? [name] : []));
  return names.filter((name): name is string => typeof name === "string" && !!name.trim());
}

export async function saveListEntry(input: {
  mediaId: number;
  status?: MediaListStatus;
  progress?: number;
  private?: boolean;
  customLists?: string[];
}): Promise<SavedEntry> {
  const data = await anilistRequest<{ SaveMediaListEntry: SavedEntry }>(SAVE_ENTRY, input);
  clearEntryCache();
  return data.SaveMediaListEntry;
}

const inTurn = takingTurns();

/**
 * Puts the entry on one custom list, or takes it off. AniList saves the lists only as a whole, so
 * they are read first: another device, or the click before, may have changed the others.
 */
export function setListEntryCustomList(mediaId: number, name: string, isOn: boolean) {
  const profile = whoIsThere();
  const viewer = getSession()?.userId;
  const check = () => {
    if (viewer == null || getSession()?.userId !== viewer || whoIsThere() !== profile)
      throw new DOMException("AniList account changed", "AbortError");
  };
  return inTurn(async () => {
    check();
    const { entry } = await fetchListEntryUncached(mediaId, true);
    check();
    if (!entry?.customLists) throw new Error("The entry's custom lists could not be read.");
    const others = entry.customLists.filter((list) => list !== name);
    await saveListEntry({ mediaId, customLists: isOn ? [...others, name] : others });
  });
}

export async function deleteListEntry(id: number): Promise<boolean> {
  const data = await anilistRequest<{ DeleteMediaListEntry: { deleted: boolean } }>(DELETE_ENTRY, {
    id,
  });
  const deleted = data.DeleteMediaListEntry?.deleted ?? false;
  if (deleted) clearEntryCache();
  return deleted;
}

async function fetchListEntryUncached(mediaId: number, strict = false): Promise<ListEntryInfo> {
  const data = await anilistRequest<{
    Media: {
      episodes: number | null;
      mediaListEntry: {
        id: number;
        status: MediaListStatus;
        progress: number;
        private: boolean;
        customLists: unknown;
      } | null;
    } | null;
    Viewer: { mediaListOptions: { animeList: { customLists: unknown } | null } | null } | null;
  }>(LIST_ENTRY, { mediaId });
  const media = data?.Media;
  if (
    strict &&
    (!media ||
      !Object.hasOwn(media, "mediaListEntry") ||
      (media.episodes !== null && (!Number.isInteger(media.episodes) || media.episodes < 0)) ||
      (media.mediaListEntry !== null &&
        (!media.mediaListEntry ||
          !["CURRENT", "PLANNING", "COMPLETED", "DROPPED", "PAUSED", "REPEATING"].includes(
            media.mediaListEntry.status,
          ) ||
          !Number.isInteger(media.mediaListEntry.progress) ||
          media.mediaListEntry.progress < 0)))
  )
    throw new Error("The current AniList watched state could not be read safely.");
  const raw = media?.mediaListEntry;
  return {
    episodes: data.Media?.episodes ?? null,
    entry: raw
      ? {
          id: raw.id,
          status: raw.status,
          progress: raw.progress,
          private: raw.private === true,
          customLists: parseAnilistListNames(raw.customLists),
        }
      : null,
    customLists: parseAnilistListNames(data.Viewer?.mediaListOptions?.animeList?.customLists) ?? [],
  };
}

export function fetchListEntry(mediaId: number, strict = false): Promise<ListEntryInfo> {
  if (strict) return fetchListEntryUncached(mediaId, true);
  const key = entryKey(mediaId);
  const cached = entryCache.get(key);
  if (cached && Date.now() - cached.at < ENTRY_CACHE_MS) return Promise.resolve(cached.info);
  const pending = entryPending.get(key);
  if (pending) return pending;
  const generation = entryGeneration;
  const request = fetchListEntryUncached(mediaId)
    .then((info) => {
      if (generation === entryGeneration && entryPending.get(key) === request) {
        entryCache.set(key, { at: Date.now(), info });
        if (entryCache.size > 128) entryCache.delete(entryCache.keys().next().value!);
      }
      return info;
    })
    .finally(() => {
      if (entryPending.get(key) === request) entryPending.delete(key);
    });
  entryPending.set(key, request);
  return request;
}
