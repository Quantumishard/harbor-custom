import { readSessionState, writeSessionState } from "@/lib/session-state";

const placeOf = (seriesId: string) => `viewed-season.${seriesId}`;

export function getViewedSeason(
  seriesId: string,
  seasons?: { seasonNumber: number }[],
): number | undefined {
  const season = readSessionState<number>(placeOf(seriesId));
  return season != null && (!seasons || seasons.some((s) => s.seasonNumber === season))
    ? season
    : undefined;
}

export function setViewedSeason(seriesId: string, season: number): void {
  if (Number.isFinite(season)) writeSessionState(placeOf(seriesId), season);
}
