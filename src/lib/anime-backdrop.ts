import { lruSet } from "@/lib/cache";
import type { Meta } from "@/lib/cinemeta";
import { registerCache } from "@/lib/memory-profiler";
import { registerEvictable } from "@/lib/maintenance";
import { anilistArtById, anilistArtByMalId } from "@/lib/anilist/browse";
import { anilistFranchise } from "@/lib/anilist/relations";
import { animeKitsuMeta } from "@/lib/providers/anime-kitsu-addon";
import { animeArtworkKind, isDerivedAnimeFormat } from "@/lib/providers/anime-format";
import { kitsuToAnilist } from "@/lib/providers/anime-mapping";
import { resolveExternalKitsuId } from "@/lib/providers/anime-entry";
import { stripFranchiseSuffix } from "@/lib/providers/jikan";
import { kitsuCoverImage, parseKitsuId } from "@/lib/providers/kitsu";
import { staticHeroArt } from "@/lib/providers/anime-hero-art-static";
import { tmdbAnimeLogo } from "@/lib/providers/tmdb";
import { fetchTvdbArtwork } from "@/lib/providers/tvdb-proxy";
import { recentFailures } from "@/lib/recent-failures";

const CACHE_MAX = 600;

export type HeroArt = { background?: string; logo?: string };

const cache = new Map<string, { art: HeroArt; whole: boolean }>();
// Art with a part missing may be the work of a service that was down.
const incomplete = recentFailures(CACHE_MAX);
const inflight = new Map<string, Promise<HeroArt>>();

registerCache("anime:heroart", () => cache.size);
registerEvictable("anime-heroart", (aggressive) => {
  if (aggressive) cache.clear();
});

const isAnimeId = (id: string) => /^(kitsu|mal|anilist|anidb):/.test(id);

export async function resolveHeroArt(tmdbKey: string, meta: Meta): Promise<HeroArt> {
  if (!isAnimeId(meta.id)) return { background: meta.background ?? meta.poster, logo: meta.logo };
  const kind = animeArtworkKind(meta);
  const key = `${kind}:${meta.id}`;
  const hit = cache.get(key);
  if (hit && (hit.whole || incomplete.has(key))) return hit.art;
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = (async (): Promise<HeroArt> => {
    const stat = await staticHeroArt(meta.id, kind).catch(() => undefined);
    if (stat?.bg) {
      const art = { background: stat.bg, logo: stat.logo ?? meta.logo };
      lruSet(cache, key, { art, whole: true }, CACHE_MAX);
      return art;
    }
    const found = await computeArt(tmdbKey, meta);
    const logo = stat?.logo ?? found.logo;
    const logoKnown = !!logo || found.noLogo || isDerivedAnimeFormat(meta.animeFormat);
    const whole = !!found.background && logoKnown;
    const art = { background: found.background ?? meta.background ?? meta.poster, logo };
    if (!whole) incomplete.add(key);
    lruSet(cache, key, { art, whole }, CACHE_MAX);
    return art;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function resolveHeroBackdrop(
  tmdbKey: string,
  meta: Meta,
): Promise<string | undefined> {
  return (await resolveHeroArt(tmdbKey, meta)).background;
}

/** `noLogo`: every service that could have a logo answered, and none has one. */
async function computeArt(tmdbKey: string, meta: Meta): Promise<HeroArt & { noLogo: boolean }> {
  const akm = await animeKitsuMeta(meta.id).catch(() => null);
  const kind = animeArtworkKind(meta);
  const year = akm?.releaseInfo ?? meta.releaseInfo;
  const names = [
    ...new Set(
      [
        kind === "movie" ? meta.name : stripFranchiseSuffix(meta.name ?? ""),
        kind === "tv" ? stripFranchiseSuffix(akm?.name ?? "") : undefined,
        akm?.name ?? "",
      ].filter((name): name is string => !!name),
    ),
  ];
  const malId = meta.id.startsWith("mal:")
    ? Number(meta.id.split(":")[1]) || null
    : (meta.malId ?? null);
  let kitsuId = parseKitsuId(meta.id);
  if (kitsuId == null && malId != null) {
    kitsuId = await resolveExternalKitsuId(`mal:${malId}`);
  }

  const derived = isDerivedAnimeFormat(meta.animeFormat);
  const tvdbArt = await fetchTvdbArtwork({ kind, kitsuId }).catch(() => null);
  let logo = derived ? undefined : (tvdbArt?.clearLogos[0] ?? akm?.logo ?? undefined);
  let tmdbAnswered = !tmdbKey;

  const background = await (async (): Promise<string | undefined> => {
    if (tvdbArt?.backgrounds[0]) return tvdbArt.backgrounds[0];
    if (tmdbKey) {
      for (const n of names) {
        const hit = await tmdbAnimeLogo(tmdbKey, n, year, kind, { exact: kind === "movie" }).catch(
          () => null,
        );
        if (hit?.backdrop) {
          if (!logo && !derived && hit.logo) logo = hit.logo;
          return hit.backdrop;
        }
      }
      if (kind === "tv" && names[0]) {
        const hit = await tmdbAnimeLogo(tmdbKey, names[0], undefined, kind).catch(() => null);
        if (hit?.backdrop) {
          if (!logo && !derived && hit.logo) logo = hit.logo;
          return hit.backdrop;
        }
      }
    }
    if (kitsuId != null) {
      const cover = await kitsuCoverImage(kitsuId).catch(() => null);
      if (cover) return cover;
    }
    let anilistId = meta.id.startsWith("anilist:") ? Number(meta.id.split(":")[1]) || null : null;
    if (anilistId == null && kitsuId != null) {
      anilistId = await kitsuToAnilist(kitsuId).catch(() => null);
    }
    if (anilistId == null && malId != null) {
      const art = await anilistArtByMalId(malId);
      if (art.banner) return art.banner;
      anilistId = art.id ?? null;
    }
    if (anilistId != null) {
      const art = await anilistArtById(anilistId).catch(() => null);
      if (art?.banner) return art.banner;
      if (kind === "movie") return akm?.background;
      const fam = await anilistFranchise(anilistId).catch(() => []);
      const rooted = fam
        .filter((n) => !n.upcoming)
        .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
      const rootBanner = rooted.find((n) => n.banner)?.banner;
      if (rootBanner) return rootBanner;
      for (const n of rooted.slice(0, 2)) {
        const rootKitsu = await resolveExternalKitsuId(`anilist:${n.id}`);
        if (rootKitsu == null) continue;
        const rootMeta = await animeKitsuMeta(`kitsu:${rootKitsu}`).catch(() => null);
        if (rootMeta?.background) return rootMeta.background;
      }
    }
    return undefined;
  })();

  if (!logo && tmdbKey && (akm?.name || names[0])) {
    const hit = derived
      ? await tmdbAnimeLogo(tmdbKey, meta.name, year, kind, { exact: true }).catch(() => null)
      : await tmdbAnimeLogo(tmdbKey, akm?.name ?? names[0], year, kind, {
          exact: kind === "movie",
        }).catch(() => null);
    if (hit?.logo) logo = hit.logo;
    // A picture means that TMDB's list of pictures came, and with it any logo.
    tmdbAnswered = !!hit?.backdrop;
  }

  const noLogo = !logo && !!akm && !!tvdbArt && !tvdbArt.unanswered && tmdbAnswered;
  return { background, logo, noLogo };
}
