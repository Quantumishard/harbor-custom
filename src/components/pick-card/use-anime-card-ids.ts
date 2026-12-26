import { useEffect, useState } from "react";
import { useProfiledEffect } from "@/components/profiled";
import { externalToKitsu, kitsuToImdb, kitsuToTvdb } from "@/lib/providers/anime-mapping";

/**
 * The IMDb and TVDB ids of an anime card's title, found through Kitsu while `enabled`: for
 * poster services and for the "IMDb" anime rating. Cleared when the title changes.
 */
export function useAnimeCardIds(
  metaId: string,
  enabled: boolean,
): { animeImdb?: string; animeTvdb?: string } {
  const [animeImdb, setAnimeImdb] = useState<string | undefined>();
  const [animeTvdb, setAnimeTvdb] = useState<string | undefined>();

  useEffect(() => {
    setAnimeImdb(undefined);
    setAnimeTvdb(undefined);
  }, [metaId]);

  useProfiledEffect(
    "card.anime-poster-ids",
    () => {
      if (!enabled) return;
      const m = metaId.match(/^(kitsu|mal|anilist|anidb):(\d+)/);
      if (!m) return;
      const source = m[1];
      const idNum = Number(m[2]);
      if (!Number.isFinite(idNum)) return;
      let cancelled = false;
      (async () => {
        let kitsuId: number | null = source === "kitsu" ? idNum : null;
        if (kitsuId == null) {
          const armSource = source === "mal" ? "myanimelist" : source;
          kitsuId = await externalToKitsu(armSource, idNum).catch(() => null);
        }
        if (cancelled || kitsuId == null) return;
        const [tt, tv] = await Promise.all([
          kitsuToImdb(kitsuId).catch(() => null),
          kitsuToTvdb(kitsuId).catch(() => null),
        ]);
        if (cancelled) return;
        if (tt) setAnimeImdb(tt);
        if (tv) setAnimeTvdb(String(tv));
      })();
      return () => {
        cancelled = true;
      };
    },
    [metaId, enabled],
  );

  return { animeImdb, animeTvdb };
}
