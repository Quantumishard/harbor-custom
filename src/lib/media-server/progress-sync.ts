import { useEffect, useMemo, useRef } from "react";
import { activeProfileId } from "@/lib/active-profile-id";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import {
  getPlaybackPosition,
  subscribePlaybackClock,
  subscribePlaybackCompletion,
} from "@/lib/player/playback-clock";
import { isEndPromptCompletion, isPlaybackFinished } from "@/lib/player/playback-end";
import {
  configuredWatchedThresholdForId,
  isAnimePlayback,
  watchedThresholdForId,
} from "@/lib/watched-threshold";
import type { PlayerSnapshot } from "@/lib/player/bridge";
import type { PlayerSrc } from "@/lib/view";
import { mediaServerConnections } from "./connections";
import { identityMatches, mediaServerItems } from "./index-store";
import { mediaServerAdapter } from "./sync";
import type {
  MediaIdentity,
  MediaServerConnection,
  MediaServerItem,
  MediaServerProgress,
} from "./types";

type Snap = PlayerSnapshot;

function identityFromPlayer(src: PlayerSrc): MediaIdentity | null {
  const tmdb = src.meta.id.match(/^tmdb:(?:movie|tv):(\d+)$/);
  const imdbId = src.imdbId ?? (src.meta.id.startsWith("tt") ? src.meta.id : undefined);
  if (!tmdb && !imdbId) return null;
  return {
    tmdbId: tmdb ? Number(tmdb[1]) : undefined,
    imdbId,
    season: src.episode?.season,
    episode: src.episode?.episode,
    episodeEnd: src.episodeEnd,
  };
}

async function targets(
  src: PlayerSrc,
  owner: string,
): Promise<Array<{ connection: MediaServerConnection; item: MediaServerItem }>> {
  const identity = identityFromPlayer(src);
  if (!identity) return [];
  const connections = new Map(
    mediaServerConnections(owner)
      .filter((entry) => entry.enabled && entry.writeProgress && entry.fanOut)
      .map((entry) => [entry.id, entry]),
  );
  return (await mediaServerItems()).flatMap((item) => {
    const connection = connections.get(item.connectionId);
    if (!connection) return [];
    // Never scrobble a show/season container, or all episodes of an
    // unresolved series. Only send to the precise playable item(s).
    if (
      src.meta.type === "movie"
        ? item.kind !== "movie"
        : item.kind !== "episode" || identity.season == null || identity.episode == null
    )
      return [];
    const sameTitle = identityMatches(
      { ...identity, season: undefined, episode: undefined, episodeEnd: undefined },
      { ...item.identity, season: undefined, episode: undefined, episodeEnd: undefined },
    );
    const covered =
      identity.season == null ||
      identity.episode == null ||
      (item.identity.season === identity.season &&
        item.identity.episode != null &&
        item.identity.episode >= identity.episode &&
        item.identity.episode <= (identity.episodeEnd ?? identity.episode));
    return sameTitle && covered ? [{ connection, item }] : [];
  });
}

type Viewing = {
  src: PlayerSrc;
  owner: string;
  ready: boolean;
  snap: Snap | null;
  position: number;
  lastPosition: number;
  watched: boolean;
  watchPending: boolean;
  watchConfirmed: boolean;
  confirmedTargets: Set<string>;
  ratio: number;
  configured: number | null;
};

// Enqueue at capture time, before async catalog lookup, so a slow progress
// report cannot overwrite a later watched write for the same profile.
const lanes = new Map<string, Promise<void>>();
function enqueue(owner: string, work: () => Promise<void>): void {
  const job = (lanes.get(owner) ?? Promise.resolve())
    .catch(() => {})
    .then(work)
    .catch(() => {});
  lanes.set(owner, job);
  void job.finally(() => {
    if (lanes.get(owner) === job) lanes.delete(owner);
  });
}

function report(
  src: PlayerSrc,
  owner: string,
  duration: number,
  position: number,
  watched: boolean,
  confirmed: Set<string>,
  settled: (success: boolean) => void,
): void {
  const progress: MediaServerProgress = {
    positionMs: Math.max(0, Math.round(position * 1000)),
    durationMs: duration > 0 ? Math.round(duration * 1000) : undefined,
    played: watched,
    updatedAt: Date.now(),
  };
  enqueue(owner, async () => {
    let ok = false;
    try {
      if (activeProfileId() !== owner) return;
      const matches = await targets(src, owner);
      if (activeProfileId() !== owner) return;
      const results = await Promise.allSettled(
        matches.map(async ({ connection, item }) => {
          const key = JSON.stringify([
            connection.id,
            connection.userId,
            connection.origin,
            item.id,
          ]);
          if (watched && confirmed.has(key)) return;
          const current = mediaServerConnections(owner).find(
            (c) =>
              c.id === connection.id &&
              c.userId === connection.userId &&
              c.origin === connection.origin &&
              c.enabled &&
              c.writeProgress &&
              c.fanOut,
          );
          if (!current || activeProfileId() !== owner) return;
          const adapter = mediaServerAdapter(current);
          if (watched) {
            await adapter.setWatched(current, item, true);
            confirmed.add(key);
          } else await adapter.reportProgress(current, item, progress);
        }),
      );
      ok = results.every((result) => result.status === "fulfilled");
    } finally {
      settled(ok);
    }
  });
}

export function useMediaServerProgress({ src, snap }: { src: PlayerSrc; snap: Snap }) {
  const owner = activeProfileId();
  const identity = playerLoadIdentity(src, src.url, src.episode?.season, src.episode?.episode);
  const ratio = watchedThresholdForId(src.meta.id, isAnimePlayback(src), 90) / 100;
  const configured = configuredWatchedThresholdForId(src.meta.id, isAnimePlayback(src));
  const viewing = useMemo<Viewing>(
    () => ({
      src,
      owner,
      ready: false,
      snap: null,
      position: 0,
      lastPosition: -1,
      watched: false,
      watchPending: false,
      watchConfirmed: false,
      confirmedTargets: new Set(),
      ratio,
      configured,
    }),
    [identity, owner],
  );
  const activeSession = useRef<string | null>(null);
  const flush = (explicit = false) => {
    const current = viewing.snap;
    if (
      !viewing.ready ||
      !current ||
      current.durationSec < 150 ||
      viewing.position <= 0 ||
      viewing.watchConfirmed ||
      viewing.watchPending
    )
      return;
    const watched =
      viewing.watched || explicit || isPlaybackFinished(current, viewing.position, viewing.ratio);
    if (!watched && viewing.position === viewing.lastPosition) return;
    viewing.lastPosition = viewing.position;
    viewing.watched = watched;
    if (watched) viewing.watchPending = true;
    report(
      viewing.src,
      viewing.owner,
      current.durationSec,
      viewing.position,
      watched,
      viewing.confirmedTargets,
      (success) => {
        if (watched) {
          viewing.watchPending = false;
          viewing.watchConfirmed = success;
        } else if (!success && !viewing.watched) viewing.lastPosition = -1;
      },
    );
  };
  useEffect(() => {
    if (
      snap.status === "loading" ||
      snap.status === "idle" ||
      (snap.positionSec === 0 && snap.durationSec === 0)
    ) {
      viewing.ready = true;
      return;
    }
    if (!viewing.ready) return;
    const previous = viewing.snap?.status;
    viewing.src = src;
    viewing.ratio = ratio;
    viewing.configured = configured;
    if (snap.durationSec > 0) viewing.snap = snap;
    const position = getPlaybackPosition();
    if (position > 0) viewing.position = position;
    if (snap.status === "ended" || (snap.status === "paused" && previous === "playing")) flush();
  });
  useEffect(
    () =>
      subscribePlaybackClock(() => {
        const pos = getPlaybackPosition();
        if (viewing.ready && pos > 0) viewing.position = pos;
      }, true),
    [viewing],
  );
  useEffect(
    () =>
      subscribePlaybackCompletion(({ positionSec, durationSec }) => {
        if (
          !viewing.ready ||
          !viewing.snap ||
          !isEndPromptCompletion(positionSec, durationSec, viewing.configured)
        )
          return;
        viewing.position = positionSec;
        flush(true);
      }),
    [viewing],
  );
  useEffect(() => {
    if (!["playing", "paused", "ended"].includes(snap.status) || snap.durationSec < 150) return;
    const id = window.setInterval(() => {
      if (snap.status === "playing" || viewing.watched) flush();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [viewing, snap.status, snap.durationSec]);
  useEffect(() => () => flush(), [viewing]);
  useEffect(() => {
    const session = src.homeServer;
    if (!session?.playbackSessionId) return;
    const sessionId = session.playbackSessionId;
    activeSession.current = sessionId;
    return () => {
      // Capture the outgoing position now, not after an asynchronous lookup.
      const positionMs = Math.max(0, Math.round(viewing.position * 1000));
      if (activeSession.current === sessionId) activeSession.current = null;
      window.setTimeout(() => {
        if (activeSession.current === sessionId) return;
        enqueue(viewing.owner, async () => {
          if (activeProfileId() !== viewing.owner) return;
          const connection = mediaServerConnections(viewing.owner).find(
            (c) => c.id === session.connectionId,
          );
          if (!connection) return;
          const items = await mediaServerItems(session.connectionId);
          if (activeProfileId() !== viewing.owner) return;
          const item = items.find((entry) => entry.id === session.itemId);
          const current = mediaServerConnections(viewing.owner).find(
            (c) =>
              c.id === connection.id &&
              c.userId === connection.userId &&
              c.origin === connection.origin,
          );
          if (item && current)
            await mediaServerAdapter(current).stopPlayback?.(current, item, sessionId, positionMs);
        });
      }, 0);
    };
  }, [
    viewing,
    src.homeServer?.connectionId,
    src.homeServer?.itemId,
    src.homeServer?.playbackSessionId,
  ]);
}
