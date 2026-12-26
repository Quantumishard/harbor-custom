import { useEffect, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { harborImdbTitle, harborImdbTitleCached } from "@/lib/providers/harbor-imdb";
import { tmdbImdbCached, tmdbImdbId } from "@/lib/providers/tmdb";
import { useSettings } from "@/lib/settings";

/** The score where this session knows it; undefined while it has yet to be looked up. */
function knownScore(id: string): string | null | undefined {
  const tt = tmdbImdbCached(id);
  const rating = tt ? harborImdbTitleCached(tt) : undefined;
  return rating == null ? rating : rating.toFixed(1);
}

/** The score, null where the title has none; undefined where nobody could say. */
export async function resolveImdbScore(
  id: string,
  tmdbKey: string,
): Promise<number | null | undefined> {
  const tt = await tmdbImdbId(tmdbKey, id);
  if (!tt) return undefined;
  await harborImdbTitle(tt);
  const rating = harborImdbTitleCached(tt);
  return rating == null ? rating : Number(rating.toFixed(1));
}

export function useCardImdb(meta: Meta): { imdb: string | null } {
  const { settings } = useSettings();
  const [imdb, setImdb] = useState<string | null>(() => knownScore(meta.id) ?? null);
  useEffect(() => {
    const known = knownScore(meta.id);
    if (known !== undefined) {
      setImdb(known);
      return;
    }
    setImdb(null);
    let cancelled = false;
    (async () => {
      const tt = await tmdbImdbId(settings.tmdbKey, meta.id);
      if (cancelled || !tt) return;
      const rating = await harborImdbTitle(tt);
      if (!cancelled) setImdb(rating?.toFixed(1) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [meta.id, settings.tmdbKey]);
  return { imdb };
}
