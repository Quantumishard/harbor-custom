import type { Meta } from "@/lib/cinemeta";
import { resolveAnimeEntry } from "@/lib/providers/anime-entry";
import { animeKitsuMeta } from "@/lib/providers/anime-kitsu-addon";
import { kitsuAnime, parseKitsuId } from "@/lib/providers/kitsu";
import type { SharedTitle } from "./shared-title-reference";

/** Resolve the exact anime entry; never replace a film, special or sequel with its parent. */
export async function sharedAnimeMetadata(
  title: SharedTitle,
): Promise<{ meta: Meta; canonicalId: string; counts?: { episodes?: number } } | null> {
  const directId = parseKitsuId(title.id);
  const entry = directId == null ? await resolveAnimeEntry(title.id).catch(() => null) : null;
  const kitsuId = directId ?? entry?.kitsuId;
  if (kitsuId == null) return null;
  const [anime, addon] = await Promise.all([
    kitsuAnime(kitsuId).catch(() => null),
    entry?.meta
      ? Promise.resolve(entry.meta)
      : animeKitsuMeta(`kitsu:${kitsuId}`).catch(() => null),
  ]);
  const exactAnime = anime?.id === kitsuId ? anime : null;
  const exactAddon = addon && parseKitsuId(addon.id) === kitsuId ? addon : null;
  if (!exactAnime && !exactAddon) return null;
  const movie = exactAnime
    ? exactAnime.subtype?.toLowerCase() === "movie"
    : exactAddon?.type === "movie";
  return {
    canonicalId: `kitsu:${kitsuId}`,
    meta: {
      ...exactAddon,
      id: title.id,
      type: movie ? "movie" : "series",
      name: title.title || exactAnime?.title || exactAddon?.name || title.id,
      alternateTitles: exactAnime?.altTitles,
      poster: exactAddon?.poster || exactAnime?.poster || title.poster,
      background: exactAddon?.background || exactAnime?.backdrop,
      description: exactAddon?.description || exactAnime?.synopsis,
      releaseInfo: exactAddon?.releaseInfo || exactAnime?.year,
      runtime: movie && exactAnime?.episodeLength ? `${exactAnime.episodeLength} min` : undefined,
    },
    counts:
      !movie && exactAnime?.episodeCount && exactAnime.episodeCount > 0
        ? { episodes: exactAnime.episodeCount }
        : undefined,
  };
}
