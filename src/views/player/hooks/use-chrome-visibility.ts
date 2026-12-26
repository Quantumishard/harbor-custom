import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { getSeekHovering, subscribeSeekHovering } from "@/lib/player/playback-clock";
import { jumpMarksVisible, subscribeJumpMarks } from "@/lib/player/jump-marks";
import {
  CHROME_HIDE_MS_PAUSED,
  CHROME_HIDE_MS_PLAYING,
  CHROME_HIDE_MS_RESUME,
} from "../player-utils";

const UI_SCALE_ACTIVITY_EVENT = "harbor:ui-scale-activity";
const UI_SCALE_RESIZE_HOLD_MS = 700;

export function useChromeVisibility(params: {
  external?: boolean;
  phonePlayer: boolean;
  playing: boolean;
  drawMode: boolean;
  pipMode: boolean;
  setChromeHidden: (hidden: boolean) => void;
  keyboardPauseShowsControls: boolean;
}) {
  const {
    external = false,
    phonePlayer,
    playing,
    drawMode,
    pipMode,
    setChromeHidden,
    keyboardPauseShowsControls,
  } = params;
  const [chromeVisible, setChromeVisible] = useState(false);
  const lastInputKeyboardRef = useRef(false);
  const prevPlayingRef = useRef(playing);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-player-chrome-mounted", "");
    return () => root.removeAttribute("data-player-chrome-mounted");
  }, []);
  useLayoutEffect(() => {
    if (external) return;
    const root = document.documentElement;
    root.toggleAttribute("data-player-chrome-visible", chromeVisible);
    return () => root.removeAttribute("data-player-chrome-visible");
  }, [external, chromeVisible]);

  const hideTimer = useRef<number | null>(null);
  const resizeTimer = useRef<number | null>(null);
  const resizingUiRef = useRef(false);
  const anyMenuOpenRef = useRef(false);
  const resumeHideRef = useRef(false);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const drawModeRef = useRef(drawMode);
  drawModeRef.current = drawMode;
  const pipModeRef = useRef(pipMode);
  pipModeRef.current = pipMode;

  const wakeChrome = useCallback(() => {
    if (external) return;
    setChromeVisible(true);
    setChromeHidden(pipModeRef.current);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    if (resizingUiRef.current || anyMenuOpenRef.current || getSeekHovering() || jumpMarksVisible())
      return;
    let wait =
      playingRef.current && !drawModeRef.current ? CHROME_HIDE_MS_PLAYING : CHROME_HIDE_MS_PAUSED;
    if (resumeHideRef.current) {
      resumeHideRef.current = false;
      wait = CHROME_HIDE_MS_RESUME;
    }
    hideTimer.current = window.setTimeout(() => {
      setChromeVisible(false);
      setChromeHidden(true);
    }, wait);
  }, [external, setChromeHidden]);
  const wakeChromeRef = useRef(wakeChrome);
  wakeChromeRef.current = wakeChrome;

  const hideChrome = useCallback(() => {
    if (external) return;
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    resumeHideRef.current = false;
    setChromeVisible(false);
    setChromeHidden(true);
  }, [external, setChromeHidden]);

  const hideForResume = useCallback(() => {
    resumeHideRef.current = true;
  }, []);

  useEffect(() => {
    if (external) return;
    const playingChanged = prevPlayingRef.current !== playing;
    prevPlayingRef.current = playing;
    if (playingChanged && lastInputKeyboardRef.current && !keyboardPauseShowsControls) {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      setChromeVisible(false);
      setChromeHidden(true);
    } else {
      wakeChrome();
    }
    const onMove = (event: Event) => {
      lastInputKeyboardRef.current = false;
      // WebView sends touchstart and a compatibility mousemove before the tap.
      // Let the stage toggle once, without waking the controls first.
      if (
        phonePlayer &&
        event.target instanceof Element &&
        event.target.closest("[data-player-click-stage], [data-player-video-mount]")
      )
        return;
      wakeChrome();
    };
    const onPointerDown = () => {
      lastInputKeyboardRef.current = false;
    };
    const onKeyDown = () => {
      lastInputKeyboardRef.current = true;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchstart", onMove);
    window.addEventListener("harbor:controller-activity", onMove);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchstart", onMove);
      window.removeEventListener("harbor:controller-activity", onMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      if (resizeTimer.current) window.clearTimeout(resizeTimer.current);
      setChromeHidden(false);
    };
  }, [external, wakeChrome, setChromeHidden, playing, keyboardPauseShowsControls, phonePlayer]);

  useEffect(() => {
    if (external) return;
    const onScaleActivity = () => {
      resizingUiRef.current = true;
      setChromeVisible(true);
      setChromeHidden(pipMode);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      if (resizeTimer.current) window.clearTimeout(resizeTimer.current);
      resizeTimer.current = window.setTimeout(() => {
        resizingUiRef.current = false;
        wakeChrome();
      }, UI_SCALE_RESIZE_HOLD_MS);
    };
    window.addEventListener(UI_SCALE_ACTIVITY_EVENT, onScaleActivity);
    return () => {
      window.removeEventListener(UI_SCALE_ACTIVITY_EVENT, onScaleActivity);
      if (resizeTimer.current) window.clearTimeout(resizeTimer.current);
    };
  }, [external, pipMode, setChromeHidden, wakeChrome]);

  useEffect(() => {
    if (external) return;
    const onLeave = (e: MouseEvent) => {
      if (e.relatedTarget) return;
      if (!playing || drawMode) return;
      if (anyMenuOpenRef.current || getSeekHovering()) return;
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      setChromeVisible(false);
      setChromeHidden(true);
    };
    document.addEventListener("mouseout", onLeave);
    return () => document.removeEventListener("mouseout", onLeave);
  }, [external, playing, drawMode, setChromeHidden]);

  useEffect(() => {
    if (external) return;
    const onBlur = () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      setChromeVisible(false);
      setChromeHidden(true);
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [external, setChromeHidden]);

  useEffect(
    () =>
      external
        ? undefined
        : subscribeSeekHovering(() => {
            if (getSeekHovering()) {
              setChromeVisible(true);
              if (hideTimer.current) window.clearTimeout(hideTimer.current);
            } else {
              wakeChrome();
            }
          }),
    [external, wakeChrome],
  );

  useEffect(
    () =>
      external
        ? undefined
        : subscribeJumpMarks(() => {
            if (jumpMarksVisible()) {
              setChromeVisible(true);
              setChromeHidden(pipModeRef.current);
              if (hideTimer.current) window.clearTimeout(hideTimer.current);
            } else {
              wakeChrome();
            }
          }),
    [external, wakeChrome, setChromeHidden],
  );

  const [anyMenuOpen, setAnyMenuOpen] = useState(false);
  useEffect(() => {
    if (external) return;
    anyMenuOpenRef.current = anyMenuOpen;
    if (anyMenuOpen) {
      setChromeVisible(true);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    } else {
      wakeChromeRef.current();
    }
  }, [external, anyMenuOpen]);

  const cursorStyle: CSSProperties = useMemo(
    () =>
      drawMode
        ? { cursor: "none" }
        : (external || !chromeVisible) && playing
          ? { cursor: "none" }
          : { cursor: "var(--harbor-cursor-default, default)" },
    [external, drawMode, chromeVisible, playing],
  );

  return {
    chromeVisible: !external && chromeVisible,
    wakeChrome,
    hideChrome,
    hideForResume,
    anyMenuOpen,
    setAnyMenuOpen,
    cursorStyle,
  };
}
