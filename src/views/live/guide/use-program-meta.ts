import { useEffect, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { tmdbSearchTitle } from "@/lib/providers/tmdb/tmdb-catalogs";
import { tmdbDetails, type CastEntry } from "@/lib/providers/tmdb/tmdb-details";
import { recentFailures } from "@/lib/recent-failures";

export type ProgramMeta = {
  meta: Meta;
  cast: CastEntry[];
  directors: string[];
};

const LIVE_PREFIX =
  /^(live|new|encore|repeat|premiere|season premiere|series premiere)\s*[:\-–]\s*/i;
const TRAILING_PART = /\s*[,(-]\s*(part|pt\.?|ep\.?|episode)\s*\d+\s*\)?$/i;
const BRACKETED = /\s*[[(]\s*(hd|sd|4k|uhd|cc|new|live|repeat|r|s\d+\s*e\d+)\s*[\])]\s*/gi;
const YEAR = /\s*[([]?((?:19|20)\d{2})[)\]]?\s*$/;

const HOPELESS = [
  /^(news|sports?|weather|paid programming|to be announced|tba|tbd|no information|off air|closed)$/i,
  /\b(news ?(at|tonight|hour|desk|now)|newsroom|headlines|sportscenter|top stories)\b/i,
  /^us\|/i,
  /^\d+$/,
];

export function normalizeProgramTitle(raw: string): { query: string; year?: number } {
  let s = (raw || "").trim();
  s = s.replace(BRACKETED, " ");
  s = s.replace(LIVE_PREFIX, "");
  s = s.replace(TRAILING_PART, "");
  let year: number | undefined;
  const m = s.match(YEAR);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1900 && n <= new Date().getFullYear() + 2) {
      year = n;
      s = s.slice(0, m.index).trim();
    }
  }
  return { query: s.replace(/\s{2,}/g, " ").trim(), year };
}

function worthLooking(query: string): boolean {
  if (query.length < 3 || query.length > 90) return false;
  if (!/[a-z]/i.test(query)) return false;
  return !HOPELESS.some((re) => re.test(query));
}

/** `whole` is false when a part was not found, which is also what an outage looks like. */
type Found = { value: ProgramMeta | null; whole: boolean };

const partial = recentFailures();
const cache = new Map<string, Found>();
const inflight = new Map<string, Promise<ProgramMeta | null>>();

async function resolve(key: string, title: string): Promise<Found> {
  const { query, year } = normalizeProgramTitle(title);
  if (!worthLooking(query)) return { value: null, whole: true };

  const found =
    (await tmdbSearchTitle(key, "series", query, year).catch(() => null)) ??
    (await tmdbSearchTitle(key, "movie", query, year).catch(() => null));
  if (!found) return { value: null, whole: false };

  const detail = await tmdbDetails(key, found).catch(() => null);
  const cast = (detail?.cast ?? [])
    .slice()
    .sort((a, b) => a.order - b.order)
    .slice(0, 6);
  const directors = (detail?.crew ?? [])
    .filter((c) => c.job === "Director" || c.department === "Directing")
    .slice(0, 2)
    .map((c) => c.name);

  return { value: { meta: found, cast, directors }, whole: detail !== null };
}

function known(cacheKey: string): ProgramMeta | null | undefined {
  const hit = cache.get(cacheKey);
  return hit && (hit.whole || partial.has(cacheKey)) ? hit.value : undefined;
}

export function programMetaCached(title: string): ProgramMeta | null | undefined {
  return known(title.trim().toLowerCase());
}

export function useProgramMeta(title: string, apiKey: string | null | undefined, enabled: boolean) {
  const cacheKey = title.trim().toLowerCase();
  const [value, setValue] = useState<ProgramMeta | null | undefined>(() => known(cacheKey));

  useEffect(() => {
    if (!enabled || !apiKey || !cacheKey) return;
    const held = known(cacheKey);
    if (held !== undefined) {
      setValue(held);
      return;
    }
    let alive = true;
    let job = inflight.get(cacheKey);
    if (!job) {
      job = resolve(apiKey, title)
        .catch((): Found => ({ value: null, whole: false }))
        .then((found) => {
          cache.set(cacheKey, found);
          if (!found.whole) partial.add(cacheKey);
          inflight.delete(cacheKey);
          return found.value;
        });
      inflight.set(cacheKey, job);
    }
    void job.then((r) => {
      if (alive) setValue(r);
    });
    return () => {
      alive = false;
    };
  }, [cacheKey, apiKey, enabled, title]);

  return { data: value ?? null, loading: enabled && !!apiKey && value === undefined };
}
