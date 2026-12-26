import type { KitsuEpisode } from "@/lib/providers/kitsu";
import {
  markAnimeEpisodesWatched,
  markEpisodesWatched,
  unmarkAnimeEpisodesWatched,
  unmarkEpisodesWatched,
} from "./history";
import { animeIdentity } from "./scrobble-body";
import { isAuthenticated } from "./session";

export type SimklAnimeMarkRow = Pick<KitsuEpisode, "id" | "number"> &
  Partial<
    Pick<KitsuEpisode, "streamId" | "sourceMetaId" | "imdbId" | "imdbSeason" | "imdbEpisode">
  >;

function push<K>(map: Map<K, number[]>, key: K, n: number): void {
  const list = map.get(key) ?? [];
  if (!list.includes(n)) list.push(n);
  map.set(key, list);
}

/** Writes anime-page marks to Simkl by each row's anime entry, else by the IMDb show's TVDB pair. */
export async function pushSimklAnimeMarks(
  pageId: string,
  pageEntryId: string | null,
  rows: readonly SimklAnimeMarkRow[],
  watched: boolean,
): Promise<void> {
  if (!isAuthenticated() || rows.length === 0) return;
  const entries = new Map<string, number[]>();
  const tvdb = new Map<string, number[]>();
  for (const row of rows) {
    // Synthetic TVDB slots (negative id) number episodes within a TVDB season, not the entry.
    const owner = row.sourceMetaId ?? (row.id >= 0 ? (pageEntryId ?? undefined) : undefined);
    const anime = animeIdentity({
      kitsuStreamId: row.streamId,
      sourceMetaId: owner,
      episode: row.number,
    });
    if (anime?.number != null && Number.isInteger(anime.number) && anime.number >= 1) {
      push(entries, `${anime.scheme}:${anime.id}`, anime.number);
      continue;
    }
    const imdb = /^tt\d+$/.test(pageId) ? pageId : row.imdbId;
    if (!imdb?.startsWith("tt") || row.imdbSeason == null || row.imdbSeason < 1) continue;
    if (row.imdbEpisode == null || row.imdbEpisode < 1) continue;
    push(tvdb, `${imdb}|${row.imdbSeason}`, row.imdbEpisode);
  }
  const writes: Promise<boolean>[] = [];
  for (const [entry, numbers] of entries) {
    const [scheme, id] = entry.split(":");
    const ids = { [scheme]: Number(id) };
    writes.push(
      watched ? markAnimeEpisodesWatched(ids, numbers) : unmarkAnimeEpisodesWatched(ids, numbers),
    );
  }
  for (const [key, eps] of tvdb) {
    const [imdb, season] = key.split("|");
    const show = { imdb };
    writes.push(
      watched
        ? markEpisodesWatched(show, Number(season), eps)
        : unmarkEpisodesWatched(show, Number(season), eps),
    );
  }
  await Promise.allSettled(writes);
}
