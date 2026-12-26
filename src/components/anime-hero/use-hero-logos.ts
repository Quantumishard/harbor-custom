import { useEffect, useRef, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { resolveLogo } from "@/lib/logo";
import { animeArtworkKind } from "@/lib/providers/anime-format";
import { staticHeroArt } from "@/lib/providers/anime-hero-art-static";
import { imageLangParam } from "@/lib/providers/tmdb/tmdb-image-lang";
import { recentFailures } from "@/lib/recent-failures";

const CACHE_KEY = "harbor.anime.herologos.v7";
const POS_TTL = 30 * 24 * 60 * 60 * 1000;

const CAP = 300;
const CONCURRENCY = 4;

type Entry = { u: string; t: number };

/** Titles a logo was just looked for in vain. There may be none, or nobody answered. */
const withoutLogo = recentFailures(CAP);

function load(): Record<string, Entry> {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") as {
      v?: number;
      map?: Record<string, Entry>;
    };
    if (raw.v !== 7 || !raw.map) return {};
    const now = Date.now();
    const out: Record<string, Entry> = {};
    for (const [id, e] of Object.entries(raw.map)) {
      if (e.u && now - e.t < POS_TTL) out[id] = e;
    }
    return out;
  } catch {
    return {};
  }
}

function persist(map: Record<string, Entry>) {
  const entries = Object.entries(map);
  const trimmed =
    entries.length > CAP
      ? Object.fromEntries(entries.sort((a, b) => b[1].t - a[1].t).slice(0, CAP))
      : map;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ v: 7, map: trimmed }));
  } catch {
    /* ignore */
  }
}

type LogoSettings = { tmdbKey: string; fanartKey: string };

export function useHeroLogos(slides: Meta[], settings: LogoSettings): Record<string, string> {
  const [cache, setCache] = useState<Record<string, Entry>>(load);
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  const askedRef = useRef<Set<string>>(new Set());
  const { tmdbKey } = settings;
  const languageKey = imageLangParam();

  useEffect(() => {
    const keyOf = (m: Meta) => `${m.id}::${languageKey}`;
    const tryOf = (m: Meta) => `${keyOf(m)}::${tmdbKey ? "k" : "n"}`;
    const pending = slides.filter(
      (m) =>
        !cacheRef.current[keyOf(m)] &&
        !askedRef.current.has(tryOf(m)) &&
        !withoutLogo.has(tryOf(m)),
    );
    if (pending.length === 0) return;
    for (const m of pending) askedRef.current.add(tryOf(m));
    let movedOn = false;
    const queue = [...pending];
    const runNext = async (): Promise<void> => {
      while (!movedOn) {
        const m = queue.shift();
        if (!m) return;
        const resolved = await resolveLogo(tmdbKey, m, { preferOwn: true }).catch(() => undefined);
        const url =
          resolved ?? (await staticHeroArt(m.id, animeArtworkKind(m)).catch(() => undefined))?.logo;
        askedRef.current.delete(tryOf(m));
        if (!url) {
          withoutLogo.add(tryOf(m));
          continue;
        }
        // Also when the slides have moved on: this title is not asked for again.
        setCache((prev) => {
          const next = { ...prev, [keyOf(m)]: { u: url, t: Date.now() } };
          persist(next);
          return next;
        });
      }
    };
    void Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, runNext));
    return () => {
      movedOn = true;
      for (const m of queue) askedRef.current.delete(tryOf(m));
    };
  }, [slides, tmdbKey, languageKey]);

  const out: Record<string, string> = {};
  for (const m of slides) {
    const entry = cache[`${m.id}::${languageKey}`];
    if (entry?.u) out[m.id] = entry.u;
  }
  return out;
}
