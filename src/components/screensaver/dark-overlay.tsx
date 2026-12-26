import { createPortal } from "react-dom";
import { useEffect, useState, type CSSProperties } from "react";
import { ScreensaverClockFace, useScreensaverClock } from "./screensaver-clock";

const CLOCK_OFFSETS = [
  { x: 0, y: 0 },
  { x: -8, y: 5 },
  { x: 6, y: -4 },
  { x: -4, y: -7 },
] as const;

const CLOCK_ANCHORS: CSSProperties[] = [
  { bottom: "3rem", insetInlineEnd: "3rem" },
  { top: "3rem", insetInlineEnd: "3rem" },
  { top: "3rem", insetInlineStart: "3rem" },
  { bottom: "3rem", insetInlineStart: "3rem" },
];
const CLOCK_ORBIT_MS = 60_000;
const CLOCK_MOVE_MS = 5 * 60_000;
const CLOCK_DIM_MS = 10 * 60_000;
const DESKTOP_DIM_MS = 1200;

export function DarkOverlay({
  visible,
  onDismiss,
  showClock,
  reduce = false,
  hideUnderlyingApp = false,
}: {
  visible: boolean;
  onDismiss: () => void;
  showClock: boolean;
  reduce?: boolean;
  hideUnderlyingApp?: boolean;
}) {
  useEffect(() => {
    if (!visible || !hideUnderlyingApp) return;
    const previous = document.activeElement as HTMLElement | null;
    const style = document.createElement("style");
    style.textContent = "body > *:not([data-screensaver]) { visibility: hidden !important; }";
    const timer = window.setTimeout(() => document.head.appendChild(style), DESKTOP_DIM_MS);
    return () => {
      window.clearTimeout(timer);
      style.remove();
      if (previous?.isConnected && document.activeElement === document.body)
        previous.focus({ preventScroll: true });
    };
  }, [visible, hideUnderlyingApp]);

  const overlay = (
    <div
      data-screensaver=""
      role="presentation"
      aria-hidden
      onPointerDown={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      className={`fixed inset-0 z-[2000] cursor-none select-none bg-black ${
        visible ? "" : "pointer-events-none"
      }`}
      style={{
        opacity: visible ? 1 : 0,
        transition: reduce ? "none" : `opacity ${visible ? 900 : 420}ms ease-out`,
        willChange: "opacity",
      }}
    >
      {visible && showClock && <SaverClock visible={visible} reduce={reduce} />}
    </div>
  );
  return hideUnderlyingApp ? createPortal(overlay, document.body) : overlay;
}

export function SaverClock({ visible, reduce }: { visible: boolean; reduce: boolean }) {
  const [level, setLevel] = useState<"bright" | "dim" | "low">("bright");
  useEffect(() => {
    if (!visible) return;
    setLevel("bright");
    const dim = window.setTimeout(() => setLevel("dim"), CLOCK_DIM_MS);
    const low = window.setTimeout(() => setLevel("low"), 60 * 60_000);
    return () => {
      window.clearTimeout(dim);
      window.clearTimeout(low);
    };
  }, [visible]);

  const fade = reduce ? "" : "transition-colors duration-[5000ms] ease-in-out";
  const { time, date } = useScreensaverClock();
  const [orbitPosition, setOrbitPosition] = useState(
    () => Math.floor(Date.now() / 60_000) % CLOCK_OFFSETS.length,
  );
  const [anchorPosition, setAnchorPosition] = useState(
    () => Math.floor(Date.now() / CLOCK_MOVE_MS) % CLOCK_ANCHORS.length,
  );

  useEffect(() => {
    const id = window.setInterval(
      () => setOrbitPosition((current) => (current + 1) % CLOCK_OFFSETS.length),
      CLOCK_ORBIT_MS,
    );
    return () => window.clearInterval(id);
  }, []);

  const [fading, setFading] = useState(false);
  useEffect(() => {
    let move: number | undefined;
    const relocate = () => {
      setAnchorPosition((current) => (current + 1) % CLOCK_ANCHORS.length);
      setFading(false);
    };
    setFading(false);
    const id = window.setInterval(() => {
      if (reduce) return relocate();
      setFading(true);
      move = window.setTimeout(relocate, 800);
    }, CLOCK_MOVE_MS);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(move);
    };
  }, [reduce]);

  const offset = CLOCK_OFFSETS[orbitPosition];
  return (
    <div
      className="pointer-events-none absolute z-10 motion-reduce:!transition-none"
      style={{
        ...CLOCK_ANCHORS[anchorPosition],
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
        opacity: fading ? 0 : 1,
        transition: reduce ? "none" : "opacity 700ms ease-in-out, transform 28s ease-in-out",
      }}
    >
      <ScreensaverClockFace
        time={time}
        date={date}
        timeClassName={
          level === "low"
            ? `text-white/20 ${fade}`
            : level === "dim"
              ? `text-white/55 ${fade}`
              : "text-white/80"
        }
        dateClassName={
          level === "low"
            ? `text-white/12 ${fade}`
            : level === "dim"
              ? `text-white/35 ${fade}`
              : "text-white/55"
        }
      />
    </div>
  );
}
