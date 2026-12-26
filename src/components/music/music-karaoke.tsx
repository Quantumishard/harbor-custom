import { useCallback, useEffect, useRef, useState, type JSX, type KeyboardEvent } from "react";
import { Loader2, MicVocal, X } from "@/components/icons/music-icons";
import { useT } from "@/lib/i18n";
import { MusicGlyph } from "@/components/icons/music-glyph";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { useMusicPlayer, seekMusic } from "@/lib/music/player";
import { lyricIndexAt, loadTrackLyrics, type LyricLine } from "@/lib/music/lyrics";
import { useNeteaseLyricsEnabled } from "@/lib/music/use-lyrics-provider-settings";
import { getLyricOffset, shiftedLyricTime } from "@/lib/music/lyric-offset";
import { applyLyricSync } from "@/lib/music/lyric-sync";
import { useLyricSync } from "@/lib/music/use-lyric-sync";
import { useLyricAutoFollow } from "@/lib/music/use-lyric-auto-follow";
import { useLyricTranslation, visibleLyricTranslation } from "@/lib/music/use-lyric-translation";
import { MusicLyricTranslationControls } from "./music-lyric-translation-controls";
import {
  karaokeLineState,
  karaokeScrollMotion,
  karaokeScrollTop,
} from "@/lib/music/karaoke-scroll";
import "./music-karaoke.css";

const WAIT_MS = 20_000;
const REST = "· · ·";

type KaraokeStatus = "idle" | "loading" | "ready" | "missing";

function sung(lines: LyricLine[]): boolean {
  return lines.some((line) => line.text.trim().length > 0);
}

function scrollHost(from: HTMLElement | null): HTMLElement | null {
  for (let node = from?.parentElement ?? null; node; node = node.parentElement) {
    const flow = window.getComputedStyle(node).overflowY;
    if (flow === "auto" || flow === "scroll") return node;
  }
  return null;
}

export function MusicKaraoke({
  open,
  onClose,
  compact = false,
  queueOpen = false,
  inset,
  onToggleSize,
}: {
  open: boolean;
  onClose: () => void;
  compact?: boolean;
  queueOpen?: boolean;
  inset?: number;
  onToggleSize?: () => void;
}): JSX.Element | null {
  const t = useT();
  const neteaseLyrics = useNeteaseLyricsEnabled();
  const player = useMusicPlayer();
  const reduced = useReducedMotion();
  const track = player.current;
  const shell = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLOListElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const previous = useRef(-1);
  const seen = useRef("");
  const dismiss = useRef(onClose);
  const compactMode = useRef(compact);
  compactMode.current = compact;
  const queueVisible = useRef(queueOpen);
  queueVisible.current = queueOpen;
  const [lines, setLines] = useState<LyricLine[] | null>(null);
  const [loadStatus, setStatus] = useState<KaraokeStatus>("idle");
  const [loadedKey, setLoadedKey] = useState("");
  const key = track ? `${track.connectorId ?? ""}:${track.id ?? ""}:${track.title ?? ""}` : "";
  const status = loadedKey === key ? loadStatus : "loading";
  const offset = getLyricOffset(player.current);
  const [syncPoints] = useLyricSync(track);
  const timed = applyLyricSync(lines ?? [], syncPoints);
  const plain = lines?.[0]?.unsynced === true;
  const translation = useLyricTranslation(track, lines, open && status === "ready");
  const wordClock = shiftedLyricTime(player.currentTime, offset);
  const active =
    status === "ready" && lines
      ? lyricIndexAt(timed, shiftedLyricTime(player.currentTime, offset))
      : -1;
  const follow = useLyricAutoFollow(scroller, key, open && status === "ready" && !plain, () => {
    const view = scroller.current;
    const node = column.current?.children.item(active) as HTMLElement | null;
    if (!view || !node || active < 0) return null;
    return karaokeScrollTop({
      lineTop: node.offsetTop,
      lineHeight: node.offsetHeight,
      viewHeight: view.clientHeight,
      maxScroll: view.scrollHeight - view.clientHeight,
    });
  });

  useEffect(() => {
    dismiss.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || !track) {
      setLines(null);
      setLoadedKey("");
      setStatus("idle");
      return;
    }
    let live = true;
    const controller = new AbortController();
    setLines(null);
    setLoadedKey(key);
    setStatus("loading");
    const bail = window.setTimeout(() => {
      if (!live) return;
      live = false;
      setStatus("missing");
    }, WAIT_MS);
    void loadTrackLyrics(track, controller.signal)
      .then((found) => {
        if (!live) return;
        if (found && found.length > 0 && sung(found)) {
          setLines(found);
          setStatus("ready");
          return;
        }
        setStatus("missing");
      })
      .catch(() => {
        if (live) setStatus("missing");
      })
      .finally(() => window.clearTimeout(bail));
    return () => {
      live = false;
      controller.abort();
      window.clearTimeout(bail);
    };
  }, [open, key, neteaseLyrics]);

  useEffect(() => {
    if (!open) {
      previous.current = -1;
      seen.current = "";
      return;
    }
    const view = scroller.current;
    const list = column.current;
    if (!view || !list || !follow.canFollow()) return;
    const node = active >= 0 ? (list.children.item(active) as HTMLElement | null) : null;
    const from = previous.current;
    const changed = seen.current !== key;
    previous.current = active;
    seen.current = key;
    const behavior = karaokeScrollMotion({
      from,
      to: active,
      trackChanged: changed,
      reducedMotion: reduced,
    });
    const top = node
      ? karaokeScrollTop({
          lineTop: node.offsetTop,
          lineHeight: node.offsetHeight,
          viewHeight: view.clientHeight,
          maxScroll: view.scrollHeight - view.clientHeight,
        })
      : 0;
    view.scrollTo({ top, behavior });
  }, [
    open,
    status,
    active,
    key,
    reduced,
    plain,
    compact,
    follow.paused,
    follow.canFollow,
    translation.lines,
  ]);

  useEffect(() => {
    if (!open || compact) return;
    const host = scrollHost(shell.current);
    if (!host) return;
    const pin = () => {
      const node = shell.current;
      if (node) node.style.transform = host.scrollTop > 0 ? `translateY(${host.scrollTop}px)` : "";
    };
    pin();
    host.addEventListener("scroll", pin, { passive: true });
    return () => {
      host.removeEventListener("scroll", pin);
      if (shell.current) shell.current.style.transform = "";
    };
  }, [open, compact]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => closer.current?.focus());
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        queueVisible.current ||
        (event.target instanceof Element && event.target.closest('[role="menu"]')) ||
        (compactMode.current && !shell.current?.contains(document.activeElement))
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      dismiss.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey, true);
      if (
        opener?.isConnected &&
        (shell.current?.contains(document.activeElement) ||
          document.activeElement === document.body)
      )
        opener.focus({ preventScroll: true });
    };
  }, [open]);

  const trap = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (compact || queueOpen || event.key !== "Tab") return;
      const stops = shell.current?.querySelectorAll<HTMLElement>("button:not([disabled])");
      if (!stops || stops.length === 0) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [compact, queueOpen],
  );

  if (!open) return null;

  const title = track?.title ?? "";
  const artist = track?.artist ?? "";
  const followButton = follow.paused && (
    <button
      type="button"
      className="music-lyrics-follow"
      onClick={follow.resume}
      aria-label={t("Follow lyrics")}
    >
      <MusicGlyph name="lyrics" size={15} aria-hidden="true" />
      <span>{t("Follow lyrics")}</span>
    </button>
  );
  return (
    <div
      ref={shell}
      className={compact ? "music-karaoke music-karaoke-compact" : "music-karaoke"}
      style={!compact && inset !== undefined ? { insetInlineStart: inset } : undefined}
      role="dialog"
      aria-modal={compact || queueOpen ? undefined : true}
      aria-label={t(compact ? "Compact lyrics" : "Lyrics")}
      data-state={status}
      onKeyDown={trap}
    >
      <div className="music-karaoke-head">
        <div className="music-karaoke-track">
          <MicVocal size={18} aria-hidden="true" />
          <div>
            <strong>{title}</strong>
            {artist ? (
              <span>
                {artist}
                {lines?.[0]?.provider === "netease" ? " ? NetEase Cloud Music" : ""}
              </span>
            ) : null}
          </div>
        </div>
        <div className="music-karaoke-actions">
          {compact && followButton}
          {onToggleSize && (
            <button
              type="button"
              className="music-karaoke-close"
              aria-label={t(compact ? "Full-page lyrics" : "Compact lyrics")}
              title={t(compact ? "Full-page lyrics" : "Compact lyrics")}
              onClick={onToggleSize}
            >
              <MusicGlyph
                name={compact ? "fullscreen" : "mini-player"}
                size={18}
                aria-hidden="true"
              />
            </button>
          )}
          <button
            ref={closer}
            type="button"
            className="music-karaoke-close"
            aria-label={t("common.close")}
            title={t("common.close")}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
      {status === "ready" && (
        <div className="music-now-lyric-tools music-karaoke-translation-tools">
          <MusicLyricTranslationControls translation={translation} />
        </div>
      )}
      <div
        className="music-karaoke-scroll"
        ref={scroller}
        tabIndex={0}
        aria-label={t("Lyrics")}
        {...follow.handlers}
      >
        {status === "ready" && plain && (
          <p className="music-karaoke-note">{t("Unsynced lyrics")} · LRCLIB</p>
        )}
        {status === "ready" && lines ? (
          <ol className="music-karaoke-lines" ref={column} data-plain={plain ? "1" : undefined}>
            {lines.map((line, index) => {
              const translated = visibleLyricTranslation(translation.lines?.[index], line.text);
              const subtitle = translated && (
                <span className="music-karaoke-translation" dir="auto" lang={translation.target}>
                  {translated}
                </span>
              );
              return (
                <li key={`${line.at}-${index}`}>
                  {plain ? (
                    <div className="music-karaoke-line" dir="auto">
                      {line.text || "\u00a0"}
                      {subtitle}
                    </div>
                  ) : (
                    <button
                      type="button"
                      dir="auto"
                      className="music-karaoke-line"
                      data-line={karaokeLineState(index, active)}
                      aria-current={index === active ? "true" : undefined}
                      onClick={() => {
                        const line = timed[index];
                        if (line && !line.unsynced) {
                          follow.resume();
                          seekMusic(line.at + offset);
                        }
                      }}
                    >
                      {index === active && timed[index]?.words?.length
                        ? timed[index].words!.map((word, i) => (
                            <span
                              key={i}
                              className="music-lyric-word"
                              data-sung={wordClock >= word.at ? "1" : "0"}
                            >
                              {word.text}
                            </span>
                          ))
                        : line.text.trim() || REST}
                      {subtitle}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="music-karaoke-note" role="status">
            {status === "loading" ? (
              <>
                <Loader2 size={20} className="animate-spin" aria-hidden="true" />
                {t("Finding lyrics")}
              </>
            ) : (
              t("No lyrics for this track")
            )}
          </p>
        )}
      </div>
      {!compact && follow.paused && (
        <div className="music-karaoke-follow-footer">{followButton}</div>
      )}
    </div>
  );
}
