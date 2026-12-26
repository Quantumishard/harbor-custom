import { replaceCollections } from "@/lib/collections";
import {
  readCollectionPages,
  replaceCollectionPages,
  type CollectionRowPage,
} from "@/lib/page-collection-rows";
import {
  readPinnedCatalogs,
  replacePinnedCatalogs,
  type PinnedCatalog,
} from "@/lib/pinned-catalogs";
import { sharedLists as customLists } from "@/lib/custom-lists";
import { mangaLists } from "@/lib/manga-lists";
import { membershipStorageKey } from "@/lib/membership-operations";
import { RECORD_LIMIT } from "@/lib/profile-sync/limits";
import { readLocalRoster } from "@/lib/profile-sync/roster-store";
import {
  fitRecordDoc,
  mergeById,
  mergeRecordDocs,
  parseRecordDoc,
  type RecordDoc,
} from "@/lib/profile-sync/record-doc";
import { registerSection } from "@/lib/profile-sync/sections";
import type { SectionAdapter } from "@/lib/profile-sync/types";
import { ownsDeviceStores, ownsSettings } from "./owner";
import {
  listMangaBookmarks,
  replaceMangaBookmarks,
  type MangaBookmark,
} from "@/lib/manga-bookmarks";
import {
  readMangaFavorites,
  replaceMangaFavorites,
  type MangaFavEntry,
} from "@/lib/manga-favorites";
import {
  listMangaProgress,
  readAllMangaChapters,
  replaceMangaProgress,
  type MangaProgressEntry,
} from "@/lib/manga-progress";
import { portableImage } from "./portable-image";

// Section limits are in UTF-8 bytes; the margin leaves room for titles outside ASCII.
const FIT_CHARS = Math.floor(RECORD_LIMIT * 0.6);

type Container = {
  id: string;
  updatedAt?: number;
  items?: Array<{ id: string } & Record<string, unknown>>;
} & Record<string, unknown>;

/** What a list or an item keeps on this device: images that are files or carry a key, and addon data. */
const LOCAL_IMAGES = ["coverImage", "bgImage", "poster"];
const LOCAL_ONLY = ["addonOrigin", "videos"];

function toWire<T extends Record<string, unknown>>(record: T): T {
  const out: Record<string, unknown> = { ...record };
  for (const key of LOCAL_ONLY) delete out[key];
  for (const key of LOCAL_IMAGES) {
    if (!(key in out)) continue;
    const image = portableImage(out[key]);
    if (image) out[key] = image;
    else delete out[key];
  }
  return out as T;
}

function keepLocal<T extends Record<string, unknown>>(incoming: T, local: T | undefined): T {
  if (!local) return incoming;
  const out: Record<string, unknown> = { ...incoming };
  for (const key of [...LOCAL_ONLY, ...LOCAL_IMAGES]) {
    if (!(key in out) && local[key] !== undefined) out[key] = local[key];
  }
  return out as T;
}

function readContainers(key: string): Container[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((c): c is Container => !!c && typeof c.id === "string");
  } catch {
    return null;
  }
}

function mergeContainer(base: Container | undefined, mine: Container, theirs: Container) {
  const mineNewer = (mine.updatedAt ?? 0) > (theirs.updatedAt ?? 0);
  const [newer, older] = mineNewer ? [mine, theirs] : [theirs, mine];
  return {
    ...newer,
    items: mergeById(base?.items, newer.items ?? [], older.items ?? [], (item) => item.id),
  } satisfies Container;
}

function mergeDocs<T>(mergeItem: (base: T | undefined, mine: T, theirs: T) => T) {
  return (local: unknown, incoming: unknown, base: unknown): unknown => {
    const theirs = parseRecordDoc<T>(incoming);
    if (!theirs) return local;
    return mergeRecordDocs(parseRecordDoc<T>(base), parseRecordDoc<T>(local), theirs, mergeItem);
  };
}

function containerSection(
  baseKey: string,
  replace: (storageKey: string, containers: Container[]) => boolean,
): SectionAdapter {
  const keyOf = (profileId: string) => {
    const profile = readLocalRoster().find((p) => p.id === profileId);
    return membershipStorageKey(baseKey, {
      activeId: profileId,
      settingsLinked: profile?.settingsLinked !== false,
    });
  };
  return {
    merge: mergeDocs<Container>(mergeContainer),
    read: (profileId) => {
      if (!ownsSettings(profileId)) return null;
      // No stored value is not an empty list: a store that was never written has nothing to say.
      const containers = readContainers(keyOf(profileId));
      if (!containers) return null;
      const items: Record<string, Container> = {};
      for (const c of containers) {
        items[c.id] = { ...toWire(c), items: (c.items ?? []).map((item) => toWire(item)) };
      }
      return fitRecordDoc({ v: 1, items }, FIT_CHARS, (c) => c.updatedAt ?? 0);
    },
    write: (profileId, value) => {
      if (!ownsSettings(profileId)) return true;
      const doc = parseRecordDoc<Container>(value);
      if (!doc) return false;
      const key = keyOf(profileId);
      const local = new Map((readContainers(key) ?? []).map((c) => [c.id, c]));
      const next: Container[] = Object.values(doc.items).map((incoming) => {
        const mine = local.get(incoming.id);
        const mineItems = new Map((mine?.items ?? []).map((item) => [item.id, item]));
        return {
          ...keepLocal(incoming, mine),
          items: (incoming.items ?? []).map((item) => keepLocal(item, mineItems.get(item.id))),
        };
      });
      if (doc.partial) for (const c of local.values()) if (!doc.items[c.id]) next.push(c);
      return replace(key, next);
    },
  };
}

const pinnedSection: SectionAdapter = {
  parkOnAdopt: true,
  merge: mergeDocs<PinnedCatalog & { order: number }>((_base, _mine, theirs) => theirs),
  read: (profileId) => {
    if (!ownsDeviceStores(profileId)) return null;
    const items = Object.fromEntries(
      readPinnedCatalogs().map((pin, order) => [pin.id, { ...pin, order }]),
    );
    return { v: 1, items } satisfies RecordDoc<PinnedCatalog & { order: number }>;
  },
  write: (profileId, value) => {
    if (!ownsDeviceStores(profileId)) return true;
    const doc = parseRecordDoc<PinnedCatalog & { order?: number }>(value);
    if (!doc) return false;
    const pins = Object.values(doc.items).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    replacePinnedCatalogs(pins.map(({ order: _order, ...pin }) => pin));
    return true;
  },
};

const collectionPagesSection: SectionAdapter = {
  parkOnAdopt: true,
  merge: mergeDocs<string[]>((base, mine, theirs) => mergeById(base, theirs, mine, (id) => id)),
  read: (profileId) =>
    ownsDeviceStores(profileId)
      ? ({ v: 1, items: { ...readCollectionPages() } } satisfies RecordDoc<string[]>)
      : null,
  write: (profileId, value) => {
    if (!ownsDeviceStores(profileId)) return true;
    const doc = parseRecordDoc<string[]>(value);
    if (!doc) return false;
    replaceCollectionPages(doc.items as Partial<Record<CollectionRowPage, string[]>>);
    return true;
  },
};

type MangaRecord = { p?: MangaProgressEntry; r?: string[] };

function mergeManga(base: MangaRecord | undefined, mine: MangaRecord, theirs: MangaRecord) {
  const p = (mine.p?.updatedAt ?? 0) > (theirs.p?.updatedAt ?? 0) ? mine.p : theirs.p;
  const r = mergeById(base?.r, theirs.r ?? [], mine.r ?? [], (id) => id);
  return { ...((p ?? mine.p) ? { p: p ?? mine.p } : {}), ...(r.length > 0 ? { r } : {}) };
}

const mangaSection: SectionAdapter = {
  merge: mergeDocs<MangaRecord>(mergeManga),
  read: (profileId) => {
    const items: Record<string, MangaRecord> = {};
    for (const p of listMangaProgress(profileId)) {
      const { cover, ...entry } = p;
      const image = portableImage(cover);
      items[p.id] = { p: { ...entry, ...(image ? { cover: image } : {}) } };
    }
    for (const [id, r] of Object.entries(readAllMangaChapters(profileId))) {
      items[id] = { ...items[id], r };
    }
    if (Object.keys(items).length === 0) return null;
    return fitRecordDoc({ v: 1, items }, FIT_CHARS, (m) => m.p?.updatedAt ?? 0);
  },
  write: (profileId, value) => {
    const doc = parseRecordDoc<MangaRecord>(value);
    if (!doc) return false;
    const local = new Map(listMangaProgress(profileId).map((p) => [p.id, p]));
    const chapters: Record<string, string[]> = doc.partial ? readAllMangaChapters(profileId) : {};
    const progress = new Map(doc.partial ? local : []);
    for (const [id, record] of Object.entries(doc.items)) {
      if (record.p) {
        progress.set(id, { ...record.p, cover: record.p.cover ?? local.get(id)?.cover });
      }
      if (Array.isArray(record.r)) chapters[id] = record.r;
    }
    return replaceMangaProgress(
      profileId,
      [...progress.values()].sort((a, b) => b.updatedAt - a.updatedAt),
      chapters,
    );
  },
};

type MangaMark = { f?: MangaFavEntry; b?: MangaBookmark };

const mangaMarksSection: SectionAdapter = {
  merge: mergeDocs<MangaMark>((_base, _mine, theirs) => theirs),
  read: (profileId) => {
    const favorites = readMangaFavorites(profileId);
    const bookmarks = listMangaBookmarks(profileId);
    if (!favorites && bookmarks.length === 0) return null;
    const items: Record<string, MangaMark> = {};
    for (const f of favorites ?? []) items[`f:${f.id}`] = { f: withPortableCover(f) };
    for (const b of bookmarks) items[`b:${b.id}`] = { b: withPortableCover(b) };
    return fitRecordDoc({ v: 1, items }, FIT_CHARS, (m) => m.f?.addedAt ?? m.b?.createdAt ?? 0);
  },
  write: (profileId, value) => {
    const doc = parseRecordDoc<MangaMark>(value);
    if (!doc) return false;
    const favorites = new Map((readMangaFavorites(profileId) ?? []).map((f) => [f.id, f]));
    const bookmarks = new Map(listMangaBookmarks(profileId).map((b) => [b.id, b]));
    const nextFavorites = new Map(doc.partial ? favorites : []);
    const nextBookmarks = new Map(doc.partial ? bookmarks : []);
    for (const { f, b } of Object.values(doc.items)) {
      if (f) nextFavorites.set(f.id, { ...f, cover: f.cover ?? favorites.get(f.id)?.cover });
      if (b) nextBookmarks.set(b.id, { ...b, cover: b.cover ?? bookmarks.get(b.id)?.cover });
    }
    if (!replaceMangaFavorites(profileId, [...nextFavorites.values()])) return false;
    replaceMangaBookmarks(
      profileId,
      [...nextBookmarks.values()].sort((a, b) => b.createdAt - a.createdAt),
    );
    return true;
  },
};

function withPortableCover<T extends { cover?: string }>(record: T): T {
  const { cover, ...rest } = record;
  const image = portableImage(cover);
  return { ...rest, ...(image ? { cover: image } : {}) } as T;
}

export function registerStoreSections(): void {
  registerSection(
    "lists",
    containerSection("harbor.customlists.v1", (key, next) => customLists.replaceStored(key, next)),
  );
  registerSection(
    "mangalists",
    containerSection("harbor.mangalists.v1", (key, next) => mangaLists.replaceStored(key, next)),
  );
  registerSection("collections", containerSection("harbor.collections.v1", replaceCollections));
  registerSection("pinned", pinnedSection);
  registerSection("collrows", collectionPagesSection);
  registerSection("manga", mangaSection);
  registerSection("mangafav", mangaMarksSection);
}
