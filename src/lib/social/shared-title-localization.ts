import { useEffect, useMemo, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import type { Settings } from "@/lib/settings";
import { get } from "@/lib/providers/tmdb/tmdb-client";
import { tmdbIdFromImdb } from "@/lib/providers/tmdb/tmdb-imdb-resolve";
import {
  tmdbEnglishTitle,
  tmdbEnglishTranslation,
  type TmdbTranslations,
} from "@/lib/providers/tmdb/tmdb-title-fallback";
import { aiPickTmdbTitle, aiTranslateOverview } from "@/lib/metadata-ai-translation";
import { pickLocalizedText } from "@/lib/localized-text";
import { isTextInLanguage } from "@/lib/episode-text-language";

type Preferences = Pick<
  Settings,
  | "tmdbKey"
  | "tmdbLanguage"
  | "uiLanguage"
  | "translateTitles"
  | "translateDescriptions"
  | "animeTitleLanguage"
>;
type LocalizedRecord = {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  original_language?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  translations?: TmdbTranslations;
};

export async function localizeSharedTitle(
  meta: Meta,
  preferences: Preferences,
): Promise<Partial<Meta>> {
  const language = preferences.tmdbLanguage || preferences.uiLanguage || "en";
  const patch: Partial<Meta> = {};
  if (preferences.translateTitles) {
    const candidate = meta.alternateTitles?.find((name) => isTextInLanguage(name, language));
    if (candidate) patch.name = candidate;
  }
  const anime = /^(kitsu|mal|anilist|anidb):\d+$/.test(meta.id);
  if (anime) {
    const { resolvePreferredAnimeTitle } = await import("@/lib/anime-title");
    const preferred = await resolvePreferredAnimeTitle(
      meta.id,
      preferences.animeTitleLanguage || "english",
    ).catch(() => null);
    if (preferred && (!patch.name || language.split("-")[0] === "en")) patch.name = preferred;
  }
  if (
    !preferences.tmdbKey ||
    meta.type === "manga" ||
    (!preferences.translateTitles && !preferences.translateDescriptions)
  )
    return patch;
  const type = meta.type === "movie" ? "movie" : "series";
  let id = meta.id.replace(/^tmdb:(\d+)$/, `tmdb:${type === "series" ? "tv" : "movie"}:$1`);
  if (!/^tmdb:(movie|tv):\d+$/.test(id)) {
    let imdb = /^tt\d+$/.test(meta.id) ? meta.id : meta.imdb_id;
    if (!imdb && anime) {
      const { resolveAnimeEntry } = await import("@/lib/providers/anime-entry");
      const { kitsuToImdb } = await import("@/lib/providers/anime-mapping");
      const direct = /^kitsu:(\d+)$/.exec(meta.id);
      const kitsu = direct
        ? Number(direct[1])
        : (await resolveAnimeEntry(meta.id).catch(() => null))?.kitsuId;
      if (kitsu) imdb = (await kitsuToImdb(kitsu).catch(() => null)) ?? undefined;
    }
    if (!imdb) return patch;
    id = (await tmdbIdFromImdb(preferences.tmdbKey, imdb, type)) ?? "";
  }
  const match = /^tmdb:(movie|tv):(\d+)$/.exec(id);
  if (!match || match[1] !== (type === "movie" ? "movie" : "tv")) return patch;
  const raw = await get<LocalizedRecord>(preferences.tmdbKey, `${match[1]}/${match[2]}`, {
    language,
    append_to_response: "translations",
  });
  if (!raw || raw.id !== Number(match[2])) return patch;
  // Split anime seasons may map to the parent show's IMDb ID. Its translations must
  // not replace the identity or story of a different entry in that franchise.
  const year = meta.releaseInfo?.match(/\d{4}/)?.[0];
  if (anime && year && (raw.release_date || raw.first_air_date)?.slice(0, 4) !== year) return patch;
  if (anime) {
    const key = (name: string) =>
      name
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "");
    const names = new Set([meta.name, ...(meta.alternateTitles ?? [])].filter(Boolean).map(key));
    const sourceNames = [
      raw.original_title,
      raw.original_name,
      raw.title,
      raw.name,
      tmdbEnglishTitle(raw.translations),
    ];
    if (!sourceNames.some((name) => name && names.has(key(name)))) return patch;
  }
  if (preferences.translateTitles) {
    const name = await aiPickTmdbTitle({
      localized: raw.title || raw.name || "",
      original: raw.original_title || raw.original_name || "",
      english: tmdbEnglishTitle(raw.translations),
      originalLanguage: raw.original_language,
      targetLanguage: language,
      translateTitles: true,
    });
    if (name) patch.name = name;
  }
  if (preferences.translateDescriptions) {
    const englishOverview = tmdbEnglishTranslation(raw.translations)?.overview?.trim();
    const overview = pickLocalizedText(
      [
        { text: meta.description || "", score: 1 },
        { text: raw.overview || "", score: 2 },
      ],
      { lang: language },
    );
    const translated = await aiTranslateOverview(overview, {
      language,
      englishFallback: !!englishOverview && overview?.trim() === englishOverview,
    });
    patch.description = translated || overview;
  }
  return patch;
}

export function useSharedTitleText(
  meta: Meta | null,
  visible: boolean,
  settings: Preferences,
): Meta | null {
  const request = useMemo(
    () => ({
      meta,
      tmdbKey: settings.tmdbKey,
      tmdbLanguage: settings.tmdbLanguage,
      uiLanguage: settings.uiLanguage,
      translateTitles: settings.translateTitles,
      translateDescriptions: settings.translateDescriptions,
      animeTitleLanguage: settings.animeTitleLanguage,
    }),
    [
      meta,
      settings.tmdbKey,
      settings.tmdbLanguage,
      settings.uiLanguage,
      settings.translateTitles,
      settings.translateDescriptions,
      settings.animeTitleLanguage,
    ],
  );
  const [result, setResult] = useState<{ request: typeof request; patch: Partial<Meta> }>();
  useEffect(() => {
    if (!visible || !request.meta) return;
    let active = true;
    void localizeSharedTitle(request.meta, request)
      .then((patch) => {
        if (active) setResult({ request, patch });
      })
      .catch(() => {
        /* Keep verified source text if translations are unavailable. */
      });
    return () => {
      active = false;
    };
  }, [visible, request]);
  return meta ? { ...meta, ...(result?.request === request ? result.patch : {}) } : null;
}
