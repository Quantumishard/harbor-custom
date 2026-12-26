export const catalogSorts = [
  ["date.desc", "Release Date: Newest First"],
  ["date.asc", "Release Date: Oldest First"],
  ["letterboxdVotes.desc", "Letterboxd Votes: Most First"],
  ["letterboxdVotes.asc", "Letterboxd Votes: Least First"],
  ["letterboxdRating.desc", "Letterboxd Rating: Highest First"],
  ["letterboxdRating.asc", "Letterboxd Rating: Lowest First"],
  ["imdbVotes.desc", "IMDb Votes: Most First"],
  ["imdbVotes.asc", "IMDb Votes: Least First"],
  ["imdbRating.desc", "IMDb Rating: Highest First"],
  ["imdbRating.asc", "IMDb Rating: Lowest First"],
].map(([value, label]) => ({ value, label }));

// A pending sort is separate from the order currently displayed.
export function rankingProgress(error: unknown): number | undefined {
  if (
    error &&
    typeof error === "object" &&
    "rankingProgress" in error &&
    typeof error.rankingProgress === "number"
  )
    return error.rankingProgress;
}
