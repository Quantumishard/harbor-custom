import type { Addon } from "./addons";
import type { Meta } from "./cinemeta";
import type { AnimeHit, SearchPerson, SearchResults } from "./search";
import { addonConfigurationKey } from "./addon-configuration-key";
import { metadataAddonKey, orderedMetadataAddons } from "./metadata-addons";
import { foldArabic, hasArabic, stripDiacritics } from "./music/search-normalize";
import { normalizeSearchQuery } from "./search-query";

// Compare titles without punctuation: "Bleach: Thousand-Year Blood War" and
// "Bleach Thousand Year Blood War" are the same result. Accents and Arabic vowel marks are often
// left out when typing. Other marks stay, since in Hindi, Thai or Japanese they make another letter.
export function titleKey(value: string): string {
  // Most titles are plain, and a TV compares all of them again with every answer.
  if (/^[ -~]*$/.test(value))
    return (
      value
        .toLowerCase()
        .replace(/['`]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim() || value.trim()
    );
  const plain = value.normalize("NFKC").toLowerCase();
  const letters = stripDiacritics(hasArabic(plain) ? foldArabic(plain) : plain)
    .replace(/['’‘`]/g, "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
  return letters || value.trim();
}

export function sameSearchTitle(name: string | null | undefined, query: string): boolean {
  if (!name) return false;
  return titleKey(name) === titleKey(query);
}

export function matchPersonForQuery(
  people: SearchPerson[] | undefined,
  query: string,
  title?: SearchResults["topMatch"],
): SearchPerson | null {
  const person = people?.[0];
  if (!person?.profile) return null;
  const wanted = titleKey(query);
  if (wanted.length < 3) return null;
  const name = titleKey(person.name);
  if (name === wanted) return person;
  if (title?.meta.name && titleKey(title.meta.name) === wanted) return null;
  return name.startsWith(wanted) ? person : null;
}

function animeYear(hit: AnimeHit): number {
  const year = Number(hit.year);
  return Number.isFinite(year) && year > 0 ? year : Number.POSITIVE_INFINITY;
}

/** AniList says "MUSIC", Jikan "Music" and Kitsu "music". */
export function isMusicVideo(hit: AnimeHit): boolean {
  return hit.format?.toLowerCase() === "music";
}

/** The title an anime result opens, or null where nothing names one. */
export function animeHitMeta(hit: AnimeHit): Meta | null {
  const id = hit.kitsuId
    ? `kitsu:${hit.kitsuId}`
    : hit.malId
      ? `mal:${hit.malId}`
      : hit.anilistId
        ? `anilist:${hit.anilistId}`
        : null;
  if (!id) return null;
  return {
    id,
    type: "anime",
    name: hit.name,
    poster: hit.poster ?? undefined,
    background: hit.background ?? hit.poster ?? undefined,
    description: hit.overview,
    releaseInfo: hit.year ?? undefined,
    imdbRating: hit.score > 0 ? hit.score.toFixed(1) : undefined,
    malId: hit.malId || undefined,
    animeFormat: hit.format ?? undefined,
  } as Meta;
}

/** `films` are the names in each list of films or series that was found, the best hit first. */
export function animeTopMatch(
  anime: AnimeHit[],
  query: string,
  films: (string | undefined)[][] = [],
): SearchResults["topMatch"] {
  if (!anime.length) return null;
  const wanted = titleKey(query);
  if (!wanted) return null;
  const filmKeys = films.map((list) => list.map((name) => titleKey(name ?? "")));
  const sameFilm = filmKeys.some((list) => list.includes(wanted));
  const phrase = wanted.includes(" ");
  const animeKeys: string[] = [];
  let exact: AnimeHit | undefined;
  let earliest: AnimeHit | undefined;
  let contains: AnimeHit | null | undefined;
  for (const candidate of anime) {
    const name = titleKey(candidate.name);
    if (name === wanted && !(sameFilm && isMusicVideo(candidate))) {
      exact = candidate;
      break;
    }
    const begins = name.startsWith(wanted);
    if (begins) animeKeys.push(name);
    // A franchise prefix like "rascal does not dream of" matches several entries;
    // use the oldest, which is the franchise's base series, not the newest cour.
    // Only a unique multi-word substring can win when there is no prefix.
    if (begins && wanted.length >= 4) {
      if (!earliest || animeYear(candidate) < animeYear(earliest)) earliest = candidate;
    } else if (phrase && name.includes(wanted)) {
      contains = contains === undefined ? candidate : null;
    }
  }
  // The best hit tells whose word it is: Spider-Man for "spider", but for "demon slayer" the anime
  // itself or a film named after it, whatever else follows further down.
  const filmLeads = filmKeys.some((list) => {
    const best = list.find((name) => name.startsWith(wanted));
    return !!best && !animeKeys.some((own) => `${best} `.startsWith(`${own} `));
  });
  if (!exact && (sameFilm || filmLeads)) return null;
  const hit = exact ?? earliest ?? contains ?? undefined;
  const meta = hit && animeHitMeta(hit);
  if (!meta) return null;
  return {
    kind: "series",
    meta,
    popularity: 0,
    backdrop: hit.background ?? hit.poster ?? undefined,
    overview: hit.overview,
    voteAverage: hit.score > 0 ? hit.score : undefined,
  };
}

/** The title of exactly the typed name, the better placed one, and a film before a series. */
export function exactTopMatch(
  movies: Meta[],
  series: Meta[],
  query: string,
): SearchResults["topMatch"] {
  const placeIn = (list: Meta[]) => {
    const at = list.findIndex((m) => sameSearchTitle(m.name, query));
    return at < 0 ? Infinity : at;
  };
  const isMovie = placeIn(movies) <= placeIn(series);
  const meta = isMovie ? movies[placeIn(movies)] : series[placeIn(series)];
  if (!meta) return null;
  return {
    kind: isMovie ? "movie" : "series",
    meta,
    popularity: 0,
    backdrop: meta.background,
    overview: meta.description,
  };
}

function yearOf(value: string | number | null | undefined): number | null {
  const year = Number(/\d{4}/.exec(String(value ?? ""))?.[0]);
  return year > 0 ? year : null;
}

/** Finds the movies and series that are already listed as anime. Sharing a title is not enough:
 * "Dune" is also a music video, and "One Piece" also a live-action series. */
export function animeDuplicateFinder(
  anime: AnimeHit[],
  looksAnime: (meta: Meta) => boolean,
): (meta: Meta) => boolean {
  const years = new Map<string, (number | null)[]>();
  for (const hit of anime) {
    // One can be of the same year as the film that it was made for.
    if (isMusicVideo(hit)) continue;
    const key = titleKey(hit.name);
    if (key) years.set(key, [...(years.get(key) ?? []), yearOf(hit.year)]);
  }
  return (meta) => {
    const listed = years.get(titleKey(meta.name ?? ""));
    if (!listed) return false;
    if (looksAnime(meta)) return true;
    const year = yearOf(meta.releaseInfo);
    return year != null && listed.some((other) => other != null && Math.abs(other - year) <= 1);
  };
}

function titleTopMatch(meta: Meta): NonNullable<SearchResults["topMatch"]> {
  return {
    kind: meta.type === "movie" ? "movie" : "series",
    meta,
    popularity: 0,
    backdrop: meta.background,
    overview: meta.description,
    voteAverage: Number(meta.imdbRating) || undefined,
  };
}

/** TMDB models a later anime cour as a season of the franchise, so its top match can be the older
 * series ("Bleach" for "bleach thousand"). The anime wins then, but not over a title that already
 * answers the search. */
export function topMatchWithAnime(
  configured: SearchResults["topMatch"],
  anime: SearchResults["topMatch"],
  query: string,
  titles: Meta[],
  looksAnime: (meta: Meta) => boolean,
): SearchResults["topMatch"] {
  if (!anime) return configured;
  if (!configured) {
    if (sameSearchTitle(anime.meta.name, query)) return anime;
    // Without TMDB nothing is configured, and an anime that only starts with
    // the search would stand above the film that is named exactly that.
    const exact = titles.find((meta) => sameSearchTitle(meta.name, query) && !looksAnime(meta));
    return exact ? titleTopMatch(exact) : anime;
  }
  if (sameSearchTitle(configured.meta.name, query)) return configured;
  const answers = ` ${titleKey(configured.meta.name)}`.includes(` ${titleKey(query)}`);
  if (!answers) return anime;
  if (!sameSearchTitle(anime.meta.name, query)) return configured;
  return titles.some((meta) => sameSearchTitle(meta.name, query) && !looksAnime(meta))
    ? configured
    : anime;
}

export function addonsBeforeTmdb(addons: Addon[], chain: string[]): Addon[] {
  const tmdbAt = chain.indexOf("tmdb");
  if (tmdbAt <= 0) return [];
  const keys = new Set(
    chain
      .slice(0, tmdbAt)
      .filter((id) => id.startsWith("addon:"))
      .map((id) => id.slice("addon:".length)),
  );
  return addons.filter((addon) => keys.has(metadataAddonKey(addon)));
}

export function prioritizedTopMatch({
  chain,
  tmdbTop,
  addonTop,
  earlyAddonTop,
  tmdbEnabled,
}: {
  chain: string[];
  tmdbTop: SearchResults["topMatch"];
  addonTop: SearchResults["topMatch"];
  earlyAddonTop: SearchResults["topMatch"];
  tmdbEnabled: boolean;
}): SearchResults["topMatch"] {
  // The explicit TMDB toggle takes precedence over the metadata source order.
  if (tmdbEnabled && tmdbTop) return tmdbTop;
  if (chain.length === 0) return tmdbEnabled ? (tmdbTop ?? addonTop) : addonTop;
  const tmdbAt = chain.indexOf("tmdb");
  if (tmdbAt < 0) return addonTop;
  return earlyAddonTop ?? (tmdbEnabled ? tmdbTop : null) ?? addonTop;
}

export function addonTopMatch(
  addons: Addon[],
  metas: Meta[],
  query: string,
  order?: string[],
): SearchResults["topMatch"] {
  if (!metas.length) return null;
  const wanted = normalizeSearchQuery(query);
  const originKeys = new Map<string, string | undefined>();
  for (const addon of orderedMetadataAddons(addons, order)) {
    const key = metadataAddonKey(addon);
    let meta: Meta | undefined;
    let best = -1;
    for (const candidate of metas) {
      const { id, name, isCollection, type, addonOrigin: origin } = candidate;
      if (
        !id ||
        !name ||
        isCollection ||
        !origin ||
        (type !== "movie" && type !== "series" && type !== "anime")
      )
        continue;
      let originKey = origin.configurationKey;
      if (originKey == null && origin.base) {
        if (!originKeys.has(origin.base))
          originKeys.set(origin.base, addonConfigurationKey(origin.base));
        originKey = originKeys.get(origin.base);
      }
      if (originKey ? originKey !== key : origin.id !== addon.manifest.id) continue;
      const normalized = normalizeSearchQuery(name);
      const score = normalized === wanted ? 2 : normalized.startsWith(wanted) ? 1 : 0;
      if (score <= best) continue;
      best = score;
      meta = candidate;
      if (score === 2) break;
    }
    if (meta)
      return {
        kind: meta.type === "movie" ? "movie" : "series",
        meta,
        popularity: 0,
        backdrop: meta.background,
        overview: meta.description,
      };
  }
  return null;
}
