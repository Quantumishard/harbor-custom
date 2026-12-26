import { readLocalJson, writeLocalJson } from "../local-store";
import { stations, toggleFavorite, type Station } from "./stations";

export async function radioFavorites(profile: string) {
  return stations(await readLocalJson(`radio-${profile}`));
}

export function toggleRadioFavorite(profile: string, saved: Station[], station: Station) {
  const next = toggleFavorite(saved, station);
  writeLocalJson(`radio-${profile}`, next);
  return next;
}
