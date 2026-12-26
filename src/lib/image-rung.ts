import { isTvBuild } from "@/lib/platform";

const TMDB = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)(w\d+|original)(\/.+)$/i;
const METAHUB = /^(https?:\/\/images\.metahub\.space\/[^/]+\/)(small|medium|large)(\/.+)$/i;
const TMDB_LADDER = [92, 154, 185, 300, 342, 500, 780, 1280] as const;

/** metahub serves its full-size art under "medium" as well as "large", so "small" is the only
 *  rung that actually decodes smaller. */
const METAHUB_SMALL_WIDTH = 480;

function pixelWidth(cssWidth: number): number {
  // LG reports panel density even when the app composites into its
  // logical-resolution surface. Extra pixels never reach the collage.
  if (isTvBuild()) return Math.ceil(cssWidth);
  const ratio = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.ceil(cssWidth * ratio);
}

export function artAtWidth<T extends string | undefined | null>(url: T, cssWidth: number): T {
  if (!url) return url;
  const want = pixelWidth(cssWidth);
  const tmdb = TMDB.exec(url);
  if (tmdb) {
    const rung = TMDB_LADDER.find((step) => step >= want) ?? TMDB_LADDER[TMDB_LADDER.length - 1];
    return `${tmdb[1]}w${rung}${tmdb[3]}` as T;
  }
  const metahub = METAHUB.exec(url);
  if (metahub) {
    const size = want <= METAHUB_SMALL_WIDTH ? "small" : metahub[2];
    return `${metahub[1]}${size}${metahub[3]}` as T;
  }
  return url;
}

// A 16:9 background covers the height of a narrow collage strip. The
// 194px-tall tiles need about 345px of source width at device scale 1.
export function collageBackdrop(imdb: string, cssWidth = 360) {
  return artAtWidth(`https://images.metahub.space/background/medium/${imdb}/img`, cssWidth);
}

export function retryCollageBackdrop(image: HTMLImageElement) {
  if (image.src.includes("/background/small/"))
    image.src = image.src.replace("/background/small/", "/background/medium/");
}
