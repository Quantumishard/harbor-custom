import { fetchMovieAssets } from "@/lib/providers/tmdb/tmdb-images";
import { preferredImagePath } from "@/lib/providers/tmdb/tmdb-image-lang";
import { IMG } from "@/lib/providers/tmdb/tmdb-client";

export type ArtworkPaths = { poster?: string; logo?: string; backdrop?: string };

export async function resolveArtworkPaths(
  key: string,
  metaId: string,
  originalLang?: string | null,
): Promise<ArtworkPaths> {
  const assets = await fetchMovieAssets(key, metaId, originalLang);
  if (!assets) return {};
  const backdrop = (assets.backdrops ?? [])
    .slice()
    .sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0))[0]?.file_path;
  return {
    poster: preferredImagePath(assets.posters, originalLang),
    logo: preferredImagePath(assets.logos, originalLang),
    backdrop,
  };
}

export function artworkUrl(filePath: string, size: string): string {
  return `${IMG}/${size}${filePath}`;
}
