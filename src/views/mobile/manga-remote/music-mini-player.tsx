import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  ListMusic,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import type { RemoteMusicState, RemoteCommand } from "@/lib/remote/protocol";

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function MusicMiniPlayer({
  music,
  connected,
  send,
  onClose,
}: {
  music: RemoteMusicState;
  connected: boolean;
  send: (cmd: RemoteCommand) => boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const disabled = !connected || music.phase === "resolving";
  const playing = music.phase === "playing";
  const duration = Math.max(0, music.durationSec || 0);
  const btn =
    "grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink disabled:opacity-40 active:scale-95";
  return (
    <section
      aria-label={t("Music mini-player")}
      className="rounded-2xl bg-elevated/95 px-3 py-2 shadow-xl ring-1 ring-edge-soft/50"
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold text-ink-muted">{t("Music mini-player")}</span>
        <button
          type="button"
          aria-label={t("Collapse music mini-player")}
          onClick={onClose}
          className="grid h-8 w-8 place-items-center rounded-full text-ink-muted"
        >
          <X size={17} />
        </button>
      </div>
      <div className="flex items-center gap-1">
        <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-raised text-ink-muted">
          {music.artwork ? (
            <img
              src={music.artwork}
              alt=""
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <Music2 size={20} />
          )}
        </div>
        <button
          type="button"
          className="min-w-0 flex-1 text-start"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          <span className="block truncate text-sm font-semibold">{music.title}</span>
          <span className="block truncate text-xs text-ink-muted">{music.artist}</span>
        </button>
        <button
          type="button"
          aria-label={t("Previous track")}
          disabled={disabled}
          className={btn}
          onClick={() => send({ action: "musicPrevious" })}
        >
          <SkipBack size={17} />
        </button>
        <button
          type="button"
          aria-label={playing ? t("Pause music") : t("Play music")}
          disabled={disabled}
          className={btn + " bg-accent text-canvas"}
          onClick={() => send({ action: "musicToggle" })}
        >
          {playing ? <Pause size={19} /> : <Play size={19} />}
        </button>
        <button
          type="button"
          aria-label={t("Next track")}
          disabled={disabled}
          className={btn}
          onClick={() => send({ action: "musicNext" })}
        >
          <SkipForward size={17} />
        </button>
        <button
          type="button"
          aria-label={t("Music controls")}
          aria-expanded={expanded}
          className="grid h-9 w-7 shrink-0 place-items-center text-ink-muted"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 pt-2">
          <input
            type="range"
            aria-label={t("Music position")}
            min={0}
            max={duration || 1}
            step={1}
            value={Math.min(duration, music.positionSec)}
            disabled={disabled || !duration}
            onChange={(e) => send({ action: "musicSeek", positionSec: +e.target.value })}
            className="w-full accent-accent"
          />
          <div className="flex justify-between text-xs tabular-nums text-ink-muted">
            <span>{clock(music.positionSec)}</span>
            <span>{clock(duration)}</span>
          </div>
          <div className="flex items-center gap-3">
            <Volume2 size={18} className="shrink-0 text-ink-muted" />
            <input
              type="range"
              aria-label={t("Music volume")}
              min={0}
              max={music.maxVolume}
              step={0.01}
              value={music.volume}
              disabled={!connected}
              onChange={(e) => send({ action: "musicVolume", volume: +e.target.value })}
              className="min-w-0 flex-1 accent-accent"
            />
            <button
              type="button"
              className={btn}
              aria-label={t("Music queue")}
              aria-expanded={queueOpen}
              onClick={() => setQueueOpen(!queueOpen)}
            >
              <ListMusic size={19} />
            </button>
          </div>
          {queueOpen && (
            <div
              aria-label={t("Music queue")}
              role="list"
              className="max-h-36 overflow-y-auto overscroll-contain"
            >
              {music.queue.map((track) => (
                <button
                  type="button"
                  key={track.index}
                  disabled={disabled}
                  aria-current={track.index === music.queueIndex ? "true" : undefined}
                  aria-label={t("Play {title}", { title: track.title })}
                  onClick={() =>
                    send({ action: "musicQueuePlay", index: track.index, id: track.id })
                  }
                  className={`flex w-full flex-col rounded-lg px-2 py-1.5 text-start disabled:opacity-50 ${track.index === music.queueIndex ? "bg-accent/15 text-accent" : "text-ink"}`}
                >
                  <span className="w-full truncate text-xs font-semibold">{track.title}</span>
                  <span className="w-full truncate text-[11px] text-ink-muted">{track.artist}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
