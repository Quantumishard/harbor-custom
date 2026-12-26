import { useEffect, useRef, useState } from "react";
import { monthRangeISO, type CalendarItem } from "@/lib/calendar-core";
import type { Settings } from "@/lib/settings";
import { isTvBuild } from "@/lib/platform";
import { t } from "@/lib/i18n";

type Args = {
  source: Settings["calendarSource"];
  profileId: string | null;
  authKey: string | null;
  traktConnected: boolean;
  simklConnected: boolean;
  settings: Settings;
  year: number;
  month: number;
  animeDub: boolean;
};

export function useCalendarData({
  source,
  profileId,
  authKey,
  traktConnected,
  simklConnected,
  settings,
  year,
  month,
  animeDub,
}: Args) {
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // The accounts of Trakt and Simkl belong to all profiles, the library to one.
  const owner = source === "library" ? profileId : null;
  const shown = `${owner}:${source}`;
  const prevShownRef = useRef(shown);

  if (prevShownRef.current !== shown) {
    prevShownRef.current = shown;
    setItems([]);
    setLoading(true);
    setError(null);
    setProgress(null);
  }

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setProgress(null);
    const controller = new AbortController();
    const tv = isTvBuild();
    let pendingRows: CalendarItem[] | undefined;
    let count: { done: number; total: number } | undefined;
    let timer = 0;
    const flush = () => {
      timer = 0;
      if (cancelled) return;
      if (pendingRows) setItems(pendingRows);
      if (count) setProgress(count);
      pendingRows = undefined;
      count = undefined;
    };
    // Library scans can resolve hundreds of cached entries in quick
    // succession. Keep the count and partial results in the same render.
    const publish = () => {
      if (!tv) flush();
      else if (!timer) timer = window.setTimeout(flush, 250);
    };
    const onProgress = (rows: CalendarItem[]) => {
      if (cancelled) return;
      pendingRows = rows;
      publish();
    };
    const onCount = (done: number, total: number) => {
      if (cancelled || total <= 0) return;
      count = { done, total };
      publish();
    };
    const run = (p: Promise<CalendarItem[]>) => {
      setLoading(true);
      p.then((rows) => {
        if (!cancelled) {
          pendingRows = undefined;
          setItems(rows);
        }
      })
        .catch((e) => {
          if (!cancelled) setError(e instanceof Error ? e.message : t("Failed to load"));
        })
        .finally(() => {
          if (timer) window.clearTimeout(timer);
          flush();
          if (!cancelled) setLoading(false);
        });
    };
    const stop = () => {
      setItems([]);
      setLoading(false);
    };

    const dispatch = () => {
      if (source === "games") return stop();
      if (source === "library") {
        if (!authKey) return stop();
        return run(
          import("@/lib/calendar-library").then(({ fetchLibraryCalendar }) =>
            fetchLibraryCalendar(authKey, year, month, {
              tmdbKey: settings.tmdbKey,
              includeTrakt: traktConnected,
              signal: controller.signal,
              onProgress,
              onCount,
            }),
          ),
        );
      }
      if (source === "trakt") {
        if (!traktConnected) return stop();
        return run(
          import("@/lib/calendar-sources").then(({ fetchTraktCalendar }) =>
            fetchTraktCalendar(year, month),
          ),
        );
      }
      if (source === "simkl") {
        if (!simklConnected) return stop();
        return run(
          import("@/lib/calendar-sources").then(({ fetchSimklCalendar }) =>
            fetchSimklCalendar(year, month, { tmdbKey: settings.tmdbKey, onProgress, onCount }),
          ),
        );
      }
      if (source === "simkl-anticipated") {
        return run(
          import("@/lib/calendar-sources").then(({ fetchSimklPremieresCalendar }) =>
            fetchSimklPremieresCalendar(year, month),
          ),
        );
      }
      if (source === "anime") {
        return run(
          import("@/lib/calendar-sources").then((sources) =>
            animeDub
              ? sources.fetchAnimeDubCalendar(year, month)
              : sources.fetchAniListAiringCalendar(year, month),
          ),
        );
      }
      if (source === "anticipated") {
        return run(
          import("@/lib/calendar-sources").then(({ fetchAnticipatedCalendar }) =>
            fetchAnticipatedCalendar(year, month),
          ),
        );
      }
      if (source === "custom") {
        if (!settings.tmdbKey) return stop();
        const { start, end } = monthRangeISO(year, month);
        const extras: Promise<CalendarItem[]>[] = [];
        if (settings.customCalendar.includeTraktAnticipated) {
          extras.push(
            import("@/lib/calendar-sources")
              .then(({ fetchAnticipatedCalendar }) => fetchAnticipatedCalendar(year, month))
              .catch(() => []),
          );
        }
        if (settings.customCalendar.includeTraktWatchlist && traktConnected) {
          extras.push(
            import("@/lib/calendar-sources")
              .then(({ fetchTraktCalendar }) => fetchTraktCalendar(year, month))
              .catch(() => []),
          );
        }
        return run(
          Promise.all(extras)
            .then((batches) => batches.flat())
            .then((extra) =>
              import("@/lib/calendar").then(({ fetchCustomCalendar }) =>
                fetchCustomCalendar({
                  apiKey: settings.tmdbKey,
                  region: settings.region,
                  filters: {
                    trackedPeople: settings.customCalendar.trackedPeople,
                    genres: settings.customCalendar.genres,
                    watchProviders: settings.customCalendar.watchProviders,
                    originCountries: settings.customCalendar.originCountries,
                    mediaTypes: settings.customCalendar.mediaTypes,
                  },
                  start,
                  end,
                  extra,
                }),
              ),
            ),
        );
      }
      if (!settings.tmdbKey) return stop();
      const { start, end } = monthRangeISO(year, month);
      return run(
        import("@/lib/calendar").then(({ fetchCalendarRange }) =>
          fetchCalendarRange(settings.tmdbKey, start, end, settings.region),
        ),
      );
    };

    dispatch();
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) window.clearTimeout(timer);
    };
  }, [
    source,
    owner,
    authKey,
    traktConnected,
    simklConnected,
    settings.tmdbKey,
    settings.region,
    settings.customCalendar.trackedPeople,
    settings.customCalendar.includeTraktAnticipated,
    settings.customCalendar.includeTraktWatchlist,
    year,
    month,
    animeDub,
  ]);

  useEffect(() => {
    if (!simklConnected || source === "games" || source === "simkl-anticipated" || loading) return;
    const timer = window.setTimeout(() => {
      void import("@/lib/calendar-sources")
        .then(({ fetchSimklPremieresCalendar }) => fetchSimklPremieresCalendar(year, month))
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [simklConnected, year, month, source, loading]);

  return { items, loading, error, progress };
}
