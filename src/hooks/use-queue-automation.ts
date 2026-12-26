import { useEffect } from "react";
import { useSettings } from "@/lib/settings";
import { useAuth } from "@/lib/auth";
import { useProfiles, anyProfileSharesStremioWith } from "@/lib/profiles";
import { fetchEpisodeList } from "@/lib/series-episodes";
import { localWatched, readContextWatchedSnapshot } from "@/lib/context-watched-state";
import { applyQueueSubscriptionEpisodes, getQueueSubscriptions, queueScope } from "@/lib/queue";
import type { PlayEpisode } from "@/lib/view";

export function releasedSubscriptionEpisodes(
  episodes: PlayEpisode[],
  enabledAt: number,
  now: number,
): PlayEpisode[] {
  const unique = new Map<string, PlayEpisode>();
  for (const episode of episodes) {
    const released = Date.parse(episode.airDate ?? "");
    if (
      !Number.isFinite(released) ||
      released <= enabledAt ||
      released > now ||
      episode.season < 1 ||
      episode.episode < 1
    )
      continue;
    unique.set(`${episode.season}:${episode.episode}`, episode);
  }
  return [...unique.values()].sort(
    (a, b) =>
      Date.parse(a.airDate!) - Date.parse(b.airDate!) ||
      a.season - b.season ||
      a.episode - b.episode,
  );
}

export function useQueueAutomation(): void {
  const { settings } = useSettings();
  const { authKey } = useAuth();
  const { activeProfile, profiles } = useProfiles();
  const privateOnly = settings.cwPerProfile && anyProfileSharesStremioWith(activeProfile, profiles);
  useEffect(() => {
    let stopped = false;
    let running = false;
    const controller = new AbortController();
    const scan = async () => {
      if (stopped || running || document.hidden) return;
      running = true;
      const owner = queueScope();
      const isCurrent = () => !stopped && queueScope() === owner;
      try {
        if (!owner) return;
        // Serial requests share the existing metadata caches and avoid addon bursts.
        for (const subscription of getQueueSubscriptions()) {
          if (!isCurrent()) return;
          if (!getQueueSubscriptions().some((entry) => entry.id === subscription.id)) continue;
          const now = Date.now();
          if (now - subscription.checkedAt < 30 * 60_000) continue;
          try {
            const episodes = await fetchEpisodeList(
              { ...subscription.meta, type: "series" },
              { tmdbKey: settings.tmdbKey, signal: controller.signal, requireComplete: true },
            );
            if (!isCurrent()) return;
            if (!getQueueSubscriptions().some((entry) => entry.id === subscription.id)) continue;
            const candidates = releasedSubscriptionEpisodes(
              episodes,
              subscription.enabledAt,
              now,
            ).filter(
              (episode) => !subscription.handled.includes(`${episode.season}:${episode.episode}`),
            );
            const input = { meta: subscription.meta };
            const snapshot =
              !privateOnly && candidates.length
                ? await readContextWatchedSnapshot(input, isCurrent)
                : { providers: [] };
            if (!isCurrent()) return;
            const verified: { episode: PlayEpisode; watched: boolean }[] = [];
            for (const episode of candidates) {
              const key = `${episode.season}:${episode.episode}`;
              const local = localWatched({ ...input, episode }, key);
              const providerWatched = snapshot.providers.some((provider) =>
                provider.watched?.has(key),
              );
              if (
                local === undefined &&
                !providerWatched &&
                snapshot.providers.some((provider) => provider.watched === null)
              )
                continue;
              verified.push({ episode, watched: local ?? providerWatched });
            }
            applyQueueSubscriptionEpisodes(owner, subscription.id, verified, now);
          } catch {
            /* Retry unavailable metadata or watched state on the next scan. */
          }
        }
      } finally {
        running = false;
      }
    };
    const tick = () => {
      void scan();
    };
    tick();
    const timer = window.setInterval(tick, 60_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    const events = [
      "harbor:active-profile-changed",
      "harbor:profiles-updated",
      "harbor:account-provider-changed",
      "harbor:nuvio-profile-changed",
      "harbor:nuvio-state-changed",
    ];
    for (const event of events) window.addEventListener(event, tick);
    return () => {
      stopped = true;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
      for (const event of events) window.removeEventListener(event, tick);
    };
  }, [settings.tmdbKey, privateOnly, authKey]);
}
