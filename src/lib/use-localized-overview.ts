import { useEffect, useMemo, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { tmdbMetadataOverview } from "@/lib/providers/tmdb/tmdb-lite";
import { tmdbIdFromImdb } from "@/lib/providers/tmdb/tmdb-imdb-resolve";
import { aiTranslateOverview } from "@/lib/metadata-ai-translation";
import { useSettings } from "@/lib/settings";

export function useLocalizedOverview(meta: Meta, resolveImdb = false): string | undefined {
  const { settings } = useSettings();
  const request = useMemo(
    () => ({
      id: meta.id,
      type: meta.type === "movie" || meta.type === "series" ? meta.type : undefined,
      key: settings.tmdbKey,
      language: settings.tmdbLanguage || "en",
      enabled: settings.translateDescriptions !== false,
      resolveImdb,
    }),
    [
      meta.id,
      meta.type,
      settings.tmdbKey,
      settings.tmdbLanguage,
      settings.translateDescriptions,
      resolveImdb,
    ],
  );
  const [resolved, setResolved] = useState<{ request: typeof request; overview?: string } | null>(
    null,
  );
  const [aiFallback, setAiFallback] = useState<{ request: typeof request; text?: string } | null>(
    null,
  );
  useEffect(() => {
    if (!request.enabled || !request.key) return;
    const isTmdb = /^tmdb:(movie|tv):\d+$/.test(request.id);
    const isImdb = request.resolveImdb && request.type && /^tt\d+$/.test(request.id);
    if (!isTmdb && !isImdb) return;
    let alive = true;
    void (async () => {
      const id = isTmdb ? request.id : await tmdbIdFromImdb(request.key, request.id, request.type);
      if (!alive) return;
      if (!id) {
        // No TMDB match: mark the attempt done so the translator fallback can run.
        setResolved({ request, overview: undefined });
        return;
      }
      const overview = await tmdbMetadataOverview(request.key, id, request.language);
      if (alive) setResolved({ request, overview });
    })().catch(() => {
      /* Keep catalog text when localization is unavailable. */
    });
    return () => {
      alive = false;
    };
  }, [request]);
  const localized = resolved?.request === request ? resolved.overview : undefined;
  const canResolve =
    request.enabled &&
    !!request.key &&
    (/^tmdb:(movie|tv):\d+$/.test(request.id) ||
      !!(request.resolveImdb && request.type && /^tt\d+$/.test(request.id)));
  // The catalog text (Cinemeta, add-ons) can still be English; ask the AI model for it,
  // but only after the TMDB request had its chance to provide a localized overview.
  useEffect(() => {
    if (!request.enabled || localized?.trim() || !meta.description?.trim()) return;
    if (canResolve && resolved?.request !== request) return;
    let alive = true;
    void aiTranslateOverview(meta.description, { language: request.language })
      .then((text) => {
        if (alive && text?.trim() && text.trim() !== meta.description?.trim()) {
          setAiFallback({ request, text: text.trim() });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [request, localized, meta.description, canResolve, resolved]);
  return (
    localized ?? (aiFallback?.request === request ? aiFallback.text : undefined) ?? meta.description
  );
}
