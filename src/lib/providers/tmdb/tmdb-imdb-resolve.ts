import { useEffect, useState } from "react";
import { lruSet } from "../../cache";
import { get } from "./tmdb-client";

const IMDB_CACHE_MAX = 3000;
const IMDB_CACHE_KEY = "harbor.tmdb.imdb.v1";
const imdbCache = new Map<string, string | null>();
const inflightImdb = new Map<string, Promise<string | null>>();
const imdbSubs = new Map<string, Set<() => void>>();
let imdbLoaded = false;
let imdbSaveTimer: number | null = null;

const RETRY_MS = 60_000;
/** Ids TMDB gave no answer about. They count as "none", so that nothing on screen waits for them. */
const unanswered = new Map<string, { key: string; retryAt: number }>();

function known(ids: Map<string, string | null>, id: string): string | null | undefined {
  const value = ids.get(id);
  return value === undefined && unanswered.has(id) ? null : value;
}

/** Whether TMDB just failed to answer about this id. Another key may well get the answer. */
function failedLately(id: string, key: string): boolean {
  const miss = unanswered.get(id);
  return miss?.key === key && miss.retryAt > Date.now();
}

function noAnswer(id: string, key: string, notify: (id: string) => void): null {
  lruSet(unanswered, id, { key, retryAt: Date.now() + RETRY_MS }, IMDB_CACHE_MAX);
  notify(id);
  return null;
}

/** Only real ids: "none" is asked for again after a restart, as TMDB may have the id by now. */
function saveIds(key: string, cache: Map<string, string | null>) {
  localStorage.setItem(key, JSON.stringify(Object.fromEntries([...cache].filter(([, id]) => id))));
}

function loadImdbCache() {
  if (imdbLoaded) return;
  imdbLoaded = true;
  try {
    const raw = localStorage.getItem(IMDB_CACHE_KEY);
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, string | null>;
      // Older versions saved a "none" as well, also for a failed request.
      for (const [k, v] of Object.entries(obj)) if (v) imdbCache.set(k, v);
    }
  } catch {
    /* ignore */
  }
}

function persistImdbSoon() {
  if (imdbSaveTimer) clearTimeout(imdbSaveTimer);
  imdbSaveTimer = window.setTimeout(() => {
    try {
      saveIds(IMDB_CACHE_KEY, imdbCache);
    } catch {
      /* ignore */
    }
  }, 5000);
}

function notifyImdb(metaId: string) {
  imdbSubs.get(metaId)?.forEach((fn) => fn());
}

export function tmdbImdbCached(metaId?: string): string | null | undefined {
  if (!metaId) return undefined;
  if (metaId.startsWith("tt")) return metaId;
  if (!metaId.startsWith("tmdb:")) return undefined;
  loadImdbCache();
  return known(imdbCache, metaId);
}

const TMDB_TITLE = /^tmdb:(movie|tv):(\d+)$/;

/** Whether TMDB has yet to say which IMDb id this title has. */
export function tmdbImdbPending(key: string, metaId: string): boolean {
  return !!key && TMDB_TITLE.test(metaId) && tmdbImdbCached(metaId) === undefined;
}

export function subscribeTmdbImdb(metaId: string, fn: () => void): () => void {
  let set = imdbSubs.get(metaId);
  if (!set) {
    set = new Set();
    imdbSubs.set(metaId, set);
  }
  set.add(fn);
  return () => {
    const s = imdbSubs.get(metaId);
    if (!s) return;
    s.delete(fn);
    if (s.size === 0) imdbSubs.delete(metaId);
  };
}

export function useTmdbImdbId(metaId?: string): string | null | undefined {
  const [v, setV] = useState<string | null | undefined>(() => tmdbImdbCached(metaId));
  useEffect(() => {
    setV(tmdbImdbCached(metaId));
    if (!metaId || metaId.startsWith("tt")) return;
    return subscribeTmdbImdb(metaId, () => setV(tmdbImdbCached(metaId)));
  }, [metaId]);
  return v;
}

export async function tmdbImdbId(key: string, metaId: string): Promise<string | null> {
  if (metaId.startsWith("tt")) return metaId;
  if (!key) return null;
  const match = metaId.match(TMDB_TITLE);
  if (!match) return null;
  const [, kind, id] = match;
  loadImdbCache();
  const cached = imdbCache.get(metaId);
  if (cached !== undefined || failedLately(metaId, key)) return cached ?? null;
  if (inflightImdb.has(metaId)) return inflightImdb.get(metaId)!;
  const p = (async () => {
    const data = await get<{ imdb_id?: string | null }>(key, `${kind}/${id}/external_ids`);
    if (!data) return noAnswer(metaId, key, notifyImdb);
    const imdb = data.imdb_id?.startsWith("tt") ? data.imdb_id : null;
    lruSet(imdbCache, metaId, imdb, IMDB_CACHE_MAX);
    persistImdbSoon();
    notifyImdb(metaId);
    return imdb;
  })().finally(() => inflightImdb.delete(metaId));
  inflightImdb.set(metaId, p);
  return p;
}

const TMDB_CACHE_MAX = 3000;
const TMDB_CACHE_KEY = "harbor.imdb.tmdb.v1";
const tmdbCache = new Map<string, string | null>();
const inflightTmdb = new Map<string, Promise<string | null>>();
const tmdbSubs = new Map<string, Set<() => void>>();
let tmdbLoaded = false;
let tmdbSaveTimer: number | null = null;

function loadTmdbCache() {
  if (tmdbLoaded) return;
  tmdbLoaded = true;
  try {
    const raw = localStorage.getItem(TMDB_CACHE_KEY);
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, string | null>;
      for (const [k, v] of Object.entries(obj)) if (v) tmdbCache.set(k, v);
    }
  } catch {
    /* ignore */
  }
}

function persistTmdbSoon() {
  if (tmdbSaveTimer) clearTimeout(tmdbSaveTimer);
  tmdbSaveTimer = window.setTimeout(() => {
    try {
      saveIds(TMDB_CACHE_KEY, tmdbCache);
    } catch {
      /* ignore */
    }
  }, 5000);
}

function notifyTmdb(imdbId: string) {
  tmdbSubs.get(imdbId)?.forEach((fn) => fn());
}

/** Records an ID pair supplied together by a metadata provider. */
export function rememberTmdbImdbPair(tmdbId: string, imdbId: string): void {
  if (!/^tmdb:(movie|tv):[1-9]\d*$/.test(tmdbId) || !/^tt\d+$/.test(imdbId)) return;
  loadImdbCache();
  loadTmdbCache();
  if (imdbCache.get(tmdbId) === imdbId && tmdbCache.get(imdbId) === tmdbId) return;
  lruSet(imdbCache, tmdbId, imdbId, IMDB_CACHE_MAX);
  lruSet(tmdbCache, imdbId, tmdbId, TMDB_CACHE_MAX);
  if (typeof window !== "undefined") {
    persistImdbSoon();
    persistTmdbSoon();
  }
  notifyImdb(tmdbId);
  notifyTmdb(imdbId);
}

export function tmdbFromImdbCached(imdbId?: string): string | null | undefined {
  if (!imdbId || !imdbId.startsWith("tt")) return undefined;
  loadTmdbCache();
  return known(tmdbCache, imdbId);
}

export function subscribeImdbTmdb(imdbId: string, fn: () => void): () => void {
  let set = tmdbSubs.get(imdbId);
  if (!set) {
    set = new Set();
    tmdbSubs.set(imdbId, set);
  }
  set.add(fn);
  return () => {
    const s = tmdbSubs.get(imdbId);
    if (!s) return;
    s.delete(fn);
    if (s.size === 0) tmdbSubs.delete(imdbId);
  };
}

export function useTmdbIdFromImdb(imdbId?: string): string | null | undefined {
  const [v, setV] = useState<string | null | undefined>(() => tmdbFromImdbCached(imdbId));
  useEffect(() => {
    setV(tmdbFromImdbCached(imdbId));
    if (!imdbId || !imdbId.startsWith("tt")) return;
    return subscribeImdbTmdb(imdbId, () => setV(tmdbFromImdbCached(imdbId)));
  }, [imdbId]);
  return v;
}

export async function tmdbIdFromImdb(
  key: string,
  imdbId: string,
  type?: "movie" | "series",
): Promise<string | null> {
  if (!imdbId.startsWith("tt") || !key) return null;
  loadTmdbCache();
  const cached = tmdbCache.get(imdbId);
  if (cached !== undefined || failedLately(imdbId, key)) return cached ?? null;
  if (inflightTmdb.has(imdbId)) return inflightTmdb.get(imdbId)!;
  const p = (async () => {
    const data = await get<{
      movie_results?: { id: number }[];
      tv_results?: { id: number }[];
    }>(key, `find/${imdbId}`, { external_source: "imdb_id" });
    if (!data) return noAnswer(imdbId, key, notifyTmdb);
    const movie = data.movie_results?.[0]?.id;
    const tv = data.tv_results?.[0]?.id;
    let resolved: string | null = null;
    if (type === "series" && tv) resolved = `tmdb:tv:${tv}`;
    else if (type === "movie" && movie) resolved = `tmdb:movie:${movie}`;
    else if (tv && !movie) resolved = `tmdb:tv:${tv}`;
    else if (movie) resolved = `tmdb:movie:${movie}`;
    else if (tv) resolved = `tmdb:tv:${tv}`;
    lruSet(tmdbCache, imdbId, resolved, TMDB_CACHE_MAX);
    persistTmdbSoon();
    notifyTmdb(imdbId);
    return resolved;
  })().finally(() => inflightTmdb.delete(imdbId));
  inflightTmdb.set(imdbId, p);
  return p;
}
