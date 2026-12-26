import { readLaunchAnimation } from "./preference";
import { type Box, fitViewBox, flipFor } from "./geometry";
import { FLIGHT_EASING, FLIGHT_MS, LAND_MS } from "./timeline";

/**
 * The end of the launch animation on a television: the start logo flies into Big Picture's own.
 * The TVs keep their own arrivals (webos/launch.css, index-tv.html), which play before any script
 * runs. Only transforms and opacity move, so the flight stays smooth while Home is still loading.
 */

/** Where the ship and the word are drawn in webos/harbor-ship.webp and harbor-wordmark.webp. */
const ART = { width: 640, height: 240 };
const SHIP_INK: Box = { x: 20, y: 41, width: 138, height: 129 };
const WORD_INK: Box = { x: 177, y: 71, width: 437, height: 99 };
const SHIP_ORIGIN = { x: 0.14, y: 0.56 };
// A lost finish event must never leave the copies or the hidden logo behind.
const LATE_MS = 250;
/** Anything that opens over Home, where a logo flying to the bar would cross it. */
const COVERS =
  "[data-bp-onboard-frame],[data-bp-who-tile],[data-bp-dialog],[data-player-video-mount]";

type Flight = {
  el: HTMLElement;
  /** The drawn part of `el` and the point its transform turns around, in screen px. */
  ink: Box;
  origin: { x: number; y: number };
  from: string;
  target: Element;
  to: Box;
};

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
};

export function tvDockAllowed(): boolean {
  return (
    readLaunchAnimation() &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.querySelector(COVERS)
  );
}

function onScreen(el: Element | null): el is Element {
  if (!el || el.closest("[hidden],[inert],[data-layer-inactive]")) return false;
  const r = el.getBoundingClientRect();
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.left >= 0 &&
    r.top >= 0 &&
    r.right <= window.innerWidth &&
    r.bottom <= window.innerHeight &&
    getComputedStyle(el).visibility !== "hidden"
  );
}

/** Big Picture's own logo. A custom one carries no `data-boot-dock`, so nothing flies to it. */
export function tvDockTarget(kind: "mark" | "word"): Element | null {
  const el = document.querySelector(`[data-bp-top-bar] [data-boot-dock="${kind}"]`);
  return onScreen(el) ? el : null;
}

export function markInk(mark: Element): Box {
  const [, , width, height] = (mark.getAttribute("viewBox") ?? "0 0 1 1").split(" ").map(Number);
  return fitViewBox(boxOf(mark), width, height);
}

/** The drawn letters of a one-line label, which its own box surrounds with the font's spacing. */
export function wordInk(label: Element): Box {
  const box = boxOf(label);
  const style = getComputedStyle(label);
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return box;
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const m = context.measureText(label.textContent?.trim() ?? "");
  const left = -m.actualBoundingBoxLeft;
  const right = m.width - m.actualBoundingBoxRight;
  // An inline label's box is the font's own ascent and descent around the baseline.
  const line = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
  const baseline = box.y + (box.height - line) / 2 + m.fontBoundingBoxAscent;
  return {
    x: box.x + left,
    y: baseline - m.actualBoundingBoxAscent,
    width: box.width - left - right,
    height: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
  };
}

function flyLogo(flights: Flight[], ended?: () => void): void {
  let over = false;
  const land = () => {
    if (over) return;
    over = true;
    // The real logo shows at once under the landed copy, which then fades out over it.
    for (const { el, target } of flights) {
      target.removeAttribute("data-boot-hidden");
      el.style.transition = `opacity ${LAND_MS}ms linear`;
      el.style.opacity = "0";
    }
    window.setTimeout(() => {
      for (const { el } of flights) el.remove();
      ended?.();
    }, LAND_MS + 40);
  };
  for (const { el, ink, origin, from, target, to } of flights) {
    const flip = flipFor(origin, ink, to);
    target.setAttribute("data-boot-hidden", "");
    const flight = el.animate(
      [
        { transform: from },
        { transform: `translate(${flip.tx}px, ${flip.ty}px) scale(${flip.scale})` },
      ],
      { duration: FLIGHT_MS, easing: FLIGHT_EASING, fill: "forwards" },
    );
    flight.onfinish = land;
  }
  window.setTimeout(land, FLIGHT_MS + LATE_MS);
}

function overlay(box: Box, origin: { x: number; y: number }): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.className = "tv-dock-copy";
  el.style.cssText =
    "position:fixed;z-index:2147483001;pointer-events:none;will-change:transform,opacity;" +
    `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;` +
    `transform-origin:${origin.x - box.x}px ${origin.y - box.y}px`;
  return el;
}

/** Android TV: `mark` is the intro's still logo. False when it cannot dock and should just fade. */
export function dockTvMark(mark: SVGSVGElement): boolean {
  const target = tvDockTarget("mark");
  if (!target || !tvDockAllowed()) return false;
  const box = boxOf(mark);
  if (!(box.width > 0)) return false;
  const origin = { x: box.x, y: box.y };
  const el = overlay(box, origin);
  el.style.color = getComputedStyle(mark).color;
  const copy = mark.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute("class");
  copy.style.cssText = "display:block;width:100%;height:100%";
  el.append(copy);
  document.body.append(el);
  mark.style.visibility = "hidden";
  flyLogo([{ el, ink: markInk(mark), origin, from: "none", target, to: markInk(target) }]);
  return true;
}

/** LG: flies the settled ship and word of webos/launch.css while `dismiss` fades the backdrop. */
export function leaveWebOsSplash(dismiss: () => void): void {
  const boot = document.getElementById("harbor-boot");
  const copies: HTMLElement[] = [];
  try {
    const mark = tvDockTarget("mark");
    const ship = boot && getComputedStyle(boot, "::after");
    // Still arriving, a custom launch logo, or something in front of Home: fade as before.
    if (!boot || !ship || !mark || ship.opacity !== "1" || !tvDockAllowed()) return dismiss();
    const art: Box = {
      x: parseFloat(ship.left),
      y: parseFloat(ship.top),
      width: parseFloat(ship.width),
      height: parseFloat(ship.height),
    };
    if (!(art.width > 0) || !ship.backgroundImage.includes("url(")) return dismiss();
    const scale = art.width / ART.width;
    const inArt = (ink: Box): Box => ({
      x: art.x + ink.x * scale,
      y: art.y + (art.height - ART.height * scale) / 2 + ink.y * scale,
      width: ink.width * scale,
      height: ink.height * scale,
    });
    const origin = {
      x: art.x + art.width * SHIP_ORIGIN.x,
      y: art.y + art.height * SHIP_ORIGIN.y,
    };
    const copyOf = (style: CSSStyleDeclaration, from: string) => {
      const el = overlay(art, origin);
      el.style.background = `${style.backgroundImage} center / contain no-repeat`;
      el.style.transform = from;
      document.body.append(el);
      copies.push(el);
      return el;
    };
    const flights: Flight[] = [
      {
        el: copyOf(ship, ship.transform),
        ink: inArt(SHIP_INK),
        origin,
        from: ship.transform,
        target: mark,
        to: markInk(mark),
      },
    ];
    const word = tvDockTarget("word");
    if (word) {
      // The two drawings of the word differ a little in height, so they meet on the baseline.
      const label = wordInk(word);
      const from = inArt(WORD_INK);
      const height = (from.height * label.width) / from.width;
      flights.push({
        el: copyOf(getComputedStyle(boot, "::before"), "none"),
        ink: from,
        origin,
        from: "none",
        target: word,
        to: { ...label, y: label.y + label.height - height, height },
      });
    }
    // The copies get two frames to be drawn over the originals, so the swap cannot flash.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        boot.setAttribute("data-docking", "");
        dismiss();
        flyLogo(flights);
      }),
    );
  } catch (error) {
    console.warn("[boot] the logo could not dock", error);
    for (const el of copies) el.remove();
    dismiss();
  }
}
