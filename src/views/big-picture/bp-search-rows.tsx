import { PacedImage } from "@/components/paced-image";
import type { Meta } from "@/lib/cinemeta";
import type { AnimeHit, LiveTvHit } from "@/lib/search";
import { useProxiedImageSrc } from "@/lib/remote-image-proxy";
import { bpBoxPx, bpCardArt } from "./bp-art";
import type { useBpLivePlay } from "./use-bp-live";
import {
  COLLECTION_BOX,
  HEADSHOT_BOX,
  MANGA_BOX,
  searchFace,
  type SearchFace,
} from "./search/bp-search-face";

export const HEADSHOT = "https://image.tmdb.org/t/p/h632";
export function animeMeta(hit: AnimeHit): Meta {
  const id = hit.kitsuId
    ? `kitsu:${hit.kitsuId}`
    : hit.malId
      ? `mal:${hit.malId}`
      : `anilist:${hit.anilistId}`;
  return {
    id,
    type: "anime",
    name: hit.name,
    poster: hit.poster ?? undefined,
    background: hit.background ?? hit.poster ?? undefined,
    description: hit.overview,
    releaseInfo: hit.year ?? undefined,
    imdbRating: hit.score > 0 ? hit.score.toFixed(1) : undefined,
  };
}

export function playSearchChannel(hit: LiveTvHit, playChannel: ReturnType<typeof useBpLivePlay>) {
  playChannel({
    id: hit.channelId,
    tvgId: null,
    name: hit.name,
    logo: hit.logo,
    group: hit.group,
    url: hit.url,
    catchupSource: null,
    durationSec: null,
    attrs: {},
  });
}

export function BpSearchCard({
  kind,
  meta,
  installed,
  activate,
}: {
  kind: SearchFace;
  meta: Meta;
  installed: boolean;
  activate: () => void;
}) {
  const url =
    kind === "collection"
      ? bpCardArt(meta.background, bpBoxPx(COLLECTION_BOX))
      : kind === "person"
        ? bpCardArt(meta.poster, bpBoxPx(HEADSHOT_BOX))
        : kind === "manga" || kind === "ebook"
          ? bpCardArt(meta.poster, bpBoxPx(MANGA_BOX))
          : meta.poster;
  const proxy = kind === "manga" || kind === "ebook" || kind === "music" || kind === "addon";
  const proxied = useProxiedImageSrc(proxy ? url : undefined);
  const src = proxy ? (proxied ?? (kind === "addon" ? url : undefined)) : url;
  return searchFace(
    kind,
    meta,
    installed,
    src ? (className) => <PacedImage src={src} alt="" className={className} /> : undefined,
    activate,
  );
}
