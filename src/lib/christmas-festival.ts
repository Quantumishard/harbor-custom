import raw from "@/data/christmas-festival.json";
import type { Meta } from "@/lib/cinemeta";
import { CHRISTMAS_ROWS } from "@/lib/christmas";

export const FESTIVAL = raw;
const catalog = new Map(CHRISTMAS_ROWS.flatMap((row) => row.metas).map((m) => [m.id, m]));
const extra = new Map<string, Meta>(
  raw.media.map((m) => [
    m.id,
    {
      ...m,
      type: m.type === "series" ? "series" : "movie",
      poster: "https://images.metahub.space/poster/medium/" + m.id + "/img",
      background: "https://images.metahub.space/background/large/" + m.id + "/img",
    },
  ]),
);
export function festivalMeta(id: string): Meta | undefined {
  const base = catalog.get(id);
  const enriched = extra.get(id);
  return enriched
    ? {
        ...enriched,
        ...base,
        runtime: enriched.runtime,
        imdbRating: enriched.imdbRating,
        genres: enriched.genres,
        poster: enriched.poster,
        background: enriched.background,
      }
    : base;
}
export function festivalFilms(ids: readonly string[]): Meta[] {
  return ids.flatMap((id) => festivalMeta(id) ?? []);
}
export function runtimeMinutes(meta: Meta): number {
  const value = meta.runtime ?? "";
  const hours = value.match(/(\d+)\s*h/i);
  const minutes = value.match(/(\d+)\s*m/i);
  return Number(hours?.[1] ?? 0) * 60 + Number(minutes?.[1] ?? 0);
}
/** Include the complete curated rows wherever verified feature-length runtimes are available. */
function moodIds(rows: readonly string[], preferred: readonly string[] = []): string[] {
  return [
    ...new Set([
      ...preferred,
      ...CHRISTMAS_ROWS.filter((row) => rows.includes(row.id)).flatMap((row) =>
        row.metas.map((m) => m.id),
      ),
    ]),
  ].filter((id) => {
    const m = festivalMeta(id);
    return m?.type === "movie" && runtimeMinutes(m) >= 60;
  });
}
export const NIGHT_MOODS = [
  {
    key: "romance",
    ids: moodIds(
      ["romance"],
      ["tt0457939", "tt0314331", "tt0114924", "tt8623904", "tt2402927", "tt0098635"],
    ),
  },
  {
    key: "family",
    ids: moodIds(
      ["family", "animated"],
      ["tt4729430", "tt0338348", "tt1430607", "tt0104940", "tt0319343", "tt0111070", "tt0099785"],
    ),
  },
  { key: "classics", ids: moodIds(["classics"]) },
  { key: "dark", ids: moodIds(["dark"]) },
  { key: "unusual", ids: moodIds(["unusual"]) },
] as const;

/** Generate distinct movie nights, rotating through films instead of repeatedly using the first pair. */
export function christmasNightPlans(
  candidates: readonly Meta[],
  minutes: number,
  count: number,
): Meta[][] {
  const seen = new Set<string>();
  const eligible = candidates.filter((m) => {
    const duration = runtimeMinutes(m);
    if (m.type !== "movie" || duration <= 0 || duration > minutes || seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  if (count <= 0) return [];
  if (count >= 3) {
    const triples: Meta[][] = [];
    const used = new Set<string>();
    // Rotate the starting title so adjacent alternatives vary across the catalog.
    for (let firstGap = 1; firstGap < eligible.length - 1; firstGap++) {
      for (let secondGap = firstGap + 1; secondGap < eligible.length; secondGap++) {
        for (let i = 0; i < eligible.length; i++) {
          const plan = [
            eligible[i]!,
            eligible[(i + firstGap) % eligible.length]!,
            eligible[(i + secondGap) % eligible.length]!,
          ];
          if (plan.reduce((sum, m) => sum + runtimeMinutes(m), 0) > minutes) continue;
          const key = plan
            .map((m) => m.id)
            .sort()
            .join(":");
          if (used.has(key)) continue;
          used.add(key);
          triples.push(plan);
        }
      }
    }
    if (triples.length) return triples;
  }
  if (count >= 2) {
    const pairs: Meta[][] = [];
    const paired = new Set<string>();
    for (let offset = 1; offset < eligible.length; offset++) {
      for (let i = 0; i < eligible.length; i++) {
        const a = eligible[i]!,
          b = eligible[(i + offset) % eligible.length]!;
        const key = [a.id, b.id].sort().join(":");
        if (paired.has(key) || runtimeMinutes(a) + runtimeMinutes(b) > minutes) continue;
        paired.add(key);
        pairs.push([a, b]);
      }
    }
    if (pairs.length) return pairs;
  }
  return eligible.map((m) => [m]);
}

/** Prefer the requested film count without exceeding the selected time. */
export function planChristmasNight(
  candidates: readonly Meta[],
  minutes: number,
  count: number,
): Meta[] {
  return christmasNightPlans(candidates, minutes, count)[0] ?? [];
}
