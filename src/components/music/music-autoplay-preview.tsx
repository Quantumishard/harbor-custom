import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Sparkles, LoaderCircle, Heart, Ellipsis, Play, GripVertical } from "lucide-react";
import { Poster } from "@/components/poster";
import { useT } from "@/lib/i18n";
import {
  usePlaylistAutoplayPreview,
  usePlaylistAutoplay,
  playlistAutoplayPreviewEligible,
} from "@/lib/music/playlist-autoplay";
import { useMusicPlaybackOrigin } from "@/lib/music/playback-origin";
import { useMusicTransport } from "@/lib/music/transport";
import {
  ensurePlaylistAutoplayPreview,
  playPlaylistRecommendation,
  movePlaylistRecommendation,
  enqueueMusic,
  toggleMusicLiked,
} from "@/lib/music/player";
import { queueTrackKey } from "@/lib/music/queue-order";
import type { MusicTrack } from "@/lib/music/types";
import { useMusicTrackLiked } from "@/lib/music/use-track-liked";
import { requestMusicExplore } from "@/lib/music/navigation";
import { useMusicTrackContextMenu } from "./music-track-menu";
import { MusicPlaylistPickerProvider, useMusicPlaylistPicker } from "./music-playlist-picker";

function RecommendedTrack({
  track,
  dragging,
  dropTarget,
  onGrab,
  onMove,
}: {
  track: MusicTrack;
  dragging: boolean;
  dropTarget: boolean;
  onGrab: (event: PointerEvent<HTMLButtonElement>) => void;
  onMove: (direction: number) => void;
}) {
  const t = useT(),
    liked = useMusicTrackLiked(track),
    { openPlaylistPicker } = useMusicPlaylistPicker();
  const play = () => void playPlaylistRecommendation(track).catch(() => {});
  const artist = () => requestMusicExplore({ kind: "artist", track });
  const menu = useMusicTrackContextMenu(track, {
    onPlay: play,
    onToggleLike: () => toggleMusicLiked(track),
    onAddToQueue: () => enqueueMusic(track),
    onAddToPlaylist: () => openPlaylistPicker(track),
    onGoToArtist: artist,
    onGoToAlbum: track.album ? () => requestMusicExplore({ kind: "album", track }) : undefined,
  });
  return (
    <li
      className="music-autoplay-track"
      onContextMenu={menu.onContextMenu}
      data-menu-open={menu.open || undefined}
      data-recommendation-key={queueTrackKey(track)}
      data-dragging={dragging || undefined}
      data-drop-target={dropTarget || undefined}
    >
      <button
        type="button"
        className="music-autoplay-grip"
        aria-label={t("music.queue.reorder", { title: track.title })}
        title={t("music.queue.reorder", { title: track.title })}
        onPointerDown={onGrab}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          event.stopPropagation();
          onMove(event.key === "ArrowUp" ? -1 : 1);
        }}
      >
        <GripVertical size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="music-autoplay-art relative group"
        aria-label={t("music.playTrack", { title: track.title, artist: track.artist })}
        onClick={play}
      >
        <Poster src={track.artwork} seed={track.id} ratio="square" className="w-full" lazy />
        <span className="music-autoplay-play">
          <Play size={16} fill="currentColor" />
        </span>
      </button>
      <span className="min-w-0 flex-1">
        <button
          type="button"
          className="block w-full text-start truncate font-semibold hover:underline"
          onClick={play}
        >
          {track.title}
        </button>
        <button
          type="button"
          className="block w-full text-start truncate text-ink-muted hover:underline"
          onClick={artist}
        >
          {track.artist}
        </button>
      </span>
      <span className="text-ink-muted shrink-0 music-autoplay-duration">{track.durationLabel}</span>
      <button
        type="button"
        className="music-autoplay-action"
        aria-label={t(liked ? "music.unsaveTrack" : "music.saveTrack")}
        aria-pressed={liked}
        onClick={() => toggleMusicLiked(track)}
      >
        <Heart size={16} fill={liked ? "currentColor" : "none"} />
      </button>
      <button
        type="button"
        className="music-autoplay-action"
        aria-label={t("music.card.moreActions", { title: track.title })}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.onContextMenu}
      >
        <Ellipsis size={18} />
      </button>
      {menu.menu}
    </li>
  );
}

export function MusicAutoplayPreview() {
  const t = useT(),
    preview = usePlaylistAutoplayPreview(),
    enabled = usePlaylistAutoplay(),
    origin = useMusicPlaybackOrigin(),
    { repeat } = useMusicTransport();
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: string; to: string } | null>(null);
  const beginDrag = (event: PointerEvent<HTMLButtonElement>, from: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setDrag({ from, to: from });
    const targetAt = (x: number, y: number) => {
      const row = document
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>("[data-recommendation-key]");
      return row && list.current?.contains(row) ? row.dataset.recommendationKey : undefined;
    };
    const move = (pointer: globalThis.PointerEvent) => {
      if (pointer.pointerId !== event.pointerId) return;
      const to = targetAt(pointer.clientX, pointer.clientY);
      setDrag(to ? { from, to } : { from, to: from });
    };
    const finish = (pointer: globalThis.PointerEvent) => {
      if (pointer.pointerId !== event.pointerId) return;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", finish);
      handle.removeEventListener("pointercancel", finish);
      handle.removeEventListener("lostpointercapture", finish);
      if (pointer.type === "pointerup") {
        const to = targetAt(pointer.clientX, pointer.clientY);
        if (to) movePlaylistRecommendation(from, to);
      }
      setDrag(null);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", finish);
    handle.addEventListener("lostpointercapture", finish);
  };
  useEffect(() => {
    if (playlistAutoplayPreviewEligible(origin, repeat, enabled)) ensurePlaylistAutoplayPreview();
  }, [origin, repeat, enabled]);
  if (!playlistAutoplayPreviewEligible(origin, repeat, enabled) || preview.status === "idle")
    return null;
  return (
    <section className="music-autoplay-preview" aria-label={t("music.autoplay.recommended")}>
      <h3>
        <Sparkles size={15} />
        {t("music.autoplay.recommended")}
      </h3>
      <p>{t("music.autoplay.recommendedHint")}</p>
      {preview.status === "loading" ? (
        <p role="status" className="music-autoplay-loading">
          <LoaderCircle size={15} className="animate-spin" />
          {t("music.autoplay.preparing")}
        </p>
      ) : preview.status === "unavailable" ? (
        <p role="status">{t("music.autoplay.unavailable")}</p>
      ) : (
        <MusicPlaylistPickerProvider>
          <ol ref={list}>
            {preview.tracks.map((track, index) => {
              const key = queueTrackKey(track);
              return (
                <RecommendedTrack
                  key={key}
                  track={track}
                  dragging={drag?.from === key}
                  dropTarget={drag?.to === key && drag.from !== key}
                  onGrab={(event) => beginDrag(event, key)}
                  onMove={(direction) => {
                    const target = preview.tracks[index + direction];
                    if (target) movePlaylistRecommendation(key, queueTrackKey(target));
                  }}
                />
              );
            })}
          </ol>
        </MusicPlaylistPickerProvider>
      )}
    </section>
  );
}
