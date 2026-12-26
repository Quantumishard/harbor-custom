import type { SubResult, SubSearchQuery } from "../types";
import { isKnownLanguage, normalizeLang } from "../language";
import { safeFetch } from "@/lib/safe-fetch";

const ENDPOINT = "https://sub.wyzie.io/search";

type RawWyzie = {
  id?: string | number;
  url?: string;
  flagUrl?: string;
  display?: string;
  language?: string;
  media?: string;
  format?: string;
  encoding?: string | null;
  isHearingImpaired?: boolean;
  source?: string;
  release?: string | null;
  origin?: string | null;
  fileName?: string | null;
  downloadCount?: number | null;
  ai?: boolean;
  machine?: boolean;
};

export async function searchWyzie(
  q: SubSearchQuery,
  apiKey: string | null | undefined,
  fetchImpl: typeof safeFetch = safeFetch,
): Promise<SubResult[]> {
  const key = apiKey?.trim();
  if (!key) return [];
  const params = new URLSearchParams();
  params.set("key", key);
  if (q.imdbId) params.set("id", q.imdbId.startsWith("tt") ? q.imdbId : `tt${q.imdbId}`);
  else if (q.tmdbId) params.set("id", q.tmdbId);
  else if (q.title) params.set("query", q.title);
  else return [];
  if (q.season != null) params.set("season", String(q.season));
  if (q.episode != null) params.set("episode", String(q.episode));
  params.set("source", "all");
  if (q.langs && q.langs.length > 0) {
    params.set("language", q.langs.map((l) => normalizeLang(l)).join(","));
  }
  let resp: Response;
  try {
    resp = await fetchImpl(`${ENDPOINT}?${params.toString()}`, {
      headers: { Accept: "application/json" },
    });
  } catch {
    return [];
  }
  if (!resp.ok) return [];
  let data: unknown;
  try {
    data = await resp.json();
  } catch {
    return [];
  }
  const arr: RawWyzie[] = Array.isArray(data) ? (data as RawWyzie[]) : [];
  const perLang = new Map<string, number>();
  const out: SubResult[] = [];
  for (const r of arr) {
    if (!r.url) continue;
    const rawLang = isKnownLanguage(r.language) ? r.language : r.display;
    const lang = normalizeLang(rawLang);
    const n = (perLang.get(lang) ?? 0) + 1;
    perLang.set(lang, n);
    const fmt = (r.format || "").toLowerCase();
    out.push({
      id: `wyzie:${r.id ?? r.url}`,
      url: r.url,
      lang,
      langName: r.display,
      title: r.release ?? `Wyzie #${n}`,
      release: r.release ?? undefined,
      source: "wyzie",
      upstreamProvider: r.source,
      format: (fmt as SubResult["format"]) || undefined,
      encoding: r.encoding ?? undefined,
      hearingImpaired: r.isHearingImpaired ?? false,
      rawFilename: r.fileName ?? undefined,
      downloads: r.downloadCount ?? undefined,
      machineTranslated: r.machine === true || r.ai === true,
    });
  }
  return out;
}
