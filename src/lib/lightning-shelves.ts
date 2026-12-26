import { createElement, memo } from "react";
import { createRoot, LightningViewElement } from "@plextv/react-lightning";
import { lightningFlexbox } from "./scene/lightning-flexbox";
import { type Node as SceneNode } from "@solidtv/renderer";
import { RendererMain } from "./lightning-engine";
import { coverCrop } from "./poster-scene-layout";

type View = { node: SceneNode };
type Card = {
  id: number;
  image: HTMLImageElement;
  button: HTMLElement;
  src: string;
  width: number;
  height: number;
  x: number;
  y: number;
  radius: number;
  title: string;
  ink: string;
  stroke: string;
  font: string;
  caption: number;
  art?: SceneNode;
  ring?: SceneNode;
  box?: SceneNode;
};
type Shelf = {
  id: number;
  track: HTMLElement;
  cards: Card[];
  node?: SceneNode;
  top: number;
  left: number;
};

function rounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Rasterize captions and the artwork once. The LG's Chromium predates
// roundRect. Focus, scrolling and zoom only change retained node properties.
function raster(card: Card, ring: boolean) {
  const { width: w, height: h, radius: r, caption, image } = card;
  const canvas = document.createElement("canvas");
  canvas.width = w + 12;
  canvas.height = h + 12 + caption;
  const ctx = canvas.getContext("2d")!;
  if (ring) {
    ctx.strokeStyle = card.stroke;
    ctx.lineWidth = 3;
    rounded(ctx, 3, 3, w + 6, h + 6, r + 3);
    ctx.stroke();
  } else {
    ctx.save();
    rounded(ctx, 6, 6, w, h, r);
    ctx.clip();
    const crop = coverCrop(w, h, image.naturalWidth, image.naturalHeight);
    ctx.drawImage(image, 6 + crop.x, 6 + crop.y, crop.w, crop.h);
    ctx.restore();
    if (caption) {
      ctx.fillStyle = card.ink;
      ctx.font = card.font;
      ctx.textBaseline = "bottom";
      const lines = card.title.split(/\s+/);
      let line = lines.shift() ?? "";
      while (lines.length && ctx.measureText(line + " " + lines[0]).width <= w)
        line += " " + lines.shift();
      if (lines.length) ctx.fillText(line, 6, h + caption - 13, w);
      ctx.fillText(lines.length ? lines.join(" ") : line, 6, h + caption + 5, w);
    }
  }
  // SolidTV 2.0.11 passes this source to texImage2D. A canvas can be
  // uploaded directly, avoiding a synchronous pixel readback per card.
  return canvas;
}

const Tile = memo(function Tile({ card }: { card: Card }) {
  const { width: w, height: h, caption } = card;
  const layer = (ring: boolean) =>
    createElement("lng-view", {
      ref: (view: View | null) => {
        if (ring) card.ring = view?.node;
        else {
          card.art = view?.node;
          view?.node.on("loaded", () => {
            if (card.art === view.node && card.image.src === card.src && card.image.isConnected)
              card.button.setAttribute("data-lightning-painted", "");
          });
          // A cross-origin canvas can be refused by WebGL. SolidTV reports
          // this via its uploader, so no separate readback probe is needed.
          view?.node.on("failed", () => {
            if (card.art === view.node) card.button.removeAttribute("data-lightning-painted");
          });
        }
      },
      texture: {
        type: "ImageTexture",
        props: {
          ...(ring ? { key: ["focus", w, h, caption, card.radius, card.stroke].join("-") } : {}),
          src: () => raster(card, ring),
        },
      },
      style: {
        x: -6,
        y: -6,
        w: w + 12,
        h: h + caption + 12,
        alpha: ring ? 0 : 1,
        color: 0xffffffff,
        textureOptions: { preload: true },
      },
    });
  return createElement(
    "lng-view",
    {
      ref: (view: View | null) => {
        card.box = view?.node;
      },
      style: { x: card.x, y: card.y, w, h, color: 0 },
    },
    layer(false),
    layer(true),
  );
});

function Rail({ shelves, width, height }: { shelves: Shelf[]; width: number; height: number }) {
  // Plex binds the outer element directly to renderer.root. Keep it mounted
  // when a shelf is culled, otherwise removing that shelf destroys the scene.
  return createElement(
    "lng-view",
    { style: { w: width, h: height, color: 0 } },
    shelves.map((shelf) =>
      createElement(
        "lng-view",
        {
          key: shelf.id,
          ref: (view: View | null) => {
            shelf.node = view?.node;
          },
          style: {
            x: shelf.left,
            y: shelf.top,
            w: shelf.track.clientWidth,
            h: shelf.track.clientHeight,
            color: 0,
            clipping: true,
          },
        },
        shelf.cards.map((card) => createElement(Tile, { card, key: card.id })),
      ),
    ),
  );
}

export async function mountLightningShelves(host: HTMLElement) {
  const page = host.closest<HTMLElement>("[data-bp-viewport],[data-home-page]");
  if (!page) return;
  const viewport = page;
  const bp = page.hasAttribute("data-bp-viewport");
  const content = page.querySelector<HTMLElement>("[data-bp-scroll-y]") ?? host.parentElement!;
  const width = host.clientWidth,
    height = page.clientHeight;
  if (!width || !height) return;
  const root = await createRoot(host, {
    plugins: [lightningFlexbox],
    isPrimaryRenderer: false,
    fonts: [],
    includeCanvasFontRenderer: false,
    appWidth: width,
    appHeight: height,
    devicePhysicalPixelRatio: 1,
    deviceLogicalPixelRatio: 1,
    clearColor: 0,
    boundsMargin: 0,
    numImageWorkers: 0,
    textureProcessingTimeLimit: 1,
    textureMemory: { criticalThreshold: 78000000, cleanupInterval: 5000 },
  });
  const renderer = root.renderer as unknown as RendererMain;
  if (!(renderer instanceof RendererMain)) {
    root.unmount();
    throw new Error("Unexpected Home engine");
  }
  const canvas = renderer.canvas;
  canvas.style.position = "sticky";
  const pageStyle = getComputedStyle(viewport);
  // Standard's scrolling main has padding inside its sticky scrollport.
  // Align the canvas with the same viewport coordinates as the focus engine.
  const inset = parseFloat(pageStyle.paddingTop) || 0;
  canvas.style.top = -inset + "px";
  if (!bp) host.style.bottom = -parseFloat(pageStyle.paddingBottom) + "px";
  host.dataset.lightningEngine = "solidtv";
  let seq = 0,
    timer = 0,
    animation = 0,
    disposed = false;
  let shelves: Shelf[] = [];
  const tracks = new WeakMap<HTMLElement, number>();
  let focused: Card | undefined;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function position() {
    const y = Math.max(inset, viewport.scrollTop);
    for (const shelf of shelves) {
      if (!shelf.node) continue;
      shelf.node.y = shelf.top - y;
      if (shelf.node.y > height || shelf.node.y < -height) continue;
      const x = shelf.track.scrollLeft;
      for (const card of shelf.cards) if (card.box) card.box.x = card.x - x;
    }
  }
  function focus() {
    const next = shelves.flatMap((s) => s.cards).find((c) => c.button === document.activeElement);
    if (next === focused) return;
    const previous = focused;
    focused = next;
    cancelAnimationFrame(animation);
    const start = performance.now();
    function tick(now: number) {
      const p = reduced.matches ? 1 : 1 - Math.pow(1 - Math.min(1, (now - start) / 190), 3);
      if (previous?.ring) previous.ring.alpha = 0;
      if (previous?.box) previous.box.scale = 1;
      if (next?.ring) next.ring.alpha = 1;
      if (next?.box) next.box.scale = 1 + 0.03 * p;
      if (p < 1) animation = requestAnimationFrame(tick);
    }
    tick(start);
  }
  function sample() {
    if (disposed || !viewport.offsetWidth) return;
    if (width !== host.clientWidth || height !== viewport.clientHeight) return dispose();
    if (bp) host.style.height = content.offsetHeight + "px";
    const surface = host.getBoundingClientRect();
    const screen = viewport.getBoundingClientRect();
    const previous = new Map(shelves.flatMap((s) => s.cards.map((c) => [c.image, c] as const)));
    const fresh: Shelf[] = [];
    for (const track of content.querySelectorAll<HTMLElement>(
      bp ? "[data-bp-linear]" : ".harbor-row-track",
    )) {
      const bounds = track.getBoundingClientRect();
      // Budget about eight shelf moves in either direction. The two layouts
      // have different viewport heights despite sharing the same display.
      const lead = Math.min(3500, window.innerHeight * 3);
      if (bounds.bottom < screen.top - lead || bounds.top > screen.bottom + lead) continue;
      const cards: Card[] = [];
      if (!tracks.has(track)) tracks.set(track, ++seq);
      const shelf: Shelf = {
        id: tracks.get(track)!,
        track,
        cards,
        top: bounds.top - screen.top + viewport.scrollTop,
        left: bounds.left - surface.left,
      };
      for (const image of track.querySelectorAll<HTMLImageElement>(
        bp
          ? "[data-bp-strip] > [data-bp-tile] > img"
          : "[data-media-card] .harbor-poster[data-loaded] > img.harbor-poster-img",
      )) {
        if (!image.complete || image.naturalWidth < 2) continue;
        const button = image.closest<HTMLElement>("[data-bp-tile],[data-media-card]");
        if (!button || button.hasAttribute("data-row-card-expanded")) continue;
        const rect = image.getBoundingClientRect();
        if (
          rect.right < bounds.left - 500 ||
          rect.left > bounds.right + 500 ||
          rect.width < 30 ||
          rect.height < 30
        )
          continue;
        const old = previous.get(image);
        const label = button.querySelector<HTMLElement>("[data-poster-card-caption] p");
        const title = label?.textContent ?? "";
        const w = image.offsetWidth,
          h = image.offsetHeight;
        if (
          old &&
          old.src === image.src &&
          old.title === title &&
          old.width === w &&
          old.height === h
        ) {
          previous.delete(image);
          cards.push(old);
          continue;
        }
        if (button.matches(":focus-within,:hover")) continue;
        const style = getComputedStyle(label ?? button);
        const radius = parseFloat(getComputedStyle(image.parentElement!).borderTopLeftRadius) || 0;
        const card: Card = {
          id: ++seq,
          image,
          button,
          src: image.src,
          width: w,
          height: h,
          x: rect.left - bounds.left + track.scrollLeft,
          y: rect.top - bounds.top,
          radius,
          title,
          ink: style.color,
          stroke:
            pageStyle.getPropertyValue(bp ? "--bp-focus-stroke" : "--color-accent").trim() ||
            style.color,
          font: style.font || "500 13px Switzer",
          caption: label ? Math.round(label.getBoundingClientRect().bottom - rect.bottom) : 0,
        };
        cards.push(card);
      }
      if (cards.length) fresh.push(shelf);
    }
    for (const card of previous.values()) card.button.removeAttribute("data-lightning-painted");
    shelves = fresh;
    root.render(createElement(Rail, { shelves, width, height }), () => {
      if (!disposed) {
        position();
        focus();
      }
    });
  }
  function schedule() {
    clearTimeout(timer);
    if (!disposed) timer = window.setTimeout(sample, 260);
  }
  function scroll() {
    position();
    schedule();
  }
  const resize = new ResizeObserver(schedule);
  resize.observe(viewport);
  resize.observe(content);
  const changes = new MutationObserver((records) => {
    for (const r of records) {
      if (r.target instanceof HTMLImageElement)
        r.target.closest("[data-lightning-painted]")?.removeAttribute("data-lightning-painted");
    }
    schedule();
  });
  changes.observe(content, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src"],
  });
  viewport.addEventListener("scroll", scroll, true);
  viewport.addEventListener("focusin", focus);
  viewport.addEventListener("focusout", focus);
  viewport.addEventListener("load", schedule, true);
  renderer.on("contextLost", dispose);
  renderer.on("outOfMemory", dispose);
  schedule();
  function dispose() {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer);
    cancelAnimationFrame(animation);
    resize.disconnect();
    changes.disconnect();
    viewport.removeEventListener("scroll", scroll, true);
    viewport.removeEventListener("focusin", focus);
    viewport.removeEventListener("focusout", focus);
    viewport.removeEventListener("load", schedule, true);
    for (const shelf of shelves)
      for (const card of shelf.cards) card.button.removeAttribute("data-lightning-painted");
    delete host.dataset.lightningEngine;
    renderer.unmount(root, LightningViewElement.allElements);
    canvas.remove();
  }
  return dispose;
}
