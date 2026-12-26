export type TmdbSeasonEpisode = {
  id?: number;
  episode_number?: number;
  season_number?: number;
  name?: string;
  overview?: string;
  still_path?: string | null;
  air_date?: string | null;
  runtime?: number | null;
  vote_average?: number;
};

/** What Harbor keeps of a season. Whoever needs more of TMDB's answer adds it here. */
export type TmdbSeason = { episodes?: TmdbSeasonEpisode[] };

export const isSeasonPath = (path: string) => /^tv\/\d+\/season\/\d+$/.test(path);

/** Every episode comes with its whole crew and all its guests: a long series filled the cache. */
export function keptOfSeason(answer: TmdbSeason): TmdbSeason {
  return {
    episodes: answer.episodes?.map((e) => ({
      id: e.id,
      episode_number: e.episode_number,
      season_number: e.season_number,
      name: e.name,
      overview: e.overview,
      still_path: e.still_path,
      air_date: e.air_date,
      runtime: e.runtime,
      vote_average: e.vote_average,
    })),
  };
}
