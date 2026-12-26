import type { Meta } from "../../cinemeta";
import { movieReleaseDates, type MovieRelease } from "./movie-release-dates";
import { get, IMG, effectiveTmdbLanguage } from "./tmdb-client";
import type { TmdbSeason } from "./tmdb-season";
import { tmdbBackdropUrl, tmdbPosterUrl } from "./tmdb-image-rungs";
import { loadStoredSettings } from "@/lib/settings/load";
import { pickLogo, fetchMovieAssets, textlessTmdbBackdrops } from "./tmdb-images";
import { imageLangParam, preferredImagePath } from "./tmdb-image-lang";
import {
  mergeTrailerVideoGroups,
  pickTrailerVideos,
  sortTrailerVideos,
  type Video,
} from "./tmdb-trailers";
import type { PersonRef } from "./tmdb-people";
import { isAnimeItem } from "./tmdb-meta-mappers";
import {
  shouldUseEnglishTitle,
  tmdbEnglishTranslation,
  tmdbEnglishTitle,
} from "./tmdb-title-fallback";
import {
  aiPickTmdbTitle,
  aiTranslateOverview,
  aiTranslateOverviews,
  aiTranslateTitle,
  aiTranslateTitles,
} from "@/lib/metadata-ai-translation";
import { setItemWithRecovery } from "@/lib/storage-recovery";
import { episodeTextLanguage, isTextInLanguage } from "@/lib/episode-text-language";
import { isGenericEpisodeName } from "../anime-episode-build";
import { isGenericSeasonName } from "@/lib/season-name";

export type CastEntry = {
  id: number;
  name: string;
  character: string;
  profilePath: string | null;
  order: number;
};

export type CrewEntry = {
  id: number;
  name: string;
  job: string;
  department: string;
  profilePath: string | null;
};

export type Season = {
  id: number;
  seasonNumber: number;
  name: string;
  nameLanguage?: string;
  isGenericName?: boolean;
  overview: string;
  overviewLanguage?: string;
  posterPath: string | null;
  episodeCount: number;
  airDate: string | null;
};

export type Episode = {
  id: number;
  episodeNumber: number;
  seasonNumber: number;
  orderNumber?: number;
  orderSeason?: number;
  name: string;
  overview: string;
  nameLanguage?: string;
  overviewLanguage?: string;
  stillPath: string | null;
  stillUrl?: string;
  airDate: string | null;
  runtime: number | null;
  voteAverage: number | null;
  imdbRating?: number | null;
  absoluteNumber?: number;
};

export type ExtraVideo = {
  ytId: string;
  name: string;
  type: string;
  publishedAt?: string;
};

export type GalleryImages = {
  backdrops: string[];
  posters: string[];
  logos: string[];
};

export type TmdbDetail = {
  kind: "movie" | "tv";
  id: number;
  imdbId: string | null;
  title: string;
  originalTitle: string;
  altTitles?: string[];
  tagline: string;
  overview: string;
  poster?: string;
  backdrop?: string;
  textlessBackdrops?: string[];
  logo?: string;
  year?: string;
  rating?: string;
  ratingSource?: "imdb" | "tmdb";
  voteCount: number;
  runtime?: string;
  status: string;
  genres: string[];
  genresRich?: Array<{ id: number; name: string }>;
  originalLanguage: string;
  spokenLanguages: string[];
  productionCountries: string[];
  productionCompanies: string[];
  networks: string[];
  productionCompaniesRich: Array<{ id: number; name: string }>;
  productionCountriesRich: Array<{ iso: string; name: string }>;
  spokenLanguagesRich: Array<{ iso: string; name: string }>;
  networksRich: Array<{ id: number; name: string }>;
  trailerYtId: string | null;
  trailerCandidates: string[];
  trailerVideos?: ExtraVideo[];
  extraVideos: ExtraVideo[];
  gallery: GalleryImages;
  cast: CastEntry[];
  crew: CrewEntry[];
  directors: PersonRef[];
  writers: PersonRef[];
  creators: PersonRef[];
  producers: PersonRef[];
  composer: PersonRef[];
  cinematography: PersonRef[];
  editor: PersonRef[];
  recommendations: Meta[];
  similar: Meta[];
  collection?: { id: number; name: string } | null;
  seasons: Season[];
  tmdbTvId?: number;
  tvdbTvId?: number;
  seasonPosters?: Record<number, string>;
  seasonBackdrops?: Record<number, string>;
  numberOfSeasons: number;
  numberOfEpisodes: number;
  keywords: number[];
  firstAirDate?: string;
  lastAirDate?: string;
  releaseDate?: string;
  movieReleases?: MovieRelease[];
  lastEpisodeAir?: { seasonNumber: number; airDate: string | null };
  budget?: number;
  revenue?: number;
  homepage?: string;
};

const WRITER_JOBS = new Set([
  "Writer",
  "Screenplay",
  "Story",
  "Teleplay",
  "Author",
  "Novel",
  "Original Story",
  "Original Series Creator",
]);
const PRODUCER_JOBS = new Set(["Producer", "Executive Producer"]);

const FIND_KEY = "harbor.tmdb.find.v1";
const FIND_MAX = 600;
let findMap: Record<string, string> | null = null;
let findTimer: ReturnType<typeof setTimeout> | null = null;

function findCache(): Record<string, string> {
  if (findMap) return findMap;
  try {
    findMap = JSON.parse(localStorage.getItem(FIND_KEY) ?? "{}") as Record<string, string>;
  } catch {
    findMap = {};
  }
  return findMap;
}

function rememberFind(key: string, value: string): void {
  const map = findCache();
  map[key] = value;
  const keys = Object.keys(map);
  if (keys.length > FIND_MAX) for (const k of keys.slice(0, keys.length - FIND_MAX)) delete map[k];
  if (findTimer != null) return;
  findTimer = setTimeout(() => {
    findTimer = null;
    try {
      setItemWithRecovery(FIND_KEY, JSON.stringify(findMap ?? {}));
    } catch {}
  }, 3000);
}

type RawImageEntry = { file_path?: string; vote_average?: number };

function urlsFromImages(entries: RawImageEntry[] | undefined, size: string, max: number): string[] {
  if (!entries?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of [...entries].sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0))) {
    if (!e.file_path || seen.has(e.file_path)) continue;
    seen.add(e.file_path);
    out.push(`${IMG}/${size}${e.file_path}`);
    if (out.length >= max) break;
  }
  return out;
}

function buildGallery(images: any, heroLogo: string | undefined): GalleryImages {
  const logos = urlsFromImages(images?.logos, "w500", 12).filter((u) => u !== heroLogo);
  return {
    backdrops: urlsFromImages(images?.backdrops, "w780", 24),
    posters: urlsFromImages(images?.posters, "w342", 24),
    logos,
  };
}

const uniqByName = (entries: Array<{ id: number; name: string }>): PersonRef[] => {
  const seen = new Set<string>();
  const out: PersonRef[] = [];
  for (const e of entries) {
    if (seen.has(e.name)) continue;
    seen.add(e.name);
    out.push({ id: e.id, name: e.name });
  }
  return out;
};

export async function tmdbDetails(
  key: string,
  meta: Meta,
  lang?: string,
): Promise<TmdbDetail | null> {
  if (!key) return null;
  let kind: "movie" | "tv";
  let id: string;
  if (meta.id.startsWith("tmdb:movie:")) {
    kind = "movie";
    id = meta.id.slice("tmdb:movie:".length);
  } else if (meta.id.startsWith("tmdb:tv:")) {
    kind = "tv";
    id = meta.id.slice("tmdb:tv:".length);
  } else if (/^tmdb:\d+$/.test(meta.id) && (meta.type === "movie" || meta.type === "series")) {
    // Addons can supply a bare TMDB ID with its media type in a separate field.
    kind = meta.type === "movie" ? "movie" : "tv";
    id = meta.id.slice("tmdb:".length);
  } else if (/^\d+$/.test(meta.id) && (meta.type === "movie" || meta.type === "series")) {
    kind = meta.type === "movie" ? "movie" : "tv";
    id = meta.id;
  } else if (meta.id.startsWith("tt")) {
    const findKey = `${meta.id}:${meta.type}`;
    const cached = findCache()[findKey];
    if (cached) {
      const cut = cached.indexOf(":");
      kind = cached.slice(0, cut) as "movie" | "tv";
      id = cached.slice(cut + 1);
    } else {
      const find = await get<any>(key, `find/${meta.id}`, { external_source: "imdb_id" });
      if (!find) return null;
      if (meta.type === "movie" && find.movie_results?.[0]) {
        kind = "movie";
        id = String(find.movie_results[0].id);
      } else if (meta.type === "series" && find.tv_results?.[0]) {
        kind = "tv";
        id = String(find.tv_results[0].id);
      } else {
        return null;
      }
      rememberFind(findKey, `${kind}:${id}`);
    }
  } else {
    return null;
  }

  const settings = loadStoredSettings();
  const metaLang = lang ?? (effectiveTmdbLanguage() || "en");
  const raw = await get<any>(key, `${kind}/${id}`, {
    append_to_response: `credits,aggregate_credits,recommendations,similar,videos,external_ids,images,keywords,translations${kind === "movie" ? ",release_dates" : ""}`,
    language: metaLang,
    include_image_language: imageLangParam(),
  });
  // Reject list and error payloads before starting related requests.
  if (!Number.isSafeInteger(raw?.id) || raw.id <= 0) return null;
  const titleText = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const original = titleText(raw.original_title) || titleText(raw.original_name);
  const requestedTitle =
    titleText(raw.title) || titleText(raw.name) || original || titleText(meta.name);
  if (!requestedTitle) return null;

  const metaLangBase = metaLang.split("-")[0]?.toLowerCase() ?? "";
  let enNameById: Map<number, string> | null = null;
  if (metaLangBase && metaLangBase !== "en") {
    const [enCredits, enAgg] = await Promise.all([
      get<any>(key, `${kind}/${id}/credits`, { language: "en-US" }),
      get<any>(key, `${kind}/${id}/aggregate_credits`, { language: "en-US" }),
    ]);
    enNameById = new Map();
    for (const list of [enCredits?.cast, enCredits?.crew, enAgg?.cast, enAgg?.crew]) {
      for (const p of list ?? []) {
        if (p?.id != null && typeof p.name === "string" && p.name && !enNameById.has(p.id)) {
          enNameById.set(p.id, p.name);
        }
      }
    }
  }
  const displayName = (c: any): string => {
    const localized = typeof c?.name === "string" ? c.name : "";
    if (!enNameById) return localized;
    const original = typeof c?.original_name === "string" ? c.original_name : "";
    if (original && localized === original) return enNameById.get(c.id) ?? localized;
    return localized;
  };

  const origLang = typeof raw.original_language === "string" ? raw.original_language : "";
  let logo = pickLogo(raw.images?.logos ?? [], origLang);
  let posterSource = raw.images?.posters;
  if (!logo && origLang && !imageLangParam().split(",").includes(origLang)) {
    const assets = await fetchMovieAssets(key, `tmdb:${kind}:${id}`, origLang);
    if (assets) {
      logo = pickLogo(assets.logos ?? [], origLang);
      posterSource = assets.posters ?? posterSource;
    }
  }
  const rawKeywords = raw.keywords?.keywords ?? raw.keywords?.results ?? [];
  const keywords: number[] = rawKeywords
    .map((k: any) => k?.id)
    .filter((id: unknown): id is number => typeof id === "number");

  const videos: Video[] = raw.videos?.results ?? [];
  const rawSeasons: any[] = Array.isArray(raw.seasons) ? raw.seasons : [];
  const seasonNumbers = Array.from(
    new Set(
      rawSeasons
        .map((season) => ({
          number: Number(season?.season_number),
          episodes: Number(season?.episode_count),
        }))
        .filter(
          (season) => Number.isInteger(season.number) && season.number > 0 && season.episodes > 0,
        )
        .map((season) => season.number),
    ),
  );
  const seasonVideoGroups =
    kind === "tv" && seasonNumbers.length > 0
      ? await Promise.all(
          seasonNumbers.map(async (seasonNumber) => {
            const data = await get<{ results?: Video[] }>(
              key,
              `tv/${id}/season/${seasonNumber}/videos`,
              { language: metaLang },
            ).catch(() => null);
            return { seasonNumber, videos: data?.results ?? [] };
          }),
        )
      : [];
  const seasonVideos = seasonVideoGroups.flatMap((group) =>
    group.videos.map((video) => ({ video, seasonNumber: group.seasonNumber })),
  );
  const seasonByKey = new Map(seasonVideos.map((entry) => [entry.video.key, entry.seasonNumber]));
  const allVideos =
    kind === "tv" ? [...videos, ...seasonVideos.map((entry) => entry.video)] : videos;
  const chosenVideos =
    kind === "tv"
      ? sortTrailerVideos(
          mergeTrailerVideoGroups(
            pickTrailerVideos(videos),
            pickTrailerVideos(seasonVideos.map((entry) => entry.video)),
          ),
        )
      : sortTrailerVideos(pickTrailerVideos(videos));
  const trailerVideos: ExtraVideo[] = chosenVideos.map((video) => {
    const seasonNumber = seasonByKey.get(video.key);
    const name = video.name?.trim() || video.type || "Trailer";
    return {
      ytId: video.key,
      name: seasonNumber ? `Season ${seasonNumber} - ${name}` : name,
      type: video.type || "Trailer",
      publishedAt: video.published_at,
    };
  });
  const trailerCandidates = trailerVideos.map((video) => video.ytId);
  const trailerYtId = trailerCandidates[0] ?? null;
  const candidateSet = new Set(trailerCandidates);
  const extraVideos: ExtraVideo[] = allVideos
    .filter((video) => video.site === "YouTube" && !candidateSet.has(video.key))
    .slice(0, 12)
    .map((video) => ({
      ytId: video.key,
      name: video.name?.trim() || video.type || "Trailer",
      type: video.type || "Trailer",
      publishedAt: video.published_at,
    }));

  const gallery = buildGallery(raw.images, logo);
  const textless = urlsFromImages(textlessTmdbBackdrops(raw.images?.backdrops), "original", 24);
  const defaultBackdrop = raw.backdrop_path ? `${IMG}/original${raw.backdrop_path}` : undefined;
  const backdrop =
    defaultBackdrop && textless.includes(defaultBackdrop)
      ? defaultBackdrop
      : (textless[0] ?? defaultBackdrop);

  const aggCast: any[] = raw.aggregate_credits?.cast ?? [];
  const flatCast: any[] = raw.credits?.cast ?? [];
  const castSrc = aggCast.length > 0 ? aggCast : flatCast;
  const cast: CastEntry[] = castSrc.map((c: any) => ({
    id: c.id,
    name: displayName(c),
    character:
      c.character ??
      (c.roles?.length
        ? c.roles
            .map((r: any) => r.character)
            .filter(Boolean)
            .join(", ")
        : ""),
    profilePath: c.profile_path ?? null,
    order: c.order ?? 999,
  }));

  const aggCrew: any[] = raw.aggregate_credits?.crew ?? [];
  const flatCrew: any[] = raw.credits?.crew ?? [];
  const crewSrc = aggCrew.length > 0 ? aggCrew : flatCrew;
  const crew: CrewEntry[] = crewSrc.map((c: any) => ({
    id: c.id,
    name: displayName(c),
    job: c.job ?? c.jobs?.[0]?.job ?? "",
    department: c.department ?? "",
    profilePath: c.profile_path ?? null,
  }));

  const jobsOf = (e: any): string[] =>
    e.jobs?.length ? e.jobs.map((j: any) => j.job).filter(Boolean) : e.job ? [e.job] : [];
  const byJob = (test: (job: string) => boolean) =>
    uniqByName(
      crewSrc
        .filter((c: any) => jobsOf(c).some(test))
        .map((c: any) => ({ id: c.id, name: displayName(c) })),
    );

  const directors = byJob((j) => j === "Director");
  const writers = byJob((j) => WRITER_JOBS.has(j));
  const producers = byJob((j) => PRODUCER_JOBS.has(j));
  const composer = byJob((j) => j === "Original Music Composer" || j === "Music");
  const cinematography = byJob((j) => j === "Director of Photography" || j === "Cinematography");
  const editor = byJob((j) => j === "Editor");
  const creators: PersonRef[] = (raw.created_by ?? []).map((c: any) => ({
    id: c.id,
    name: displayName(c),
  }));

  const recommendationResults: any[] = raw.recommendations?.results ?? [];
  const similarResults: any[] = raw.similar?.results ?? [];
  const needsEnglishRelated =
    settings.translateTitles &&
    [...recommendationResults, ...similarResults].some((entry) =>
      shouldUseEnglishTitle({
        localized: entry.title ?? entry.name ?? "",
        original: entry.original_title ?? entry.original_name ?? "",
        originalLanguage: entry.original_language,
        targetLanguage: metaLang,
        translateTitles: true,
      }),
    );
  let englishRelatedNames: Map<number, string> | null = null;
  if (needsEnglishRelated) {
    const english = await get<any>(key, `${kind}/${id}`, {
      append_to_response: "recommendations,similar",
      language: "en-US",
    });
    if (english) {
      englishRelatedNames = new Map();
      for (const list of [english.recommendations?.results, english.similar?.results]) {
        for (const entry of list ?? []) {
          const title = entry?.title ?? entry?.name;
          if (typeof entry?.id === "number" && typeof title === "string" && title.trim()) {
            englishRelatedNames.set(entry.id, title.trim());
          }
        }
      }
    }
  }

  const toMeta = async (r: any): Promise<Meta> => ({
    id: kind === "movie" ? `tmdb:movie:${r.id}` : `tmdb:tv:${r.id}`,
    type: kind === "movie" ? "movie" : "series",
    name: await aiPickTmdbTitle({
      localized: r.title ?? r.name ?? "",
      original: r.original_title ?? r.original_name ?? "",
      english: englishRelatedNames?.get(r.id),
      originalLanguage: r.original_language,
      targetLanguage: metaLang,
      translateTitles: settings.translateTitles,
    }),
    poster: tmdbPosterUrl(r.poster_path),
    background: tmdbBackdropUrl(r.backdrop_path),
    description: r.overview,
    releaseInfo: (r.release_date ?? r.first_air_date)?.slice(0, 4),
    releaseDate: r.release_date ?? r.first_air_date,
    imdbRating: r.vote_average > 0 ? Number(r.vote_average).toFixed(1) : undefined,
    adult: r.adult,
  });

  const recommendations: Meta[] = await Promise.all(recommendationResults.map(toMeta));
  const similar: Meta[] = await Promise.all(similarResults.map(toMeta));

  const seasons: Season[] = (raw.seasons ?? [])
    .filter((s: any) => s.season_number > 0 && (s.episode_count ?? 0) > 0)
    .sort((a: any, b: any) => a.season_number - b.season_number)
    .map((s: any) => ({
      id: s.id,
      seasonNumber: s.season_number,
      name: s.name,
      nameLanguage: episodeTextLanguage(s.name, metaLang),
      isGenericName: isGenericSeasonName(s.name ?? "", s.season_number),
      overview: s.overview ?? "",
      overviewLanguage: episodeTextLanguage(s.overview, metaLang),
      posterPath: s.poster_path ?? null,
      episodeCount: s.episode_count ?? 0,
      airDate: s.air_date ?? null,
    }));

  const runtime =
    kind === "movie"
      ? raw.runtime
        ? `${raw.runtime} min`
        : undefined
      : raw.episode_run_time?.[0]
        ? `${raw.episode_run_time[0]} min episodes`
        : seasons.length > 0
          ? `${seasons.length} season${seasons.length === 1 ? "" : "s"}`
          : undefined;

  const anime = isAnimeItem(raw);
  const originalTitle = original || requestedTitle;

  let overview = raw.overview ?? "";
  let tagline = raw.tagline ?? "";
  const enTrans = tmdbEnglishTranslation(raw.translations);
  if (!settings.translateDescriptions && !lang) {
    if (enTrans?.overview) overview = enTrans.overview;
    if (enTrans?.tagline) tagline = enTrans.tagline;
  }
  const enTitle = tmdbEnglishTitle(raw.translations);

  let finalPosterPath = raw.poster_path;
  if (!settings.posterBaseUrl && posterSource?.length) {
    finalPosterPath = preferredImagePath(posterSource, origLang) ?? finalPosterPath;
  }

  const useEnglishForAnime = anime && !settings.translateTitles;
  const useEnglishForFallback = shouldUseEnglishTitle({
    localized: requestedTitle,
    original,
    originalLanguage: raw.original_language,
    targetLanguage: metaLang,
    translateTitles: settings.translateTitles,
  });
  const pickedTitle =
    useEnglishForFallback || useEnglishForAnime
      ? enTitle || requestedTitle
      : settings.translateTitles
        ? requestedTitle
        : originalTitle;
  const finalTitle = await aiTranslateTitle(pickedTitle, {
    language: metaLang,
    englishFallback: settings.translateTitles && useEnglishForFallback,
  });
  const overviewEnglishFallback =
    !!enTrans?.overview?.trim() && overview.trim() === enTrans.overview.trim();
  const translatedOverview = await aiTranslateOverview(overview, {
    language: metaLang,
    englishFallback: overviewEnglishFallback,
  });
  if (translatedOverview?.trim()) overview = translatedOverview.trim();

  return {
    kind,
    id: raw.id,
    imdbId: raw.external_ids?.imdb_id ?? null,
    title: finalTitle?.trim() || pickedTitle,
    originalTitle: original,
    tagline,
    overview,
    poster: tmdbPosterUrl(finalPosterPath),
    backdrop,
    textlessBackdrops: textless.length ? textless : undefined,
    logo,
    year: (raw.release_date ?? raw.first_air_date)?.slice(0, 4),
    rating: raw.vote_average > 0 ? Number(raw.vote_average).toFixed(1) : undefined,
    voteCount: raw.vote_count ?? 0,
    runtime,
    status: raw.status ?? "",
    genres: (raw.genres ?? []).map((g: any) => g.name),
    genresRich: (raw.genres ?? [])
      .filter((g: any) => typeof g?.id === "number" && g?.name)
      .map((g: any) => ({ id: g.id as number, name: g.name as string })),
    originalLanguage: (raw.original_language ?? "").toUpperCase(),
    spokenLanguages: (raw.spoken_languages ?? []).map((l: any) => l.english_name ?? l.name),
    productionCountries: (raw.production_countries ?? []).map((c: any) => c.name),
    productionCompanies: (raw.production_companies ?? []).map((c: any) => c.name),
    networks: (raw.networks ?? []).map((n: any) => n.name),
    productionCompaniesRich: (raw.production_companies ?? [])
      .filter((c: any) => typeof c?.id === "number")
      .map((c: any) => ({ id: c.id, name: c.name })),
    productionCountriesRich: (raw.production_countries ?? [])
      .filter((c: any) => typeof c?.iso_3166_1 === "string")
      .map((c: any) => ({ iso: c.iso_3166_1, name: c.name })),
    spokenLanguagesRich: (raw.spoken_languages ?? [])
      .filter((l: any) => typeof l?.iso_639_1 === "string")
      .map((l: any) => ({ iso: l.iso_639_1, name: l.english_name ?? l.name })),
    networksRich: (raw.networks ?? [])
      .filter((n: any) => typeof n?.id === "number")
      .map((n: any) => ({ id: n.id, name: n.name })),
    trailerYtId,
    trailerCandidates,
    trailerVideos,
    extraVideos,
    gallery,
    cast,
    crew,
    directors,
    writers,
    creators,
    producers,
    composer,
    cinematography,
    editor,
    recommendations,
    similar,
    collection: raw.belongs_to_collection
      ? { id: raw.belongs_to_collection.id, name: raw.belongs_to_collection.name ?? "" }
      : null,
    seasons,
    tmdbTvId: kind === "tv" ? Number(id) : undefined,
    seasonPosters:
      kind === "tv"
        ? Object.fromEntries(
            (raw.seasons ?? [])
              .filter(
                (s: any) =>
                  Number.isInteger(s.season_number) && s.season_number >= 0 && s.poster_path,
              )
              .map((s: any) => [s.season_number, tmdbPosterUrl(s.poster_path)]),
          )
        : undefined,
    numberOfSeasons: raw.number_of_seasons ?? 0,
    numberOfEpisodes: raw.number_of_episodes ?? 0,
    keywords,
    firstAirDate: raw.first_air_date,
    lastAirDate: raw.last_air_date,
    releaseDate: raw.release_date,
    movieReleases:
      kind === "movie"
        ? movieReleaseDates(raw.release_dates?.results ?? [], settings.region)
        : undefined,
    lastEpisodeAir: raw.last_episode_to_air
      ? {
          seasonNumber: raw.last_episode_to_air.season_number,
          airDate: raw.last_episode_to_air.air_date ?? null,
        }
      : undefined,
    budget: raw.budget,
    revenue: raw.revenue,
    homepage: raw.homepage,
  };
}

export async function tmdbSeasonEpisodes(
  key: string,
  tvId: number,
  seasonNumber: number,
  lang?: string,
  { throwOnFailure = false } = {},
): Promise<Episode[]> {
  if (!key) return [];
  const requested = lang ?? (effectiveTmdbLanguage() || "en");
  const data = await get<TmdbSeason>(key, `tv/${tvId}/season/${seasonNumber}`, {
    language: requested,
  });
  if (!Array.isArray(data?.episodes)) {
    if (throwOnFailure) throw new Error("Season unavailable");
    return [];
  }
  const toEpisodes = (d: any, language = requested): Episode[] =>
    d.episodes.map((e: any) => ({
      id: e.id,
      episodeNumber: e.episode_number,
      seasonNumber: e.season_number,
      name: e.name ?? "",
      overview: e.overview ?? "",
      nameLanguage: episodeTextLanguage(e.name, language),
      overviewLanguage: episodeTextLanguage(e.overview, language),
      stillPath: e.still_path ?? null,
      airDate: e.air_date ?? null,
      runtime: e.runtime ?? null,
      voteAverage: e.vote_average ?? null,
    }));
  let episodes = toEpisodes(data);
  const base = requested.split("-")[0]?.toLowerCase() ?? "";
  const wantsEnglishFallback = base !== "" && base !== "en" && base !== "ja";
  const validName = (name: string) =>
    !!name.trim() && !isGenericEpisodeName(name) && isTextInLanguage(name, requested);
  const validOverview = (overview: string) =>
    !!overview.trim() && isTextInLanguage(overview, requested);
  // TMDB fills some locales with placeholders such as Arabic "الحلقة 1" and an
  // empty overview. Use the English episode text then, and translate it to the
  // selected language, instead of showing the placeholder.
  const needsEnglish =
    wantsEnglishFallback && episodes.some((e) => !validName(e.name) || !validOverview(e.overview));
  if (needsEnglish) {
    const en = await get<TmdbSeason>(key, `tv/${tvId}/season/${seasonNumber}`, {
      language: "en-US",
    });
    if (en?.episodes) {
      const englishByNumber = new Map<number, Episode>();
      for (const entry of toEpisodes(en, "en")) {
        englishByNumber.set(entry.episodeNumber, entry);
      }
      episodes = episodes.map((e) => {
        const english = englishByNumber.get(e.episodeNumber);
        if (!english) return e;
        let next = e;
        if (!validName(next.name) && english.name.trim() && !isGenericEpisodeName(english.name)) {
          next = { ...next, name: english.name, nameLanguage: "en" };
        }
        if (!validOverview(next.overview) && english.overview.trim()) {
          next = { ...next, overview: english.overview, overviewLanguage: "en" };
        }
        if (!next.stillPath && english.stillPath) {
          next = { ...next, stillPath: english.stillPath };
        }
        return next;
      });
    }
  }
  const nameIndexes: number[] = [];
  const overviewIndexes: number[] = [];
  for (let i = 0; i < episodes.length; i++) {
    const e = episodes[i]!;
    if (e.name.trim() && !isGenericEpisodeName(e.name) && !isTextInLanguage(e.name, requested)) {
      nameIndexes.push(i);
    }
    if (e.overview.trim() && !isTextInLanguage(e.overview, requested)) {
      overviewIndexes.push(i);
    }
  }
  if (nameIndexes.length > 0) {
    const texts = nameIndexes.map((i) => episodes[i]!.name.trim());
    const translated = await aiTranslateTitles(
      texts.map((text) => ({ text })),
      requested,
    ).catch(() => texts);
    nameIndexes.forEach((episodeIndex, j) => {
      const text = translated[j]?.trim();
      if (!text) return;
      const current = episodes[episodeIndex]!;
      episodes[episodeIndex] = {
        ...current,
        name: text,
        nameLanguage: episodeTextLanguage(text, requested),
      };
    });
  }
  if (overviewIndexes.length > 0) {
    const texts = overviewIndexes.map((i) => episodes[i]!.overview.trim());
    const translated = await aiTranslateOverviews(
      texts.map((text) => ({ text })),
      requested,
    ).catch(() => texts);
    overviewIndexes.forEach((episodeIndex, j) => {
      const text = translated[j]?.trim();
      if (!text) return;
      const current = episodes[episodeIndex]!;
      episodes[episodeIndex] = {
        ...current,
        overview: text,
        overviewLanguage: episodeTextLanguage(text, requested),
      };
    });
  }
  return episodes;
}
