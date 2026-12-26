import { soundMeterAvailable } from "@/lib/music/phone-limits";
import { trackViewportBottom } from "@/lib/viewport-bottom";
import {
  musicDockCanAutoHide,
  musicDockHasInteraction,
  MUSIC_DOCK_AUTO_HIDE_MS,
  MUSIC_DOCK_REVEAL_ZONE_PX,
  useMusicDockAutoHide,
} from "@/lib/music/dock-auto-hide";
import { isMusicLiked } from "@/lib/music/liked";
import { pushBackHandler } from "@/lib/back-intercept";
import { useModalExit } from "@/components/modal-shell";
import { artistCreditParts } from "@/lib/music/search-artists";
import { MusicArtistLink } from "./music-artist-link";
import { useRecordingProfile } from "@/lib/music/use-recording-profile";
import {
  useEffect,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from "react";
import { MusicGlyph } from "@/components/icons/music-glyph";
import { MusicQueue, cycleMusicRepeat, toggleMusicShuffle, useMusicTransport } from "./music-queue";
import { Poster } from "@/components/poster";
import { CastIcon } from "@/components/player/cast-icon";
import { Slider } from "@/components/slider";
import { useT } from "@/lib/i18n";
import {
  clearMusicError,
  closeMusicPlayer,
  getMusicState,
  isMusicVideoActive,
  nextMusic,
  previousMusic,
  playMusic,
  seekMusic,
  setMusicVolume,
  toggleMusicLiked,
  toggleMusicPlayback,
  useMusicPlayer,
} from "@/lib/music/player";
import { useView } from "@/lib/view";
import { useSettings } from "@/lib/settings";
import { MusicSourcePicker } from "./music-source-picker";
import { requestMusicConnection } from "./music-connections";
import { MusicServiceLogo } from "./music-service-logo";
import { MusicQualityBadge } from "./music-quality-badge";
import { useMusicTrackContextMenu } from "./music-track-menu";
import { useMusicDockLayout } from "@/lib/music/dock-layout";
import { MusicDockVisualizer } from "./music-dock-visualizer";
import { MusicLikeButton } from "./music-like-button";
import { MusicMikuVisualizer } from "./music-miku-visualizer";
import { MusicGifVisualizer } from "./music-gif-visualizer";
import { MusicDockOverflow, type MusicDockAction } from "./music-dock-overflow";
import { MusicDockTooltip } from "./music-dock-tooltip";
import { getMusicPlaybackOrigin, musicTitleTarget } from "@/lib/music/playback-origin";
import { requestMusicPlaylist } from "@/lib/music/navigation";
import { MusicNowPlaying } from "./music-now-playing";
import { MusicKaraoke } from "./music-karaoke";
import { MusicDockLyricsButton } from "./music-dock-lyrics-button";
import { useMusicAppearance, useMusicArtworkColor } from "@/lib/music/appearance";
import { requestMusicExplore, requestMusicPanel } from "@/lib/music/navigation";
import type { MusicExploreRequest } from "@/lib/music/navigation";
import type { MusicAlbumRef, MusicArtistRef, MusicTrack } from "@/lib/music/types";
import { musicSourceName } from "@/lib/music/recovery";
import { musicVolumeCeiling, useMusicAudioSettings } from "@/lib/music/audio-settings";
import { getMusicSpeakerState, subscribeMusicSpeakerState } from "@/lib/music/casting";
import "./music-dock.css";

const onPhone = () => document.documentElement.hasAttribute("data-harbor-phone-nav");
const DOCK_HEIGHT = 76;
const TAB_HEIGHT = 48;
const SKIP_AFTER_SECONDS = 20;
const SETTLE_MS = 1200;

const MUSIC_TIME_FONT = {
  fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
} as const;

const ICON_BUTTON =
  "music-dock-icon grid h-11 w-11 shrink-0 place-items-center text-ink-muted transition-colors duration-200 ease-out";
const ICON_BUTTON_ON = `${ICON_BUTTON} music-dock-icon-on`;

function timeLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function approachThumb(event: PointerEvent<HTMLElement>, fraction: number) {
  if (event.pointerType !== "mouse") return;
  const element = event.currentTarget;
  const rect = element.getBoundingClientRect();
  const rtl = getComputedStyle(element).direction === "rtl";
  const x = rect.left + rect.width * (rtl ? 1 - fraction : fraction);
  const y = rect.top + rect.height / 2;
  const proximity = Math.max(0, 1 - Math.hypot(event.clientX - x, event.clientY - y) / 56);
  element.style.setProperty("--dock-thumb-approach", proximity.toFixed(3));
}

function useDockInset(
  ref: RefObject<HTMLElement | null>,
  visible: boolean,
  collapsed: boolean,
  gamesActive: boolean,
): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const dock = ref.current;
    const root = dock?.parentElement;
    if (!dock || !root || !visible) return;
    let sizeObserver: ResizeObserver | null = null;
    let observed: HTMLElement | null | undefined;
    const attach = () => {
      let rail: HTMLElement | null = null;
      for (const child of Array.from(root.children)) {
        if (child === dock) break;
        if (child instanceof HTMLElement && child.tagName === "ASIDE") rail = child;
      }
      // Games swaps navigation in one reserved column. Themes without a main
      // sidebar keep their normal full-width player, including on leaving Games.
      const gamesRail =
        gamesActive && rail
          ? root.querySelector<HTMLElement>(".games-workspace .games-library-sidebar")
          : null;
      const measured = gamesRail ?? rail;
      if (observed === measured) return;
      observed = measured;
      sizeObserver?.disconnect();
      sizeObserver = null;
      if (!measured) {
        setInset(0);
        return;
      }
      // A rail the theme takes out of flow reserves no width, so the dock stays full bleed.
      const apply = () => {
        const position = getComputedStyle(measured).position;
        const outOfFlow = position === "fixed" || position === "absolute";
        setInset(gamesActive && rail ? measured.offsetWidth : outOfFlow ? 0 : measured.offsetWidth);
      };
      apply();
      sizeObserver = new ResizeObserver(apply);
      sizeObserver.observe(measured);
    };
    attach();
    const treeObserver = new MutationObserver(attach);
    treeObserver.observe(root, { childList: true, subtree: gamesActive });
    return () => {
      treeObserver.disconnect();
      sizeObserver?.disconnect();
    };
  }, [ref, visible, collapsed, gamesActive]);
  return inset;
}

export function MusicDock() {
  const t = useT();
  const player = useMusicPlayer();
  const speaker = useSyncExternalStore(
    subscribeMusicSpeakerState,
    getMusicSpeakerState,
    getMusicSpeakerState,
  );
  const transport = useMusicTransport();
  useMusicAudioSettings();
  const { topKind, setView, chromeHidden } = useView();
  const dockRef = useRef<HTMLElement | null>(null);
  const sourceButton = useRef<HTMLButtonElement | null>(null);
  const [skipIn, setSkipIn] = useState<number | null>(null);
  const [stayed, setStayed] = useState("");
  const [queueOpen, setQueueOpen] = useState(false);
  const live = player.current?.connectorId === "radio";
  const [showNowPlaying, setExpanded] = useState(false);
  const expanded = !live && showNowPlaying;
  const [lyricsMode, setLyricsMode] = useState<"karaoke" | "compact" | null>(null);
  const closeLyrics = useCallback(() => setLyricsMode(null), []);
  const [lyricsMenuOpen, setLyricsMenuOpen] = useState(false);
  const [dockEntered, setDockEntered] = useState(false);
  useEffect(() => {
    if (expanded) setDockEntered(true);
  }, [expanded]);
  useEffect(() => {
    if (lyricsMode) setDockEntered(true);
  }, [lyricsMode]);
  const [collapsed, setCollapsed] = useState(false);
  const [autoHidden, setAutoHidden] = useState(false);
  const autoHideTimer = useRef<number | null>(null);
  const dockPointer = useRef<{ x: number; y: number } | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeSource = useCallback(() => setSourceOpen(false), []);
  useEffect(() => {
    const recover = () => {
      setQueueOpen(false);
      setSourceOpen(true);
      setLyricsMode(null);
    };
    window.addEventListener("harbor:music-playback-source-required", recover);
    return () => window.removeEventListener("harbor:music-playback-source-required", recover);
  }, []);
  const closeExpanded = useCallback(() => setExpanded(false), []);
  const nowExit = useModalExit(closeExpanded, expanded);
  // Playback ticks must not restart the exit timer and strand the dock off-screen.
  const collapseDock = useCallback(() => setCollapsed(true), []);
  const expandDock = useCallback(() => setCollapsed(false), []);
  const collapseExit = useModalExit(collapseDock, !collapsed);
  useEffect(() => trackViewportBottom(), []);
  const reopenAfterBack = useRef(false);
  const backRestore = useRef<(() => void) | null>(null);
  const armExpandRestore = useCallback(() => {
    backRestore.current?.();
    backRestore.current = pushBackHandler(() => {
      backRestore.current?.();
      backRestore.current = null;
      reopenAfterBack.current = true;
      return false;
    });
  }, []);
  useEffect(
    () => () => {
      backRestore.current?.();
      backRestore.current = null;
    },
    [],
  );
  useEffect(() => {
    setLyricsMode((mode) => (mode === "karaoke" ? null : mode));
    if (reopenAfterBack.current) {
      reopenAfterBack.current = false;
      setLyricsMode(null);
      setExpanded(true);
      return;
    }
    setExpanded(false);
  }, [topKind]);
  const { settings: dockSettings } = useSettings();
  const appearance = useMusicAppearance();
  const layout = useMusicDockLayout();
  const dockParts = live
    ? {
        ...layout,
        shuffle: false,
        repeat: false,
        source: false,
        lyrics: false,
        like: false,
        time: false,
        cast: false,
        download: false,
        queue: false,
      }
    : layout;
  useEffect(() => {
    if (!live) return;
    setExpanded(false);
    setQueueOpen(false);
    setLyricsMode(null);
    setSourceOpen(false);
  }, [live]);
  const toggleLyrics = useCallback((mode: "karaoke" | "compact") => {
    setLyricsMenuOpen(false);
    setSourceOpen(false);
    setExpanded(false);
    setLyricsMode((open) => (open === mode ? null : mode));
  }, []);
  const toggleLyricSize = useCallback(() => {
    setLyricsMode((mode) => (mode === "compact" ? "karaoke" : "compact"));
  }, []);

  useEffect(() => {
    if (lyricsMode !== "karaoke") return;
    const dock = dockRef.current;
    const obscured = [...(dock?.parentElement?.children ?? [])].filter(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        node !== dock &&
        (node.tagName === "MAIN" ||
          (node.tagName !== "ASIDE" && Boolean(node.querySelector("main")))),
    );
    const wasInert = obscured.map((node) => node.inert);
    obscured.forEach((node) => {
      node.inert = true;
    });
    return () => {
      obscured.forEach((node, index) => {
        node.inert = wasInert[index];
      });
    };
  }, [lyricsMode]);
  useEffect(() => {
    if (!queueOpen && lyricsMode !== "karaoke") return;
    return pushBackHandler(() => {
      if (queueOpen) setQueueOpen(false);
      else closeLyrics();
      return true;
    });
  }, [queueOpen, lyricsMode, closeLyrics]);
  // Global Back/Escape is intercepted before a portal menu receives its key event.
  // The most recently opened menu must dismiss before the full karaoke surface.
  useEffect(() => {
    if (!lyricsMenuOpen) return;
    return pushBackHandler(() => {
      setLyricsMenuOpen(false);
      dockRef.current?.querySelector<HTMLButtonElement>("[data-dock-lyrics-menu]")?.focus();
      return true;
    });
  }, [lyricsMenuOpen]);
  const autoHideEnabled = useMusicDockAutoHide();
  const { profile: recording, display } = useRecordingProfile(player.current, !live);
  const artworkColor = useMusicArtworkColor(display?.artwork, appearance.artworkColors);
  const [scrub, setScrub] = useState<number | null>(null);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const audibleVolume = useRef(player.volume > 0 ? player.volume : 0.82);
  useEffect(() => {
    if (player.volume > 0) audibleVolume.current = player.volume;
  }, [player.volume]);

  const current = player.current;
  const volumeCeiling = musicVolumeCeiling(current?.connectorId);
  const [ceilingShift, setCeilingShift] = useState(false);
  const lastCeiling = useRef(volumeCeiling);
  useEffect(() => {
    if (lastCeiling.current === volumeCeiling) return;
    lastCeiling.current = volumeCeiling;
    setCeilingShift(true);
    const timer = window.setTimeout(() => setCeilingShift(false), 340);
    return () => window.clearTimeout(timer);
  }, [volumeCeiling]);
  const openPlayer = () => {
    setQueueOpen(false);
    setLyricsMode(null);
    setExpanded((open) => !open);
  };
  const closePlayer = () => {
    setClosing(true);
    void closeMusicPlayer()
      .then(() => {
        setSourceOpen(false);
        setLyricsMode(null);
        setQueueOpen(false);
        setExpanded(false);
      })
      .catch(() => {})
      .finally(() => setClosing(false));
  };
  // Mirrors the secondary controls so a narrow dock loses none of them, only their icons.
  const overflowActions = (): MusicDockAction[] => {
    const out: MusicDockAction[] = [];
    if (dockParts.lyrics)
      out.push({
        id: "lyrics",
        label: t("Lyrics"),
        icon: <MusicGlyph name="microphone" size={17} />,
        run: () => toggleLyrics("compact"),
        active: lyricsMode === "compact",
      });
    if (dockParts.queue)
      out.push({
        id: "queue",
        label: t("music.transport.openQueue"),
        icon: <MusicGlyph name="queue" size={17} />,
        run: openQueue,
        active: queueOpen,
      });
    if (dockParts.like)
      out.push({
        id: "like",
        label: t(liked ? "music.unsaveTrack" : "music.saveTrack"),
        icon: <MusicGlyph name={liked ? "heart-filled" : "heart"} size={17} />,
        run: () => toggleMusicLiked(),
        active: liked,
      });
    if (dockParts.source)
      out.push({
        id: "source",
        label: t("music.source.another"),
        icon: (
          <MusicServiceLogo
            source={current?.connectorId ?? ""}
            itemId={current?.id ?? ""}
            size={17}
          />
        ),
        run: changeSource,
      });
    if (dockParts.cast || speaker.active)
      out.push({
        id: "cast",
        label: t("music.cast.title"),
        icon: <MusicGlyph name="speaker" size={17} />,
        run: openSpeakers,
        active: speaker.active,
      });
    if (dockParts.audio)
      out.push({
        id: "audio",
        label: t("music.audio.title"),
        icon: <MusicGlyph name="audio-settings" size={17} />,
        run: openAudio,
      });
    // The phone's bar has no close button of its own.
    if (onPhone())
      out.push({
        id: "close",
        label: t("music.player.close"),
        icon: <MusicGlyph name="close" size={17} />,
        run: closePlayer,
        disabled: closing,
      });
    return out;
  };

  useEffect(() => {
    draggingRef.current = false;
    setDragging(false);
    setScrub(null);
  }, [current?.id]);
  const visible = Boolean(current) && topKind !== "player" && topKind !== "picker";
  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute(
      "data-music-player-open",
      visible && (expanded || lyricsMode === "karaoke"),
    );
    return () => root.removeAttribute("data-music-player-open");
  }, [visible, expanded, lyricsMode]);
  const measuredInset = useDockInset(dockRef, visible, collapsed, topKind === "games");
  // Readers hide the navigation without removing its layout column. Their
  // fixed full-window surface must not inherit that invisible sidebar width.
  const inset = chromeHidden ? 0 : measuredInset;
  const stuckError = player.error && !player.error.startsWith("music.cast.") ? player.error : null;
  const stuckKey = `${player.current?.connectorId ?? ""}:${player.current?.id ?? ""}`;
  const hasNext = !live && player.queueIndex >= 0 && player.queueIndex < player.queue.length - 1;
  const autoHideAllowed = musicDockCanAutoHide({
    enabled: autoHideEnabled,
    visible,
    collapsed,
    expanded,
    lyricsOpen: lyricsMode !== null || lyricsMenuOpen,
    queueOpen,
    sourceOpen,
    dragging,
    closing,
    error: Boolean(player.error),
  });
  const cancelAutoHide = useCallback(() => {
    if (autoHideTimer.current !== null) {
      window.clearTimeout(autoHideTimer.current);
      autoHideTimer.current = null;
    }
  }, []);
  const showAutoHiddenDock = useCallback(() => {
    cancelAutoHide();
    setAutoHidden(false);
  }, [cancelAutoHide]);
  const scheduleAutoHide = useCallback(() => {
    cancelAutoHide();
    if (!autoHideAllowed || musicDockHasInteraction(dockRef.current, dockPointer.current)) return;
    autoHideTimer.current = window.setTimeout(() => {
      autoHideTimer.current = null;
      if (!musicDockHasInteraction(dockRef.current, dockPointer.current)) {
        setAutoHidden(true);
      }
    }, MUSIC_DOCK_AUTO_HIDE_MS);
  }, [autoHideAllowed, cancelAutoHide]);
  useEffect(() => {
    if (!autoHideAllowed) {
      cancelAutoHide();
      setAutoHidden(false);
      return;
    }
    if (!autoHidden) scheduleAutoHide();
    return cancelAutoHide;
  }, [autoHideAllowed, autoHidden, scheduleAutoHide, cancelAutoHide]);
  useEffect(() => () => cancelAutoHide(), [cancelAutoHide]);
  useEffect(() => {
    if (!stuckError || !hasNext || stayed === stuckKey) {
      setSkipIn(null);
      return;
    }
    setSkipIn(SKIP_AFTER_SECONDS);
    const timer = window.setInterval(() => {
      setSkipIn((left) => {
        if (left === null) return null;
        if (left > 1) return left - 1;
        window.clearInterval(timer);
        nextMusic();
        return null;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stuckError, hasNext, stuckKey, stayed]);
  const attachVolumeWheel = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return;
    const adjust = (event: WheelEvent) => {
      if (event.ctrlKey || !(event.deltaY || event.deltaX)) return;
      event.preventDefault();
      event.stopPropagation();
      setMusicVolume(getMusicState().volume - Math.sign(event.deltaY || event.deltaX) * 0.05);
    };
    node.addEventListener("wheel", adjust, { passive: false });
    return () => node.removeEventListener("wheel", adjust);
  }, []);

  useEffect(() => {
    if (topKind !== "player") return;
    if (getMusicState().phase === "playing") toggleMusicPlayback();
  }, [topKind]);

  useEffect(() => {
    const root = document.documentElement;
    if (visible) {
      root.dataset.musicDockActive = "on";
      const fallback = collapsed ? TAB_HEIGHT : DOCK_HEIGHT;
      const publish = (height: number) => {
        root.style.setProperty(
          "--harbor-music-dock",
          `${autoHidden ? 0 : Math.max(0, Math.round(height))}px`,
        );
        // Minimised, the tab floats over the page instead of shortening it.
        root.style.setProperty(
          "--harbor-dock-gap",
          `calc(${collapsed || autoHidden ? "" : "var(--harbor-music-dock, 0px) + "}var(--harbor-viewport-bottom, 0px) + var(--harbor-phone-nav-height, 0px))`,
        );
      };
      publish(fallback);
      const node = dockRef.current;
      if (node) {
        publish(node.getBoundingClientRect().height || fallback);
        const observer = new ResizeObserver((entries) => {
          // The panel boundary includes the dock's top border, not just its content box.
          const measured =
            entries[0]?.borderBoxSize?.[0]?.blockSize ?? node.getBoundingClientRect().height;
          publish(measured || fallback);
        });
        observer.observe(node);
        return () => {
          observer.disconnect();
          delete root.dataset.musicDockActive;
          root.style.removeProperty("--harbor-music-dock");
          root.style.removeProperty("--harbor-dock-gap");
        };
      }
    } else {
      setQueueOpen(false);
      setExpanded(false);
      setCollapsed(false);
      setLyricsMode(null);
      setLyricsMenuOpen(false);
      delete root.dataset.musicDockActive;
      root.style.removeProperty("--harbor-music-dock");
      root.style.removeProperty("--harbor-dock-gap");
    }
    return () => {
      delete root.dataset.musicDockActive;
      root.style.removeProperty("--harbor-music-dock");
      root.style.removeProperty("--harbor-dock-gap");
    };
  }, [visible, collapsed, autoHidden]);

  useEffect(() => {
    if (scrub === null || dragging) return;
    if (Math.abs(player.currentTime - scrub) < 1.5) {
      setScrub(null);
      return;
    }
    const id = window.setTimeout(() => setScrub(null), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [scrub, dragging, player.currentTime]);

  const artMenu = useMusicTrackContextMenu(display, {
    onGoToArtist: () => {
      if (!display) return;
      setLyricsMode((mode) => (mode === "karaoke" ? null : mode));
      setExpanded(false);
      setView("music");
      requestMusicExplore({ kind: "artist", track: display });
    },
    onGoToAlbum: () => {
      if (!display) return;
      setLyricsMode((mode) => (mode === "karaoke" ? null : mode));
      setExpanded(false);
      setView("music");
      requestMusicExplore({ kind: "album", track: display, album: recording?.album });
    },
    onMoreLikeThis: () => {
      if (!display) return;
      setLyricsMode((mode) => (mode === "karaoke" ? null : mode));
      setExpanded(false);
      setView("music");
      requestMusicExplore({ kind: "similar", track: display });
    },
  });

  // These callbacks feed a memoised Now Playing window: a new identity on every playback tick
  // would re-render the whole panel, so the catalog identity it needs is read from a ref. They are
  // hooks, and must therefore stay above the early return: closing the player skips the rest of
  // this body, and a render that reaches fewer hooks than the previous one is a React crash.
  const exploreTarget = useRef<{ track?: MusicTrack | null; album?: MusicAlbumRef }>({
    track: null,
  });
  exploreTarget.current = { track: display, album: recording?.album };
  const exploreFromDock = useCallback(
    (kind: MusicExploreRequest["kind"], artist?: MusicArtistRef, track?: MusicTrack) => {
      const target = track ?? exploreTarget.current.track;
      if (!target) return;
      armExpandRestore();
      setExpanded(false);
      setView("music");
      requestMusicExplore({
        kind,
        track: target,
        album: track ? undefined : exploreTarget.current.album,
        artist,
      });
    },
    [armExpandRestore, setView],
  );
  const changeSource = useCallback(() => {
    setLyricsMode(null);
    setQueueOpen(false);
    setSourceOpen((open) => !open);
  }, []);
  const openSpeakers = useCallback(() => {
    setLyricsMode(null);
    setExpanded(false);
    setView("music");
    requestMusicPanel("__speakers");
  }, [setView]);
  const openAudio = useCallback(() => {
    setLyricsMode(null);
    setExpanded(false);
    setView("music");
    requestMusicPanel("__audio");
  }, [setView]);
  const openQueue = useCallback(() => {
    setLyricsMenuOpen(false);
    setSourceOpen(false);
    setExpanded(false);
    setQueueOpen((open) => !open);
  }, []);

  if (!visible || !current || !display) return null;

  const playing = player.phase === "playing";
  const resolving = player.phase === "resolving";
  const playLabel = t(playing ? (live ? "music.broadcast.stop" : "music.pause") : "music.play");
  const playIcon =
    playing && live ? (
      <span aria-hidden className="size-3 rounded-[2px] bg-current" />
    ) : (
      <MusicGlyph name={playing ? "pause" : "play"} size={collapsed ? 15 : 20} aria-hidden="true" />
    );
  const liked = isMusicLiked(player.likedIds, current);
  const duration = Math.max(player.duration || current.durationSeconds || 0, 1);
  const position = Math.max(0, Math.min(scrub ?? player.currentTime, duration));
  const percent = `${(position / duration) * 100}%`;

  const commitScrub = (value: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    seekMusic(value);
  };

  const onPointerUp = (event: PointerEvent<HTMLInputElement>) => {
    commitScrub(Number(event.currentTarget.value));
  };

  const cancelScrub = () => {
    draggingRef.current = false;
    setDragging(false);
    setScrub(null);
  };

  const repeatLabel =
    transport.repeat === "one"
      ? t("music.transport.repeatOne")
      : transport.repeat === "all"
        ? t("music.transport.repeatAll")
        : t("music.transport.repeat");

  if (collapsed) {
    return (
      <aside
        key="music-dock-tab"
        ref={dockRef}
        data-music-dock
        data-music-dock-tab
        data-art-colors={artworkColor ? "on" : undefined}
        aria-label={t("music.player")}
        style={
          {
            insetInlineStart: inset,
            insetInlineEnd: 0,
            height: TAB_HEIGHT,
            bottom: "var(--harbor-viewport-bottom, 0px)",
            ...(artworkColor
              ? { "--music-art-accent": artworkColor.color, "--music-art-ink": artworkColor.ink }
              : {}),
          } as CSSProperties
        }
        className="pointer-events-none fixed bottom-0 z-[120] flex items-end"
      >
        <div className="music-dock-tab pointer-events-auto">
          <span hidden={live} className="music-dock-tab-line" aria-hidden="true">
            <span style={{ inlineSize: `${(position / duration) * 100}%` }} />
          </span>
          <button
            type="button"
            onClick={() => expandDock()}
            aria-label={t("music.dock.show")}
            data-music-tooltip=""
            className="music-dock-tab-chev"
          >
            <MusicGlyph name="expand" size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => expandDock()}
            className="music-dock-tab-open"
          >
            <span className="music-dock-tab-art">
              <Poster
                src={display.artwork}
                seed={`track:${current.connectorId ?? ""}:${current.sourceId ?? current.id}`}
                ratio="square"
                className="w-full [--poster-radius:0px]"
              />
            </span>
            <span className="music-dock-tab-copy">
              <span className="music-dock-tab-title">{display.title}</span>
              <span className="music-dock-tab-artist">
                {live ? t("music.radio.live") : display.artist}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => previousMusic()}
            aria-label={t("music.previous")}
            data-music-tooltip=""
            className={live ? "hidden" : "music-dock-tab-skip"}
          >
            <MusicGlyph name="previous" size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggleMusicPlayback}
            aria-label={playLabel}
            data-music-tooltip=""
            className="music-dock-tab-play"
          >
            {playIcon}
          </button>
          <button
            type="button"
            onClick={() => nextMusic()}
            aria-label={t("music.next")}
            data-music-tooltip=""
            className={live ? "hidden" : "music-dock-tab-skip"}
          >
            <MusicGlyph name="next" size={17} aria-hidden="true" />
          </button>
        </div>
        <MusicDockTooltip dockRef={dockRef} />
      </aside>
    );
  }

  return (
    <>
      {autoHidden && (
        <div
          aria-hidden="true"
          data-music-dock-reveal
          className="music-dock-reveal-zone"
          style={{
            insetInlineStart: inset,
            insetInlineEnd: 0,
            height: MUSIC_DOCK_REVEAL_ZONE_PX,
            bottom: "var(--harbor-viewport-bottom, 0px)",
          }}
          onPointerEnter={showAutoHiddenDock}
          onPointerMove={showAutoHiddenDock}
        />
      )}
      <aside
        key="music-dock-bar"
        ref={dockRef}
        data-music-dock
        data-auto-hidden={autoHidden || undefined}
        data-expanded={expanded || undefined}
        data-lyrics-open={lyricsMode ?? undefined}
        data-queue-open={queueOpen || undefined}
        data-lyrics-shortcuts={dockParts.lyrics || undefined}
        data-entering={!dockEntered || undefined}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget && event.animationName === "music-dock-bar-in")
            setDockEntered(true);
        }}
        data-closing={collapseExit.closing || undefined}
        data-art-colors={artworkColor ? "on" : undefined}
        onPointerEnter={(event) => {
          dockPointer.current = { x: event.clientX, y: event.clientY };
          showAutoHiddenDock();
        }}
        onPointerMove={(event) => {
          dockPointer.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerLeave={() => {
          dockPointer.current = null;
          scheduleAutoHide();
        }}
        onFocusCapture={showAutoHiddenDock}
        onBlurCapture={() => {
          window.setTimeout(scheduleAutoHide, 0);
        }}
        role={expanded ? "dialog" : undefined}

        aria-label={t(expanded ? "music.now.title" : "music.player")}
        style={
          {
            insetInlineStart: inset,
            insetInlineEnd: 0,
            height: DOCK_HEIGHT,
            bottom: "var(--harbor-viewport-bottom, 0px)",
            ...(artworkColor
              ? { "--music-art-accent": artworkColor.color, "--music-art-ink": artworkColor.ink }
              : {}),
          } as CSSProperties
        }
        className="music-dock-auto-hide fixed bottom-0 z-[120] border-t border-edge bg-canvas text-ink"
      >
        {appearance.gifVisualizer && appearance.gifId
          ? !expanded && <MusicGifVisualizer track={current} playing={player.phase === "playing"} />
          : appearance.mikuVisualizer && (
              <div className="@container absolute inset-x-0 top-0">
                <MusicMikuVisualizer
                  track={current}
                  playing={player.phase === "playing"}
                  concealed={expanded}
                />
              </div>
            )}
        {expanded && (
          <MusicNowPlaying
            inset={inset}
            dockRef={dockRef}
            closing={nowExit.closing}
            onClose={nowExit.close}
            onExplore={exploreFromDock}
            onAudio={openAudio}
            onSpeakers={openSpeakers}
            onSource={changeSource}
            onQueue={openQueue}
          />
        )}
        {!live && lyricsMode && (
          <MusicKaraoke
            open
            compact={lyricsMode === "compact"}
            queueOpen={queueOpen}
            inset={inset}
            onClose={closeLyrics}
            onToggleSize={toggleLyricSize}
          />
        )}
        <div
          hidden={live}
          className="music-dock-seek"
          data-dragging={dragging || undefined}
          onPointerMove={(event) => {
            approachThumb(event, position / duration);
            const rect = event.currentTarget.getBoundingClientRect();
            setHoverFrac(
              rect.width ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) : 0,
            );
          }}
          onPointerLeave={(event) => {
            event.currentTarget.style.removeProperty("--dock-thumb-approach");
            setHoverFrac(null);
          }}
        >
          <span className="music-dock-seek-track" aria-hidden="true">
            {hoverFrac !== null && !resolving && (
              <span className="music-dock-seek-preview" style={{ width: `${hoverFrac * 100}%` }} />
            )}
            <span className="music-dock-seek-fill" style={{ width: percent }} />
            {dockSettings.musicSeekThumb &&
              (dockSettings.musicSeekThumbHover === false || hoverFrac !== null || dragging) && (
                <span
                  className="music-dock-seek-thumb"
                  style={{ insetInlineStart: `clamp(12px, ${percent}, calc(100% - 12px))` }}
                />
              )}
          </span>
          {hoverFrac !== null && !resolving && (
            <span
              className="music-dock-seek-tip"
              aria-hidden="true"
              style={{ insetInlineStart: `clamp(22px, ${hoverFrac * 100}%, calc(100% - 22px))` }}
            >
              {timeLabel(hoverFrac * duration)}
            </span>
          )}
          <input
            type="range"
            min={0}
            max={duration}
            step={1}
            value={position}
            disabled={live || resolving}
            aria-label={t("music.position")}
            aria-valuetext={`${timeLabel(position)} / ${timeLabel(duration)}`}
            onPointerDown={(event) => {
              if (event.button !== 0 || resolving) return;
              draggingRef.current = true;
              setDragging(true);
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerUp={onPointerUp}
            onPointerCancel={cancelScrub}
            onLostPointerCapture={() => {
              if (draggingRef.current) cancelScrub();
            }}
            onBlur={(event) => commitScrub(Number(event.currentTarget.value))}
            onChange={(event) => {
              const value = Number(event.currentTarget.value);
              setScrub(value);
              if (!draggingRef.current) seekMusic(value);
            }}
            className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0 disabled:cursor-default"
          />
        </div>

        {/* Sized here, not on the bar: before Chrome 129 a sized container traps the fixed panels in it. */}
        <div className="music-dock-row @container h-full">
          <div className="grid h-full grid-cols-[1fr_auto_auto] items-center gap-1 px-3 pt-2 pb-2 @[700px]:gap-2 @[700px]:px-5 @[900px]:grid-cols-[1fr_auto_1fr]">
            <div className="flex items-center gap-2 @[900px]:pe-4">
              <button
                type="button"
                data-music-dock-hide
                data-dock-roomy={!live || undefined}
                className={`music-dock-hide ${ICON_BUTTON}`}
                aria-label={t("music.dock.hide")}
                data-music-tooltip=""
                onClick={() => {
                  setQueueOpen(false);
                  setLyricsMode(null);
                  setExpanded(false);
                  collapseExit.close();
                }}
              >
                <MusicGlyph name="collapse" size={19} aria-hidden="true" />
              </button>
              {/* On a phone the name takes no presses of its own, so the whole song reaches this. */}
              <div
                className="music-dock-track flex min-w-0 flex-1 items-center gap-3 text-start"
                onClick={(event) => {
                  if (event.target === event.currentTarget && !live && onPhone()) openPlayer();
                }}
              >
                <button
                  disabled={live}
                  data-music-dock-art
                  data-music-tooltip=""
                  type="button"
                  aria-expanded={expanded}
                  aria-label={t(expanded ? "music.now.collapse" : "music.now.expand")}
                  onClick={openPlayer}
                  onContextMenu={live ? undefined : artMenu.onContextMenu}
                  className="block size-11 shrink-0 overflow-hidden rounded-md bg-elevated"
                >
                  <Poster
                    src={display.artwork}
                    seed={`track:${current.connectorId ?? ""}:${current.sourceId ?? current.id}`}
                    ratio="square"
                    className="w-full [--poster-radius:0px]"
                  />
                </button>
                <div className="flex min-w-0 max-w-[28ch] flex-col">
                  <button
                    disabled={live}
                    type="button"
                    onClick={() => {
                      setLyricsMode((mode) => (mode === "karaoke" ? null : mode));
                      setExpanded(false);
                      setView("music");
                      const target = musicTitleTarget(getMusicPlaybackOrigin());
                      if (target.kind === "playlist")
                        requestMusicPlaylist(target.playlistId, display.id);
                      else if (target.kind === "similar")
                        requestMusicExplore({ kind: "similar", track: display });
                      else
                        requestMusicExplore({
                          kind: "album",
                          track: display,
                          album: recording?.album,
                        });
                    }}
                    className="truncate text-start text-[13px] font-semibold text-ink"
                    title={display.title}
                  >
                    {display.title}
                  </button>
                  {live ? (
                    <span className="text-[12px] font-bold text-accent">
                      {t("music.radio.live")}
                    </span>
                  ) : (
                    <MusicArtistLink
                      name={
                        artistCreditParts(current.artist).length > 1
                          ? current.artist
                          : display.artist
                      }
                      track={current}
                      className="text-[12px] text-ink-subtle"
                      onArtist={(name) => {
                        setLyricsMode((mode) => (mode === "karaoke" ? null : mode));
                        setExpanded(false);
                        setView("music");
                        requestMusicExplore({
                          kind: "artist",
                          track: { ...display, artist: name },
                        });
                      }}
                    />
                  )}
                </div>
                <MusicLikeButton
                  key={`${current.connectorId}:${current.sourceId ?? current.id}`}
                  dock
                  liked={liked}
                  onToggle={() => toggleMusicLiked()}
                  size={18}
                  className={`${dockParts.like ? "" : "hidden"} ${ICON_BUTTON}`}
                />
                <MusicDockVisualizer
                  track={current}
                  enabled={appearance.dockVisualizer && soundMeterAvailable}
                  playing={playing}
                />
              </div>
            </div>

            <div className="flex items-center justify-center gap-0.5">
              <button
                type="button"
                onClick={toggleMusicShuffle}
                aria-pressed={transport.shuffle}
                data-music-tooltip=""
                aria-label={t("music.transport.shuffle")}
                className={`${dockParts.shuffle ? "hidden @[600px]:grid" : "hidden"} ${transport.shuffle ? ICON_BUTTON_ON : ICON_BUTTON}`}
              >
                <MusicGlyph name="shuffle" size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                hidden={live}
                data-dock-roomy
                onClick={() => previousMusic()}
                aria-label={t("music.previous")}
                className={ICON_BUTTON}
              >
                <MusicGlyph name="previous" size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={toggleMusicPlayback}
                disabled={resolving}
                aria-label={playLabel}
                className="music-dock-play grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-canvas transition-opacity duration-200 ease-out disabled:opacity-55"
              >
                {resolving ? (
                  <MusicGlyph
                    name="loading"
                    size={20}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  playIcon
                )}
              </button>
              <button
                type="button"
                hidden={live}
                onClick={() => nextMusic()}
                aria-label={t("music.next")}
                className={ICON_BUTTON}
              >
                <MusicGlyph name="next" size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={cycleMusicRepeat}
                aria-pressed={transport.repeat !== "off"}
                aria-label={repeatLabel}
                data-music-tooltip=""
                className={`${dockParts.repeat ? "hidden @[600px]:grid" : "hidden"} ${transport.repeat === "off" ? ICON_BUTTON : ICON_BUTTON_ON}`}
              >
                {transport.repeat === "one" ? (
                  <MusicGlyph name="repeat-one" size={18} aria-hidden="true" />
                ) : (
                  <MusicGlyph name="repeat" size={18} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                hidden={live}
                data-dock-roomy={dockParts.queue || undefined}
                onClick={openQueue}
                aria-expanded={queueOpen}
                aria-label={t("music.transport.openQueue")}
                data-music-tooltip=""
                className={`${speaker.active ? "hidden" : ""} @[700px]:hidden ${queueOpen ? ICON_BUTTON_ON : ICON_BUTTON}`}
              >
                <MusicGlyph name="queue" size={18} aria-hidden="true" />
              </button>
              {speaker.active && speaker.device && (
                <button
                  type="button"
                  onClick={openSpeakers}
                  aria-label={`${t("music.cast.title")} · ${speaker.device.name}`}
                  data-music-tooltip=""
                  className={`@[700px]:hidden ${ICON_BUTTON_ON}`}
                >
                  <span className="music-dock-device size-8">
                    <CastIcon device={speaker.device} size={32} />
                  </span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-end gap-1">
              <div className="hidden items-center justify-end gap-1 @[700px]:flex">
                {dockParts.quality && !isMusicVideoActive() && (
                  <span className="hidden shrink-0 @[1320px]:inline-flex">
                    <MusicQualityBadge track={current} />
                  </span>
                )}
                {dockParts.source && (
                  <button
                    ref={sourceButton}
                    data-dock-wide="1"
                    type="button"
                    onClick={changeSource}
                    aria-haspopup="dialog"
                    aria-expanded={sourceOpen}
                    aria-label={t("music.source.another")}
                    data-music-tooltip=""
                    className={ICON_BUTTON}
                  >
                    <MusicServiceLogo
                      source={current.connectorId ?? ""}
                      itemId={current.id}
                      size={20}
                    />
                  </button>
                )}
                {dockParts.time && (
                  <span
                    style={MUSIC_TIME_FONT}
                    className="hidden shrink-0 ps-1 pe-1 text-[15px] font-semibold tabular-nums text-ink @[820px]:block"
                  >
                    {timeLabel(position)}
                    <span className="mx-1 text-ink-subtle">/</span>
                    <span className="text-ink-subtle">{timeLabel(duration)}</span>
                  </span>
                )}
                {dockParts.lyrics && (
                  <MusicDockLyricsButton
                    mode={lyricsMode}
                    menuOpen={lyricsMenuOpen}
                    onMenuOpenChange={setLyricsMenuOpen}
                    onSelect={toggleLyrics}
                  />
                )}
                <button
                  type="button"
                  onClick={openQueue}
                  aria-expanded={queueOpen}
                  aria-label={t("music.transport.openQueue")}
                  data-music-tooltip=""
                  className={`${dockParts.queue ? "hidden @[700px]:grid" : "hidden"} ${queueOpen ? ICON_BUTTON_ON : ICON_BUTTON}`}
                >
                  <MusicGlyph name="queue" size={18} aria-hidden="true" />
                </button>
                <span className="music-dock-vol-wrap">
                  <button
                    type="button"
                    onClick={() => setMusicVolume(player.volume > 0 ? 0 : audibleVolume.current)}
                    disabled={speaker.active}
                    aria-label={t(player.volume > 0 ? "music.mute" : "music.unmute")}
                    aria-pressed={player.volume === 0}
                    className={ICON_BUTTON}
                  >
                    {player.volume === 0 ? (
                      <MusicGlyph name="volume-mute" size={18} aria-hidden="true" />
                    ) : (
                      <MusicGlyph name="volume-high" size={18} aria-hidden="true" />
                    )}
                  </button>
                  <span className="music-dock-vol-pop">
                    <span
                      ref={attachVolumeWheel}
                      className={`music-dock-volume h-11 w-20 shrink-0 items-center ${dockParts.volume ? "flex" : "hidden"}`}
                      data-rescale={ceilingShift || undefined}
                      data-music-tooltip={`${t("music.volume")} · ${Math.round(player.volume * 100)}%`}
                      onPointerMove={(event) => approachThumb(event, player.volume / volumeCeiling)}
                      onPointerLeave={(event) =>
                        event.currentTarget.style.removeProperty("--dock-thumb-approach")
                      }
                    >
                      <span className="music-dock-vol-rail" aria-hidden="true">
                        <span
                          className="music-dock-vol-fill"
                          style={{
                            width: `calc(${Math.max(
                              0,
                              Math.min(1, player.volume / volumeCeiling),
                            )} * (100% - 12px) + 12px)`,
                          }}
                        />
                      </span>
                      <Slider
                        value={player.volume}
                        min={0}
                        max={volumeCeiling}
                        step={0.02}
                        onChange={setMusicVolume}
                        disabled={speaker.active}
                        ariaLabel={t("music.volume")}
                        className="block w-full"
                      />
                    </span>
                  </span>
                </span>
                {(dockParts.cast || speaker.active) && (
                  <button
                    type="button"
                    data-dock-wide="1"
                    onClick={openSpeakers}
                    aria-label={
                      speaker.active && speaker.device
                        ? `${t("music.cast.title")} · ${speaker.device.name}`
                        : t("music.cast.title")
                    }
                    data-music-tooltip=""
                    className={speaker.active ? ICON_BUTTON_ON : ICON_BUTTON}
                  >
                    {speaker.active && speaker.device ? (
                      <span className="music-dock-device size-8">
                        <CastIcon device={speaker.device} size={32} />
                      </span>
                    ) : (
                      <MusicGlyph name="speaker" size={18} aria-hidden="true" />
                    )}
                  </button>
                )}
                {dockParts.audio && (
                  <button
                    type="button"
                    data-dock-wide="1"
                    onClick={openAudio}
                    aria-label={t("music.audio.title")}
                    data-music-tooltip=""
                    className={ICON_BUTTON}
                  >
                    <MusicGlyph name="audio-settings" size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
              {current && (
                <MusicDockOverflow
                  actions={overflowActions()}
                  title={display?.title ?? current.title}
                  className={`${dockParts.lyrics ? "@[1350px]:hidden" : "@[1150px]:hidden"} ${ICON_BUTTON}`}
                />
              )}
              <button
                type="button"
                data-music-dock-close
                disabled={closing}
                aria-label={t("music.player.close")}
                data-music-tooltip=""
                className={ICON_BUTTON}
                onClick={closePlayer}
              >
                <MusicGlyph name="close" size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {player.error && (
          <div
            role="alert"
            style={{ insetInlineStart: 16 }}
            className="music-dock-alert absolute bottom-full mb-2 flex w-[min(560px,92vw)] flex-col gap-2.5 rounded-lg bg-elevated px-4 py-3 text-[13px]"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              {!player.error.startsWith("music.cast.") && current?.connectorId && (
                <MusicServiceLogo
                  source={current.connectorId}
                  size={18}
                  className="mt-[1px] shrink-0"
                />
              )}
              <span className="min-w-0 flex-1 leading-snug text-ink">
                {player.error === "music.radio.disconnected" ||
                player.error.startsWith("music.cast.")
                  ? t(player.error)
                  : t("music.recovery.failed", { source: musicSourceName(current) })}
              </span>
              <button
                type="button"
                onClick={clearMusicError}
                aria-label={t("music.error.dismiss")}
                className="-me-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-subtle transition-colors duration-200 ease-out hover:bg-raised hover:text-ink"
              >
                <MusicGlyph name="close" size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {player.error.startsWith("music.cast.") && (
                <button
                  type="button"
                  onClick={openSpeakers}
                  className="rounded-md bg-raised px-3 py-2 font-semibold text-ink"
                >
                  {t("music.cast.title")}
                </button>
              )}
              {skipIn !== null && (
                <>
                  <span className="me-auto text-ink-muted">
                    {t("music.recovery.skipping", { seconds: skipIn })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStayed(stuckKey)}
                    className="rounded-md bg-raised px-3 py-2 font-semibold text-ink"
                  >
                    {t("music.recovery.stay")}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setStayed(stuckKey);
                  void playMusic(current, player.queue).catch(() => {});
                }}
                className="rounded-md bg-raised px-3 py-2 font-semibold text-ink"
              >
                {t("common.retry")}
              </button>
              <button
                type="button"
                hidden={live}
                onClick={changeSource}
                className="rounded-md bg-ink px-3 py-2 font-semibold text-canvas"
              >
                {t("music.source.another")}
              </button>
            </div>
          </div>
        )}

        {artMenu.menu}
        <MusicDockTooltip dockRef={dockRef} />
        <MusicQueue
          open={queueOpen}
          lyricsMode={lyricsMode}
          onClose={() => setQueueOpen(false)}
          onArtist={(track) => {
            setExpanded(false);
            setView("music");
            requestMusicExplore({ kind: "artist", track });
          }}
        />
        {sourceOpen && (
          <MusicSourcePicker
            anchor={sourceButton}
            key={`${current.connectorId}:${current.id}`}
            request={{
              track: current,
              queue: player.queue,
              forceChoice: true,
              failure: player.error ?? undefined,
              failedTrack: current,
            }}
            onClose={closeSource}
            onStarting={closeSource}
            onConnect={() => {
              setExpanded(false);
              setView("music");
              requestMusicConnection("spotify");
            }}
          />
        )}
      </aside>
    </>
  );
}
