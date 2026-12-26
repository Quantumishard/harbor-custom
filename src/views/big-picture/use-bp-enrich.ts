import { lruGet, lruSet } from "@/lib/cache";
import { loadStoredSettings } from "@/lib/settings/load";
import { activeProfileId } from "@/lib/active-profile-id";
import { effectiveTmdbLanguage } from "@/lib/providers/tmdb/tmdb-client";
import { useEffect, useMemo, useState } from "react";
import type { Meta } from "@/lib/cinemeta";
import { useSettings } from "@/lib/settings";
import { tmdbDetails, type TmdbDetail } from "@/lib/providers/tmdb/tmdb-details";
import { recentFailures } from "@/lib/recent-failures";

// One focus change can request the same record for the backdrop, the
// spotlight and the open page. Share both the request and its parsed result.
// Limit the lifetime of cast, gallery and recommendation arrays on long rails.
type Entry = { expires: number; detail: TmdbDetail };
const failures = recentFailures();
function enrichment(apiKey: string, scope: string) {
  failures.clear();
  const cache = new Map<string, Entry>();
  const pending = new Map<string, Promise<TmdbDetail | null>>();
  const keyOf = ({ type, id }: Pick<Meta, "type" | "id">) => type + ":" + id;
  const peek = (meta: Pick<Meta, "type" | "id">) => {
    if (!apiKey || !meta.id) return null;
    const key = keyOf(meta);
    const entry = lruGet(cache, key);
    if (entry && entry.expires > Date.now()) return entry.detail;
    cache.delete(key);
    return failures.has(key) ? null : undefined;
  };
  const load = (meta: Meta, retryMissing = false) => {
    if (!apiKey || !meta.id) return Promise.resolve(null);
    const cached = peek(meta);
    if (cached !== undefined && (cached || !retryMissing)) return Promise.resolve(cached);
    const key = keyOf(meta);
    const existing = pending.get(key);
    if (existing) return existing;
    const request = tmdbDetails(apiKey, meta)
      .catch(() => null)
      .then((detail) => {
        pending.delete(key);
        if (detail) {
          failures.answered(key);
          lruSet(cache, key, { detail, expires: Date.now() + 300_000 }, 24);
        } else failures.add(key);
        return detail;
      });
    pending.set(key, request);
    return request;
  };
  return {
    peek,
    load,
    matches: (key: string, signature: string) => key === apiKey && signature === scope,
  };
}

let current: ReturnType<typeof enrichment> | undefined;
function forSettings(apiKey: string, settings: ReturnType<typeof loadStoredSettings>) {
  const scope = JSON.stringify([
    activeProfileId(),
    effectiveTmdbLanguage(),
    settings.tmdbImageLangs,
    settings.region,
    settings.translateTitles,
    settings.translateDescriptions,
    settings.posterBaseUrl,
  ]);
  if (!current?.matches(apiKey, scope)) current = enrichment(apiKey, scope);
  return current;
}

export function useBpEnrichment() {
  const { settings } = useSettings();
  return useMemo(() => forSettings(settings.tmdbKey, settings), [settings]);
}

const DWELL_MS = 140;

// The untagged detail is one render stale the moment the meta flips, so a
// consumer that gates on it alone arms itself against the previous title.
export type BpEnrich = { id: string; detail: TmdbDetail | null; settled: boolean };

export function warmBpEnrich(tmdbKey: string, meta: Meta | null): Promise<TmdbDetail | null> {
  return tmdbKey && meta?.id
    ? forSettings(tmdbKey, loadStoredSettings()).load(meta)
    : Promise.resolve(null);
}

export function useBpEnrichFor(meta: Meta | null, enabled = true): BpEnrich {
  const source = useBpEnrichment();
  const id = meta?.id ?? "";
  const [state, setState] = useState<BpEnrich>(() => {
    const detail = enabled && meta ? source.peek(meta) : null;
    return { id, detail: detail ?? null, settled: detail !== undefined };
  });

  useEffect(() => {
    const cached = enabled && meta ? source.peek(meta) : null;
    const detail = cached ?? null;
    const settled = cached !== undefined;
    setState((old) =>
      old.id === id && old.detail === detail && old.settled === settled
        ? old
        : { id, detail, settled },
    );
    if (settled || !meta) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void source.load(meta).then((value) => {
        if (alive) setState({ id, detail: value, settled: true });
      });
    }, DWELL_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [id, meta?.type, enabled, source]);
  return state;
}

export function useBpEnrich(meta: Meta | null, enabled = true): TmdbDetail | null {
  return useBpEnrichFor(meta, enabled).detail;
}
