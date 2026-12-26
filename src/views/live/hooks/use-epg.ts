import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { httpFailure, networkFailure } from "@/lib/iptv/request-error";
import { getCachedEpg, loadEpg, subscribeEpg } from "@/lib/iptv/epg-store";
import { deriveEpgUrls } from "@/lib/iptv/m3u";
import { usePlaylists } from "@/lib/iptv/playlists-store";
import { findCurrent } from "@/lib/iptv/xmltv";
import type { EpgIndex, EpgProgram, IptvPlaylistSource } from "@/lib/iptv/types";

function guideFailure(e: unknown) {
  if (e && typeof e === "object" && "status" in e) return httpFailure(Number(e.status));
  return networkFailure(e instanceof Error ? e.message : String(e));
}

export function useEpg(source: IptvPlaylistSource | null) {
  const t = useT();
  const id = source?.id;
  // Read here so every guide of one playlist asks for the same list, and they share what was loaded.
  const playlists = usePlaylists();
  const extraKey = playlists
    .filter((p) => p.kind === "epg")
    .map((p) => p.epgUrl || p.url)
    .join("\n");
  const urls = useMemo(() => {
    if (!source) return [];
    const own = source.epgUrl ? [source.epgUrl] : deriveEpgUrls(source.url);
    return [...new Set([...own, ...extraKey.split("\n").filter(Boolean)])];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, source?.epgUrl, source?.url, extraKey]);
  const signature = urls.join("|");
  const scope = JSON.stringify([id, source?.url, signature]);
  const [state, setState] = useState<{
    scope: string;
    index: EpgIndex | null;
    loading: boolean;
    failure?: ReturnType<typeof guideFailure>;
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const retryScope = useRef<string | null>(null);

  useEffect(() => {
    const force = retryScope.current === scope;
    retryScope.current = null;
    if (!id || !urls.length) {
      setState(null);
      return;
    }
    let cancelled = false;
    setState({ scope, index: getCachedEpg(id, signature), loading: true });
    loadEpg({ playlistId: id, urls, force })
      .then((index) => {
        if (!cancelled) setState({ scope, index, loading: false });
      })
      .catch((e) => {
        if (cancelled) return;
        const failure = guideFailure(e);
        setState((prev) => prev && { ...prev, failure, loading: false });
      });
    const unsub = subscribeEpg(() => {
      if (cancelled) return;
      const index = getCachedEpg(id, signature);
      if (index) setState((prev) => (prev && prev.index !== index ? { ...prev, index } : prev));
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [id, urls, scope, signature, revision]);

  const current = state?.scope === scope ? state : null;
  const failure = current?.failure;
  const error = !failure
    ? null
    : failure === "credentials" || failure === "blocked"
      ? t("Guide access was denied. Check your sign-in details.")
      : failure === "missing" || failure === "address"
        ? t("Guide not found. Check the guide address.")
        : failure === "limited" || failure === "unavailable" || failure === "refused"
          ? t("The guide is unavailable. Try again later.")
          : t("Could not load the guide. Check your connection and try again.");
  return {
    index: current ? current.index : id && urls.length ? getCachedEpg(id, signature) : null,
    loading: current?.loading ?? false,
    configured: urls.length > 0,
    scope,
    error,
    retry: () => {
      retryScope.current = scope;
      setRevision((n) => n + 1);
    },
  };
}

export function useNowTick(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function nowOn(
  index: EpgIndex | null,
  tvgId: string | null,
  now: number,
): { current: EpgProgram | null; next: EpgProgram | null } {
  if (!index || !tvgId) return { current: null, next: null };
  const arr = index.byChannel.get(tvgId);
  return findCurrent(arr, now);
}
