import { vectorIcon, vectorProbe } from "./vector-icon";
import { cssMask } from "./css-mask";
import { Fragment, isValidElement, type CSSProperties, type ReactNode } from "react";
import { coverCrop, drawCover, type PosterImage } from "@/lib/poster-scene-layout";
import { backgroundLayers, linearLayer, paintBackground, tokenBackground } from "./css-gradient";

const needsColorMixFallback =
  typeof CSS !== "undefined" && !CSS.supports?.("color", "color-mix(in oklab, red, transparent)");

type Context = CanvasRenderingContext2D;
type Media = (context: Context, width: number, height: number) => void;
type Images = readonly (HTMLImageElement | null)[];
type Draw = (
  context: Context,
  values: string[],
  image: PosterImage | null,
  media?: Media,
  images?: Images,
) => void;
type FitBadge = (c: Context, values: string[]) => boolean;
const badgeFits = new WeakMap<Draw, FitBadge>();
type Props = {
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  "data-scene-intrinsic"?: boolean | "badge";
  "data-scene-media"?: boolean;
  "data-scene-image"?: number;
};
type Box = {
  fitBadge?: FitBadge;
  live?: boolean;
  rect?: DOMRect;
  runs?: { index: number; rect: DOMRect }[];
  icon?: Media;
  vector?: ReturnType<typeof vectorProbe>;
  tag: string;
  props: Props;
  text?: number;
  children: Box[];
};

const cardTags = new Set(["button", "span", "div", "img", "strong", "p", "small", "i", "time"]);

// A card is a pure JSX subtree. Keep the text separate from the layout key:
// a different title in a clamped block must not trigger another layout pass.
export function cardShape(element: ReactNode, flexible = true) {
  let badge: Box | undefined;
  const values: string[] = [];
  const key: unknown[] = [];
  function collect(node: ReactNode, children: Box[]): void {
    if (node == null || typeof node === "boolean") return;
    if (Array.isArray(node)) {
      for (const child of node) collect(child, children);
      return;
    }
    if (typeof node === "string" || typeof node === "number") {
      const value = String(node);
      children.push({ tag: "span", props: {}, text: values.push(value) - 1, children: [] });
      key.push("inline", value);
      return;
    }
    if (!isValidElement<Props>(node)) throw new Error("Expected a card element");
    const { type, props } = node;
    if (type === Fragment) return collect(props.children, children);
    if (type === "svg" && children !== roots) {
      const vector = vectorProbe(node);
      key.push("svg", vector.key);
      children.push({ tag: "svg", props, vector, children: [] });
      return;
    }
    if (typeof type !== "string" || !cardTags.has(type))
      throw new Error("Unsupported card element");
    const box: Box = { tag: type, props, children: [] };
    children.push(box);
    key.push(type, props.className, props.style);
    for (const name in props) {
      if (
        name.startsWith("data-") &&
        name !== "data-bp-restore-key" &&
        Object.prototype.hasOwnProperty.call(props, name)
      )
        key.push(name, props[name as keyof Props]);
    }
    const child = props.children;
    if (typeof child === "string" || typeof child === "number") {
      box.text = values.push(String(child)) - 1;
      if (flexible && props["data-scene-intrinsic"] === "badge" && !badge) {
        badge = box;
        box.fitBadge = () => false;
        key.push(null);
      } else
        key.push(
          props["data-scene-intrinsic"]
            ? typeof child === "number"
              ? String(child).length
              : child
            : "#",
        );
    } else collect(child, box.children);
    key.push("/");
  }
  const roots: Box[] = [];
  collect(element, roots);
  if (roots.length !== 1) throw new Error("A card needs one root");
  return { root: roots[0], key: JSON.stringify(key), values, badge };
}

function createProbe(box: Box, values: string[], width: number | string): HTMLElement {
  const element = document.createElement(box.tag);
  // webOS installs an aspectRatio setter even when Chromium cannot lay it out.
  const ratio = box.props.style?.aspectRatio;
  const manualRatio = ratio && !(typeof CSS !== "undefined" && CSS.supports?.("aspect-ratio", "1"));
  element.className = box.props.className ?? "";
  for (const [name, value] of Object.entries(box.props)) {
    if (name.startsWith("data-") && value != null) element.setAttribute(name, String(value));
  }
  for (const [name, value] of Object.entries(box.props.style ?? {})) {
    if (value == null || (manualRatio && name === "aspectRatio")) continue;
    const css =
      typeof value === "number" &&
      !/^(aspectRatio|opacity|flex|flexGrow|flexShrink|lineHeight|fontWeight|order|zIndex)$/.test(
        name,
      )
        ? value + "px"
        : String(value);
    if (name.startsWith("--")) element.style.setProperty(name, css);
    else Object.assign(element.style, { [name]: css });
  }
  // Chromium 87 lacks aspect-ratio. Card art spans the full cell width.
  if (manualRatio) {
    const [x, y = 1] = String(ratio).split("/").map(Number);
    if (x > 0 && y > 0)
      element.style.height =
        typeof width === "number" ? (width * y) / x + "px" : "calc(" + width + " * " + y / x + ")";
  }
  if (box.text != null) element.textContent = box.fitBadge ? "MMM" : values[box.text];
  for (const child of box.children)
    element.append(child.vector?.create() ?? createProbe(child, values, width));
  return element;
}

const px = (s: string) => Number.parseFloat(s) || 0;

export type TrackSize = { w: number; h: number; gap: number; before: number; after: number };

function trackProbe(className: string, sample: ReactNode) {
  const { root, values } = cardShape(sample);
  const width = root.props.style?.width;
  if (!width) throw new Error("Track requires a sized cell");
  const track = document.createElement("div");
  track.className = className;
  track.style.cssText =
    "position:absolute;visibility:hidden;pointer-events:none;inset-inline:0;top:0";
  track.setAttribute("aria-hidden", "true");
  track.setAttribute("inert", "");
  const cell = createProbe(root, values, width);
  track.append(cell);
  return {
    track,
    read() {
      const rule = getComputedStyle(track);
      const size = {
        w: cell.offsetWidth,
        h: cell.offsetHeight,
        gap: px(rule.columnGap),
        before: px(rule.paddingTop),
        after: px(rule.paddingBottom) + px(rule.marginBottom),
      };
      if (!size.w || !size.h) throw new Error("Missing track geometry");
      return size;
    },
  };
}

// A gallery can mount several different shapes in one commit. Insert all
// samples before layout and read them before removing any of them.
export function measureSceneTracks(
  host: HTMLElement,
  samples: { className: string; sample: ReactNode }[],
  done: (sizes: TrackSize[] | null) => void,
) {
  const probes = samples.map(({ className, sample }) => trackProbe(className, sample));
  const observer = new ResizeObserver(() => {
    let sizes: TrackSize[] | null;
    try {
      sizes = probes.map((probe) => probe.read());
    } catch {
      sizes = null;
    }
    dispose();
    done(sizes);
  });
  function dispose() {
    observer.disconnect();
    for (const { track } of probes) track.remove();
    probes.length = 0;
  }
  host.append(...probes.map(({ track }) => track));
  observer.observe(host);
  return dispose;
}

// A single real cell supplies the flex track's responsive size, including
// captions. Resolve once per track, never in the remote or animation loop.
export function trackMeasure(host: HTMLElement, sizes = new Map<string, TrackSize>(), scope = "") {
  return (key: string, className: string, sample: ReactNode) => {
    const trackKey = JSON.stringify([scope, key, className]);
    const cached = sizes.get(trackKey);
    if (cached) return cached;
    const { track, read } = trackProbe(className, sample);
    host.append(track);
    try {
      const size = read();
      if (sizes.size >= 32) sizes.delete(sizes.keys().next().value!);
      sizes.set(trackKey, size);
      return size;
    } finally {
      track.remove();
    }
  };
}

// Computed shadows are color-first, with pixel lengths. Chromium also
// lists Tailwind's transparent ring layers before the actual drop shadow.
function shadowParts(part: string) {
  const match = /^\s*(rgba?\([^)]+\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px(?: (-?[\d.]+)px)?$/.exec(
    part,
  );
  if (!match || (match[1].endsWith(", 0)") && match[1].startsWith("rgba("))) return;
  return match;
}

export function sceneShadow(value: string | undefined, inset = false) {
  if (!value || value === "none") return;
  for (const part of value.split(/,(?![^()]*\))/)) {
    if (part.endsWith(" inset") !== inset) continue;
    const match = shadowParts(inset ? part.slice(0, -6) : part);
    if (!match || Number(match[5])) continue;
    return { color: match[1], x: Number(match[2]), y: Number(match[3]), blur: Number(match[4]) };
  }
}

export function outerBoxShadows(value: string | undefined) {
  if (!value || value === "none") return;
  const layers = [];
  // CSS lists the frontmost shadow first. Paint from the back.
  for (const part of value.split(/,(?![^()]*\))/).reverse()) {
    const m = shadowParts(part);
    if (m)
      layers.push({
        color: m[1],
        x: Number(m[2]),
        y: Number(m[3]),
        blur: Number(m[4]),
        spread: Number(m[5] ?? 0),
      });
  }
  return layers.length ? layers : undefined;
}

function castShadow(
  c: CanvasRenderingContext2D,
  shadow: NonNullable<ReturnType<typeof sceneShadow>>,
) {
  c.shadowColor = shadow.color;
  c.shadowOffsetX = shadow.x;
  c.shadowOffsetY = shadow.y;
  c.shadowBlur = shadow.blur;
}

// webOS 22 lacks canvas letterSpacing. Keep complex scripts together for
// shaping and only position individual glyphs for widely spaced Latin labels.
function paintTrackedLine(
  c: Context,
  text: string,
  x: number,
  y: number,
  width: number,
  tracking: number,
  outline: number,
  advances?: number[],
  measured?: number,
) {
  if (!tracking) {
    c.fillText(text, x, y, width);
    if (outline) c.strokeText(text, x, y, width);
    return;
  }
  const advance = (measured ?? c.measureText(text).width) + text.length * tracking;
  if (tracking < 0 || advance > width + 1 || !/^[ -~]+$/.test(text)) {
    const fit = Math.min(width, Math.max(1, advance));
    c.fillText(text, x, y, fit);
    if (outline) c.strokeText(text, x, y, fit);
    return;
  }
  const align = c.textAlign;
  if (align === "center") x -= advance / 2;
  else if (align === "right") x -= advance;
  c.textAlign = "left";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    c.fillText(char, x, y);
    if (outline) c.strokeText(char, x, y);
    if (i + 1 < text.length) {
      const step = advances
        ? (advances[text.charCodeAt(i)] ??= c.measureText(char).width)
        : c.measureText(char).width;
      x += step + tracking;
    }
  }
  c.textAlign = align;
}

// Canvas "middle" centers the em square. CSS centers the font's ascent
// and descent in its line box, which can differ by several pixels for
// display fonts. Keep only numeric metrics, shared across live labels.
const fontBoxes = new Map<string, { ascent: number; height: number }>();
function lineOffset(c: Context, font: string, lineHeight: number) {
  if (typeof TextMetrics === "undefined" || !("fontBoundingBoxAscent" in TextMetrics.prototype))
    return 0;
  if (document.fonts?.status === "loading") {
    fontBoxes.clear();
    return 0;
  }
  let box = fontBoxes.get(font);
  if (!box) {
    const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = c.measureText("M");
    if (!(ascent + descent > 0)) return 0;
    box = { ascent, height: ascent + descent };
    if (fontBoxes.size >= 96) fontBoxes.clear();
    fontBoxes.set(font, box);
  }
  return Math.floor((lineHeight - box.height) / 2) + box.ascent - lineHeight / 2;
}

function textRun(
  style: CSSStyleDeclaration,
  index: number,
  x: number,
  y: number,
  width: number,
  height?: number,
  fits = false,
  alignBottom = false,
  live = false,
): Draw {
  const size = px(style.fontSize);
  const lineHeight = px(style.lineHeight) || size * 1.2;
  const lines =
    Number.parseInt(style.webkitLineClamp) ||
    (height && style.whiteSpace === "normal" ? Math.max(1, Math.round(height / lineHeight)) : 1);
  const font =
    style.fontStyle + " " + style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
  const color = style.color,
    uppercase = style.textTransform === "uppercase";
  const align =
    (style.display.includes("flex") && style.justifyContent === "center") ||
    (style.display.includes("grid") && style.justifyItems === "center")
      ? "center"
      : style.textAlign;
  const spacing = style.letterSpacing;
  const outline = px(style.webkitTextStrokeWidth);
  const outlineColor = outline ? style.webkitTextStrokeColor : "";
  const shadow = sceneShadow(style.textShadow);
  // Start with roughly a line of text. A clamped episode summary can be
  // hundreds of words long, and measureText shapes the entire input.
  const probe = Math.max(8, Math.ceil((width * 2.5) / (size || 16)));
  // A draw plan owns a single font. Only the legacy ASCII fallback paints
  // individual glyphs, so its width table has at most 95 entries.
  let advances: number[] | undefined;
  return (c, values) => {
    c.font = font;
    if (shadow) {
      c.save();
      castShadow(c, shadow);
    }
    c.fillStyle = color;
    if (outline) {
      c.lineWidth = outline;
      c.strokeStyle = outlineColor;
      c.lineJoin = "round";
    }
    c.textBaseline = "middle";
    const tracking = "letterSpacing" in c ? 0 : px(spacing);
    if (tracking > 0 && !advances && document.fonts?.status !== "loading") advances = [];
    if ("letterSpacing" in c) c.letterSpacing = spacing === "normal" ? "0px" : spacing;
    let left = x;
    if (align === "center") {
      c.textAlign = "center";
      left += width / 2;
    } else if (align === "end" || align === "right") {
      c.textAlign = "right";
      left += width;
    }
    let text = uppercase ? values[index].toUpperCase() : values[index];
    // A template is measured once. A two-line clamp aligned to the end
    // of a flex column needs the same bottom edge for shorter titles too.
    let top = live ? y + lineOffset(c, font, lineHeight) : y;
    for (let i = 0; i < lines && text; i++) {
      if (fits && lines === 1) {
        paintTrackedLine(c, text, left, top + 0.5 * lineHeight, width, tracking, outline, advances);
        break;
      }
      let hi = Math.min(probe, text.length);
      let measured = c.measureText(text.slice(0, hi)).width;
      while (hi < text.length && measured + tracking * hi <= width + 1) {
        hi = Math.min(text.length, hi * 2);
        measured = c.measureText(text.slice(0, hi)).width;
      }
      // Older canvas engines ignore CSS tracking. Allow the measured
      // negative spacing and subpixel rounding before adding an ellipsis.
      const fitsLine = measured + tracking * hi <= width + 1;
      if (i === 0 && alignBottom && height && lines === 2)
        top += height - (fitsLine ? 1 : 2) * lineHeight;
      const baseline = top + (i + 0.5) * lineHeight;
      if (fitsLine) {
        paintTrackedLine(c, text, left, baseline, width, tracking, outline, advances, measured);
        break;
      }
      const end = i === lines - 1;
      // Estimate the break from the measured advances, always checking
      // the actual shaped prefix. Fall back to bisection for uneven runs.
      let lo = 0,
        lowWidth = 0,
        highWidth = measured + tracking * hi;
      for (let attempt = 0; lo + 1 < hi; attempt++) {
        const fraction = attempt < 3 ? (width - lowWidth) / (highWidth - lowWidth) : 0.5;
        const mid = Math.max(lo + 1, Math.min(hi - 1, lo + Math.floor((hi - lo) * fraction)));
        const candidate = text.slice(0, mid) + (end ? "…" : "");
        const advance = c.measureText(candidate).width + tracking * candidate.length;
        if (advance <= width) {
          lo = mid;
          lowWidth = advance;
        } else {
          hi = mid;
          highWidth = advance;
        }
      }
      if (!end) lo = text.lastIndexOf(" ", lo) > 0 ? text.lastIndexOf(" ", lo) : lo;
      if (lo && /[\uD800-\uDBFF]/.test(text[lo - 1])) lo--;
      paintTrackedLine(
        c,
        text.slice(0, lo).trimEnd() + (end ? "…" : ""),
        left,
        baseline,
        width,
        tracking,
        outline,
        advances,
      );
      text = text.slice(lo).trimStart();
    }
    if (shadow) c.restore();
  };
}

type Matrix = Pick<DOMMatrixReadOnly, "a" | "b" | "c" | "d" | "e" | "f">;

// Strip cards are measured relative to their own screen bounds. The
// marquee translation cancels out, leaving the offset from the local
// origin to the leftmost and topmost transformed corners.
export function stripCardMatrix({ a, b, c, d }: Matrix, width: number, height: number) {
  return [
    a,
    b,
    c,
    d,
    -Math.min(0, a * width) - Math.min(0, c * height),
    -Math.min(0, b * width) - Math.min(0, d * height),
  ];
}

// An affine transform preserves the centre of a rectangle. Its bounding
// box spans |a|w + |c|h by |b|w + |d|h. Recover the layout box without
// cloning the DOM or changing transforms on the interactive controls.
export function localCardBox(
  x: number,
  y: number,
  w: number,
  h: number,
  parent: Matrix,
  own?: Matrix,
  ox = 0,
  oy = 0,
  layout?: Pick<HTMLElement, "offsetWidth" | "offsetHeight">,
) {
  const { a, b, c, d, e, f } = parent;
  const det = a * d - b * c;
  const tx = x + w / 2 - e,
    ty = y + h / 2 - f;
  const cx = (d * tx - c * ty) / det,
    cy = (a * ty - b * tx) / det;
  const aa = Math.abs(own ? a * own.a + c * own.b : a);
  const ab = Math.abs(own ? b * own.a + d * own.b : b);
  const ac = Math.abs(own ? a * own.c + c * own.d : c);
  const ad = Math.abs(own ? b * own.c + d * own.d : d);
  const span = aa * ad - ab * ac;
  // A 45-degree caret loses its aspect ratio in screen coordinates.
  // Only then read the untransformed dimensions from the live element.
  if (Math.abs(det) < 1e-6) throw new Error("Ambiguous control transform");
  let width, height;
  if (Math.abs(span) < 1e-6) {
    if (!layout?.offsetWidth || !layout.offsetHeight)
      throw new Error("Ambiguous control transform");
    width = layout.offsetWidth;
    height = layout.offsetHeight;
  } else {
    width = Math.max(0, (ad * w - ac * h) / span);
    height = Math.max(0, (aa * h - ab * w) / span);
  }
  const dx = width / 2 - ox,
    dy = height / 2 - oy;
  return {
    x: cx - (own ? ox + own.a * dx + own.c * dy + own.e : width / 2),
    y: cy - (own ? oy + own.b * dx + own.d * dy + own.f : height / 2),
    w: width,
    h: height,
  };
}

// CSS fades a stacking context after painting its children. Multiplying
// every gradient stop and child by the parent opacity leaks the underlying
// poster through an otherwise opaque cover. Build the group once at upload.
function fadeGroup(paint: Draw, opacity: number): Draw {
  return (target, values, primary, media, images) => {
    const layer = document.createElement("canvas");
    layer.width = target.canvas.width;
    layer.height = target.canvas.height;
    const scratch = layer.getContext("2d");
    if (!scratch) throw new Error("Control layer unavailable");
    target.save();
    try {
      scratch.setTransform(target.getTransform());
      paint(scratch, values, primary, media, images);
      target.resetTransform();
      target.globalAlpha *= opacity;
      target.drawImage(layer, 0, 0);
    } finally {
      target.restore();
      layer.width = 0;
    }
  };
}

const skipBox: Draw = () => {};

function cardPath(x: number, y: number, w: number, h: number, r: number) {
  const path = new Path2D();
  if (r) {
    path.moveTo(x + r, y);
    path.arcTo(x + w, y, x + w, y + h, r);
    path.arcTo(x + w, y + h, x, y + h, r);
    path.arcTo(x, y + h, x, y, r);
    path.arcTo(x, y, x + w, y, r);
    path.closePath();
  } else path.rect(x, y, w, h);
  return path;
}

function compile(
  box: Box,
  el: HTMLElement,
  origin: DOMRect,
  sx: number,
  sy: number,
  transforms: "template" | "live" | "flat",
  focused = false,
  parent?: DOMMatrixReadOnly,
): Draw {
  const style = getComputedStyle(el);
  // The handoff hides a native slot only because we already drew it.
  // Don't bake that temporary transparency into the next texture.
  const opacity = Number(style.opacity);
  if (!opacity) return skipBox;
  const rect = box.rect ?? el.getBoundingClientRect();
  if (transforms !== "live" && (!rect.width || !rect.height) && !box.children.length)
    return skipBox;
  let x = (rect.left - origin.left) * sx,
    y = (rect.top - origin.top) * sy,
    w = rect.width * sx,
    h = rect.height * sy;
  const transform = transforms === "flat" ? "" : style.transform;
  const matrix = transform && transform !== "none" ? new DOMMatrixReadOnly(transform) : undefined;
  const [ox, oy] = matrix ? style.transformOrigin.split(" ").map(px) : [0, 0];
  if (parent || matrix) {
    if (matrix && !matrix.is2D) throw new Error("Unsupported 3D transform");
    const outer = parent ?? new DOMMatrixReadOnly();
    ({ x, y, w, h } = localCardBox(x, y, w, h, outer, matrix, ox, oy, el));
    if (matrix)
      parent = outer
        .translate(x + ox, y + oy)
        .multiply(matrix)
        .translate(-x - ox, -y - oy);
  }
  const inset = focused && el.dataset.tvFocused === "true";
  const stroke = inset
    ? style.getPropertyValue("--color-accent").trim() || "white"
    : focused
      ? style.getPropertyValue("--bp-focus-stroke").trim() || "white"
      : "";
  const underlay = focused ? style.getPropertyValue("--bp-void").trim() || "black" : "";
  const fill = needsColorMixFallback
    ? tokenBackground(style, el.getAttribute("class") ?? "")
    : style.backgroundColor;
  const radius = style.borderTopLeftRadius;
  const r = Math.min(w / 2, h / 2, px(radius) * (radius.endsWith("%") ? Math.min(w, h) / 100 : 1));
  const layers = backgroundLayers(style.backgroundImage, w, h);
  const shadows = outerBoxShadows(style.boxShadow);
  const innerShadow = style.boxShadow?.includes(" inset")
    ? sceneShadow(style.boxShadow, true)
    : undefined;
  const border = px(style.borderTopWidth);
  const left = px(style.borderLeftWidth),
    right = px(style.borderRightWidth),
    bottom = px(style.borderBottomWidth);
  // Split controls use a single separator instead of a full outline.
  const edges =
    border !== left || border !== right || border !== bottom
      ? {
          left: style.borderLeftColor,
          right: style.borderRightColor,
          bottom: style.borderBottomColor,
        }
      : undefined;
  const borderColor = style.borderTopColor;
  const dashed = style.borderTopStyle === "dashed";
  const clip = [style.overflow, style.overflowX, style.overflowY].some(
    (value) => value && value !== "visible",
  );
  let path = cardPath(x, y, w, h, r);
  const l = px(style.paddingLeft) + left,
    t = px(style.paddingTop) + border;
  // A start-anchored status badge sits outside the flow of the card.
  // Vary its background with the same font and tracking as textRun. A
  // wrapping label needs its own CSS measurement before we paint anything.
  const horizontal = l + px(style.paddingRight) + right;
  const available = origin.width * sx - x - horizontal;
  if (
    box.fitBadge &&
    box.text != null &&
    style.position === "absolute" &&
    !matrix &&
    !layers.length &&
    !style.textAlign.match(/center|right|end/) &&
    h - t - px(style.paddingBottom) - bottom <=
      (px(style.lineHeight) || px(style.fontSize) * 1.2) + 1
  ) {
    const index = box.text;
    const font =
      style.fontStyle + " " + style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
    const spacing = style.letterSpacing;
    const upper = style.textTransform === "uppercase";
    box.fitBadge = (c, values) => {
      const label = upper ? values[index].toUpperCase() : values[index];
      c.save();
      c.font = font;
      const tracking = "letterSpacing" in c ? 0 : px(spacing);
      if ("letterSpacing" in c) c.letterSpacing = spacing === "normal" ? "0px" : spacing;
      const advance = c.measureText(label).width + tracking * label.length;
      c.restore();
      if (!(advance > 0 && advance <= available)) return false;
      if (advance + horizontal !== w) {
        w = advance + horizontal;
        path = cardPath(x, y, w, h, Math.min(w / 2, r));
      }
      return true;
    };
  }
  const bottomCaption =
    box.text != null &&
    !box.live &&
    style.webkitLineClamp === "2" &&
    !!el.parentElement &&
    getComputedStyle(el.parentElement).flexDirection === "column" &&
    getComputedStyle(el.parentElement).justifyContent === "flex-end";
  const text =
    box.text == null
      ? null
      : textRun(
          style,
          box.text,
          x + l,
          y +
            (((style.display.includes("flex") || style.display.includes("grid")) &&
              style.alignItems === "center") ||
            (box.tag === "button" && !el.childElementCount && !style.display.includes("flex"))
              ? (h - (px(style.lineHeight) || px(style.fontSize) * 1.2)) / 2
              : t),
          box.fitBadge ? available : w - horizontal,
          h - t - px(style.paddingBottom) - bottom,
          // On webOS the canvas rounds glyph advances differently from CSS.
          // Respect an existing single line when the live element fits it.
          !!box.fitBadge ||
            (box.live &&
              el.clientWidth > 0 &&
              el.scrollWidth <= el.clientWidth &&
              el.scrollHeight <= el.clientHeight),
          bottomCaption,
          box.live,
        );
  const runs = box.runs?.map(({ index, rect }) => {
    const lineHeight = px(style.lineHeight) || px(style.fontSize) * 1.2;
    return textRun(
      style,
      index,
      (rect.left - origin.left) * sx,
      (rect.top + rect.height / 2 - origin.top) * sy - lineHeight / 2,
      rect.width * sx,
      undefined,
      true,
      false,
      box.live,
    );
  });
  const children = box.children.map((child, i) =>
    compile(child, el.children[i] as HTMLElement, origin, sx, sy, transforms, false, parent),
  );
  if (box.children.some((child) => child.props.style?.zIndex != null)) {
    const order = box.children.map((_, i) => px(getComputedStyle(el.children[i]).zIndex));
    const ordered = children
      .map((draw, i) => ({ draw, index: order[i] }))
      .sort((a, b) => a.index - b.index);
    for (let i = 0; i < children.length; i++) children[i] = ordered[i].draw;
  }
  const isImage = box.tag === "img";
  // A single full-size alpha mask fades the entire subtree, including
  // overlapping stroked glyphs. Leave custom sizing and tiling to the DOM.
  const source = style.webkitMaskImage || style.maskImage;
  const fade =
    source?.startsWith("linear-gradient(") &&
    (style.webkitMaskSize || style.maskSize) === "auto" &&
    (style.webkitMaskPosition || style.maskPosition) === "0% 0%" &&
    (!style.maskMode || style.maskMode === "match-source" || style.maskMode === "alpha")
      ? linearLayer(source, w, h)
      : null;
  const mask = fade ? null : cssMask(style, x, y, w, h);

  const imageIndex = box.props["data-scene-image"];
  const multiply = style.mixBlendMode === "multiply";
  const filter = style.filter;
  const cover = style.objectFit === "cover";
  const contain = style.objectFit === "contain";
  // Computed object-position resolves keywords such as object-top to
  // percentages. Preserve the focal point when cropping a texture.
  const position = isImage && style.objectPosition?.match(/^(-?[\d.]+)% (-?[\d.]+)%$/);
  const focalX = position ? Number(position[1]) / 100 : 0.5;
  const focalY = position ? Number(position[2]) / 100 : 0.5;
  const innerW = contain ? w - l - px(style.paddingRight) - right : w;
  const innerH = contain ? h - t - px(style.paddingBottom) - bottom : h;
  const hasMedia = box.props["data-scene-media"];
  const icon = box.vector && el instanceof SVGSVGElement ? vectorIcon(el) : box.icon;
  const group = !!fade || (opacity > 0 && opacity < 1 && children.length > 0);
  const outer = shadows?.map(({ spread, x: dx, y: dy, blur, color }) => {
    const width = w + spread * 2;
    const height = h + spread * 2;
    if (width <= 0 || height <= 0) return;
    const radius = r ? Math.max(0, Math.min(r + spread, width / 2, height / 2)) : 0;
    const caster = cardPath(x - spread + dx, y - spread + dy, width, height, radius);
    // CSS cuts the shadow out of the border box even with a transparent fill.
    const outside = new Path2D(path);
    const pad = Math.max(0, spread) + Math.max(Math.abs(dx), Math.abs(dy)) + blur * 2 + 1;
    outside.rect(x - pad, y - pad, w + 2 * pad, h + 2 * pad);
    return { caster, outside, color, blur };
  });
  const paint: Draw = (c, values, primary, media, images) => {
    const image = imageIndex == null ? primary : (images?.[imageIndex] ?? null);
    // A transparent layout wrapper can have no in-flow height while its
    // positioned children (ratings, awards, release badges) are visible.
    if ((!w || !h) && (clip || !children.length)) return;
    c.save();
    if (matrix) {
      c.translate(x + ox, y + oy);
      c.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
      c.translate(-x - ox, -y - oy);
    }
    if (!group) c.globalAlpha *= opacity;
    if (multiply) c.globalCompositeOperation = "multiply";
    if (mask) c.clip(mask);
    if (stroke && !inset) {
      c.strokeStyle = stroke;
      c.lineWidth = 8;
      c.stroke(path);
      c.strokeStyle = underlay;
      c.lineWidth = 4;
      c.stroke(path);
      // The crew strip has no background fill inside the ring.
      c.save();
      c.clip(path);
      c.clearRect(x, y, w, h);
      c.restore();
    }
    if (outer)
      for (const layer of outer) {
        if (!layer) continue;
        c.save();
        c.clip(layer.outside, "evenodd");
        if (layer.blur) {
          // Move the solid caster clear of the clip and cast back onto the card.
          const shift = c.canvas.width + w + Math.abs(x) + 1;
          const transform = c.getTransform();
          c.translate(-shift, 0);
          c.fillStyle = "black";
          c.shadowOffsetX = shift * transform.a;
          c.shadowOffsetY = shift * transform.b;
          c.shadowBlur = layer.blur;
          c.shadowColor = layer.color;
        } else c.fillStyle = layer.color;
        c.fill(layer.caster);
        c.restore();
      }
    if (fill !== "rgba(0, 0, 0, 0)") {
      c.fillStyle = fill;
      c.fill(path);
    }
    paintBackground(c, layers, path, x, y, w, h);
    // A short first caption can give a two-line clamp a one-line probe.
    // textRun enforces the line limit and grows up from the same baseline.
    if ((clip && !bottomCaption) || isImage) c.clip(path);
    if (isImage && image) {
      const filtered = filter && filter !== "none" && "filter" in c;
      if (filtered) {
        c.save();
        c.filter = filter;
      }
      // A filter may sample outside the visible crop, so leave its
      // source intact until the effect has been applied.
      if (cover && !filtered)
        drawCover(c, image, x, y, w, h, focalX, focalY, transforms === "flat" ? rect : undefined);
      else {
        const naturalWidth = "naturalWidth" in image ? image.naturalWidth : image.width;
        const naturalHeight = "naturalHeight" in image ? image.naturalHeight : image.height;
        const scale = contain
          ? Math.max(0, Math.min(innerW / naturalWidth, innerH / naturalHeight))
          : 1;
        const iw = contain ? naturalWidth * scale : w;
        const ih = contain ? naturalHeight * scale : h;
        const crop = cover
          ? coverCrop(w, h, naturalWidth, naturalHeight)
          : {
              x: contain ? l + (innerW - iw) * focalX : 0,
              y: contain ? t + (innerH - ih) * focalY : 0,
              w: iw,
              h: ih,
            };
        if (cover && position) {
          crop.x = (w - crop.w) * focalX;
          crop.y = (h - crop.h) * focalY;
        }
        c.drawImage(image, x + crop.x, y + crop.y, crop.w, crop.h);
      }
      if (filtered) c.restore();
    }
    if (innerShadow) {
      // Cast from outside the rounded box into its transparent center. The
      // clip removes the casting shape while keeping the shade over the image.
      const margin =
        2 * innerShadow.blur + Math.max(Math.abs(innerShadow.x), Math.abs(innerShadow.y)) + 1;
      const outside = new Path2D(path);
      outside.rect(x - margin, y - margin, w + 2 * margin, h + 2 * margin);
      c.save();
      c.clip(path);
      c.fillStyle = "black";
      castShadow(c, innerShadow);
      c.fill(outside, "evenodd");
      c.restore();
    }
    if (icon || (hasMedia && media)) {
      c.save();
      c.translate(x, y);
      (icon ?? media)!(c, w, h);
      c.restore();
    }
    if (text) text(c, values, image);
    if (runs) for (const run of runs) run(c, values, image);
    for (const child of children) child(c, values, primary, media, images);
    if (inset) {
      c.clip(path);
      c.lineWidth = 4;
      c.strokeStyle = stroke;
      c.stroke(path);
    } else if (edges) {
      c.clip(path);
      if (border) {
        c.fillStyle = borderColor;
        c.fillRect(x, y, w, border);
      }
      if (bottom) {
        c.fillStyle = edges.bottom;
        c.fillRect(x, y + h - bottom, w, bottom);
      }
      if (left) {
        c.fillStyle = edges.left;
        c.fillRect(x, y + border, left, h - border - bottom);
      }
      if (right) {
        c.fillStyle = edges.right;
        c.fillRect(x + w - right, y + border, right, h - border - bottom);
      }
    } else if (border) {
      c.clip(path);
      c.strokeStyle = borderColor;
      c.lineWidth = border * 2;
      if (dashed) c.setLineDash([border * 3, border * 2]);
      c.stroke(path);
    }
    if (fade) {
      const gradient = c.createLinearGradient(x + fade.x0, y + fade.y0, x + fade.x1, y + fade.y1);
      for (const stop of fade.stops) gradient.addColorStop(stop.at, stop.color);
      c.globalCompositeOperation = "destination-in";
      c.fillStyle = gradient;
      c.fillRect(x, y, w, h);
    }
    c.restore();
  };
  return group ? fadeGroup(paint, opacity) : paint;
}

// Episodes, cast and posters on one title can all use different palettes.
// Scope entries individually so switching rows doesn't flush the other
// measurements. The same size and plan limits cover all palettes together.
const detailSizes = new Map<string, TrackSize>();
const detailPlans = new Map<string, Draw>();

export function detailTemplates(host: HTMLElement, key: string) {
  return {
    measure: trackMeasure(host, detailSizes, key),
    templates: cardTemplates(host, detailPlans, key + "\n"),
  };
}

// The cache belongs to one themed surface. No per-item DOM, selector
// matching or layout work survives into a retained WebGL animation.
export function cardTemplates(host: HTMLElement, plans = new Map<string, Draw>(), scope = "") {
  const shapes = new WeakMap<object, ReturnType<typeof cardShape>>();
  return function paint(
    c: Context,
    element: ReactNode,
    image: PosterImage | null,
    media?: Media,
    images?: Images,
    flexible = true,
  ): void {
    const { width, height } = c.canvas;
    const cached = flexible && isValidElement(element) ? shapes.get(element) : undefined;
    const shape = cached ?? cardShape(element, flexible);
    if (flexible && !cached && isValidElement(element)) shapes.set(element, shape);
    const key = scope + width + "x" + height + shape.key;
    let draw = plans.get(key);
    if (!draw) {
      const probe = createProbe(shape.root, shape.values, width);
      Object.assign(probe.style, {
        position: "absolute",
        visibility: "hidden",
        pointerEvents: "none",
        transition: "none",
        animation: "none",
        width: width + "px",
        height: height + "px",
      });
      // The scene owns the card's outer zoom. Recover descendant geometry
      // like live controls so theme transforms need only one layout pass.
      probe.style.setProperty("transform", "none", "important");
      probe.setAttribute("aria-hidden", "true");
      host.append(probe);
      try {
        // A tab can still be scaling into view on the first texture upload.
        // Resolve its descendant rectangles in local, unscaled card pixels.
        const origin = probe.getBoundingClientRect();
        if (!origin.width || !origin.height) throw new Error("Missing card layout");
        shape.root.rect = origin;
        draw = compile(
          shape.root,
          probe,
          origin,
          width / origin.width,
          height / origin.height,
          "template",
        );
        if (shape.badge?.fitBadge) badgeFits.set(draw, shape.badge.fitBadge);
        if (plans.size >= 64) plans.delete(plans.keys().next().value!);
        plans.set(key, draw);
      } finally {
        probe.remove();
      }
    }
    if (shape.badge && !badgeFits.get(draw)?.(c, shape.values))
      return paint(c, element, image, media, images, false);
    draw(c, shape.values, image, media, images);
  };
}
