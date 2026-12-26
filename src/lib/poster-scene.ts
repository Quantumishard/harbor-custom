import { Renderer, type Node as SceneNode } from "@solidtv/renderer";
import { Rounded } from "@solidtv/renderer/shaders";
import { coverCrop, posterPlacement } from "./poster-scene-layout";

const tracks = "[data-bp-scroll-x], .harbor-row-track";
const posters =
  "[data-bp-strip] > [data-bp-tile] > img, [data-media-card] .harbor-poster[data-loaded] > img.harbor-poster-img";
const quietMs = 450;

type Cover = {
  image: HTMLImageElement;
  box: HTMLElement;
  src: string;
  rect: NonNullable<ReturnType<typeof posterPlacement>>;
  radius: number;
};

// Use Harbor's decoded image, including proxy and fallback URLs. This avoids
// making a second request and keeps credentials out of the renderer.
function pixels({ image, rect }: Cover) {
  const canvas = document.createElement("canvas");
  const width = (canvas.width = Math.ceil(rect.w));
  const height = (canvas.height = Math.ceil(rect.h));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const { x, y, w, h } = coverCrop(width, height, image.naturalWidth, image.naturalHeight);
  try {
    context.drawImage(image, x, y, w, h);
    return context.getImageData(0, 0, width, height);
  } catch {
    // Remote artwork without canvas permission stays in its original img.
    return null;
  }
}

function collect(
  content: HTMLElement,
  surface: DOMRect,
  denied: WeakMap<HTMLImageElement, string>,
) {
  const covers: Cover[] = [];
  for (const track of content.querySelectorAll<HTMLElement>(tracks)) {
    const bounds = track.getBoundingClientRect();
    if (bounds.bottom <= surface.top || bounds.top >= surface.bottom || track.scrollLeft) continue;
    for (const image of track.querySelectorAll<HTMLImageElement>(posters)) {
      const box = image.parentElement;
      if (
        !box ||
        !image.complete ||
        image.naturalWidth < 2 ||
        denied.get(image) === image.src ||
        box.matches(":hover,:focus-within") ||
        box.querySelectorAll(":scope > img").length !== 1
      )
        continue;
      const rect = posterPlacement(image.getBoundingClientRect(), surface, bounds);
      if (!rect) continue;
      const style = getComputedStyle(image);
      if (
        style.objectFit !== "cover" ||
        style.opacity !== "1" ||
        style.filter !== "none" ||
        style.transform !== "none"
      )
        continue;
      const radius = parseFloat(getComputedStyle(box).borderTopLeftRadius);
      covers.push({ image, box, src: image.src, rect, radius });
    }
  }
  return covers;
}

// Cache a band of settled rows. The canvas is part of the native scroll
// surface, so wheel momentum and the focus glide never wait for a JS
// animation frame. Beyond the band, Harbor's own loaded images stay visible.
export function mountPosterScene(host: HTMLElement) {
  const page = host.closest<HTMLElement>("[data-bp-viewport],[data-home-page]");
  if (!page || !host.clientWidth || !page.clientHeight) return;
  const rail = page.querySelector<HTMLElement>("[data-bp-scroll-y]");
  const content = rail ?? host.parentElement!;
  const width = host.clientWidth;
  const height = page.clientHeight;
  const renderer = new Renderer(
    {
      appWidth: width,
      appHeight: height * 3,
      devicePhysicalPixelRatio: 1,
      deviceLogicalPixelRatio: 1,
      clearColor: 0,
      numImageWorkers: 0,
      textureProcessingTimeLimit: 1,
      boundsMargin: 0,
      textureMemory: { criticalThreshold: 48000000, cleanupInterval: 3000 },
    },
    host,
  );
  renderer.registerShaderType("Rounded", Rounded);
  const painted = new Map<Cover, SceneNode>();
  const denied = new WeakMap<HTMLImageElement, string>();
  let timer = 0;
  let stopped = false;
  let origin = -1;
  let dirty = true;
  let queue: Cover[] = [];

  function clear() {
    queue = [];
    for (const [cover, node] of painted) {
      cover.box.removeAttribute("data-scene-painted");
      node.destroy();
    }
    painted.clear();
    renderer.canvas.style.visibility = "hidden";
    dirty = true;
  }

  function draw() {
    const cover = queue.shift();
    if (!cover) return;
    if (queue.length) timer = window.setTimeout(draw, 32);
    const { image, src, box, rect, radius } = cover;
    if (!image.isConnected || src !== image.src || !image.complete || image.naturalWidth < 2)
      return;
    const data = pixels(cover);
    if (!data) {
      denied.set(image, src);
      return;
    }
    const node = renderer.createNode({
      parent: renderer.root,
      ...rect,
      texture: renderer.createTexture("ImageTexture", { src: data }),
      shader: radius ? renderer.createShader("Rounded", { radius }) : null,
    });
    painted.set(cover, node);
    // SolidTV sends loaded after the draw. Never hide a pending or failed
    // image, even when the user interrupts a cache fill by changing pages.
    node.on("loaded", () => {
      if (!painted.has(cover)) return;
      if (image.src !== src || !image.isConnected) return invalidate();
      renderer.canvas.style.visibility = "";
      box.setAttribute("data-scene-painted", "");
    });
    node.on("failed", () => {
      denied.set(image, src);
      painted.delete(cover);
      node.destroy();
    });
  }

  function settle() {
    if (stopped) return;
    const viewport = page!.getBoundingClientRect();
    const offset = viewport.top - host.getBoundingClientRect().top;
    const next = Math.max(0, Math.round(offset - height));
    if (dirty || Math.abs(next - origin) > height * 0.75) {
      clear();
      origin = next;
      if (rail) host.style.height = rail.offsetHeight + "px";
      renderer.canvas.style.transform = "translateY(" + origin + "px)";
      queue = collect(content, renderer.canvas.getBoundingClientRect(), denied);
      dirty = false;
    }
    draw();
  }
  function postpone() {
    window.clearTimeout(timer);
    if (!stopped) timer = window.setTimeout(settle, quietMs);
  }
  function invalidate() {
    if (!dirty) clear();
    postpone();
  }
  function move(event: Event) {
    if (event.target !== page) invalidate();
    else postpone();
  }
  const resize = new ResizeObserver(() => {
    if (width !== host.clientWidth || height !== page.clientHeight) dispose();
    else invalidate();
  });
  resize.observe(content);
  resize.observe(page);
  const mutation = new MutationObserver((records) => {
    if (records.some((record) => record.target instanceof Element && record.target.closest(tracks)))
      invalidate();
  });
  mutation.observe(content, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src"],
  });
  page.addEventListener("scroll", move, true);
  page.addEventListener("focusin", postpone);
  page.addEventListener("load", postpone, true);
  renderer.on("contextLost", dispose);
  renderer.on("outOfMemory", dispose);
  postpone();
  function dispose() {
    if (stopped) return;
    stopped = true;
    resize.disconnect();
    mutation.disconnect();
    page?.removeEventListener("scroll", move, true);
    page?.removeEventListener("focusin", postpone);
    page?.removeEventListener("load", postpone, true);
    window.clearTimeout(timer);
    clear();
    renderer.destroy();
  }
  return dispose;
}
