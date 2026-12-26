import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
} from "react";
import { placeLogo, type LogoLook } from "@/lib/logo-look";
import type { SettledLogo } from "@/lib/logo-look-memory";
import { useSettledLogo } from "@/lib/use-settled-logo";
import "./title-logo.css";

type Props = Omit<ComponentPropsWithoutRef<"img">, "src" | "alt" | "onLoad" | "onError"> & {
  src: string;
  /** The title. It stands there itself when its logo cannot be loaded; empty where it is written beside it. */
  alt: string;
  /** The picture is there, but its place may still be unknown. */
  onArrive?: () => void;
  /** It is in its place and shown. */
  onLoad?: (img: HTMLImageElement) => void;
  /** There is no logo to show. A place with a name of its own puts that there. */
  onError?: () => void;
  /** Duration and curve, where the logo fades in. */
  fade?: string;
  /** The ground under it is dark in light themes too. */
  onDark?: boolean;
  /** Which title it is, where a better logo can follow: the first one stays until that is ready. */
  keep?: string;
  /** Off where something stands right beside it. */
  grow?: boolean;
};

const px = (value: string) => Number.parseFloat(value) || 0;

function limit(value: string, whole: number, drawn: number): number {
  if (/^[\d.]+px$/.test(value)) return px(value);
  return /^[\d.]+%$/.test(value) && whole > 0 ? (px(value) / 100) * whole : drawn;
}

/** The room the picture's own limits leave it, or its box where they do not say. */
function roomOf(img: HTMLElement, css: CSSStyleDeclaration) {
  const parent = img.parentElement;
  const around = parent && /%/.test(css.maxWidth + css.maxHeight) ? getComputedStyle(parent) : null;
  const width =
    parent && around ? parent.clientWidth - px(around.paddingLeft) - px(around.paddingRight) : 0;
  const height =
    parent && around ? parent.clientHeight - px(around.paddingTop) - px(around.paddingBottom) : 0;
  return {
    width: limit(css.maxWidth, width, img.offsetWidth),
    height: limit(css.maxHeight, height, img.offsetHeight),
  };
}

function put(img: HTMLImageElement, look: LogoLook | null, grow: boolean): void {
  const css = getComputedStyle(img);
  const from = Number.parseFloat(css.objectPosition);
  const side = from === 0 ? "left" : from === 100 ? "right" : null;
  const width = img.offsetWidth;
  const height = img.offsetHeight;
  // A box that was stretched is wider than the picture in it.
  const fit = look ? Math.min(width / look.width, height / look.height) : 0;
  const place =
    look && fit > 0
      ? placeLogo(look, grow ? roomOf(img, css) : { width, height }, {
          from: side ?? "left",
          grow,
          fit,
        })
      : null;
  const scale = place?.scale ?? 1;
  const shift = look && place && side ? (place.shift * look.width * fit) / width : 0;
  if (scale === 1 && shift === 0) {
    delete img.dataset.logoPlaced;
    return;
  }
  img.style.setProperty("--logo-from", css.objectPosition);
  img.style.setProperty("--logo-shift", `${Math.round(shift * 1e4) / 100}%`);
  img.style.setProperty("--logo-scale", String(Math.round(scale * 1e3) / 1e3));
  img.dataset.logoPlaced = "";
}

/**
 * The logo of a title: its drawing, not its picture, begins at the edge of the text, is not lost in its place,
 * and can be read. `max-w-*`, `max-h-*` and `object-left`, `-right` or the middle say where that place is.
 */
export function TitleLogo({ keep, ...props }: Props) {
  // A place that turns to another title can hand out the logo of the one before for a moment more: that one stays its.
  const [whose, setWhose] = useState({ keep, src: props.src });
  const now = whose.src === props.src ? whose : { keep, src: props.src };
  if (now !== whose) setWhose(now);
  return <Logo key={now.keep ?? props.src} {...props} />;
}

/** The title in the place of its logo, about as large as that would have been. */
function Name({
  title,
  onDark,
  style,
  ...place
}: { title: string; onDark: boolean } & ComponentPropsWithoutRef<"span">) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<CSSProperties>();
  useLayoutEffect(() => {
    const span = ref.current;
    if (!span) return;
    const css = getComputedStyle(span);
    const from = Number.parseFloat(css.objectPosition);
    setFit({
      fontSize: Math.min(72, Math.max(13, roomOf(span, css).height / 2.2)),
      textAlign: from === 0 ? "left" : from === 100 ? "right" : "center",
    });
  }, []);
  return (
    <span
      {...place}
      ref={ref}
      data-logo-name={onDark ? "on-dark" : ""}
      style={{ ...style, ...fit }}
    >
      {title}
    </span>
  );
}

function Logo({
  src,
  alt,
  onArrive,
  onLoad,
  onError,
  fade,
  onDark = false,
  grow = true,
  style,
  ...rest
}: Omit<Props, "keep">) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [gone, setGone] = useState<readonly string[]>([]);
  /** The last logo that was ready: it stays, as it stands, until the next one is. */
  const [last, setLast] = useState<SettledLogo | null>(null);

  const found = useSettledLogo(src, !!last || loaded === src, onDark, gone);
  const logo = found && gone.includes(found.src) ? undefined : found;
  const ready = !!logo && loaded === logo.src;
  if (ready && (last?.src !== logo.src || last.look !== logo.look)) setLast(logo);
  const drawn = ready ? logo : last;
  const shown = (drawn ?? logo)?.src ?? src;
  /** It comes in an element of its own, so what is on screen is never drawn with another logo's place or colors. */
  const next = drawn && logo && logo.src !== shown ? logo.src : null;
  const look = drawn?.look ?? null;
  const repair = look?.repair;

  useLayoutEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth > 0) setLoaded(shown);
  }, [shown]);

  // Called between layout and paint, so the logo is never seen in the wrong place.
  const seen = !!drawn;
  useLayoutEffect(() => {
    const img = ref.current;
    if (!img || !seen) return;
    const observer = new ResizeObserver(() => put(img, look, grow));
    observer.observe(img);
    if (img.parentElement) observer.observe(img.parentElement);
    return () => observer.disconnect();
  }, [seen, shown, look, grow]);

  const tell = useRef({ onArrive, onLoad });
  tell.current = { onArrive, onLoad };
  useLayoutEffect(() => {
    if (loaded === shown) tell.current.onArrive?.();
  }, [loaded, shown]);
  useLayoutEffect(() => {
    if (ready && ref.current) tell.current.onLoad?.(ref.current);
  }, [ready, shown]);

  const { loading, decoding, draggable, ...place } = rest;
  if (!drawn && gone.includes(shown)) {
    const span = place as ComponentPropsWithoutRef<"span">;
    return alt ? <Name {...span} title={alt} onDark={onDark} style={style} /> : null;
  }
  return (next ? [shown, next] : [shown]).map((url) => {
    const here = url === shown;
    return (
      <img
        {...place}
        key={url}
        ref={here ? ref : undefined}
        src={url}
        alt={here ? alt : ""}
        loading={here ? loading : "eager"}
        // The next one takes over in one picture, not after a moment without any.
        decoding={drawn ? "sync" : decoding}
        draggable={draggable}
        data-logo-waits={here && seen ? undefined : ""}
        data-logo-repair={here ? (typeof repair === "number" ? "lighter" : repair) : undefined}
        style={{
          ...style,
          ...(here ? {} : { position: "absolute" }),
          ...(fade ? { opacity: seen ? 1 : 0, transition: `opacity ${fade}` } : {}),
          ...(here && typeof repair === "number" ? { ["--logo-lighter" as string]: repair } : {}),
        }}
        onLoad={() => setLoaded(url)}
        onError={() => {
          setGone((all) => [...all, url]);
          if (!drawn) setLoaded(null);
          if (!drawn && url === src) onError?.();
        }}
      />
    );
  });
}
