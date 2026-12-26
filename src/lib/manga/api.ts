import {
  isPortableMangaId,
  portableMangaDetail,
  portableMangaInfo,
  mangaName,
} from "./portable-title";
import { setItemWithRecovery } from "@/lib/storage-recovery";
import {
  activeMangaProvider,
  activeMangaSource,
  activeMangaSourceId,
  aggregateSubProviders,
  ensureMangaSources,
  listMangaSources,
} from "./sources";
import {
  routeById,
  streamAll,
  streamAggregateChapters,
  withProviderTag,
} from "./sources/aggregate";
import { suwayomiSourcesRevision } from "./sources/suwayomi/source-events";
import { suwayomiSourceOrderRevision } from "./sources/suwayomi/source-order";
import { mangaLibraryRevision } from "./library-events";
import { loadMangaLangFilter, mangaLangFilterRevision } from "./lang-filter";
import type { MangaChapter, MangaProvider, MangaSummary } from "./types";

export {
  MANGA_PAGE,
  chapterLanguages,
  languageName,
  languageFlag,
  type MangaSummary,
  type MangaChapter,
  type MangaTag,
} from "./model";

type Entry = { at: number; p: Promise<unknown> };
type DiskRecord<T> = { at: number; data: T };
type DiskOpts = { key: string; fresh: number; stale: number };
type CallOpts = { disk?: DiskOpts; timeout?: number; tries?: number };

const cache = new Map<string, Entry>();

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const CALL_TIMEOUT = 12_000;
const PAGES_TIMEOUT = 25_000;
const TRIES = 2;

const DISK_PREFIX = "harbor.manga.cache.v2.";
const DISK_MAX_AGE = 7 * DAY;
const POPULAR_DISK = { fresh: 30 * MIN, stale: 6 * HOUR };

// Source-scoped browse metadata remains useful when an extension's worker
// has forgotten the title (for example, after restarting with a cached feed).
const summarySeeds = new Map<string, MangaSummary>();
const SUMMARY_SEED_LIMIT = 2000;
const LIST_KINDS = new Set(["pop2", "search", "searchAll", "searchAllEx"]);

function idOnlyDetail(item: MangaSummary, id: string): boolean {
  return (
    (!item.title?.trim() || item.title.trim() === id) &&
    !item.altTitle &&
    !item.cover &&
    !item.description &&
    !item.author &&
    item.year == null
  );
}

function rememberSummaries(sourceId: string, data: unknown): void {
  if (!Array.isArray(data)) return;
  for (const value of data) {
    if (!value || typeof value.id !== "string" || typeof value.title !== "string") continue;
    const item = value as MangaSummary;
    const separator = item.id.indexOf("::");
    if (sourceId === "all" && separator <= 0) continue;
    const owner = sourceId === "all" ? item.id.slice(0, separator) : sourceId;
    const id = sourceId === "all" ? item.id.slice(separator + 2) : item.id;
    if (!owner || !id || idOnlyDetail(item, id)) continue;
    const key = JSON.stringify([owner, id]);
    const prior = summarySeeds.get(key);
    const next = {
      ...prior,
      ...Object.fromEntries(Object.entries(item).filter(([, v]) => v != null && v !== "")),
      id,
    } as MangaSummary;
    summarySeeds.delete(key);
    summarySeeds.set(key, next);
    if (summarySeeds.size > SUMMARY_SEED_LIMIT)
      summarySeeds.delete(summarySeeds.keys().next().value!);
  }
}

function rememberList(key: string, data: unknown): void {
  const [source, kind] = key.split("|", 2);
  if (LIST_KINDS.has(kind)) rememberSummaries(source, data);
}

function summarySeed(source: string, id: string): MangaSummary | undefined {
  const key = JSON.stringify([source, id]);
  const hit = summarySeeds.get(key);
  if (hit) return hit;
  // Existing persisted popular results can survive a fresh extension worker.
  // Only exact IDs in the same source (including routed aggregate IDs) qualify.
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(DISK_PREFIX)) continue;
      const disk = k.slice(DISK_PREFIX.length);
      const [owner, kind] = disk.split("|", 2);
      if ((owner !== source && owner !== "all") || kind !== "pop2") continue;
      const rec = diskRead<MangaSummary[]>(disk);
      if (!Array.isArray(rec?.data)) continue;
      rememberSummaries(
        owner,
        rec.data.filter((item) => item?.id === (owner === "all" ? source + "::" + id : id)),
      );
    }
  } catch {
    // Storage may be unavailable; the provider can still return live metadata.
  }
  return summarySeeds.get(key);
}

function isEmpty(data: unknown): boolean {
  return data == null || (Array.isArray(data) && data.length === 0);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Manga source timed out")), ms);
    p.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function attempt<T>(run: () => Promise<T>, tries: number, ms: number): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    if (i > 0) await sleep(350 * 2 ** (i - 1));
    try {
      return await withTimeout(run(), ms);
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error("Manga source failed");
}

function diskRead<T>(key: string): DiskRecord<T> | null {
  try {
    const raw = localStorage.getItem(DISK_PREFIX + key);
    if (!raw) return null;
    const rec = JSON.parse(raw) as DiskRecord<T>;
    if (!rec || typeof rec.at !== "number" || isEmpty(rec.data)) return null;
    if (Date.now() - rec.at > DISK_MAX_AGE) return null;
    return rec;
  } catch {
    return null;
  }
}

function diskWrite<T>(key: string, data: T): void {
  if (isEmpty(data)) return;
  try {
    setItemWithRecovery(DISK_PREFIX + key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    return;
  }
}

function settle<T>(key: string, data: T): void {
  rememberList(key, data);
  cache.set(key, { at: Date.now(), p: Promise.resolve(data) });
}

function remember<T>(key: string, p: Promise<T>, disk: string): Promise<T> {
  const entry: Entry = { at: Date.now(), p };
  cache.set(key, entry);
  p.then(
    (data) => {
      if (isEmpty(data)) {
        if (cache.get(key) === entry) cache.delete(key);
        return;
      }
      rememberList(key, data);
      if (disk) diskWrite(disk, data);
    },
    () => {
      if (cache.get(key) === entry) cache.delete(key);
    },
  );
  return p;
}

async function cached<T>(
  kind: string,
  parts: string,
  ttl: number,
  run: (p: MangaProvider) => Promise<T>,
  opts: CallOpts = {},
): Promise<T> {
  await ensureMangaSources();
  const sid = activeMangaSourceId();
  const key = `${sid}|${kind}|${parts}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.p as Promise<T>;

  const provider = activeMangaProvider();
  const owner = ["detail", "chapters", "chapters.own", "pages"].includes(kind)
    ? (routeById(parts)?.provider ?? provider)
    : provider;
  const call = () =>
    attempt(
      () => run(provider),
      opts.tries ?? TRIES,
      Math.max(opts.timeout ?? CALL_TIMEOUT, owner.requestTimeoutMs ?? 0),
    );

  if (!opts.disk) return remember(key, call(), "");

  const disk = `${sid}|${opts.disk.key}`;
  const rec = diskRead<T>(disk);
  const age = rec ? Date.now() - rec.at : Number.POSITIVE_INFINITY;

  if (rec && age < opts.disk.fresh) {
    settle(key, rec.data);
    return rec.data;
  }

  if (rec && age < opts.disk.stale) {
    settle(key, rec.data);
    void call().then(
      (data) => {
        if (isEmpty(data)) return;
        diskWrite(disk, data);
        settle(key, data);
      },
      () => {},
    );
    return rec.data;
  }

  try {
    return await remember(key, call(), disk);
  } catch (e) {
    if (!rec) throw e;
    settle(key, rec.data);
    return rec.data;
  }
}

export function clearMangaCache(): void {
  cache.clear();
  browseSearchTasks.clear();
  summarySeeds.clear();
  try {
    const stale: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(DISK_PREFIX)) stale.push(k);
    }
    for (const k of stale) localStorage.removeItem(k);
  } catch {
    return;
  }
}

export function popularManga(offset = 0, tagId?: string) {
  const tag = tagId ?? "";
  // Extension installs/updates/uninstalls change the sources behind the merged
  // popular feed, so include the source revision in the key (same pattern as
  // searchMangaEverywhere) to invalidate both the in-memory and disk caches.
  const revision = suwayomiSourcesRevision();
  return cached("pop2", `${revision}|${offset}|${tag}`, 5 * MIN, (p) => p.popular(offset, tagId), {
    tries: 3,
    timeout: 10_000,
    disk: offset === 0 ? { key: `pop2|${revision}|${tag}`, ...POPULAR_DISK } : undefined,
  });
}

export function searchManga(query: string, offset = 0, tagId?: string) {
  return cached(
    "search",
    `${mangaLibraryRevision()}|${suwayomiSourceOrderRevision()}|${query}|${offset}|${tagId ?? ""}`,
    5 * MIN,
    (p) => withProviderTag(p, tagId, (tag) => p.search(query, offset, tag)),
  );
}

/** Detail-page recommendations belong to the opened title, not the browse filter. */
export async function searchMangaForTitleSource(
  mangaId: string,
  query: string,
): Promise<MangaSummary[]> {
  await ensureMangaSources();
  const routed = routeById(mangaId);
  if (routed) {
    const items = await routed.provider.search(query, 0);
    return items.map((item) => ({ ...item, id: `${routed.provider.id}::${item.id}` }));
  }
  // Do not reinterpret an unavailable routed source as a different extension.
  if (mangaId.includes("::") || activeMangaSourceId() === "all") return [];
  return activeMangaProvider().search(query, 0);
}

export function searchMangaEverywhere(query: string) {
  const revision = suwayomiSourcesRevision();
  return cached(
    "searchAll",
    `${revision}|${suwayomiSourceOrderRevision()}|${mangaLangFilterRevision()}|${query}`,
    5 * MIN,
    (p) => p.searchAll?.(query) ?? p.search(query, 0),
    {
      tries: 1,
      timeout: 30_000,
    },
  );
}

/** Everywhere search without the stop-on-first-strong-match early exit: slower,
 * but every extension reports, so pickers can show each source's copy. */
export function searchMangaEverywhereExhaustive(query: string) {
  const revision = suwayomiSourcesRevision();
  return cached(
    "searchAllEx",
    `${revision}|${suwayomiSourceOrderRevision()}|${mangaLangFilterRevision()}|${query}`,
    5 * MIN,
    (p) => p.searchAll?.(query, { exhaustive: true }) ?? p.search(query, 0),
    {
      tries: 1,
      timeout: 60_000,
    },
  );
}

/** Search every configured source and return IDs routed back to the source that owns them. */
export async function searchMangaAcrossSources(query: string): Promise<MangaSummary[]> {
  await ensureMangaSources();
  return streamAll(
    (provider) => provider.searchAll?.(query) ?? provider.search(query, 0),
    () => {},
  );
}

type Chunk = (items: MangaSummary[]) => void;

async function streamOrCall(
  kind: string,
  parts: string,
  ttl: number,
  run: (p: MangaProvider) => Promise<MangaSummary[]>,
  opts: CallOpts,
  onChunk: Chunk,
): Promise<MangaSummary[]> {
  await ensureMangaSources();
  const sid = activeMangaSourceId();
  if (sid !== "all") {
    const data = (await cached(kind, parts, ttl, run, opts)) as MangaSummary[];
    onChunk(data);
    return data;
  }

  const key = `${sid}|${kind}|${parts}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) {
    const data = (await hit.p) as MangaSummary[];
    onChunk(data);
    return data;
  }

  const disk = opts.disk ? `${sid}|${opts.disk.key}` : "";
  if (disk && opts.disk) {
    const rec = diskRead<MangaSummary[]>(disk);
    const age = rec ? Date.now() - rec.at : Number.POSITIVE_INFINITY;
    if (rec && age < opts.disk.fresh) {
      settle(key, rec.data);
      onChunk(rec.data);
      return rec.data;
    }
    if (rec && age < opts.disk.stale) {
      settle(key, rec.data);
      onChunk(rec.data);
      void streamAll(run, () => {}).then((m) => {
        if (!m.length) return;
        settle(key, m);
        diskWrite(disk, m);
      });
      return rec.data;
    }
  }

  const merged = await streamAll(run, (items) => {
    rememberSummaries("all", items);
    onChunk(items);
  });
  if (merged.length) {
    settle(key, merged);
    if (disk) diskWrite(disk, merged);
  }
  return merged;
}

export async function popularMangaStream(
  offset: number,
  tagId: string | undefined,
  onChunk: Chunk,
) {
  // A single provider has one chunk. Share the hero's in-flight request
  // and revisioned cache, but keep incremental delivery for All Sources.
  if (!tagId) {
    await ensureMangaSources();
    if (activeMangaSourceId() !== "all") {
      const data = await popularManga(offset);
      onChunk(data);
      return data;
    }
  }
  const tag = tagId ?? "";
  return streamOrCall(
    "pop2",
    `${offset}|${tag}`,
    5 * MIN,
    (p) => withProviderTag(p, tagId, (tag) => p.popular(offset, tag)),
    {
      tries: 3,
      timeout: 10_000,
      disk: offset === 0 ? { key: `pop2|${tag}`, ...POPULAR_DISK } : undefined,
    },
    onChunk,
  );
}

type BrowseSearchTask = {
  chunks: MangaSummary[][];
  subscribers: Set<Chunk>;
  task: Promise<MangaSummary[]>;
};
const browseSearchTasks = new Map<string, BrowseSearchTask>();

/** Dedicated browse path: preserve library-only provider.search for identity
 * resolution, but search installed extensions when the user chooses All Sources. */
async function browseAcrossSources(
  query: string,
  offset: number,
  onChunk: Chunk,
  signal?: AbortSignal,
): Promise<MangaSummary[]> {
  await ensureMangaSources();
  if (signal?.aborted) return [];
  const providers = aggregateSubProviders();
  const key = JSON.stringify([
    "browse-search",
    providers.map((p) => p.id),
    suwayomiSourcesRevision(),
    suwayomiSourceOrderRevision(),
    mangaLangFilterRevision(),
    query,
    offset,
  ]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < MIN) {
    const items = (await hit.p) as MangaSummary[];
    if (!signal?.aborted) onChunk(items);
    return items;
  }
  let job = browseSearchTasks.get(key);
  if (!job) {
    const created: BrowseSearchTask = {
      chunks: [],
      subscribers: new Set(),
      task: Promise.resolve([]),
    };
    browseSearchTasks.set(key, created);
    const cancelled = () => created.subscribers.size === 0;
    created.task = Promise.resolve()
      .then(async () => {
        let successes = 0;
        let failed = false;
        const lists = await Promise.all(
          providers.map(async (p) => {
            if (cancelled()) return [];
            const seen = new Set<string>();
            const collected: MangaSummary[] = [];
            let finished = false;
            const publish = (items: MangaSummary[]) => {
              if (finished || cancelled()) return;
              const fresh = items
                .map((m) => ({ ...m, id: `${p.id}::${m.id}` }))
                .filter((m) => !seen.has(m.id) && !!seen.add(m.id));
              if (!fresh.length) return;
              rememberSummaries("all", fresh);
              collected.push(...fresh);
              created.chunks.push(fresh);
              for (const cb of created.subscribers) cb(fresh);
            };
            try {
              const items = await withTimeout(
                Promise.resolve().then(() =>
                  p.browseSearch
                    ? p.browseSearch(query, offset, publish, () => finished || cancelled())
                    : p.search(query, offset),
                ),
                Math.max(p.browseSearch ? 120_000 : CALL_TIMEOUT, p.requestTimeoutMs ?? 0),
              );
              publish(items);
              successes++;
            } catch {
              failed = true;
            } finally {
              finished = true;
            }
            return collected;
          }),
        );
        const items = lists.flat();
        if (!cancelled() && !successes && providers.length && !items.length)
          throw new Error("All manga sources failed");
        if (!cancelled() && !failed && successes === providers.length) settle(key, items);
        return items;
      })
      .finally(() => {
        if (browseSearchTasks.get(key) === created) browseSearchTasks.delete(key);
      });
    job = created;
  }
  const current = job;
  const subscriber = (items: MangaSummary[]) => {
    if (!signal?.aborted) onChunk(items);
  };
  current.subscribers.add(subscriber);
  for (const chunk of current.chunks) subscriber(chunk);
  const remove = () => {
    current.subscribers.delete(subscriber);
    if (!current.subscribers.size && browseSearchTasks.get(key) === current)
      browseSearchTasks.delete(key);
  };
  signal?.addEventListener("abort", remove, { once: true });
  try {
    return await current.task;
  } finally {
    signal?.removeEventListener("abort", remove);
    remove();
  }
}

export function searchMangaStream(
  query: string,
  offset: number,
  tagId: string | undefined,
  onChunk: Chunk,
  signal?: AbortSignal,
) {
  if (query.trim() && !tagId && activeMangaSourceId() === "all")
    return browseAcrossSources(query.trim(), offset, onChunk, signal);
  return streamOrCall(
    "search",
    `${mangaLibraryRevision()}|${suwayomiSourceOrderRevision()}|${query}|${offset}|${tagId ?? ""}`,
    5 * MIN,
    (p) => withProviderTag(p, tagId, (tag) => p.search(query, offset, tag)),
    {},
    (items) => {
      if (!signal?.aborted) onChunk(items);
    },
  );
}

export async function mangaDetail(id: string): Promise<MangaSummary | null> {
  if (isPortableMangaId(id)) return portableMangaDetail(id);
  await ensureMangaSources();
  const routed = routeById(id);
  const active = activeMangaSourceId();
  // Preserve aggregate's legacy routing of unqualified IDs to its first source.
  const source =
    routed?.provider.id ?? (active === "all" ? aggregateSubProviders()[0]?.id : active);
  const rawId = routed?.orig ?? id;
  if (!source || (!routed && id.includes("::"))) return null;
  const seed = summarySeed(source, rawId);
  try {
    const detail = await cached(
      "detail",
      id,
      20 * MIN,
      async (provider) => {
        const item = await (routed ? routed.provider.detail(rawId) : provider.detail(rawId));
        if (
          !item ||
          (item.id !== rawId && item.id !== id) ||
          idOnlyDetail(item, rawId) ||
          idOnlyDetail(item, id)
        )
          return null;
        return item;
      },
      { timeout: 15_000 },
    );
    if (!detail) return seed ?? summarySeed(source, rawId) ?? null;
    // A real detail response wins, while missing fields can use the known card.
    const fallback = seed ?? summarySeed(source, rawId);
    return {
      ...fallback,
      ...Object.fromEntries(Object.entries(detail).filter(([, v]) => v != null && v !== "")),
      id: detail.id,
    } as MangaSummary;
  } catch (error) {
    const fallback = seed ?? summarySeed(source, rawId);
    if (fallback) return fallback;
    throw error;
  }
}

const portableMatches = new Map<string, { at: number; task: Promise<string | null> }>();

async function portableChapters(
  id: string,
  opts?: { tries?: number; timeout?: number; refresh?: boolean },
): Promise<MangaChapter[]> {
  await ensureMangaSources();
  if (!aggregateSubProviders().length) return [];
  const key = JSON.stringify([
    id,
    activeMangaSourceId(),
    suwayomiSourcesRevision(),
    aggregateSubProviders().map((p) => p.id),
  ]);
  let hit = portableMatches.get(key);
  if (!hit || opts?.refresh || Date.now() - hit.at > MIN) {
    const task = (async () => {
      const [detail, info] = await Promise.all([portableMangaDetail(id), portableMangaInfo(id)]);
      if (!detail || !info) return null;
      const names = new Set(
        [detail.title, detail.altTitle, info?.title, ...(info?.altTitles ?? [])]
          .filter((name): name is string => !!name)
          .map(mangaName),
      );
      const hits = await searchMangaAcrossSources(info?.title || detail.title).catch(
        () => [] as MangaSummary[],
      );
      for (const candidate of hits) {
        if (
          isPortableMangaId(candidate.id) ||
          ![candidate.title, candidate.altTitle].some((name) => name && names.has(mangaName(name)))
        )
          continue;
        const local = await mangaDetail(candidate.id).catch(() => null);
        if (
          !local ||
          ![local.title, local.altTitle].some((name) => name && names.has(mangaName(name)))
        )
          continue;
        if (detail.year && local.year && detail.year !== local.year) continue;
        if (
          local.author &&
          info.authors.length &&
          !info.authors.some((author) => mangaName(local.author!).includes(mangaName(author.name)))
        )
          continue;
        return candidate.id;
      }
      return null;
    })();
    hit = { at: Date.now(), task };
    if (portableMatches.size >= 100) portableMatches.delete(portableMatches.keys().next().value!);
    portableMatches.set(key, hit);
  }
  const localId = await hit.task;
  if (!localId) return [];
  const chapters = await mangaChapters(localId, opts);
  const routed = routeById(localId);
  return routed
    ? chapters.map((chapter) => ({
        ...chapter,
        id: chapter.id.startsWith(routed.provider.id + "::")
          ? chapter.id
          : `${routed.provider.id}::${chapter.id}`,
      }))
    : chapters;
}

export function mangaChapters(
  id: string,
  opts?: { tries?: number; timeout?: number; refresh?: boolean },
): Promise<MangaChapter[]> {
  if (isPortableMangaId(id)) return portableChapters(id, opts);
  return cached(
    "chapters",
    id,
    opts?.refresh ? 0 : 20 * MIN,
    (provider) => {
      const routed = routeById(id);
      return routed ? routed.provider.chapters(routed.orig, opts) : provider.chapters(id, opts);
    },
    { timeout: 15_000, ...opts },
  );
}

export function resumeChapters(id: string): Promise<MangaChapter[]> {
  if (isPortableMangaId(id)) return mangaChapters(id);
  // Resume only needs the copy the user was reading, not every source's copy
  // by title. The aggregate title search fans out to all providers and almost
  // always exceeds the resume timeout, which pushed Continue Reading back to
  // the details page. Fetch just the owning provider's chapters here; the
  // details page already streams the full aggregate list separately.
  if (aggregateSubProviders().length > 1 || id.includes("::")) {
    return cached(
      "chapters.own",
      id,
      20 * MIN,
      async () => {
        const routed = routeById(id);
        if (routed) {
          const chs = await routed.provider.chapters(routed.orig);
          return chs.map((c) => ({
            ...c,
            id: `${routed.provider.id}::${c.id}`,
          }));
        }
        const subs = aggregateSubProviders();
        const hint = subs.find((p) => p.id === activeMangaProvider().id) ?? subs[0];
        if (!hint) return [];
        const chs = await hint.chapters(id);
        return chs.map((c) => ({
          ...c,
          id: `${hint.id}::${c.id}`,
        }));
      },
      {
        tries: 2,
        timeout: 15_000,
      },
    );
  }
  return mangaChapters(id, { tries: 2, timeout: 15_000 });
}

export async function streamChapters(
  id: string,
  onChunk: (chs: MangaChapter[]) => void,
  opts?: { refresh?: boolean },
): Promise<void> {
  if (isPortableMangaId(id)) {
    const chapters = await mangaChapters(id, opts).catch(() => [] as MangaChapter[]);
    if (chapters.length) onChunk(chapters);
    return;
  }
  await ensureMangaSources();
  if (opts?.refresh) cache.delete(`${activeMangaSourceId()}|chapters.own|${id}`);
  const subs = aggregateSubProviders();
  if (subs.length < 2) {
    const chs = await mangaChapters(id, opts).catch(() => [] as MangaChapter[]);
    if (chs.length) onChunk(chs);
    return;
  }
  const key = `all|chaptersAll|${id}`;
  const hit = cache.get(key);
  if (!opts?.refresh && hit && Date.now() - hit.at < 20 * MIN) {
    onChunk((await hit.p) as MangaChapter[]);
    return;
  }
  const all: MangaChapter[] = [];
  await streamAggregateChapters(
    id,
    (chunk) => {
      all.push(...chunk);
      onChunk(chunk);
    },
    activeMangaProvider().id,
    opts,
  );
  if (all.length) settle(key, all);
}

export function chapterPages(chapterId: string, refresh = false) {
  const routed = routeById(chapterId);
  const run = routed
    ? () => routed.provider.pageUrls(routed.orig)
    : (p: MangaProvider) => p.pageUrls(chapterId);
  return cached("pages", chapterId, refresh ? 0 : 5 * MIN, run, { timeout: PAGES_TIMEOUT });
}

export function mangaTags() {
  const revision = suwayomiSourcesRevision();
  const lib = mangaLibraryRevision();
  const langRev = mangaLangFilterRevision();
  // Key by the selection itself (not just a counter) so entries stay valid across app restarts.
  const serverBase = activeMangaSource()?.baseUrl;
  const langKey = encodeURIComponent(loadMangaLangFilter(serverBase).slice().sort().join("+"));
  return cached(
    "tags",
    `${revision}|${lib}|${langRev}|${langKey}`,
    30 * MIN,
    (p) => (p.tags ? p.tags() : Promise.resolve([])),
    { tries: 1 },
  );
}

export async function setMangaInLibrary(
  id: string,
  inLibrary: boolean,
  sourceId?: string,
  expectedBaseUrl?: string,
): Promise<boolean> {
  await ensureMangaSources();
  const routed = routeById(id);
  if (id.includes("::") && !routed) return false;
  const owner = routed?.provider.id ?? sourceId;
  if (
    expectedBaseUrl !== undefined &&
    listMangaSources().find((source) => source.id === owner)?.baseUrl !== expectedBaseUrl
  )
    return false;
  const provider =
    routed?.provider ??
    (sourceId && sourceId !== "all"
      ? aggregateSubProviders().find((source) => source.id === sourceId)
      : activeMangaProvider());
  const mangaId = routed?.orig ?? id;
  if (!provider?.setLibrary) return false;
  await provider.setLibrary(mangaId, inLibrary);
  return true;
}
