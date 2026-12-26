import type { Meta } from "@/lib/cinemeta";
import type { AwardCategory } from "@/lib/awards-catalog";
import { bundledAwardsVersion, readAwardHistory } from "@/lib/awards-history";
import { tmdbSearchMovie } from "@/lib/providers/tmdb";
import type { AwardType } from "@/lib/providers/wikidata";
import { HARBOR_API_BASE } from "@/lib/config/endpoints";
import { recentFailures } from "@/lib/recent-failures";
import { safeFetch } from "@/lib/safe-fetch";

const CACHE_KEY = "harbor.discover.awards.v1";
const MAX_TITLES = 150;
const PER_PAGE = 24;
const BATCH = 12;
const FEWEST_KEPT = 20;
const TMDB = "tmdb";
const HOSTED = "hosted";
const failures = recentFailures();

const SOURCES: Array<[AwardType, AwardCategory]> = [
  ["oscar", { key: "best_picture", name: "Best Picture" }],
  ["oscar", { key: "best_director", name: "Best Director" }],
  ["oscar", { key: "best_international_feature", name: "Best International Feature" }],
  ["oscar", { key: "best_animated_feature", name: "Best Animated Feature" }],
  ["bafta", { key: "best_film", name: "Best Film" }],
  ["bafta", { key: "best_director", name: "Best Director" }],
  ["cannes", { key: "palme_dor", name: "Palme d'Or" }],
  ["golden_globe", { key: "best_picture_drama", name: "Best Drama" }],
  ["golden_globe", { key: "best_picture_musical_comedy", name: "Best Musical or Comedy" }],
  ["critics_choice", { key: "best_picture", name: "Best Picture" }],
  ["venice", { key: "golden_lion", name: "Golden Lion" }],
];

function normTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function winnerTitles(): Array<{ title: string; year: number }> {
  const byKey = new Map<string, { title: string; year: number }>();
  for (const [award, cat] of SOURCES) {
    for (const group of readAwardHistory(award, [cat])) {
      for (const e of group.entries) {
        const k = normTitle(e.workTitle);
        if (!k) continue;
        const prev = byKey.get(k);
        if (!prev || e.year > prev.year) byKey.set(k, { title: e.workTitle, year: e.year });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => b.year - a.year).slice(0, MAX_TITLES);
}

/** Stops after the first batch when nothing in it was answered: the service is down. */
async function lookUpAll<T, R>(items: T[], fn: (t: T) => Promise<R | null>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const hits = await Promise.all(items.slice(i, i + BATCH).map(fn));
    out.push(...hits.filter((hit) => hit != null));
    if (out.length === 0) break;
  }
  return out;
}

function readCache(): Meta[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as Meta[]) : null;
  } catch {
    return null;
  }
}

let memo: Meta[] | null = null;
let inflight: Promise<Meta[]> | null = null;

async function resolveAll(tmdbKey: string): Promise<Meta[]> {
  if (memo && (memo.length >= FEWEST_KEPT || failures.has(TMDB))) return memo;
  const cached = readCache();
  if (cached) {
    memo = cached;
    return cached;
  }
  // The award table can arrive after the app has started (awards-history-eager). Until then no
  // winner is known, and an empty list kept as the answer would last until the next start.
  if (bundledAwardsVersion() === 0) return [];
  if (inflight) return inflight;
  inflight = (async () => {
    const titles = winnerTitles();
    const hits = await lookUpAll(titles, (t) => tmdbSearchMovie(tmdbKey, t.title, t.year));
    const seen = new Set<string>();
    const metas: Meta[] = [];
    for (const m of hits) {
      if (!m.poster || seen.has(m.id)) continue;
      seen.add(m.id);
      metas.push(m);
    }
    memo = metas;
    // So few of 150 titles means that TMDB did not answer.
    if (metas.length < FEWEST_KEPT) failures.add(TMDB);
    else {
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(metas));
      } catch {}
    }
    return metas;
  })();
  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

const HOSTED_URL = `${HARBOR_API_BASE}/feed/award-winners.json`;
let hostedMemo: Meta[] | null = null;

let hostedInflight: Promise<Meta[] | null> | null = null;

async function fetchHosted(): Promise<Meta[] | null> {
  const res = await safeFetch(HOSTED_URL);
  if (!res.ok) return null;
  const arr = (await res.json()) as unknown;
  return Array.isArray(arr) && arr.length >= FEWEST_KEPT ? (arr as Meta[]) : null;
}

async function resolveHosted(): Promise<Meta[] | null> {
  if (hostedMemo || failures.has(HOSTED)) return hostedMemo;
  hostedInflight ??= fetchHosted()
    .catch(() => null)
    .then((metas) => {
      hostedMemo = metas;
      if (!metas) failures.add(HOSTED);
      hostedInflight = null;
      return metas;
    });
  return hostedInflight;
}

export async function fetchAwardWinners(tmdbKey: string, page = 1): Promise<Meta[]> {
  const hosted = await resolveHosted();
  const all = hosted ?? (tmdbKey ? await resolveAll(tmdbKey) : []);
  const start = (page - 1) * PER_PAGE;
  return all.slice(start, start + PER_PAGE);
}
