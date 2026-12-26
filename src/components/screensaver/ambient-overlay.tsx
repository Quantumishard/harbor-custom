import { TitleLogo } from "@/components/title-logo";
import { useEffect, useRef, useState } from "react";
import { ScreensaverBrand, ScreensaverClockFace, useScreensaverClock } from "./screensaver-clock";

export type AmbientItem = { bg: string; title: string; sub: string; logo?: string };

const DEEP_IDLE_MS = 6 * 60 * 1000;
const ROTATE_MS = 13000;
const FADE_MS = 1600;
const DRIFT_STEPS = 240;

function AmbientSlide({ src, out, reduce }: { src: string; out: boolean; reduce: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(r);
  }, []);
  if (!src) return null;
  const visible = shown && !out;
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      className="absolute inset-0 h-full w-full object-cover"
      style={{
        opacity: visible ? 1 : 0,
        transform: reduce ? undefined : shown ? "scale(1.1)" : "scale(1.03)",
        transformOrigin: "50% 42%",
        willChange: reduce ? undefined : "transform, opacity",
        transition: reduce
          ? `opacity ${FADE_MS}ms ease-out`
          : `opacity ${FADE_MS}ms ease-out, transform 16000ms steps(${DRIFT_STEPS}, end)`,
      }}
    />
  );
}

function AmbientMark({ logo, title }: { logo: string; title: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <span className="truncate text-[30px] font-semibold tracking-tight text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.75)]">
        {title}
      </span>
    );
  }
  return (
    <TitleLogo
      src={logo}
      alt={title}
      draggable={false}
      decoding="async"
      onError={() => setBroken(true)}
      className="max-h-[120px] w-auto max-w-full object-contain object-right rtl:object-left drop-shadow-[0_4px_18px_rgba(0,0,0,0.75)]"
      onDark
    />
  );
}

type Layer = { key: number; item: AmbientItem };

export function AmbientOverlay({
  items,
  reduce,
  visible,
  onDismiss,
  neverDeep,
}: {
  items: AmbientItem[];
  reduce: boolean;
  visible: boolean;
  onDismiss: () => void;
  neverDeep?: boolean;
}) {
  const { time, date } = useScreensaverClock();
  const [deep, setDeep] = useState(false);
  const [layers, setLayers] = useState<Layer[]>(() =>
    items[0] ? [{ key: 0, item: items[0] }] : [],
  );
  const keyRef = useRef(1);
  const idxRef = useRef(0);

  // Deep idle blanks the art to a clock, which is right for a desktop window
  // left open all day and wrong for a TV: Big Picture opts out and keeps
  // cycling, because a black screen there reads as the app having died.
  useEffect(() => {
    if (neverDeep) return;
    const id = window.setTimeout(() => setDeep(true), DEEP_IDLE_MS);
    return () => window.clearTimeout(id);
  }, [neverDeep]);

  useEffect(() => {
    if (deep || items.length < 2) return;
    let stopped = false;
    let loading = false;
    const id = window.setInterval(() => {
      if (loading) return;
      idxRef.current = (idxRef.current + 1) % items.length;
      const next = items[idxRef.current];
      // Changes once the picture is there, so a title is never named over the previous one's art.
      const picture = new Image();
      const finish = (loaded: boolean) => {
        loading = false;
        if (stopped || !loaded) return;
        setLayers((prev) => [...prev.slice(-1), { key: keyRef.current++, item: next }]);
      };
      loading = true;
      picture.onload = () => finish(true);
      picture.onerror = () => finish(false);
      picture.src = next.bg;
    }, ROTATE_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [items, deep]);

  useEffect(() => {
    if (layers.length < 2) return;
    const id = window.setTimeout(() => setLayers((prev) => prev.slice(-1)), FADE_MS + 500);
    return () => window.clearTimeout(id);
  }, [layers]);

  useEffect(() => {
    if (deep) setLayers([]);
  }, [deep]);

  const current = layers.length ? layers[layers.length - 1].item : items[0];

  return (
    <div
      role="presentation"
      aria-hidden
      onPointerDown={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      className="fixed inset-0 z-[2000] cursor-none select-none bg-black"
      style={{
        opacity: visible ? 1 : 0,
        transition: `opacity ${visible ? 900 : 420}ms ease-out`,
        willChange: "opacity",
      }}
    >
      {layers.map((layer, i) => (
        <AmbientSlide
          key={layer.key}
          src={layer.item.bg}
          out={i !== layers.length - 1}
          reduce={reduce}
        />
      ))}

      {deep && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(125% 90% at 50% 26%, oklch(0.22 0.03 262 / 0.6), oklch(0.06 0.01 260) 72%)",
          }}
        />
      )}
      {!deep && (
        <>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/45" />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2"
            style={{
              background:
                "linear-gradient(to top, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.5) 26%, rgba(0,0,0,0.22) 52%, rgba(0,0,0,0) 78%)",
            }}
          />
        </>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-10">
        <ScreensaverBrand />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-x-8 gap-y-5 p-12 max-sm:p-8">
        <ScreensaverClockFace time={time} date={date} />
        {!deep && current && (
          <div className="mb-2 flex max-w-[46%] flex-col items-end text-end max-sm:max-w-full max-sm:items-start max-sm:text-start">
            {current.sub && (
              <span className="text-[13px] font-semibold uppercase tracking-[0.2em] text-white/65 drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]">
                {current.sub}
              </span>
            )}
            {/* One height for every title, so the clock stays put while logos load and change. */}
            <div className="mt-1 flex h-[120px] max-w-full items-end">
              {current.logo ? (
                <AmbientMark key={current.logo} logo={current.logo} title={current.title} />
              ) : (
                <span className="truncate text-[30px] font-semibold tracking-tight text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.75)]">
                  {current.title}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
