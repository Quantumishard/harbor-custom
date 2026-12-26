import { useCallback, useEffect, useRef } from "react";
import { MusicCollectionControls } from "@/components/music/music-collection-controls";
import { useMusicConnections } from "@/components/music/music-connections";
import { useMusicNavigate } from "@/components/music/music-navigate";
import { useMusicPlaylistPicker } from "@/components/music/music-playlist-picker";
import { MusicTrackRow } from "@/components/music/music-track-row";
import { CHRISTMAS_PLAYLISTS, type ChristmasPlaylist } from "@/lib/christmas-music";
import { useT } from "@/lib/i18n";
import { requestMusicExplore } from "@/lib/music/navigation";
import { nowPlayingMatches } from "@/lib/music/now-playing-key";
import { hasUsableMusicSource } from "@/lib/music/source-consent";
import { enqueueMusic } from "@/lib/music/player";
import type { MusicTrack } from "@/lib/music/types";
import { useMusicNowPlaying } from "@/lib/music/use-now-playing";
import { useSectionBack } from "@/lib/section-back";
import { useSettings } from "@/lib/settings";
import { useView } from "@/lib/view";
import { useSpooktoberMusicPlayback } from "@/views/spooktober/spooktober-playlist";
import { ChristmasImage } from "./christmas-image";
import "./christmas-music.css";

function useFacts(tracks: MusicTrack[]): { count: string; length: string } {
  const t = useT();
  const minutes = Math.floor(tracks.reduce((sum, track) => sum + track.durationSeconds, 0) / 60);
  return {
    count: t("music.trackCount", { count: tracks.length }),
    length:
      minutes >= 60
        ? t("music.playlist.totalHours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
        : t("music.playlist.totalMinutes", { minutes }),
  };
}

function Covers({ tracks }: { tracks: MusicTrack[] }) {
  return (
    <span className="christmas-mix-covers" aria-hidden="true">
      {tracks.slice(0, 4).map((track) => (
        <span key={track.id}>
          <ChristmasImage src={track.artwork} lazy />
        </span>
      ))}
    </span>
  );
}

function MixCard({ playlist, onOpen }: { playlist: ChristmasPlaylist; onOpen: () => void }) {
  const t = useT();
  const facts = useFacts(playlist.tracks);
  return (
    <li>
      <button
        type="button"
        className="christmas-mix"
        data-christmas-mix={playlist.id}
        onClick={onOpen}
      >
        <Covers tracks={playlist.tracks} />
        <span className="christmas-mix-copy">
          <span className="christmas-mix-title">
            {t(`christmas.playlist.${playlist.id}.title`)}
          </span>
          <span className="christmas-mix-description">
            {t(`christmas.playlist.${playlist.id}.description`)}
          </span>
          <span className="christmas-mix-facts">
            {facts.count} · {facts.length}
          </span>
        </span>
      </button>
    </li>
  );
}

/** The playlists of the Christmas page; a card opens its playlist over the page. */
export function ChristmasMusic({ onOpen }: { onOpen: (playlistId: string) => void }) {
  const t = useT();
  const { settings } = useSettings();
  return (
    <section className="christmas-music" aria-labelledby="christmas-music-title">
      <div className="christmas-music-heading">
        <h3
          id="christmas-music-title"
          className="font-medium tracking-tight text-ink"
          style={{ fontSize: `${Math.round(17 * settings.rowTitleScale)}px` }}
        >
          {t("christmas.music.title")}
        </h3>
        <p>{t("christmas.music.subtitle")}</p>
      </div>
      <ul className="christmas-music-grid">
        {CHRISTMAS_PLAYLISTS.map((playlist) => (
          <MixCard key={playlist.id} playlist={playlist} onOpen={() => onOpen(playlist.id)} />
        ))}
      </ul>
    </section>
  );
}

export function ChristmasPlaylistPage({
  playlistId,
  active,
  onBack,
}: {
  playlistId: string;
  active: boolean;
  onBack: () => void;
}) {
  const t = useT();
  const { setView } = useView();
  const navigate = useMusicNavigate();
  const { play } = useSpooktoberMusicPlayback();
  const { connections, status, openConnections } = useMusicConnections();
  // With no music source on yet, a press asks for one instead of starting a queue that cannot play.
  const start = useCallback(
    (track: MusicTrack, queue: MusicTrack[]) =>
      status === "ready" && !hasUsableMusicSource(connections)
        ? openConnections()
        : play(track, queue),
    [status, connections, openConnections, play],
  );
  const { openPlaylistPicker } = useMusicPlaylistPicker();
  const now = useMusicNowPlaying();
  const heading = useRef<HTMLHeadingElement>(null);
  const tracks = CHRISTMAS_PLAYLISTS.find((playlist) => playlist.id === playlistId)?.tracks ?? [];
  const facts = useFacts(tracks);
  useSectionBack(onBack, active);
  useEffect(() => {
    if (active) heading.current?.focus({ preventScroll: true });
  }, [active, playlistId]);

  return (
    <article
      className="christmas-playlist harbor-scroll"
      aria-labelledby="christmas-playlist-title"
      inert={!active}
    >
      <header className="christmas-playlist-hero">
        <div className="christmas-playlist-intro">
          <p className="christmas-playlist-eyebrow">{t("christmas.playlist.eyebrow")}</p>
          <h1 id="christmas-playlist-title" tabIndex={-1} ref={heading}>
            {t(`christmas.playlist.${playlistId}.title`)}
          </h1>
          <p className="christmas-playlist-description">
            {t(`christmas.playlist.${playlistId}.description`)}
          </p>
          <p className="christmas-playlist-facts">
            <span>{facts.count}</span>
            <span aria-hidden="true">·</span>
            <span>{facts.length}</span>
          </p>
          <MusicCollectionControls tracks={tracks} onPlay={start} />
        </div>
        <Covers tracks={tracks} />
      </header>
      <section className="christmas-playlist-tracks" aria-labelledby="christmas-track-heading">
        <h2 id="christmas-track-heading">{t("music.search.tracks")}</h2>
        <ol className="christmas-playlist-rows">
          {tracks.map((track, index) => {
            const current = nowPlayingMatches(now, track);
            return (
              <li key={track.id}>
                <MusicTrackRow
                  track={track}
                  index={index + 1}
                  onPlay={() => start(track, tracks)}
                  onAddToQueue={() => enqueueMusic(track)}
                  onAddToPlaylist={() => openPlaylistPicker(track)}
                  onGoToArtist={() => navigate.goToArtist(track.artist, track)}
                  onGoToAlbum={() => {
                    setView("music");
                    requestMusicExplore({ kind: "album", track });
                  }}
                  onMoreLikeThis={() => {
                    setView("music");
                    requestMusicExplore({ kind: "similar", track });
                  }}
                  showDuration
                  nowPlaying={current}
                  paused={now.phase === "paused"}
                  loading={current && now.phase === "resolving"}
                />
              </li>
            );
          })}
        </ol>
      </section>
    </article>
  );
}
