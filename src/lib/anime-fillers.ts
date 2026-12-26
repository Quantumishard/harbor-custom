import { animeCatalogRequest } from "./providers/anime-catalog-client";
import { recentFailures } from "@/lib/recent-failures";
import { fetch as tauriHttpFetch } from "@tauri-apps/plugin-http";

const CACHE_KEY = "harbor.animefillercache.v2";
const TTL_MS = 14 * 24 * 60 * 60 * 1000;

const AFL = "https://www.animefillerlist.com/shows";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Harbor";
const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type FillerEntry = { fillers: number[]; t: number; ok?: boolean };
type FillerCache = Record<string, FillerEntry>;

function readCache(): FillerCache {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as FillerCache) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: FillerCache): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {}
}

function expandRanges(tokens: string[]): number[] {
  const out = new Set<number>();
  for (const tk of tokens) {
    const range = tk.split("-");
    if (range.length === 2) {
      const a = Number(range[0]);
      const b = Number(range[1]);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        for (let n = a; n <= b; n++) if (n > 0) out.add(n);
      }
    } else {
      const v = Number(tk);
      if (Number.isFinite(v) && v > 0) out.add(v);
    }
  }
  return [...out];
}

function extractFiller(html: string): number[] {
  const m = html.match(
    /<div class="filler"><span class="Label">Filler Episodes:<\/span><span class="Episodes">([\s\S]*?)<\/span>/,
  );
  if (!m) return [];
  const text = m[1].replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
  const tokens = text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return expandRanges(tokens);
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/['’.:,!?]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function malInfo(malId: number): Promise<{ titles: string[]; year?: number }> {
  const j = await animeCatalogRequest<{
    title?: string;
    title_english?: string;
    titles?: Array<{ title?: string }>;
    year?: number;
    aired?: { from?: string };
  }>(`/anime/${malId}`);
  const d = j?.data ?? {};
  const titles: string[] = [];
  if (d.title_english) titles.push(d.title_english);
  if (d.title) titles.push(d.title);
  for (const x of d.titles ?? []) if (x?.title) titles.push(x.title);
  const year = d.year ?? (d.aired?.from ? Number(d.aired.from.slice(0, 4)) : undefined);
  return { titles, year: year && Number.isFinite(year) ? year : undefined };
}

function slugCandidates(titles: string[], year?: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (s: string) => {
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  };
  for (const title of titles) {
    const base = slugify(title);
    if (!base) continue;
    if (year) push(`${base}-${year}`);
    push(`${base}-tv`);
    push(base);
  }
  return out.slice(0, 12);
}

/** null when the site has no such show. Throws when it did not answer. */
async function fetchShow(slug: string): Promise<string | null> {
  const url = `${AFL}/${slug}`;
  const r = isTauri
    ? await tauriHttpFetch(url, { method: "GET", headers: { "User-Agent": UA } })
    : await fetch(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`filler list ${r.status}`);
  return await r.text();
}

const inflight = new Map<number, Promise<number[]>>();
const failures = recentFailures();
const unknownShows = new Set<number>();

export async function fillerEpisodes(malId: number | null): Promise<Set<number>> {
  if (!malId || !Number.isFinite(malId)) return new Set();
  const cache = readCache();
  const hit = cache[malId];
  if (hit?.ok && Date.now() - hit.t < TTL_MS) return new Set(hit.fillers);
  if (unknownShows.has(malId) || failures.has(String(malId))) return new Set();
  const existing = inflight.get(malId);
  if (existing) return new Set(await existing);
  const p = (async (): Promise<number[]> => {
    try {
      const { titles, year } = await malInfo(malId);
      for (const slug of slugCandidates(titles, year)) {
        const html = await fetchShow(slug);
        if (!html) continue;
        const fillers = extractFiller(html);
        const next = readCache();
        next[malId] = { fillers, t: Date.now(), ok: true };
        writeCache(next);
        return fillers;
      }
      unknownShows.add(malId);
    } catch {
      failures.add(String(malId));
    }
    return [];
  })().finally(() => inflight.delete(malId));
  inflight.set(malId, p);
  return new Set(await p);
}
