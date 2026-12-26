import { addonOnlyMetadata } from "@/lib/metadata-policy";
import { safeFetch } from "@/lib/safe-fetch";
import { kitsuToTvdb } from "./anime-mapping";
import { HARBOR_TVDB_BASE } from "@/lib/config/endpoints";
import { lruSet } from "@/lib/cache";
import type { AnimeArtworkKind } from "./anime-format";

const PROXY = `${HARBOR_TVDB_BASE}/api/tvdb/images`;
const ART_PROXY = `${HARBOR_TVDB_BASE}/api/tvdb/artwork`;
const cache = new Map<string, { at: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
const TTL = 30 * 60_000;

async function cachedJson<T>(url: string): Promise<T | null> {
  if (addonOnlyMetadata()) return null;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const shared = inflight.get(url);
  if (shared) return shared as Promise<T | null>;
  const request = (async () => {
    try {
      const response = await safeFetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) return null;
      const value = (await response.json()) as T;
      if (value != null) lruSet(cache, url, { at: Date.now(), value }, 120);
      return value;
    } catch {
      return null;
    } finally {
      inflight.delete(url);
    }
  })();
  inflight.set(url, request);
  return request;
}

export type TvdbImageMap = Record<string, string>;

export type TvdbArtwork = {
  backgrounds: string[];
  clearLogos: string[];
  posters: string[];
  /** What is missing here may exist: no answer came, or no TVDB id was found to ask with. */
  unanswered?: true;
};

export async function fetchTvdbArtwork(opts: {
  kind: AnimeArtworkKind;
  imdb?: string | null;
  kitsuId?: number | null;
  series?: number | null;
}): Promise<TvdbArtwork> {
  const empty: TvdbArtwork = { backgrounds: [], clearLogos: [], posters: [] };
  // The artwork proxy resolves TVDB series IDs, including for film aliases.
  if (opts.kind === "movie") return empty;
  let series: number | null = opts.series ?? null;
  if (series == null && opts.kitsuId != null) {
    series = await kitsuToTvdb(opts.kitsuId).catch(() => null);
  }
  const q = new URLSearchParams();
  if (series) q.set("series", String(series));
  else if (opts.imdb && opts.imdb.startsWith("tt")) q.set("imdb", opts.imdb);
  else return { ...empty, unanswered: true };
  try {
    const j = await cachedJson<Partial<TvdbArtwork>>(`${ART_PROXY}?${q.toString()}`);
    if (!j) return { ...empty, unanswered: true };
    return {
      backgrounds: j.backgrounds ?? [],
      clearLogos: j.clearLogos ?? [],
      posters: j.posters ?? [],
    };
  } catch {
    return { ...empty, unanswered: true };
  }
}

export async function fetchTvdbProxyImages(opts: {
  imdb?: string | null;
  kitsuId?: number | null;
  series?: number | null;
  type?: string;
}): Promise<TvdbImageMap> {
  let series: number | null = opts.series ?? null;
  if (series == null && opts.kitsuId != null)
    series = await kitsuToTvdb(opts.kitsuId).catch(() => null);
  const q = new URLSearchParams();
  if (series) q.set("series", String(series));
  else if (opts.imdb && opts.imdb.startsWith("tt")) q.set("imdb", opts.imdb);
  else return {};
  q.set("type", opts.type && opts.type !== "aired" ? opts.type : "default");
  try {
    const j = await cachedJson<{ images?: TvdbImageMap }>(`${PROXY}?${q.toString()}`);
    return j?.images ?? {};
  } catch {
    return {};
  }
}

export function pickTvdbImage(
  map: TvdbImageMap,
  ep: {
    seasonNumber?: number;
    number: number;
    absoluteNumber?: number;
    imdbSeason?: number;
    imdbEpisode?: number;
  },
  options?: { preferAbsolute?: boolean },
): string | null {
  // TVDB specials share absolute-number placeholders, so only their exact
  // season/episode pair can identify artwork.
  if ((ep.imdbSeason ?? ep.seasonNumber) === 0) {
    return map[`s0e${ep.imdbEpisode ?? ep.number}`] ?? null;
  }
  const abs = ep.absoluteNumber;
  const absHit = abs != null && Number.isInteger(abs) && abs > 0 ? map[`abs${abs}`] : undefined;
  // A split-franchise cour is displayed under its franchise season (e.g. TYBW
  // cour 3 as S3), which collides with the base show's own season 3. Its own
  // artwork lives at the franchise absolute number.
  if (options?.preferAbsolute && absHit) return absHit;
  // A sequel cour's entry-local numbers restart at 1 while its IMDb identity
  // points at a later season (Kitsu labels every cour "season 1"), so the
  // seasonNumber:number pair would resolve to the first season's episode.
  const localPairUsable =
    ep.seasonNumber != null &&
    (ep.imdbSeason == null || ep.imdbSeason === ep.seasonNumber) &&
    (ep.imdbEpisode == null || ep.imdbEpisode === ep.number);
  return (
    (ep.imdbSeason != null && ep.imdbEpisode != null
      ? map[`s${ep.imdbSeason}e${ep.imdbEpisode}`]
      : undefined) ??
    absHit ??
    (localPairUsable ? map[`s${ep.seasonNumber}e${ep.number}`] : undefined) ??
    null
  );
}
