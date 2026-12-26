import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { safeFetch } from "@/lib/safe-fetch";
import { useSettings } from "./settings";

const TMDB = "https://api.themoviedb.org/3";
const STALE_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 60 * 1000;
const RETRY_AT_MOST_MS = 30 * 60 * 1000;
const PAGES = 5;
const TOP = 100;

export type KnownForEntry = {
  id: number;
  title: string;
  mediaType: "movie" | "tv";
  posterPath: string | null;
  releaseInfo: string | null;
};

export type PersonEntry = {
  id: number;
  rank: number;
  name: string;
  profilePath: string | null;
  popularity: number;
  department: string;
  knownFor: KnownForEntry[];
};

type RankMaps = {
  actors: PersonEntry[];
  directors: PersonEntry[];
  producers: PersonEntry[];
  writers: PersonEntry[];
  loadedAt: number;
  /** How many pages in a row came, from the first one on. */
  pages: number;
};

let cache: RankMaps | null = null;
type RankingRequest = {
  key: string;
  pages: ({ results: any[] } | null)[];
  refused: boolean;
  inflight?: Promise<boolean>;
};
let pending: RankingRequest | null = null;

function normalizeKnownFor(arr: any[] | undefined): KnownForEntry[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((k) => k.media_type === "movie" || k.media_type === "tv")
    .map((k) => ({
      id: k.id,
      title: k.title || k.name || "",
      mediaType: k.media_type,
      posterPath: k.poster_path ?? null,
      releaseInfo: (k.release_date || k.first_air_date || "").slice(0, 4) || null,
    }))
    .filter((k) => k.title);
}

async function fetchPopular(request: RankingRequest): Promise<RankMaps> {
  const { key, pages } = request;
  await Promise.all(
    pages.map(async (page, i) => {
      if (page) return;
      const response = await safeFetch(`${TMDB}/person/popular?api_key=${key}&page=${i + 1}`).catch(
        () => null,
      );
      if (response?.status === 401 || response?.status === 403) request.refused = true;
      if (response?.ok) pages[i] = await response.json().catch(() => null);
    }),
  );

  // A rank is a place in the whole list, so what comes after a missing page has none.
  const missing = pages.findIndex((p) => !p);
  const answered = missing < 0 ? PAGES : missing;
  const all = pages.slice(0, answered).flatMap((p: any) => (p.results ?? []) as any[]);

  const buckets: Record<string, PersonEntry[]> = {
    Acting: [],
    Directing: [],
    Production: [],
    Writing: [],
  };

  const seen = new Set<number>();

  for (const p of all) {
    const dept = p.known_for_department;
    if (!dept || !(dept in buckets)) continue;
    if (p.adult) continue;
    const kf: any[] = Array.isArray(p.known_for) ? p.known_for : [];
    if (kf.some((k) => k.adult)) continue;
    if (!kf.some((k) => (k.vote_count ?? 0) >= 200)) continue;
    if (seen.has(p.id)) continue;
    if (buckets[dept].length >= TOP) continue;
    seen.add(p.id);
    buckets[dept].push({
      id: p.id,
      rank: buckets[dept].length + 1,
      name: p.name,
      profilePath: p.profile_path ?? null,
      popularity: p.popularity ?? 0,
      department: dept,
      knownFor: normalizeKnownFor(p.known_for),
    });
  }

  return {
    actors: buckets.Acting,
    directors: buckets.Directing,
    producers: buckets.Production,
    writers: buckets.Writing,
    loadedAt: Date.now(),
    pages: answered,
  };
}

/** Whether the missing pages should be tried again. */
async function loadRankings(key: string): Promise<boolean> {
  if (cache?.pages === PAGES && Date.now() - cache.loadedAt < STALE_MS) return false;
  if (pending?.key !== key) pending = { key, pages: Array(PAGES).fill(null), refused: false };
  const request = pending;
  if (request.refused) return false;
  request.inflight ??= fetchPopular(request).then((result) => {
    if (request !== pending) return false;
    request.inflight = undefined;
    if (!cache || result.pages === PAGES || result.pages > cache.pages) cache = result;
    if (result.pages === PAGES) pending = null;
    return !request.refused && result.pages < PAGES;
  });
  return request.inflight;
}

type RankingsValue = {
  ready: boolean;
  rank: (id: number, dept?: string) => number | undefined;
  topList: (dept: string) => PersonEntry[];
};

const Ctx = createContext<RankingsValue>({
  ready: false,
  rank: () => undefined,
  topList: () => [],
});

export function RankingsProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const [loaded, setLoaded] = useState(cache);
  const ready = !!loaded;

  useEffect(() => {
    if (!settings.tmdbKey) return;
    let cancelled = false;
    let timer: number | undefined;
    // The provider is mounted for as long as Harbor runs, so nothing else would ask again.
    const load = (retryAfter: number) =>
      loadRankings(settings.tmdbKey).then((retry) => {
        if (cancelled) return;
        setLoaded(cache);
        if (!retry) return;
        const next = Math.min(retryAfter * 2, RETRY_AT_MOST_MS);
        timer = window.setTimeout(() => void load(next), retryAfter);
      });
    void load(RETRY_AFTER_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [settings.tmdbKey]);

  const list = useCallback(
    (dept: string): PersonEntry[] => {
      if (!loaded) return [];
      if (dept === "Directing") return loaded.directors;
      if (dept === "Production") return loaded.producers;
      if (dept === "Writing") return loaded.writers;
      return loaded.actors;
    },
    [loaded],
  );

  const rank = useCallback(
    (id: number, dept = "Acting"): number | undefined => list(dept).find((p) => p.id === id)?.rank,
    [list],
  );

  // Stable value: a fresh object here re-rendered every cast row on every provider render.
  const value = useMemo<RankingsValue>(() => ({ ready, rank, topList: list }), [ready, rank, list]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRankings() {
  return useContext(Ctx);
}
