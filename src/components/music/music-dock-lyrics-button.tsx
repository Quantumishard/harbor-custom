import { useCallback, useEffect, useId, useRef } from "react";
import { MusicGlyph } from "@/components/icons/music-glyph";
import { ChevronUp } from "@/components/icons/music-icons";
import { AnchoredMenu } from "@/components/anchored-menu";
import { useT } from "@/lib/i18n";
import "./music-dock-overflow.css";

export function MusicDockLyricsButton({
  mode,
  menuOpen,
  onMenuOpenChange,
  onSelect,
}: {
  mode: "karaoke" | "compact" | null;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onSelect: (mode: "karaoke" | "compact") => void;
}) {
  const t = useT();
  const anchor = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const item = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => {
    if (item.current?.contains(document.activeElement)) anchor.current?.focus();
    onMenuOpenChange(false);
  }, [onMenuOpenChange]);

  useEffect(() => {
    if (!menuOpen) return;
    const frame = requestAnimationFrame(() => item.current?.focus());
    const resize = () => {
      if (!anchor.current?.getClientRects().length) close();
    };
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [menuOpen, close]);

  useEffect(() => () => onMenuOpenChange(false), [onMenuOpenChange]);

  return (
    <div
      ref={group}
      role="group"
      aria-label={t("Lyrics")}
      className="music-dock-lyrics-split hidden shrink-0 items-center @[700px]:flex"
      data-active={mode !== null || undefined}
    >
      <button
        type="button"
        data-dock-lyrics
        aria-label={t("Lyrics")}
        aria-pressed={mode === "compact"}
        data-music-tooltip=""
        className="music-dock-icon grid h-11 w-10 shrink-0 place-items-center text-ink-muted"
        onClick={() => onSelect("compact")}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onMenuOpenChange(true);
        }}
      >
        <MusicGlyph name="microphone" size={18} aria-hidden="true" />
      </button>
      <button
        ref={anchor}
        type="button"
        data-dock-lyrics-menu
        aria-label={t("Lyrics") + ": " + t("music.quickListen.more")}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? id : undefined}
        data-music-tooltip=""
        className="music-dock-icon music-dock-lyrics-arrow grid h-11 w-5 shrink-0 place-items-center text-ink-muted"
        onClick={() => onMenuOpenChange(!menuOpen)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          event.stopPropagation();
          onMenuOpenChange(true);
        }}
      >
        <ChevronUp size={12} aria-hidden="true" />
      </button>
      <AnchoredMenu anchorRef={group} open={menuOpen} onClose={close} width={208} align="center">
        <div
          id={id}
          role="menu"
          aria-label={t("Lyrics")}
          className="music-dock-overflow-menu animate-menu-in-up"
        >
          <button
            ref={item}
            type="button"
            role="menuitem"
            aria-pressed={mode === "karaoke"}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close();
              } else if (event.key === "Tab") {
                close();
              } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
                event.preventDefault();
              }
            }}
            onClick={() => {
              close();
              onSelect("karaoke");
            }}
          >
            <span aria-hidden="true">
              <MusicGlyph name="fullscreen" size={17} />
            </span>
            <span>{t("Full-page lyrics")}</span>
          </button>
        </div>
      </AnchoredMenu>
    </div>
  );
}
