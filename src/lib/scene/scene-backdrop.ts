import type { RendererMain } from "@/lib/lightning-engine";

const owners = new WeakMap<HTMLCanvasElement, RendererMain>();

export function registerSceneCanvas(renderer: RendererMain) {
  owners.set(renderer.canvas, renderer);
}

// A moving scroll buffer is mostly transparent until the poster tracks
// are ready. A snapshot of it would lose the hero behind the search panel.
function coversPage(source: HTMLCanvasElement) {
  const page = source.closest("[data-scene-scroll]")?.parentElement;
  if (!page) return true;
  let area = 0;
  for (const row of page.querySelectorAll("[data-scene-range]")) {
    if (!row.querySelector("[data-scene-ready]")) continue;
    const { top, bottom, width } = row.getBoundingClientRect();
    area +=
      Math.min(width, innerWidth) * Math.max(0, Math.min(innerHeight, bottom) - Math.max(0, top));
    if (area >= innerHeight * innerWidth * 0.5) return true;
  }
  return false;
}

// With a mixed DOM and canvas background, cache the blur on the page
// beneath the portal. Scrolling results won't invalidate that layer.
function blurUnderlyingPage(button: HTMLElement, blur: string) {
  const page = document.getElementById("root");
  if (!page || page.contains(button) || page.querySelector("video")) return;
  const style = getComputedStyle(page);
  if (style.filter !== "none" || style.willChange !== "auto") return;
  const { filter, willChange } = page.style;
  page.style.willChange = "filter";
  page.style.filter = blur;
  button.dataset.sceneFrozen = "";
  return () => {
    delete button.dataset.sceneFrozen;
    if (page.style.filter === blur) page.style.filter = filter;
    if (page.style.willChange === "filter") page.style.willChange = willChange;
  };
}

// A live backdrop-filter reblurs a full display for each search scroll.
// Sample the last frame before GL discards it, then blur at reduced size.
// The snapshot stays in memory only for the lifetime of this overlay.
export function freezeSceneBackdrop(button: HTMLElement) {
  const backdrop = getComputedStyle(button);
  const blur = /^blur\(([\d.]+)px\)$/.exec(backdrop.backdropFilter);
  if (!blur) return;
  const source = Array.from(
    document.querySelectorAll<HTMLCanvasElement>(
      "[data-scene-home] canvas,[data-scene-scroll] canvas",
    ),
  ).find(
    (c) =>
      owners.has(c) &&
      c.offsetWidth > innerWidth / 2 &&
      c.offsetHeight > innerHeight / 2 &&
      !c.closest("[data-layer-inactive],[hidden],[data-search-overlay]") &&
      coversPage(c),
  );
  const renderer = source && owners.get(source);
  if (!source || !renderer) return blurUnderlyingPage(button, blur[0]);
  const snapshot = document.createElement("canvas");
  const bounds = button.getBoundingClientRect();
  const down = 5;
  snapshot.width = Math.ceil(bounds.width / down);
  snapshot.height = Math.ceil(bounds.height / down);
  const ctx = snapshot.getContext("2d");
  if (!ctx || !("filter" in ctx)) return;
  const draw = () => {
    if (!button.isConnected || !source.isConnected || !source.offsetWidth) return;
    const rect = source.getBoundingClientRect();
    ctx.fillStyle = backdrop.getPropertyValue("--color-canvas").trim();
    ctx.fillRect(0, 0, snapshot.width, snapshot.height);
    ctx.filter = "blur(" + Number(blur[1]) / down + "px)";
    try {
      ctx.drawImage(
        source,
        (rect.left - bounds.left) / down,
        (rect.top - bounds.top) / down,
        rect.width / down,
        rect.height / down,
      );
    } catch {
      // The device can discard the GL context while opening the overlay.
      snapshot.width = 0;
      return;
    }
    ctx.filter = "none";
    ctx.fillStyle = backdrop.backgroundColor;
    ctx.fillRect(0, 0, snapshot.width, snapshot.height);
    snapshot.setAttribute("aria-hidden", "true");
    snapshot.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    button.append(snapshot);
    button.dataset.sceneFrozen = "";
  };
  renderer.once("idle", draw);
  renderer.requestRender();
  return () => {
    renderer.off("idle", draw);
    delete button.dataset.sceneFrozen;
    snapshot.remove();
    snapshot.width = 0;
  };
}
