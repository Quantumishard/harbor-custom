import { useEffect, useMemo, useRef, useState } from "react";
import type { KitsuEpisode } from "@/lib/providers/kitsu";
import { kitsuToMal } from "@/lib/providers/anime-mapping";
import { useSimkl } from "@/lib/simkl/provider";
import { loadSimklWatchedMap } from "@/lib/simkl/list-status";
import { animeSeasonKey } from "./anime-season-key";

const ANIME_ENTRY = /^(kitsu|mal|anilist|anidb):\d+$/;
const KITSU_STREAM = /^kitsu:(\d+):(\d+)$/;
const EMPTY: ReadonlyMap<string, Set<string>> = new Map();

type Row = Pick<KitsuEpisode, "id" | "number" | "seasonNumber"> &
  Partial<Pick<KitsuEpisode, "streamId" | "sourceMetaId" | "imdbSeason" | "imdbEpisode">>;

/** The anime entry a row belongs to and its episode number inside that entry. */
function rowEntry(row: Row, pageEntryId: string | null): { id: string; number: number } | null {
  const stream = KITSU_STREAM.exec(row.streamId ?? "");
  if (stream) return { id: `kitsu:${stream[1]}`, number: Number(stream[2]) };
  // Synthetic TVDB slots (negative id) number episodes within a TVDB season, not the entry.
  const owner = row.sourceMetaId ?? (row.id >= 0 ? pageEntryId : null);
  return owner && ANIME_ENTRY.test(owner) ? { id: owner, number: row.number } : null;
}

/** Simkl watched rows as getEpisodeProgress keys per source entry ("" = page rows); native ids hold entry numbers, IMDb ids TVDB pairs. */
export function simklAnimeWatchedBySource(
  watched: ReadonlyMap<string, Set<string>>,
  rows: readonly Row[],
  pageEntryId: string | null,
  imdbId: string | null,
  aliases: ReadonlyMap<string, readonly string[]> = new Map(),
): Map<string, Set<string>> {
  const numbersCache = new Map<string, Set<number>>();
  const entryNumbers = (id: string): Set<number> => {
    let numbers = numbersCache.get(id);
    if (numbers) return numbers;
    numbers = new Set();
    for (const key of [id, ...(aliases.get(id) ?? [])]) {
      for (const pair of watched.get(key) ?? []) {
        const n = Number(pair.split(":")[1]);
        if (Number.isInteger(n) && n >= 1) numbers.add(n);
      }
    }
    numbersCache.set(id, numbers);
    return numbers;
  };
  const tvdbPairs = imdbId ? watched.get(imdbId) : undefined;
  const out = new Map<string, Set<string>>();
  for (const row of rows) {
    const entry = rowEntry(row, pageEntryId);
    const done =
      (entry != null && entryNumbers(entry.id).has(entry.number)) ||
      (row.imdbSeason != null &&
        row.imdbSeason >= 1 &&
        row.imdbEpisode != null &&
        tvdbPairs?.has(`${row.imdbSeason}:${row.imdbEpisode}`) === true);
    if (!done) continue;
    const source = row.sourceMetaId ?? "";
    const set = out.get(source) ?? new Set<string>();
    set.add(`${animeSeasonKey(row as KitsuEpisode)}:${row.number}`);
    out.set(source, set);
  }
  return out;
}

/** Simkl's watched state for the anime rows on screen, keyed by each row's source entry. */
export function useSimklAnimeWatched(
  rows: readonly Row[],
  pageEntryId: string | null,
  imdbId: string | null,
): ReadonlyMap<string, Set<string>> {
  const { isConnected } = useSimkl();
  const [snapshot, setSnapshot] = useState<{
    key: string;
    bySource: ReadonlyMap<string, Set<string>>;
  } | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const rowSig = useMemo(
    () =>
      rows
        .map((r) =>
          [
            r.id,
            r.sourceMetaId ?? "",
            r.streamId ?? "",
            r.seasonNumber,
            r.number,
            r.imdbSeason,
            r.imdbEpisode,
          ].join(":"),
        )
        .join("|"),
    [rows],
  );
  const key = `${pageEntryId ?? ""}|${imdbId ?? ""}|${rowSig}`;

  useEffect(() => {
    if (!isConnected) return;
    let cancelled = false;
    const current = rowsRef.current;
    void (async () => {
      const watched = await loadSimklWatchedMap().catch(() => null);
      if (cancelled || !watched) return;
      // Simkl often lists an anime entry by MAL id without its Kitsu id.
      const aliases = new Map<string, string[]>();
      const kitsuIds = new Set<string>();
      for (const row of current) {
        const id = rowEntry(row, pageEntryId)?.id;
        if (id?.startsWith("kitsu:")) kitsuIds.add(id);
      }
      await Promise.all(
        [...kitsuIds].map(async (id) => {
          const mal = await kitsuToMal(Number(id.slice(6))).catch(() => null);
          if (mal != null) aliases.set(id, [`mal:${mal}`]);
        }),
      );
      if (cancelled) return;
      setSnapshot({
        key,
        bySource: simklAnimeWatchedBySource(watched, current, pageEntryId, imdbId, aliases),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [isConnected, key, pageEntryId, imdbId]);

  return isConnected && snapshot?.key === key ? snapshot.bySource : EMPTY;
}
