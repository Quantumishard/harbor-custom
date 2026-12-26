import { lruGet, lruSet } from "@/lib/cache";
import { activeProfileId } from "@/lib/active-profile-id";
import { effectiveTmdbLanguage } from "@/lib/providers/tmdb/tmdb-client";
import type { Meta } from "@/lib/cinemeta";
import { resolveAnimeEntry } from "@/lib/providers/anime-entry";
import { animeArtworkKind, isDerivedAnimeFormat } from "@/lib/providers/anime-format";
import { animeMappingByKitsu } from "@/lib/providers/anime-mapping";
import { kitsuAnime, kitsuMainTvSeries, parseKitsuId } from "@/lib/providers/kitsu";
import { tmdbAnimeMatch } from "@/lib/providers/tmdb/tmdb-anime";
import { tmdbIdFromImdb } from "@/lib/providers/tmdb/tmdb-imdb-resolve";
import { getLocalCache, type RawIds } from "@/lib/simkl/activities/store";
import { simklAnimeArtworkIds } from "@/lib/simkl/anime-artwork-ids";

// Only successful public ID matches are reused. No credentials or artwork are retained.
function matches<T>() {
  const recent = new Map<string, { until: number; value: T }>();
  const pending = new Map<string, Promise<T | null>>();
  return (parts: unknown[], load: () => Promise<T | null>) => {
    const id = JSON.stringify([activeProfileId(), ...parts]);
    const hit = lruGet(recent, id);
    if (hit && hit.until > Date.now()) return Promise.resolve(hit.value);
    const existing = pending.get(id);
    if (existing) return existing;
    const work = load()
      .then((value) => {
        if (value) lruSet(recent, id, { value, until: Date.now() + 180000 }, 64);
        return value;
      })
      .finally(() => pending.delete(id));
    pending.set(id, work);
    return work;
  };
}
const animeMatch = matches<NonNullable<Awaited<ReturnType<typeof tmdbAnimeMatch>>>>();
const simklMatch = matches<RawIds>();

type Source = { id: string; language?: string };
export async function posterSource(
  meta: Meta,
  key: string,
  signal: AbortSignal,
): Promise<Source | null> {
  const stop = () => signal.throwIfAborted();
  stop();
  let kind = animeArtworkKind(meta);
  const direct = /^tmdb:(movie|tv):\d+$/.test(meta.id);
  if (direct) return { id: meta.id, language: meta.originalLanguage };
  const number = /^(?:tmdb:)?(\d+)$/.exec(meta.id)?.[1] ?? meta.moviedb_id;
  const tmdb = (id: number | string, language = meta.originalLanguage): Source => ({
    id: `tmdb:${kind}:${id}`,
    language,
  });
  const animeId = /^(kitsu|mal|anilist|anidb):/.test(meta.id);
  if (number && !animeId) return tmdb(number);
  let imdb = /^tt\d+$/.test(meta.id) ? meta.id : meta.imdb_id;
  const simkl = /^simkl:(\d+)$/.exec(meta.id);
  let ids: RawIds | undefined;
  if (simkl && !imdb) {
    const cache = getLocalCache();
    const id = Number(simkl[1]);
    const mediaType = cache?.items[simkl[1]]?.type ?? meta.type;
    if (mediaType === "anime" || meta.animeFormat) {
      ids = await simklAnimeArtworkIds(id).catch(() => undefined);
    } else {
      kind = mediaType === "movie" ? "movie" : "tv";
      const cached = Object.keys(cache?.tmdbToSimkl ?? {}).find(
        (k) => cache?.tmdbToSimkl[k] === id && k.startsWith(kind + ":"),
      );
      if (cached && /^(movie|tv):\d+$/.test(cached))
        return { id: "tmdb:" + cached, language: meta.originalLanguage };
      imdb = Object.keys(cache?.imdbToSimkl ?? {}).find((k) => cache?.imdbToSimkl[k] === id);
      if (!imdb) {
        const { simklRequest } = await import("@/lib/simkl/client");
        stop();
        const path = `/${kind === "movie" ? "movies" : "tv"}/${id}`;
        ids =
          (await simklMatch([path], async () => {
            const detail = await simklRequest<{ ids?: RawIds }>(path, { authed: false });
            const result = detail?.ids;
            return result?.tmdb || result?.imdb || result?.mal || result?.kitsu || result?.anidb
              ? result
              : null;
          })) ?? undefined;
      }
    }
  }
  stop();
  if (ids?.tmdb && !ids.kitsu && !ids.mal && !ids.anidb) return tmdb(ids.tmdb);
  imdb ??= ids?.imdb;
  const mal = meta.malId ?? ids?.mal;
  const entry = animeId
    ? meta.id
    : ids?.kitsu
      ? `kitsu:${ids.kitsu}`
      : mal
        ? `mal:${mal}`
        : ids?.anidb
          ? `anidb:${ids.anidb}`
          : null;
  if (entry || meta.type === "anime") {
    let kitsuId = entry
      ? (parseKitsuId(entry) ?? (await resolveAnimeEntry(entry).catch(() => null))?.kitsuId)
      : undefined;
    stop();
    let anime = kitsuId ? await kitsuAnime(kitsuId).catch(() => null) : null;
    stop();
    // Detail uses the main series artwork for single-episode side entries.
    if (
      kitsuId &&
      anime &&
      (anime.episodeCount ?? 0) <= 1 &&
      isDerivedAnimeFormat(anime.subtype ?? undefined)
    ) {
      const main = await kitsuMainTvSeries(kitsuId).catch(() => null);
      stop();
      if (main && main !== kitsuId) {
        const series = await kitsuAnime(main).catch(() => null);
        if (series) {
          kitsuId = main;
          anime = series;
        }
      }
    }
    stop();
    if (anime?.subtype) kind = anime.subtype === "movie" ? "movie" : "tv";
    const mapping = kitsuId
      ? await animeMappingByKitsu(kitsuId, ["themoviedb_id", "mal_id"]).catch(() => null)
      : null;
    stop();
    const mapped = Number(mapping?.mappings?.themoviedb_id);
    if (Number.isSafeInteger(mapped) && mapped > 0) return tmdb(mapped, "ja");
    const known = number ?? ids?.tmdb;
    if (known) return tmdb(known, "ja");
    const year =
      anime?.year ?? meta.releaseInfo?.match(/\d{4}/)?.[0] ?? meta.listingYear?.toString();
    const name = anime?.title || meta.name;
    const hit = await animeMatch([kind, name, year, effectiveTmdbLanguage()], () =>
      tmdbAnimeMatch(key, name, year, kind, {
        exact: kind === "movie",
        maxYearDifference: 1,
      }),
    ).catch(() => null);
    stop();
    if (hit) return tmdb(hit.id, hit.originalLang || "ja");
    imdb ??= mapping?.mappings?.imdb_id ?? undefined;
  }
  if (!imdb || !/^tt\d+$/.test(imdb)) return null;
  const id = await tmdbIdFromImdb(key, imdb, kind === "movie" ? "movie" : "series");
  return id?.startsWith(`tmdb:${kind}:`) ? { id, language: meta.originalLanguage } : null;
}
