import { isNuvioProviderActive } from "@/lib/nuvio/nuvio-client";
import { useCallback, useEffect, type RefObject } from "react";
import { clearOnePickerCache } from "@/lib/picker-cache";
import {
  clearPlayback,
  readPlayback,
  savePlayback,
  streamMatchesEntry,
} from "@/lib/playback-history";
import type { PlayerBridge, PlayerSnapshot } from "@/lib/player/bridge";
import { useJustCame } from "@/lib/player/just-came";
import { closeLeaveConfirm } from "@/lib/player/leave-confirm";
import { playerLoadIdentity } from "@/lib/player/load-identity";
import { getPlaybackPosition } from "@/lib/player/playback-clock";
import { isPlaybackFinished } from "@/lib/player/playback-end";
import { saveResumeMs } from "@/lib/resume";
import { useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { isAnimePlayback, watchedThreshold } from "@/lib/watched-threshold";
import { exitWindowFullscreenOnPlayerClose } from "@/lib/fullscreen-state";
import type { PartialSyncState } from "@/lib/together/provider";
import { useView, type PlayerSrc, type PlayerStreamRef } from "@/lib/view";
import { MAX_AUTORETRY_ATTEMPTS } from "../player-utils";

const REMEMBER_MIN_SEC = 30;

export function usePlayerExit(params: {
  src: PlayerSrc;
  season: number | undefined;
  episode: number | undefined;
  snap: PlayerSnapshot;
  bridgeRef: RefObject<PlayerBridge | null>;
  liveUrl: string;
  liveStreamRef: PlayerStreamRef | undefined;
  inRoom: boolean;
  isHost: boolean;
  instantPlay: boolean;
  captureExitSnapshot: () => Promise<void>;
  exitPip: () => Promise<void>;
  castActiveRef: RefObject<boolean>;
  stopCast: () => Promise<void>;
  /** True while the host closes the player to move the room to another title. */
  stayInRoomRef?: RefObject<boolean>;
  publishState: (state: PartialSyncState) => void;
  notifyHostLeaving: () => void;
  clearInvite: () => void;
  exitPlayback: () => void;
  openPicker: ReturnType<typeof useView>["openPicker"];
}) {
  const {
    src,
    season,
    episode,
    snap,
    bridgeRef,
    liveUrl,
    liveStreamRef,
    inRoom,
    isHost,
    instantPlay,
    captureExitSnapshot,
    exitPip,
    castActiveRef,
    stopCast,
    publishState,
    notifyHostLeaving,
    clearInvite,
    exitPlayback,
    openPicker,
  } = params;

  const { activeProfile } = useProfiles();
  const { settings } = useSettings();
  const finishRatio = watchedThreshold(settings, isAnimePlayback(src), 85) / 100;
  const justCame = useJustCame(
    playerLoadIdentity(src, src.url, season, episode),
    activeProfile?.id,
    snap.durationSec * finishRatio,
  );

  // The question whether to leave holds the closePlayer of this film, which would note the place
  // of the next one here.
  useEffect(() => closeLeaveConfirm, [src.url]);

  const closePlayer = useCallback(async () => {
    const pos = getPlaybackPosition();
    if (!justCame && Number.isFinite(pos) && pos > 0) {
      // The autosave clears resume on completion; writing it again here would
      // resurrect a finished episode as resumable (and could beat newer
      // progress in ordering). Resume ownership stays with the autosave on a
      // finished close, and only in-progress closes preserve the position.
      if (!isPlaybackFinished(snap, pos, finishRatio)) {
        saveResumeMs(
          src.meta.id,
          pos * 1000,
          season,
          episode,
          undefined,
          undefined,
          undefined,
          activeProfile?.id,
        );
      }
      if (liveStreamRef && pos >= REMEMBER_MIN_SEC) {
        const rememberedUrl = (src.historyUrl ?? liveUrl) || src.url;
        savePlayback(
          src.meta.id,
          { ...liveStreamRef, url: rememberedUrl, title: src.meta.name },
          season,
          episode,
        );
      }
    }
    // Only after the place is kept: somebody else may be there once the picture is taken.
    await captureExitSnapshot();
    await exitPip();
    if (castActiveRef.current) await stopCast().catch(() => {});
    await exitWindowFullscreenOnPlayerClose();
    if (inRoom && isHost && !params.stayInRoomRef?.current) {
      publishState({
        mediaId: null,
        mediaTitle: null,
        episode: null,
        posterUrl: null,
        positionSeconds: 0,
        playing: false,
      });
      notifyHostLeaving();
      clearInvite();
    }
    exitPlayback();
    if (isNuvioProviderActive()) {
      window.dispatchEvent(new CustomEvent("harbor:playback-session-ended"));
    }
  }, [
    captureExitSnapshot,
    finishRatio,
    justCame,
    exitPlayback,
    src.meta.id,
    src.meta.name,
    src.historyUrl,
    season,
    episode,
    inRoom,
    isHost,
    notifyHostLeaving,
    clearInvite,
    publishState,
    exitPip,
    liveStreamRef,
    liveUrl,
    src.url,
    stopCast,
    castActiveRef,
    snap.status,
    snap.durationSec,
    activeProfile?.id,
  ]);

  const onStubEject = useCallback(() => {
    const nextAttempt = (src.attempt ?? 0) + 1;
    if (bridgeRef.current) {
      bridgeRef.current.destroy();
      bridgeRef.current = null;
    }
    if (src.streamRef) {
      const remembered = readPlayback(src.meta.id, season, episode);
      if (remembered && streamMatchesEntry(src.streamRef, remembered)) {
        clearPlayback(src.meta.id, season, episode);
      }
    }
    if (nextAttempt > MAX_AUTORETRY_ATTEMPTS) {
      void closePlayer();
      return;
    }
    if (nextAttempt >= 2) clearOnePickerCache(src.meta, src.episode);
    openPicker(src.meta, src.episode, {
      ...(instantPlay || inRoom ? { autoPlay: true, attempt: nextAttempt } : { autoPlay: false }),
      startPositionMs: src.startPositionMs,
      queueItemId: src.queueItemId,
    });
  }, [
    src.attempt,
    src.meta,
    src.episode,
    src.streamRef,
    src.startPositionMs,
    src.queueItemId,
    season,
    episode,
    openPicker,
    instantPlay,
    inRoom,
    closePlayer,
    bridgeRef,
  ]);

  return { closePlayer, onStubEject };
}
