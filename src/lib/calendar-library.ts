import { meta as cinemetaMeta } from "./cinemeta";
import { library, type LibraryItem } from "./stremio";
import { readLocalEntries } from "./watchlist";
import { listLocalCw } from "./local-cw";
import { manualWatchedLibraryItems } from "./manual-watched";
import { fetchWatchlist as fetchTraktWatchlist } from "./trakt/watchlist";
import { tvmazeUpcoming } from "./providers/tvmaze";
import {
  tmdbFindByImdb,
  tmdbMovieRelease,
  tmdbTvPoster,
  tmdbTvUpcoming,
} from "./providers/tmdb/tmdb-calendar";
import { aniZipByAnilist, aniZipByKitsu, aniZipByMal, pickEpisodeTitle } from "./providers/anizip";
import { anilistAnimeEntry } from "./anilist/entry";
import { fetchAnilistAiringSchedule, type AnilistAiringSchedule } from "./anilist/next-airing";
import { imdbToKitsu, kitsuToAnilist, tmdbTvToKitsu } from "./providers/anime-mapping";
import { resolveTrackerAnimeEntry } from "./anime-tracker-entry";
import { franchiseRoot } from "./providers/anime-franchise-root";
import type { CalendarItem } from "./calendar-core";
import { localDateTimeFromIso } from "./calendar-time";
import { recentFailures } from "./recent-failures";

const SERIES_LIMIT = 80;
const MOVIE_LIMIT = 80;
const TMDB_CONCURRENCY = 6;
const TVMAZE_CONCURRENCY = 3;
const ROOT_CONCURRENCY = 6;

export type SavedCandidate = {
  id: string;
  type: "movie" | "series";
  name: string;
  mtime: number;
  temp: boolean;
};

type Candidate = SavedCandidate;

type ResolvedEpisode = {
  season: number;
  number: number;
  name: string;
  airDate: string;
  releaseTime?: string;
  releaseAtMs?: number;
  image: string | null;
  overview: string;
  voteAverage: number;
};

type ResolvedSeries = {
  name: string;
  poster: string | null;
  isAnime: boolean;
  episodes: ResolvedEpisode[];
};

const CACHE_TTL_MS = 30 * 60 * 1000;
const NO_EPISODES: ResolvedSeries = { name: "", poster: null, isAnime: false, episodes: [] };
/** `"outside"` is a film outside the window. */
type ResolvedMovie = CalendarItem | "outside";
const seriesCache = new Map<string, { until: number; value: ResolvedSeries }>();
const movieCache = new Map<string, { until: number; value: ResolvedMovie }>();
const unanswered = recentFailures(1000);

function wideWindow(): (iso: string) => boolean {
  const lo = Date.now() - 31 * 864e5;
  const hi = Date.now() + 400 * 864e5;
  return (iso) => {
    if (!iso) return false;
    const t = Date.parse(iso);
    return Number.isFinite(t) && t >= lo && t <= hi;
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function inMonthFactory(year: number, month: number): (iso: string) => boolean {
  return (iso) => {
    if (!iso) return false;
    const [y, m] = iso.split("-").map(Number);
    return y === year && (m ?? 0) - 1 === month;
  };
}

function isAnimationGenre(genres: string[] | undefined): boolean {
  if (!genres) return false;
  return genres.some((g) => {
    const l = g.toLowerCase();
    return l === "animation" || l === "anime";
  });
}

/** `order` says which item is worked on when. The results stand where their items do. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  onProgress?: (results: R[]) => void,
  signal?: AbortSignal,
  order = [...items.keys()],
): Promise<R[]> {
  const out: R[] = [];
  const work = async (at: number) => void (out[at] = await fn(items[at]));
  for (let i = 0; i < order.length; i += limit) {
    if (signal?.aborted) throw new DOMException("Calendar closed", "AbortError");
    await Promise.all(order.slice(i, i + limit).map(work));
    if (signal?.aborted) throw new DOMException("Calendar closed", "AbortError");
    onProgress?.(out.filter(() => true));
  }
  return out;
}

function isAnimeId(id: string): boolean {
  return id.startsWith("kitsu:") || id.startsWith("mal:") || id.startsWith("anilist:");
}

function animeNumericId(id: string): number | null {
  const n = Number(id.split(":")[1]);
  return Number.isFinite(n) ? n : null;
}

/** Preserve entry-relative episode numbers when correcting a library calendar. */
export function applyAnilistCalendarDates(
  episodes: ResolvedEpisode[],
  schedule: AnilistAiringSchedule | null,
): void {
  if (!schedule) return;
  // A single AniList entry must never date episodes from another cour.
  const seasons = new Set(episodes.filter((ep) => ep.season > 0).map((ep) => ep.season));
  if (seasons.size !== 1) return;
  for (const episode of episodes) {
    if (episode.season <= 0) continue;
    const airingAt = schedule[episode.number];
    if (!Number.isFinite(airingAt) || airingAt <= 0) continue;
    const { date, time, atMs } = localDateTimeFromIso(new Date(airingAt * 1000).toISOString());
    episode.airDate = date;
    episode.releaseTime = time;
    episode.releaseAtMs = atMs;
  }
}

type Service = "anizip" | "cinemeta" | "tmdb" | "tvmaze";
/** One question to a service: `null`, also for a failure, is no answer. */
type Ask = <T>(service: Service, question: () => Promise<T | null>) => Promise<T | null>;

/**
 * What became of the questions about a title: `none` means there was nothing to ask, `skipped`
 * that one of them was not asked.
 */
type Asked = { none: boolean; skipped: boolean };

/** Titles that nobody knew while a service was not asked about them. */
const passedOver = new Set<string>();

/**
 * The first group shows whether a service is up, so it comes from all over the list: the newest
 * titles are often too new to be known. It begins with the ones that were passed over. The ones
 * that have missed before are asked last.
 */
function askingOrder(keys: string[]): number[] {
  const scattered = (at: number) => (at * 0.618034) % 1;
  const turn = (at: number) => (unanswered.missed(keys[at]) ? 2 : passedOver.has(keys[at]) ? 0 : 1);
  return [...keys.keys()].sort((a, b) => turn(a) - turn(b) || scattered(a) - scattered(b));
}

/** The questions of one look at the calendar. */
function questions(firstGroup: number) {
  const silent = new Map<Service, number>();
  const alive = new Set<Service>();
  return (title: Asked): Ask =>
    async (service, question) => {
      title.none = false;
      // A service that answers nothing in the first group is down: the rest is not asked.
      if (!alive.has(service) && (silent.get(service) ?? 0) >= firstGroup) {
        title.skipped = true;
        return null;
      }
      const answer = await question().catch(() => null);
      if (answer === null) silent.set(service, (silent.get(service) ?? 0) + 1);
      else alive.add(service);
      return answer;
    };
}

async function animeUpcoming(
  id: string,
  inWindow: (date: string) => boolean,
  tmdbKey: string,
  ask: Ask,
): Promise<ResolvedSeries | null> {
  const numId = animeNumericId(id);
  if (numId == null) return null;
  const mapping = await ask("anizip", () =>
    id.startsWith("kitsu:")
      ? aniZipByKitsu(numId)
      : id.startsWith("mal:")
        ? aniZipByMal(numId)
        : aniZipByAnilist(numId),
  );
  if (!mapping) return null;
  if (!mapping.episodes) return NO_EPISODES;
  const episodes: ResolvedEpisode[] = [];
  for (const [k, ep] of Object.entries(mapping.episodes)) {
    const { date, time, atMs } = localDateTimeFromIso(ep.airDateUtc ?? ep.airDate ?? ep.airdate);
    if (!date) continue;
    episodes.push({
      season: ep.seasonNumber ?? 1,
      number: ep.episodeNumber ?? (Number(k) || 0),
      name: pickEpisodeTitle(ep) ?? "",
      airDate: date,
      releaseTime: time,
      releaseAtMs: atMs,
      image: ep.image ?? null,
      overview: ep.overview ?? "",
      voteAverage: 0,
    });
  }
  // AniZip episode dates can lag the cour by a week. Prefer the exact AniList
  // schedule for the requested entry, not a sibling sharing its TVDB series.
  const anilistId = id.startsWith("anilist:")
    ? numId
    : id.startsWith("mal:")
      ? ((await anilistAnimeEntry(numId, "mal").catch(() => null))?.id ?? null)
      : await kitsuToAnilist(numId).catch(() => null);
  if (anilistId != null) {
    const schedule = await fetchAnilistAiringSchedule(anilistId).catch(() => null);
    applyAnilistCalendarDates(episodes, schedule);
  }
  // AniList may move an episode across month boundaries; filter after correction.
  const upcomingEpisodes = episodes.filter((episode) => inWindow(episode.airDate));
  // AniZip has no series-poster field, only small per-episode stills, so the
  // per-episode images are frequently low-resolution. Resolve a proper poster
  // via the TMDB cross-reference AniZip already supplies, when available.
  let poster: string | null = null;
  const tmdbId = mapping.mappings?.themoviedb_id;
  const numTmdbId = typeof tmdbId === "string" ? Number(tmdbId) : tmdbId;
  if (tmdbKey && numTmdbId != null && Number.isFinite(numTmdbId)) {
    poster = await ask("tmdb", () => tmdbTvPoster(tmdbKey, numTmdbId));
  }
  return {
    name: mapping.titles?.en ?? mapping.titles?.["x-jat"] ?? "",
    poster,
    isAnime: true,
    episodes: upcomingEpisodes,
  };
}

async function tmdbSeries(
  id: string,
  inWindow: (date: string) => boolean,
  tmdbKey: string,
  ask: Ask,
): Promise<ResolvedSeries | null> {
  let tvId: number | null = null;
  if (id.startsWith("tmdb:tv:")) tvId = Number(id.split(":")[2]);
  else if (id.startsWith("tt"))
    tvId = (await findByImdb(tmdbKey, id.split(":")[0], ask))?.tvId ?? null;
  if (tvId == null || !Number.isFinite(tvId)) return null;
  const known = tvId;
  return ask("tmdb", () => tmdbTvUpcoming(tmdbKey, known, inWindow));
}

function findByImdb(tmdbKey: string, imdb: string, ask: Ask) {
  return ask("tmdb", async () => {
    const found = await tmdbFindByImdb(tmdbKey, imdb);
    return found.tvId == null && found.movieId == null ? null : found;
  });
}

async function cinemetaSeriesUpcoming(
  id: string,
  inWindow: (date: string) => boolean,
  ask: Ask,
): Promise<ResolvedSeries | null> {
  const imdb = id.startsWith("tt") ? id.split(":")[0] : null;
  if (!imdb) return null;
  const m = await ask("cinemeta", () => cinemetaMeta("series", imdb));
  if (!m?.videos) return null;
  const episodes: ResolvedEpisode[] = [];
  for (const v of m.videos) {
    const { date, time, atMs } = localDateTimeFromIso(v.released ?? v.firstAired);
    if (!date || !inWindow(date)) continue;
    const number = v.episode ?? v.number;
    if (number == null) continue;
    episodes.push({
      season: v.season ?? 0,
      number,
      name: v.name ?? v.title ?? "",
      airDate: date,
      releaseTime: time,
      releaseAtMs: atMs,
      image: v.thumbnail ?? null,
      overview: "",
      voteAverage: 0,
    });
  }
  if (episodes.length === 0) return null;
  return { name: m.name, poster: m.poster ?? null, isAnime: isAnimationGenre(m.genres), episodes };
}

/** Use verified native cour episode owners for IMDb/TMDB library calendar rows. */
async function correctCatalogAnimeAirings(
  metaId: string,
  series: ResolvedSeries,
  year: number,
  month: number,
): Promise<ResolvedSeries> {
  if (!series.isAnime || series.episodes.length === 0) return series;
  const start = new Date(year, month, -7).getTime();
  const end = new Date(year, month + 1, 8).getTime();
  // Keep the same-date sequel rather than a parent S1E14 proxy for S2E03.
  const highestSeason = new Map<string, number>();
  for (const ep of series.episodes) {
    highestSeason.set(ep.airDate, Math.max(highestSeason.get(ep.airDate) ?? 0, ep.season));
  }
  const episodes = series.episodes.filter((ep) => ep.season === highestSeason.get(ep.airDate));
  const near = episodes.filter((ep) => {
    const date = Date.parse(ep.airDate);
    return ep.season > 0 && ep.number > 0 && Number.isFinite(date) && date >= start && date < end;
  });
  await mapLimit(near, 4, async (episode) => {
    const owner = await resolveTrackerAnimeEntry(metaId, {
      season: episode.season,
      episode: episode.number,
    }).catch(() => null);
    if (!owner) return;
    const match = /^anilist:([1-9]\d*)$/.exec(owner.id);
    const kitsu = /^kitsu:([1-9]\d*)$/.exec(owner.id);
    const anilistId = match
      ? Number(match[1])
      : kitsu
        ? await kitsuToAnilist(Number(kitsu[1])).catch(() => null)
        : null;
    if (anilistId == null) return;
    const schedule = await fetchAnilistAiringSchedule(anilistId).catch(() => null);
    const airingAt = schedule?.[owner.episode];
    if (!Number.isFinite(airingAt) || !airingAt || airingAt <= 0) return;
    const { date, time, atMs } = localDateTimeFromIso(new Date(airingAt * 1000).toISOString());
    episode.airDate = date;
    episode.releaseTime = time;
    episode.releaseAtMs = atMs;
  });
  return { ...series, episodes };
}

async function seriesUpcoming(
  c: Candidate,
  inWindow: (date: string) => boolean,
  tmdbKey: string,
  year: number,
  month: number,
  ask: Ask,
): Promise<ResolvedSeries | null> {
  if (isAnimeId(c.id)) return animeUpcoming(c.id, inWindow, tmdbKey, ask);
  if (c.id.startsWith("tt")) {
    const cm = await cinemetaSeriesUpcoming(c.id, inWindow, ask);
    if (cm) return correctCatalogAnimeAirings(c.id, cm, year, month);
  }
  if (tmdbKey) {
    const t = await tmdbSeries(c.id, inWindow, tmdbKey, ask);
    if (t) return correctCatalogAnimeAirings(c.id, t, year, month);
  } else if (c.id.startsWith("tt")) {
    const up = await ask("tvmaze", () => tvmazeUpcoming(c.id.split(":")[0], inWindow));
    if (up) {
      return correctCatalogAnimeAirings(
        c.id,
        {
          name: up.show.name,
          poster: up.show.image,
          isAnime: up.show.isAnime,
          episodes: up.episodes.map((e) => ({
            season: e.season,
            number: e.number,
            name: e.name,
            airDate: e.airdate,
            image: e.image,
            overview: e.summary,
            voteAverage: 0,
          })),
        },
        year,
        month,
      );
    }
  }
  return null;
}

async function movieRelease(
  c: Candidate,
  inWindow: (date: string) => boolean,
  tmdbKey: string,
  ask: Ask,
): Promise<ResolvedMovie | null> {
  const imdb = c.id.startsWith("tt") ? c.id.split(":")[0] : null;
  let movieId: number | null = null;
  if (c.id.startsWith("tmdb:movie:")) movieId = Number(c.id.split(":")[2]);
  else if (imdb && tmdbKey) movieId = (await findByImdb(tmdbKey, imdb, ask))?.movieId ?? null;

  if (movieId != null && Number.isFinite(movieId) && tmdbKey) {
    const known = movieId;
    const m = await ask("tmdb", () => tmdbMovieRelease(tmdbKey, known));
    if (!m) return null;
    if (!inWindow(m.releaseDate)) return "outside";
    return {
      id: c.id,
      imdbId: imdb,
      type: "movie",
      name: m.name || c.name,
      poster: m.poster,
      background: m.background,
      releaseDate: m.releaseDate,
      isAnime: m.isAnime,
      overview: m.overview,
      voteAverage: m.voteAverage,
    };
  }
  if (imdb) {
    const m = await ask("cinemeta", () => cinemetaMeta("movie", imdb));
    if (!m) return null;
    const date = (m.releaseDate ?? "").slice(0, 10);
    if (!inWindow(date)) return "outside";
    return {
      id: m.id,
      imdbId: imdb,
      type: "movie",
      name: m.name,
      poster: m.poster ?? null,
      background: m.background ?? null,
      releaseDate: date,
      isAnime: isAnimationGenre(m.genres),
      overview: m.description ?? "",
      voteAverage: parseFloat(m.imdbRating ?? "0") || 0,
    };
  }
  return null;
}

function gatherCandidates(
  stremio: LibraryItem[],
  local: ReturnType<typeof readLocalEntries>,
  trakt: Awaited<ReturnType<typeof fetchTraktWatchlist>>,
  watched: Candidate[],
): Candidate[] {
  const byId = new Map<string, Candidate>();
  const add = (c: Candidate) => {
    const prev = byId.get(c.id);
    if (!prev) byId.set(c.id, c);
    else
      byId.set(c.id, {
        ...prev,
        temp: prev.temp && c.temp,
        mtime: Math.max(prev.mtime, c.mtime),
        name: prev.name || c.name,
      });
  };
  for (const i of stremio) {
    if (i.removed) continue;
    add({
      id: i._id,
      type: i.type === "series" ? "series" : "movie",
      name: i.name ?? "",
      mtime: Date.parse(i._mtime ?? "") || 0,
      temp: !!i.temp,
    });
  }
  for (const e of local) {
    add({ id: e.id, type: e.type, name: e.name ?? "", mtime: e.addedAt || 0, temp: false });
  }
  for (const t of trakt) {
    const id =
      t.ids.imdb ??
      (t.ids.tmdb
        ? t.type === "movie"
          ? `tmdb:movie:${t.ids.tmdb}`
          : `tmdb:tv:${t.ids.tmdb}`
        : null);
    if (!id) continue;
    add({
      id,
      type: t.type === "show" ? "series" : "movie",
      name: t.title ?? "",
      mtime: Date.parse(t.contextDate ?? "") || 0,
      temp: false,
    });
  }
  // Anime with a Kitsu/MAL/AniList id is deliberately never written to the
  // Stremio library (cloudWriteId/libraryPut return for anime ids), so a show
  // the user started watching only lives in Continue Watching and manual-watched
  // state. Include those, or a just-started anime never reaches this calendar.
  for (const c of watched) add(c);
  return Array.from(byId.values());
}

function locallyWatchedCandidates(): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const push = (id: string, type: "movie" | "series", name: string, mtime: number) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push({ id, type, name, mtime, temp: false });
  };
  for (const i of manualWatchedLibraryItems()) {
    push(
      i._id,
      i.type === "anime" || i.type === "series" ? "series" : "movie",
      i.name ?? "",
      Date.parse(i._mtime ?? "") || 0,
    );
  }
  for (const e of listLocalCw()) {
    push(e.id, e.type === "movie" ? "movie" : "series", e.name ?? "", e.t || 0);
  }
  return out;
}

const curatedFirst = (a: Candidate, b: Candidate) =>
  (a.temp ? 1 : 0) - (b.temp ? 1 : 0) || b.mtime - a.mtime;

/**
 * The same anime is often in the library twice: once as a Kitsu/MAL/AniList row
 * (started watching) and once as its IMDb/TMDB row (porvider metadata). They
 * resolve to the same franchise but with different names and provider dates, so
 * the per-episode dedup cannot see the overlap. When an anime-scheme candidate
 * covers a franchise, drop the catalog candidate for that same franchise.
 */
async function candidateRoot(id: string): Promise<string> {
  if (isAnimeId(id) || id.startsWith("anidb:")) return franchiseRoot(id).catch(() => id);
  // franchiseRoot knows imdb and anime-scheme ids, but not tmdb:tv — bridge it.
  let kitsu: number | null = null;
  if (/^tt\d+/.test(id)) kitsu = await imdbToKitsu(id.split(":")[0]).catch(() => null);
  else if (id.startsWith("tmdb:tv:")) {
    const n = Number(id.split(":")[2]);
    kitsu = Number.isFinite(n) ? await tmdbTvToKitsu(n).catch(() => null) : null;
  }
  if (kitsu == null) return id;
  return franchiseRoot(`kitsu:${kitsu}`).catch(() => `kitsu:${kitsu}`);
}

async function dropCatalogDuplicates(
  candidates: Candidate[],
  signal?: AbortSignal,
): Promise<Candidate[]> {
  const animeSeries = candidates.filter((c) => c.type === "series" && isAnimeId(c.id));
  if (animeSeries.length === 0) return candidates;

  // Movies are always retained, so resolving anime roots for them only adds
  // network work. Resolve the two relevant series pools concurrently instead of
  // serially walking the whole library.
  const catalogSeries = candidates.filter((c) => c.type === "series" && !isAnimeId(c.id));
  const [animeRootRows, catalogRootRows] = await Promise.all([
    mapLimit(
      animeSeries,
      ROOT_CONCURRENCY,
      async (c) => ({
        id: c.id,
        root: await candidateRoot(c.id),
      }),
      undefined,
      signal,
    ),
    mapLimit(
      catalogSeries,
      ROOT_CONCURRENCY,
      async (c) => ({
        id: c.id,
        root: await candidateRoot(c.id),
      }),
      undefined,
      signal,
    ),
  ]);
  const animeRoots = new Set(animeRootRows.map((row) => row.root));
  const duplicateIds = new Set(
    catalogRootRows.filter((row) => animeRoots.has(row.root)).map((row) => row.id),
  );
  if (duplicateIds.size === 0) return candidates;
  return candidates.filter((c) => !duplicateIds.has(c.id));
}

export async function fetchLibraryCalendar(
  authKey: string,
  year: number,
  month: number,
  opts: {
    tmdbKey: string;
    includeTrakt: boolean;
    signal?: AbortSignal;
    onProgress?: (items: CalendarItem[]) => void;
    onCount?: CountReporter;
  },
): Promise<CalendarItem[]> {
  const local = readLocalEntries();
  const stremioPromise = authKey
    ? library(authKey)
        .then((items) => ({ items, failed: false }))
        .catch(() => ({ items: [] as LibraryItem[], failed: true }))
    : Promise.resolve({ items: [] as LibraryItem[], failed: false });
  const traktPromise = opts.includeTrakt
    ? fetchTraktWatchlist().catch(() => [])
    : Promise.resolve([]);
  const [{ items: stremio, failed: stremioFailed }, trakt] = await Promise.all([
    stremioPromise,
    traktPromise,
  ]);

  const gathered = gatherCandidates(stremio, local, trakt, locallyWatchedCandidates());
  const candidates = await dropCatalogDuplicates(gathered, opts.signal);
  if (candidates.length === 0) {
    if (stremioFailed) throw new Error("Couldn't load your library");
    return [];
  }
  return resolveSavedCalendar(candidates, year, month, {
    tmdbKey: opts.tmdbKey,
    onProgress: opts.onProgress,
    onCount: opts.onCount,
    signal: opts.signal,
  });
}

/** Gives `null`, for now, when no service answered. */
async function resolveCached<T>(
  cache: Map<string, { until: number; value: T }>,
  key: string,
  asking: ReturnType<typeof questions>,
  nothing: T,
  resolve: (ask: Ask) => Promise<T | null>,
): Promise<T | null> {
  const hit = cache.get(key);
  if (hit && Date.now() < hit.until) return hit.value;
  if (unanswered.has(key)) return null;
  const title: Asked = { none: true, skipped: false };
  const answer = await resolve(asking(title)).catch(() => null);
  const value = answer ?? (title.none ? nothing : null);
  if (value === null) {
    if (title.skipped) passedOver.add(key);
    else unanswered.add(key);
    return null;
  }
  unanswered.answered(key);
  cache.set(key, { until: Date.now() + CACHE_TTL_MS, value });
  return value;
}

const seriesKey = (c: SavedCandidate, tmdbKey: string, year: number, month: number) =>
  `${c.id}:${year}-${month}:${!!tmdbKey}`;
const movieKey = (c: SavedCandidate, tmdbKey: string) => `${c.id}:${!!tmdbKey}`;

async function resolveSeriesCached(
  c: SavedCandidate,
  tmdbKey: string,
  year: number,
  month: number,
  asking: ReturnType<typeof questions>,
): Promise<ResolvedSeries | null> {
  const cacheKey = seriesKey(c, tmdbKey, year, month);
  return resolveCached(seriesCache, cacheKey, asking, NO_EPISODES, (ask) =>
    seriesUpcoming(c, wideWindow(), tmdbKey, year, month, ask),
  );
}

async function resolveMovieCached(
  c: SavedCandidate,
  tmdbKey: string,
  asking: ReturnType<typeof questions>,
): Promise<ResolvedMovie | null> {
  return resolveCached(movieCache, movieKey(c, tmdbKey), asking, "outside", (ask) =>
    movieRelease(c, wideWindow(), tmdbKey, ask),
  );
}

type SeriesResolution = { c: SavedCandidate; r: ResolvedSeries | null };

function buildResolvedCalendar(
  seriesResults: SeriesResolution[],
  movieResults: Array<CalendarItem | null>,
  inMonth: (iso: string) => boolean,
): CalendarItem[] {
  const out: CalendarItem[] = [];
  for (const { c, r } of seriesResults) {
    if (!r) continue;
    const showName = r.name || c.name;
    for (const ep of r.episodes) {
      if (ep.season === 0 && ep.number === 0) continue;
      if (!inMonth(ep.airDate)) continue;
      const epLabel = `S${pad(ep.season)}E${pad(ep.number)}`;
      out.push({
        id: `${c.id}:${ep.season}:${ep.number}`,
        imdbId: c.id.startsWith("tt") ? c.id.split(":")[0] : null,
        type: "tv",
        name: ep.name ? `${showName} ${epLabel}: ${ep.name}` : `${showName} ${epLabel}`,
        poster: r.poster ?? ep.image ?? null,
        background: null,
        releaseDate: ep.airDate,
        releaseTime: ep.releaseTime,
        releaseAtMs: ep.releaseAtMs,
        isAnime: r.isAnime,
        overview: ep.overview,
        voteAverage: ep.voteAverage,
      });
    }
  }
  for (const mi of movieResults) if (mi && inMonth(mi.releaseDate)) out.push(mi);

  const seen = new Set<string>();
  const unique: CalendarItem[] = [];
  const episodeOf = (item: CalendarItem) => item.name.match(/\sS(\d+)E(\d+)/i);
  const showKeyOf = (item: CalendarItem, ep: RegExpMatchArray) =>
    item.name
      .slice(0, item.name.indexOf(ep[0]))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  for (const item of out) {
    const ep = episodeOf(item);
    const key = ep
      ? `tv|${showKeyOf(item, ep)}|s${Number(ep[1])}e${Number(ep[2])}|${item.releaseDate}`
      : `movie|${item.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}|${item.releaseDate}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }

  // TMDB merges a sequel into the parent season, so a single airing can arrive
  // as both S1E14 and S2E03 on the same date. When a show reports several
  // seasons on one date, keep the newest season; the older label is the merge.
  const byShowDate = new Map<string, CalendarItem[]>();
  const deduped: CalendarItem[] = [];
  for (const item of unique) {
    const ep = episodeOf(item);
    if (!ep) {
      deduped.push(item);
      continue;
    }
    const key = `tv|${showKeyOf(item, ep)}|${item.releaseDate}`;
    const list = byShowDate.get(key);
    if (list) list.push(item);
    else byShowDate.set(key, [item]);
  }
  for (const list of byShowDate.values()) {
    if (list.length === 1) {
      deduped.push(list[0]);
      continue;
    }
    const seasons = new Map<number, CalendarItem[]>();
    for (const item of list) {
      const season = Number(episodeOf(item)![1]);
      const bucket = seasons.get(season);
      if (bucket) bucket.push(item);
      else seasons.set(season, [item]);
    }
    if (seasons.size > 1) {
      const newest = Math.max(...seasons.keys());
      deduped.push(...seasons.get(newest)!);
    } else {
      deduped.push(...list);
    }
  }
  deduped.sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  return deduped;
}

/** Reports how many saved titles have been looked up so far, out of `total`. */
export type CountReporter = (done: number, total: number) => void;

export async function resolveSavedCalendar(
  candidates: SavedCandidate[],
  year: number,
  month: number,
  opts: {
    tmdbKey: string;
    signal?: AbortSignal;
    onProgress?: (items: CalendarItem[]) => void;
    onCount?: CountReporter;
    onUnanswered?: () => void;
  },
): Promise<CalendarItem[]> {
  const inMonth = inMonthFactory(year, month);
  const series = candidates
    .filter((c) => c.type === "series")
    .sort(curatedFirst)
    .slice(0, SERIES_LIMIT);
  const movies = candidates
    .filter((c) => c.type === "movie")
    .sort(curatedFirst)
    .slice(0, MOVIE_LIMIT);

  let seriesResults: SeriesResolution[] = [];
  let movieResults: Array<CalendarItem | null> = [];
  const emitProgress = () => {
    if (!opts.onProgress) return;
    opts.onProgress(buildResolvedCalendar(seriesResults, movieResults, inMonth));
  };
  const total = series.length + movies.length;
  let done = 0;
  const step = () => opts.onCount?.(++done, total);
  opts.onCount?.(0, total);

  const seriesConc = opts.tmdbKey ? TMDB_CONCURRENCY : TVMAZE_CONCURRENCY;
  const asking = questions(TMDB_CONCURRENCY);
  const [finalSeries, finalMovies] = await Promise.all([
    mapLimit(
      series,
      seriesConc,
      async (c) => {
        const r = await resolveSeriesCached(c, opts.tmdbKey, year, month, asking);
        if (r === null) opts.onUnanswered?.();
        step();
        return { c, r };
      },
      (rows) => {
        seriesResults = rows;
        emitProgress();
      },
      opts.signal,
      askingOrder(series.map((c) => seriesKey(c, opts.tmdbKey, year, month))),
    ),
    mapLimit(
      movies,
      TMDB_CONCURRENCY,
      async (c) => {
        const r = await resolveMovieCached(c, opts.tmdbKey, asking);
        if (r === null) opts.onUnanswered?.();
        step();
        return r === "outside" ? null : r;
      },
      (rows) => {
        movieResults = rows;
        emitProgress();
      },
      opts.signal,
      askingOrder(movies.map((c) => movieKey(c, opts.tmdbKey))),
    ),
  ]);

  seriesResults = finalSeries;
  movieResults = finalMovies;
  return buildResolvedCalendar(seriesResults, movieResults, inMonth);
}
