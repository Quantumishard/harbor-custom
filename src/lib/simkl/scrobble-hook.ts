import { useEffect, useRef } from "react";
import type { LiveScrobbleResolution } from "@/lib/identity/use-live-scrobble";
import { useSimkl } from "./provider";
import { simklScrobble, buildBody, type ScrobbleInfo } from "./scrobble";
import { animeIdentity } from "./scrobble-body";
import { clearPendingWatch, recordPendingWatch, type PendingEpisodeInput } from "./pending-sync";
import { recordWatchedFallback } from "./record-watched";
import {
  getPlaybackPosition,
  subscribePlaybackClock,
  subscribePlaybackCompletion,
} from "@/lib/player/playback-clock";
import { isEndPromptCompletion } from "@/lib/player/playback-end";
import { activeProfileId } from "@/lib/active-profile-id";
import { useSettings } from "@/lib/settings";
import type { PlayerSrc } from "@/lib/view";
import {
  SIMKL_API_BASE,
  SIMKL_APP_NAME,
  SIMKL_APP_VERSION,
  SIMKL_CLIENT_ID,
  SIMKL_USER_AGENT,
} from "./config";
import { getSession } from "./session";
import {
  configuredWatchedThreshold,
  isAnimePlayback,
  watchedThreshold,
} from "@/lib/watched-threshold";

type Snap = {
  status: string;
  positionSec: number;
  durationSec: number;
};

type LastAction = "start" | "pause" | "stop" | null;

const STUB_MAX_SEC = 150;

/** Persist native ownership so retries cannot target the parent catalog row. */
function queueWatch(
  metaId: string,
  episode: PlayerSrc["episode"],
  info: ScrobbleInfo | undefined,
  verifiedOnly: boolean,
): { metaId: string; episode: PendingEpisodeInput } | null {
  if (!verifiedOnly) {
    recordPendingWatch(metaId, episode, info?.imdb);
    return { metaId, episode };
  }
  const owner = animeIdentity(episode);
  if (!owner || !Number.isSafeInteger(owner.number) || owner.number! < 1) return null;
  const nativeId = `${owner.scheme}:${owner.id}`;
  const queued = {
    season: 1,
    episode: owner.number!,
    sourceMetaId: nativeId,
    ...(episode?.kitsuStreamId?.startsWith(`${nativeId}:`)
      ? { kitsuStreamId: episode.kitsuStreamId }
      : {}),
  };
  recordPendingWatch(nativeId, queued);
  return { metaId: nativeId, episode: queued };
}

/** Persist the exact outgoing episode before starting any network request. */
function confirmWatched(
  metaId: string,
  episode: PlayerSrc["episode"],
  info: ScrobbleInfo | undefined,
  verifiedOnly: boolean,
  normalStop = false,
): void {
  const owner = activeProfileId();
  const token = getSession()?.accessToken;
  if (!token) return;
  const owned = () => activeProfileId() === owner && getSession()?.accessToken === token;
  const queued = queueWatch(metaId, episode, info, verifiedOnly);
  void (async () => {
    // A normal in-app transition can use the ordered client. Unlike the exit
    // beacon, this observes Simkl's cooldown and has a confirmed result.
    const stopped =
      normalStop &&
      (await simklScrobble("stop", metaId, episode, 100, info, verifiedOnly).catch(() => false));
    if (!owned()) return;
    const recorded =
      stopped ||
      (await recordWatchedFallback(metaId, episode, info, verifiedOnly).catch(() => false));
    if (owned() && (stopped || recorded) && queued)
      clearPendingWatch(queued.metaId, queued.episode);
  })();
}

function srcInfo(src: PlayerSrc): ScrobbleInfo {
  const raw = src.meta.releaseInfo ? String(src.meta.releaseInfo).slice(0, 4) : "";
  const year = raw ? Number(raw) : NaN;
  return {
    title: src.meta.name || undefined,
    year: Number.isFinite(year) ? year : undefined,
    imdb: src.imdbId,
  };
}

export function useSimklScrobble({
  src,
  snap,
  liveScrobble = { phase: "off", proof: null },
}: {
  src: PlayerSrc;
  snap: Snap;
  liveScrobble?: LiveScrobbleResolution;
}): void {
  const { isConnected } = useSimkl();
  const { settings } = useSettings();
  const watchedMarkPct = watchedThreshold(settings, isAnimePlayback(src), 90);
  const configuredPct = configuredWatchedThreshold(settings, isAnimePlayback(src));
  const enabled =
    isConnected && settings.simklScrobbleEnabled && liveScrobble.phase !== "resolving";
  const verifiedOnly = liveScrobble.proof != null;
  const lastActionRef = useRef<LastAction>(null);
  const lastKeyRef = useRef<string | null>(null);
  const infoRef = useRef<ScrobbleInfo>(srcInfo(src));
  infoRef.current = srcInfo(src);
  const prevIdentityRef = useRef({
    metaId: src.meta.id,
    episode: src.episode,
    info: infoRef.current,
    verifiedOnly,
    enabled,
    watchedMarkPct,
  });
  const progressRef = useRef(0);
  const loadResetSeenRef = useRef(true);

  const metaId = src.meta.id;
  const season = src.episode?.season;
  const episode = src.episode?.episode;
  const episodeKey = `${metaId}|${season ?? ""}|${episode ?? ""}`;
  // The native proof is a session dimension even when catalog coordinates
  // stay unchanged. Close the previous owner before opening another one.
  const proofKey =
    liveScrobble.phase === "resolving"
      ? "resolving"
      : liveScrobble.proof
        ? `${liveScrobble.proof.work.entryId}:${liveScrobble.proof.work.entryEpisode}`
        : liveScrobble.phase;
  const key = `${episodeKey}|${proofKey}`;
  const prevEpisodeKeyRef = useRef(episodeKey);

  const stopArgsRef = useRef({
    metaId,
    episode: src.episode,
    snap,
    info: infoRef.current,
    verifiedOnly,
    watchedMarkPct,
  });
  stopArgsRef.current = {
    metaId,
    episode: src.episode,
    snap,
    info: infoRef.current,
    verifiedOnly,
    watchedMarkPct,
  };

  useEffect(() => {
    if (!enabled) return;
    const onPageHide = () => {
      const a = stopArgsRef.current;
      if (a.snap.durationSec < STUB_MAX_SEC) return;
      if (lastActionRef.current !== "start" && lastActionRef.current !== "pause") return;
      const live = (getPlaybackPosition() / a.snap.durationSec) * 100;
      const progress = Math.min(100, Math.max(0, progressRef.current, live));
      const action = progress >= a.watchedMarkPct ? "stop" : "pause";
      sendBeacon(a.metaId, a.episode, action === "stop" ? 100 : progress, action, a.info);
      if (action === "stop") {
        queueWatch(a.metaId, a.episode, a.info, a.verifiedOnly);
      }
      lastActionRef.current = action;
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [enabled, metaId, src.episode, watchedMarkPct]);

  useEffect(() => {
    if (lastKeyRef.current && lastKeyRef.current !== key) {
      const prev = prevIdentityRef.current;
      const prevProgress = progressRef.current;
      // Closing the previous episode must still happen while Stage 1 is
      // resolving the next episode (which temporarily disables new writes).
      if (prev.enabled && lastActionRef.current !== "stop") {
        if (prevProgress >= prev.watchedMarkPct) {
          confirmWatched(prev.metaId, prev.episode, prev.info, prev.verifiedOnly, true);
        } else if (
          prevProgress > 0 ||
          lastActionRef.current === "start" ||
          lastActionRef.current === "pause"
        ) {
          void simklScrobble(
            "pause",
            prev.metaId,
            prev.episode,
            prevProgress,
            prev.info,
            prev.verifiedOnly,
          );
        }
      }
      lastActionRef.current = null;
      progressRef.current = 0;
      // Re-verifying the same episode does not trigger a player load event.
      loadResetSeenRef.current = prevEpisodeKeyRef.current === episodeKey;
    }
    lastKeyRef.current = key;
    prevEpisodeKeyRef.current = episodeKey;
    prevIdentityRef.current = {
      metaId,
      episode: src.episode,
      info: infoRef.current,
      verifiedOnly,
      enabled,
      watchedMarkPct,
    };
  }, [enabled, key, episodeKey, metaId, src.episode, watchedMarkPct]);

  useEffect(() => {
    if (!enabled) return;
    if (snap.status === "ended") {
      if (
        snap.durationSec >= STUB_MAX_SEC &&
        (lastActionRef.current === "start" || lastActionRef.current === "pause")
      ) {
        const endPct =
          snap.durationSec > 0
            ? Math.min(
                100,
                Math.max(0, progressRef.current, (getPlaybackPosition() / snap.durationSec) * 100),
              )
            : 100;
        const watched = endPct >= watchedMarkPct;
        if (watched) {
          confirmWatched(metaId, src.episode, infoRef.current, verifiedOnly, true);
        } else {
          sendBeacon(metaId, src.episode, endPct, "pause", infoRef.current);
        }
        // A truncated end is reloaded in place (same key), so it must not lock out the real end.
        lastActionRef.current = watched ? "stop" : null;
      }
      return;
    }
    if (!loadResetSeenRef.current) {
      if (snap.status === "loading" || snap.durationSec <= 0) loadResetSeenRef.current = true;
      return;
    }
    if (snap.durationSec < STUB_MAX_SEC) return;
    const progress = Math.min(100, Math.max(0, (getPlaybackPosition() / snap.durationSec) * 100));
    if (progress > progressRef.current) progressRef.current = progress;

    if (lastActionRef.current === "stop") return;

    if (snap.status === "playing" && lastActionRef.current !== "start") {
      void simklScrobble("start", metaId, src.episode, progress, infoRef.current, verifiedOnly);
      lastActionRef.current = "start";
    } else if (snap.status === "paused" && lastActionRef.current === "start") {
      void simklScrobble("pause", metaId, src.episode, progress, infoRef.current, verifiedOnly);
      lastActionRef.current = "pause";
    }
  }, [enabled, metaId, src.episode, snap.status, snap.durationSec, watchedMarkPct]);

  useEffect(() => {
    if (!enabled) return;
    const duration = snap.durationSec;
    if (duration < STUB_MAX_SEC) return;
    // snap ignores clock-only updates, so follow the live clock to keep progress current.
    const track = () => {
      if (key !== lastKeyRef.current) return;
      if (lastActionRef.current !== "start" && lastActionRef.current !== "pause") return;
      const pct = Math.min(100, Math.max(0, (getPlaybackPosition() / duration) * 100));
      if (pct > progressRef.current) progressRef.current = pct;
    };
    track();
    return subscribePlaybackClock(track, true);
  }, [enabled, key, snap.durationSec]);

  useEffect(() => {
    if (!enabled) return;
    return subscribePlaybackCompletion(({ positionSec, durationSec }) => {
      if (
        lastKeyRef.current !== key ||
        !loadResetSeenRef.current ||
        lastActionRef.current === "stop"
      )
        return;
      if (
        snap.durationSec !== durationSec ||
        !isEndPromptCompletion(positionSec, durationSec, configuredPct)
      )
        return;
      lastActionRef.current = "stop";
      confirmWatched(metaId, src.episode, infoRef.current, verifiedOnly, true);
    });
  }, [enabled, key, snap.durationSec, configuredPct, metaId, src.episode, verifiedOnly]);

  useEffect(() => {
    return () => {
      if (lastActionRef.current !== "start" && lastActionRef.current !== "pause") return;
      const a = stopArgsRef.current;
      if (a.snap.durationSec >= STUB_MAX_SEC) {
        const live = (getPlaybackPosition() / a.snap.durationSec) * 100;
        const progress = Math.min(100, Math.max(progressRef.current, live));
        const action = progress >= a.watchedMarkPct ? "stop" : "pause";
        sendBeacon(a.metaId, a.episode, action === "stop" ? 100 : progress, action, a.info);
        if (action === "stop") {
          // Next and Back keep the app running, so write directly instead of waiting for a queue flush.
          confirmWatched(a.metaId, a.episode, a.info, a.verifiedOnly);
        }
        lastActionRef.current = action;
      } else {
        lastActionRef.current = "pause";
      }
    };
  }, []);
}

function sendBeacon(
  metaId: string,
  episode: PlayerSrc["episode"],
  progress: number,
  action: "stop" | "pause",
  info?: ScrobbleInfo,
): void {
  const session = getSession();
  if (!session) return;

  const body = buildBody(metaId, episode, progress, info);
  if (!body) return;

  const url = new URL(`${SIMKL_API_BASE}/scrobble/${action}`);
  url.searchParams.set("client_id", SIMKL_CLIENT_ID);
  url.searchParams.set("app-name", SIMKL_APP_NAME);
  url.searchParams.set("app-version", SIMKL_APP_VERSION);

  try {
    void fetch(url.toString(), {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        "simkl-api-key": SIMKL_CLIENT_ID,
        "User-Agent": SIMKL_USER_AGENT,
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    /* noop */
  }
}
