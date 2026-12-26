import type { Meta } from "@/lib/cinemeta";
import { resolveMeta } from "@/lib/meta-resource";
import { fillMissingMetadata } from "@/lib/metadata-addons";
import { mangaDetail } from "@/lib/manga/api";
import { mangaUpdatesFor } from "@/lib/manga/mangaupdates";
import {
  isPortableMangaId,
  mangaName,
  portableMangaDetail,
  portableMangaInfo,
  portableMangaReference,
  rememberMangaShare,
} from "@/lib/manga/portable-title";
import { readSharedTitle, sharedTitleKind, type SharedTitle } from "./shared-title-reference";

function matchesId(id: string, type: "movie" | "series", meta: Meta): boolean {
  if (meta.type !== type && !(type === "series" && meta.type === "anime")) return false;
  const clean = id.replace(/^(movie|series):/, "");
  if (meta.id === id || meta.id === clean || meta.imdb_id === clean) return true;
  const tmdb = /^tmdb:(?:(movie|tv):)?(\d+)$/.exec(clean);
  if (!tmdb) return false;
  const expected = type === "series" ? "tv" : "movie";
  if (tmdb[1] && tmdb[1] !== expected) return false;
  return (
    meta.moviedb_id === Number(tmdb[2]) ||
    meta.id === `tmdb:${expected}:${tmdb[2]}` ||
    meta.id === `tmdb:${tmdb[2]}`
  );
}

export async function loadSharedTitleMetadata(
  raw: SharedTitle,
  authKey: string | null,
): Promise<{
  meta: Meta;
  chapter?: string;
  mangaId?: string;
  counts?: { seasons?: number; episodes?: number };
} | null> {
  const title = readSharedTitle(raw);
  const kind = sharedTitleKind(title);
  const animeId = /^(kitsu|mal|anilist|anidb):\d+$/.test(title.id);
  if (animeId) {
    const { sharedAnimeMetadata } = await import("./shared-anime-metadata");
    const resolved = await sharedAnimeMetadata(title);
    if (resolved) {
      const type = resolved.meta.type === "movie" ? "movie" : "series";
      const preferred = await resolveMeta(authKey, type, title.id, {
        preferAddons: true,
        requireVideos: type === "series",
        accept: (value) =>
          matchesId(title.id, type, value) || matchesId(resolved.canonicalId, type, value),
      }).catch(() => null);
      return {
        ...resolved,
        meta: {
          ...fillMissingMetadata(preferred ?? resolved.meta, resolved.meta),
          id: title.id,
          name: title.title || resolved.meta.name,
          alternateTitles: [preferred?.name, ...(resolved.meta.alternateTitles ?? [])].filter(
            (name): name is string => !!name,
          ),
        },
      };
    }
  }
  if (kind === "manga") {
    if (isPortableMangaId(title.id) && title.title)
      rememberMangaShare(title.id, title.title, title.poster);
    const source = isPortableMangaId(title.id)
      ? await portableMangaDetail(title.id)
      : await mangaDetail(title.id).catch(() => null);
    const sourceMatches =
      source &&
      (isPortableMangaId(title.id) ||
        !title.title ||
        [source.title, source.altTitle].some(
          (name) => name && mangaName(name) === mangaName(title.title!),
        ));
    const primary = sourceMatches ? source : null;
    const info = isPortableMangaId(title.id)
      ? await portableMangaInfo(title.id)
      : !primary?.description || !primary.year || !primary.lastChapter
        ? await mangaUpdatesFor(primary?.title || title.title, { exact: true })
        : null;
    const fallback =
      info &&
      (!primary?.year || !/^\d{4}$/.test(info.year ?? "") || Number(info.year) === primary.year)
        ? info
        : null;
    const mangaId = isPortableMangaId(title.id)
      ? title.id
      : fallback
        ? `mangaupdates:${fallback.seriesId}`
        : await portableMangaReference(title.title || primary?.title || title.id, title.poster);
    rememberMangaShare(
      mangaId,
      title.title || primary?.title || fallback?.title || title.id,
      title.poster,
    );
    return {
      mangaId,
      chapter:
        primary?.lastChapter ||
        (fallback?.latestChapter ? String(fallback.latestChapter) : undefined),
      meta: {
        id: mangaId,
        type: "manga",
        name: isPortableMangaId(title.id)
          ? primary?.title || title.title || title.id
          : title.title || primary?.title || fallback?.title || title.id,
        poster: primary?.cover || fallback?.image || title.poster,
        alternateTitles: fallback?.altTitles,
        description: primary?.description || fallback?.description,
        releaseInfo: primary?.year
          ? String(primary.year)
          : /^\d{4}$/.test(fallback?.year ?? "")
            ? fallback?.year
            : undefined,
      },
    };
  }
  const types: ("movie" | "series")[] = kind
    ? [kind === "movie" ? "movie" : "series"]
    : ["movie", "series"];
  const candidates = (
    await Promise.all(
      types.map(async (type) => {
        const meta = await resolveMeta(authKey, type, title.id, {
          preferAddons: true,
          requireVideos: type === "series",
          accept: (value) => matchesId(title.id, type, value),
        }).catch(() => null);
        return meta && matchesId(title.id, type, meta) ? meta : null;
      }),
    )
  ).filter((meta): meta is Meta => !!meta);
  const matches =
    candidates.length > 1
      ? candidates.filter(
          (meta) =>
            title.title &&
            [meta.name, ...(meta.alternateTitles ?? [])].some(
              (name) => mangaName(name) === mangaName(title.title!),
            ),
        )
      : candidates;
  if (matches.length !== 1) return null;
  return {
    meta: {
      ...matches[0],
      name: title.title || matches[0].name,
      alternateTitles: [matches[0].name, ...(matches[0].alternateTitles ?? [])],
    },
  };
}

export function sharedSeriesCounts(meta: Meta | null): { seasons?: number; episodes?: number } {
  if (!meta || (meta.type !== "series" && meta.type !== "anime")) return {};
  const videos = new Set<string>();
  const seasons = new Set<number>();
  for (const video of meta.videos ?? []) {
    const season = video.season;
    const episode = video.episode ?? video.number;
    if (Number.isInteger(season) && season! > 0 && Number.isInteger(episode) && episode! > 0) {
      seasons.add(season!);
      videos.add(`${season}:${episode}`);
    }
  }
  const declared = (meta.seasons ?? meta.app_extras?.seasons ?? []).filter(
    (season) => (season.season ?? season.number ?? season.seasonNumber ?? 0) > 0,
  );
  const declaredEpisodes =
    declared.length &&
    declared.every((season) => Number.isInteger(season.episodeCount) && season.episodeCount! > 0)
      ? declared.reduce((sum, season) => sum + season.episodeCount!, 0)
      : undefined;
  return {
    seasons: declared.length || seasons.size || undefined,
    episodes: declaredEpisodes || videos.size || undefined,
  };
}
