import { useEffect, useMemo, useRef, useState } from "react";
import { ambientVideoProps } from "@/lib/ambient-video";
import { screensaverMediaSrc } from "@/lib/screensaver/media";
import type { ScreensaverMedia } from "@/lib/settings/types";
import { SaverClock } from "./dark-overlay";

const FADE_MS = 900;
const STARTUP_MS = 8000;

// Draw without replacement. At the boundary, keep the last slide out of the first draw.
function draw(list: ScreensaverMedia[], bag: Set<string>, previous?: string) {
  let choices = list.filter((item) => !bag.has(item.id) && item.id !== previous);
  if (!choices.length) {
    bag.clear();
    choices = list.filter((item) => item.id !== previous);
  }
  const next = choices[Math.floor(Math.random() * choices.length)] ?? list[0];
  if (next) bag.add(next.id);
  return next;
}

export function CustomMediaOverlay({
  media,
  playlist: entries,
  rotationSeconds,
  shuffle = false,
  visible,
  onDismiss,
  onFail,
  onReady,
  onTimeout,
  reduce = false,
  showClock = false,
}: {
  media: ScreensaverMedia;
  playlist: ScreensaverMedia[];
  rotationSeconds: number;
  shuffle?: boolean;
  visible: boolean;
  onDismiss: () => void;
  onFail: (id: string) => void;
  onReady?: () => void;
  onTimeout?: () => void;
  reduce?: boolean;
  showClock?: boolean;
}) {
  // Preserve the selected entry when imported settings contain duplicate paths.
  const playlist = useMemo(() => {
    const seen = new Set<string>();
    return entries.filter((item) => {
      if (item.path === media.path && item.id !== media.id) return false;
      if (seen.has(item.path)) return false;
      seen.add(item.path);
      return true;
    });
  }, [entries, media.id, media.path]);
  const [target, setTarget] = useState(() =>
    shuffle ? (draw(playlist, new Set()) ?? media) : media,
  );
  const bag = useRef(new Set([target.id]));
  const [shown, setShown] = useState<ScreensaverMedia | null>(null);
  const [outgoing, setOutgoing] = useState<ScreensaverMedia | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const started = shown !== null;
  const ready = shown?.id === target.id;
  const rotating = rotationSeconds > 0 && playlist.length > 1;
  const elapsed = useRef(false);
  const callbacks = useRef({ onFail, onReady, onTimeout });
  callbacks.current = { onFail, onReady, onTimeout };

  useEffect(() => {
    if (!visible || started) return;
    const id = window.setTimeout(() => callbacks.current.onTimeout?.(), STARTUP_MS);
    return () => window.clearTimeout(id);
  }, [visible, started]);

  useEffect(() => {
    if (!visible) return;
    if (started) callbacks.current.onReady?.();
  }, [visible, started]);

  const previousSelection = useRef(media.id);
  useEffect(() => {
    const old = previousSelection.current;
    previousSelection.current = media.id;
    if (old !== media.id && playlist.some((item) => item.id === old)) {
      bag.current = new Set([media.id]);
      setTarget(media);
    } else if (!playlist.some((item) => item.id === target.id)) {
      setTarget(media);
    }
  }, [playlist, media, target.id]);

  function advance(failed = false) {
    const items = failed ? playlist.filter((item) => item.id !== target.id) : playlist;
    if (!items.length) return;
    const index = playlist.findIndex((item) => item.id === target.id);
    const next = shuffle
      ? draw(items, bag.current, shown?.id ?? target.id)
      : items[(index + (failed ? 0 : 1)) % items.length];
    if (next) setTarget(next);
  }
  const advanceRef = useRef(advance);
  advanceRef.current = advance;

  useEffect(() => {
    elapsed.current = false;
    if (!visible || !ready || !rotating) return;
    const timer = window.setTimeout(() => {
      if (target.kind === "video") elapsed.current = true;
      else advanceRef.current();
    }, rotationSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [target.id, target.kind, rotationSeconds, ready, rotating, visible]);

  useEffect(() => {
    if (!outgoing) return;
    if (reduce || !visible) {
      setOutgoing(null);
      return;
    }
    const timer = window.setTimeout(() => setOutgoing(null), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [outgoing, reduce, visible]);

  function reveal(item: ScreensaverMedia) {
    if (!visible || item.id !== target.id || ready) return;
    setOutgoing(reduce ? null : shown);
    setShown(item);
  }

  function fail(item: ScreensaverMedia) {
    if (!visible || item.id !== target.id) return;
    if (shown?.id === item.id) setShown(null);
    advance(true);
    callbacks.current.onFail(item.id);
  }

  // Keep the same DOM nodes while the next item loads and while opacity changes.
  const lower = ready ? outgoing : shown;
  const layers = lower && lower.id !== target.id ? [target, lower] : [target];
  return (
    <div
      ref={root}
      role="presentation"
      aria-hidden
      data-screensaver=""
      onPointerDown={(e) => {
        e.preventDefault();
        root.current?.querySelectorAll("video").forEach((video) => video.pause());
        onDismiss();
      }}
      className={`fixed inset-0 z-[2000] cursor-none select-none overflow-hidden bg-black ${visible && started ? "" : "pointer-events-none"}`}
      style={{
        opacity: visible && started ? 1 : 0,
        transition: reduce ? "none" : `opacity ${visible ? 900 : 420}ms ease-out`,
      }}
    >
      {layers.map((item) => (
        <MediaLayer
          key={item.id}
          item={item}
          active={item.id === shown?.id}
          target={item.id === target.id}
          visible={visible}
          reduce={reduce}
          loop={!rotating}
          onLoad={() => reveal(item)}
          onFail={() => fail(item)}
          onEnded={(video) => {
            if (!visible || item.id !== shown?.id || !ready) return;
            if (rotating && elapsed.current) advance();
            else
              void video.play().catch(() => {
                if (video.isConnected && video.ended) fail(item);
              });
          }}
        />
      ))}
      {visible && showClock && started && <SaverClock visible={visible} reduce={reduce} />}
    </div>
  );
}

function MediaLayer({
  item,
  active,
  target,
  visible,
  reduce,
  loop,
  onLoad,
  onFail,
  onEnded,
}: {
  item: ScreensaverMedia;
  active: boolean;
  target: boolean;
  visible: boolean;
  reduce: boolean;
  loop: boolean;
  onLoad: () => void;
  onFail: () => void;
  onEnded: (video: HTMLVideoElement) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [small, setSmall] = useState(false);
  const src = screensaverMediaSrc(item.path, item.kind, small);
  const callbacks = useRef({ onFail });
  callbacks.current = { onFail };
  const canRetry =
    item.kind === "image" && !small && src !== screensaverMediaSrc(item.path, item.kind, true);
  useEffect(() => {
    if (!visible || !target || active) return;
    if (!src) {
      callbacks.current.onFail();
      return;
    }
    const timer = window.setTimeout(
      () => {
        if (canRetry) setSmall(true);
        else callbacks.current.onFail();
      },
      item.kind === "video" ? 5000 : 3000,
    );
    return () => window.clearTimeout(timer);
  }, [visible, target, active, src, item.kind, canRetry]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !visible || !src) return;
    let cancelled = false;
    video.muted = true;
    void video.play().catch((error) => {
      if (!cancelled && error?.name !== "AbortError" && video.isConnected)
        callbacks.current.onFail();
    });
    return () => {
      cancelled = true;
      video.pause();
    };
  }, [visible, src]);
  useEffect(() => {
    const video = ref.current;
    if (visible && active && target && video?.ended) void video.play().catch(() => {});
  }, [visible, active, target, loop]);

  // Retain the frame through the exit fade. Release only detached nodes,
  // never a live layer being promoted or a StrictMode effect replay.
  useEffect(() => {
    const video = ref.current;
    const node = video ?? imageRef.current;
    return () => {
      if (!node || node.isConnected) return;
      node.removeAttribute("src");
      video?.load();
    };
  }, [item.kind]);

  if (!src) return null;
  const error = () => {
    if (canRetry && !active) setSmall(true);
    else callbacks.current.onFail();
  };
  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{
        opacity: active || !target ? 1 : 0,
        zIndex: target ? 1 : 0,
        transition: reduce ? "none" : `opacity ${FADE_MS}ms ease-in-out`,
      }}
    >
      {item.kind === "video" ? (
        <video
          {...ambientVideoProps}
          ref={ref}
          src={src}
          muted
          playsInline
          disablePictureInPicture
          loop={loop}
          onLoadedData={onLoad}
          onError={error}
          onEnded={(e) => onEnded(e.currentTarget)}
          className="h-full w-full object-cover"
        />
      ) : (
        <img
          ref={imageRef}
          src={src}
          alt=""
          draggable={false}
          onError={error}
          onLoad={onLoad}
          style={{
            animation:
              (active || !target) && !reduce && item.kind === "image"
                ? "harbor-saver-drift 300s ease-in-out infinite"
                : undefined,
          }}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}
