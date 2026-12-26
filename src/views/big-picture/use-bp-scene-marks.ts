import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import { useAwardMasterVersion } from "@/lib/anime-awards-source";
import type { Meta } from "@/lib/cinemeta";
import {
  localLibraryIdSet,
  localLibraryGeneration,
  subscribeLocalLibrary,
} from "@/lib/local-library";
import { movieWatchedContains, useMovieWatchedIds } from "@/lib/movie-watched";
import { animeHasDub, ensureDubSet, subscribeDubSet } from "@/lib/providers/anime-dub-sub";
import { tmdbImdbCached } from "@/lib/providers/tmdb/tmdb-imdb-resolve";
import { useSettings } from "@/lib/settings";
import { isTop10, useTop10Version } from "@/lib/top10-set";
import { useBundledAwardsVersion } from "@/lib/use-bundled-awards";
import { useWatchedFlagIds } from "@/lib/watched-flag";
import { subscribeWatchlist, watchlistAllIds } from "@/lib/watchlist";
import type { SceneItem } from "../home/scene-model";
import { bpCardMarkText } from "./bp-card-marks";
import { bpCardZones } from "./bp-card-state-marks";
import { useBpT } from "./bp-i18n";
import { BP_ANIME_ID } from "./use-bp-card-badges";

function matches(ids: ReadonlySet<string> | null, id: string, alt: string | null | undefined) {
  return !!ids && (ids.has(id) || (!!alt && ids.has(alt)));
}

// Subscribe once for the catalog. Card recycling and moving the focus ring
// should never register a listener or trigger a metadata request per poster.
export function useBpSceneMarks(animeCatalog: boolean) {
  const { settings } = useSettings();
  const t = useBpT();
  const awards = useBundledAwardsVersion(settings.showCardBadges);
  const anime = useAwardMasterVersion();
  const watched = useWatchedFlagIds();
  const movies = useMovieWatchedIds();
  const local = useSyncExternalStore(
    subscribeLocalLibrary,
    localLibraryGeneration,
    localLibraryGeneration,
  );
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribeWatchlist(refresh), []);
  const dubEnabled = settings.showDubBadge;
  useEffect(() => {
    if (!dubEnabled) return;
    const unsubscribe = subscribeDubSet(refresh);
    if (animeCatalog) ensureDubSet();
    return unsubscribe;
  }, [animeCatalog, dubEnabled]);
  const top10 = useTop10Version(settings.top10Ribbon);
  const side = settings.top10Ribbon ? settings.top10RibbonSide : undefined;
  const [ribbon, setRibbon] = useState<NonNullable<SceneItem["marks"]>["ribbon"]>();
  useEffect(() => {
    if (!side) return;
    const image = new Image();
    image.onload = () => setRibbon({ image, side });
    image.src = side === "left" ? "./toptabl.png" : "./toptabr.png";
    return () => {
      image.onload = null;
    };
  }, [side]);
  return useMemo(() => {
    const zones = bpCardZones(settings);
    const library = settings.showLocalLibraryBadge ? localLibraryIdSet() : null;
    const bookmarks = zones.watchlist !== "off" ? new Set(watchlistAllIds()) : null;
    return (meta: Meta): SceneItem["marks"] => {
      const id = meta.id;
      const alt = tmdbImdbCached(id);
      const seen =
        settings.showWatchedBadge &&
        (matches(watched, id, alt) ||
          (meta.type === "movie" &&
            movies.size > 0 &&
            (movieWatchedContains(movies, id) || (!!alt && movieWatchedContains(movies, alt)))));
      const dub = settings.showDubBadge && BP_ANIME_ID.test(id) && animeHasDub(id);
      return {
        label: bpCardMarkText(meta, settings.showCardBadges, dub, t),
        bookmark: matches(bookmarks, id, alt) ? zones.watchlist : "off",
        watched: seen ? zones.watched : undefined,
        local: matches(library, id, alt),
        ribbon: side && ribbon?.side === side && isTop10(id, meta.name) ? ribbon : undefined,
      };
    };
  }, [settings, t, awards, anime, watched, movies, local, revision, top10, ribbon, side]);
}
