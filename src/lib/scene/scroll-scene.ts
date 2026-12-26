import { activeProfileId } from "@/lib/active-profile-id";
import { detailTemplates } from "./card-template";
import { sceneBandTop } from "./panel-window";
import { createElement, Fragment, type ReactElement } from "react";
import type { Node as SceneNode } from "@solidtv/renderer";
import { SceneHost } from "./jsx-runtime";
import { lightningHost, sceneStyles } from "./lightning-host";
import { scrollBufferHeight } from "./scene-cache";
import { mountSceneRoot } from "./scene-root";

type Layer = {
  host: HTMLElement;
  element?: ReactElement;
  node?: SceneNode;
  top: number;
  onViewport?: (top: number, origin: number, height: number) => void;
};
type Viewport = Awaited<ReturnType<typeof createViewport>>;
const viewports = new WeakMap<HTMLElement, Promise<Viewport>>();

// Rails can appear independently as the cast, filmography or gallery loads.
// The semantic buttons keep the scroll range and focus. All their drawings
// share the scrollport's backing buffer and a single GL context.
async function createViewport(page: HTMLElement, theme: string, owner?: AbortSignal) {
  const first = page.firstElementChild;
  const port = first?.hasAttribute("data-scene-reserved")
    ? (first as HTMLDivElement)
    : document.createElement("div");
  delete port.dataset.sceneReserved;
  port.setAttribute("aria-hidden", "true");
  port.dataset.sceneScroll = "";
  // Rows on a native scroll page must move with the compositor. A sticky
  // layer redrawn on scroll events trails the page when the main thread is busy.
  port.style.cssText = "position:relative;height:0;flex:none;pointer-events:none;z-index:1";
  const style = getComputedStyle(page);
  const fixedPanel = page.matches("[data-bp-dialog]:not([data-bp-scroll-y])");
  if (fixedPanel) {
    Object.assign(port.style, { position: "absolute", left: "0", top: "0", width: "100%" });
  } else port.style.transform = `translate(-${style.paddingLeft},-${style.paddingTop})`;
  // A zero-height port is still a flex child. Cancel only the extra
  // gap introduced before the first real row.
  if (
    !fixedPanel &&
    style.display.includes("flex") &&
    style.flexDirection === "column" &&
    style.rowGap !== "normal"
  ) {
    port.style.marginBottom = "calc(-1 * " + style.rowGap + ")";
  }
  let viewport = page.clientHeight;
  const width = page.clientWidth;
  const outerWidth = page.offsetWidth;
  let clipWidth = width;
  // A tall, unpositioned overscan surface gives a short page a scrollbar.
  // On TVs with non-overlay scrollbars the 8px width change retires every
  // measured layer, then removing the scrollbar immediately re-admits them.
  port.hidden = true;
  if (!port.parentNode) page.prepend(port);
  // Search opens at the height of the recent queries. Reserve room for
  // full results without reallocating the canvas on every keystroke.
  const capacity = page.matches(".harbor-search-body")
    ? Math.max(viewport, window.innerHeight)
    : viewport;
  const bufferHeight =
    fixedPanel || page.localName === "header" ? viewport : scrollBufferHeight(capacity);
  // A hero button often registers first, ahead of every inline shelf.
  // This scrollport owns the whole detail page even in that case. Give it
  // the same chance to reuse the previous page's context as a shelf.
  const detailPage = page.hasAttribute("data-bp-detail-scroll");
  // A Standard page with only projected controls still fills the same
  // area as Home. Reuse that context instead of warming another renderer
  // beside the parked one. Popups and search can overlap a live catalog.
  const primary =
    !!owner &&
    width >= window.innerWidth * 0.8 &&
    viewport >= window.innerHeight * 0.4 &&
    page.matches(
      "[data-scene-page=primary],main.overflow-y-auto,main > .overflow-y-auto,main > div > .overflow-y-auto",
    ) &&
    !page.closest("[data-bp-root],[role=dialog],[data-search-overlay],.harbor-search-body");
  const catalogPage = page.hasAttribute("data-catalog-page") || primary;
  const toolbar = page.matches("main > header.shrink-0");
  const root = await mountSceneRoot(
    port,
    width,
    bufferHeight,
    detailPage ? "detail" : catalogPage ? "catalog" : theme,
    { pinned: true, outerWidth: catalogPage ? outerWidth : width },
  ).catch((e) => {
    port.remove();
    viewports.delete(page);
    throw e;
  });
  const layers = new Set<Layer>();
  let bottom = 0;
  let offset = Number.NaN;
  let requested = offset;
  function place() {
    offset = requested;
    root.surface.style.top = offset + "px";
    for (const layer of layers) if (layer.node) layer.node.y = layer.top - offset;
  }
  // Apply the CSS offset in the very frame that redraws the texture,
  // never in a separate scroll callback before the updated pixels exist.
  const commitBand = () => {
    if (Number.isFinite(requested) && offset !== requested) place();
  };
  root.renderer.on("frameTick", commitBand);
  const ranges = new Set<Layer>();
  const moveBand = (top: number) => {
    requested = sceneBandTop(top, viewport, bufferHeight, bottom, offset);
    if (requested !== offset) root.renderer.requestRender();
    for (const layer of ranges) layer.onViewport?.(top, layer.top, viewport);
  };
  // Reading scrollTop during a wheel event forces Blink to lay out newly
  // mounted rows. Sample the port's rendered position instead. The overscan
  // covers the frame between a compositor scroll and observer delivery.
  let portTop = 0,
    scale = 1;
  const sample = new IntersectionObserver(
    ([entry]) => {
      sample.unobserve(port);
      if (!disposed && entry?.boundingClientRect.width)
        moveBand((portTop - entry.boundingClientRect.top) * scale);
    },
    { root: page },
  );
  const scroll = () => {
    if (bottom > bufferHeight || ranges.size) sample.observe(port);
  };
  const layout = () => {
    const origin = port.getBoundingClientRect();
    if (!origin.width) return;
    const clientWidth = page.clientWidth;
    viewport = Math.min(page.clientHeight, bufferHeight);
    scale = port.offsetWidth / origin.width;
    const top = page.scrollTop;
    portTop = origin.top + top / scale;
    bottom = 0;
    for (const layer of layers) {
      if (!layer.node) continue;
      const bounds = layer.host.getBoundingClientRect();
      layer.node.x = Math.round((bounds.left - origin.left) * scale);
      layer.top = Math.round((bounds.top - origin.top) * scale);
      // This layer grows when another batch of catalog shelves arrives.
      // Keep its culling bounds in sync without growing the GL buffer.
      if (layer.host.hasAttribute("data-scene-range"))
        layer.node.h = Math.round(bounds.height * scale);
      bottom = Math.max(bottom, Math.floor((bounds.bottom - origin.top) * scale));
    }
    moveBand(top);
    if (requested === offset) place();
    // Results can give a previously empty page a scrollbar. Clip the
    // overscan surface to the new scrollport without resizing the canvas.
    if (catalogPage && clientWidth && clipWidth !== clientWidth) {
      clipWidth = clientWidth;
      root.surface.style.maxWidth = clipWidth + "px";
    }
  };
  // A virtualizer also translates unchanged rows when a preceding group
  // finishes measuring. That movement alone does not trigger a resize.
  function requestLayout() {
    resize.unobserve(page);
    resize.observe(page);
  }
  const position = new MutationObserver(requestLayout);
  const afterLayout: Array<() => void> = [];
  const resize = new ResizeObserver(() => {
    if (disposed) return;
    layout();
    if (afterLayout.length) {
      for (const callback of afterLayout.splice(0)) callback();
    }
  });
  page.addEventListener("scroll", scroll, { passive: true });
  // Re-observing every existing row makes Blink deliver its initial
  // measurement again whenever one search result arrives. Keep shared
  // ancestors subscribed until the last layer using them leaves.
  const observed = new Map<HTMLElement, number>();
  let generation = 0;
  function observe() {
    generation++;
    position.disconnect();
    for (const layer of layers) {
      if (layer.host.hasAttribute("data-virtual-grid-row"))
        position.observe(layer.host, { attributeFilter: ["style"] });
      for (let el: HTMLElement | null = layer.host; el && el !== page; el = el.parentElement) {
        const last = observed.get(el);
        if (last === generation) break;
        if (last === undefined) resize.observe(el);
        observed.set(el, generation);
      }
    }
    for (const el of observed.keys()) {
      if (observed.get(el) === generation) continue;
      resize.unobserve(el);
      observed.delete(el);
    }
  }
  // A single observer delivery can add or remove many tracks. Commit their
  // final set together and read the page geometry once for that commit.
  let pending: Array<() => void> | undefined;
  let membershipChanged = false;
  function commit() {
    const callbacks = pending;
    pending = undefined;
    if (disposed || !callbacks) return;
    const changed = membershipChanged;
    membershipChanged = false;
    const children = [];
    for (const layer of layers) if (layer.element) children.push(layer.element);
    root.render(createElement(Fragment, null, ...children), () => {
      if (disposed) return;
      // Measuring here flushes any pending layout of the incoming title
      // synchronously. Position all new rails in the next layout delivery.
      afterLayout.push(...callbacks);
      if (changed) observe();
      requestLayout();
    });
  }
  function render(done?: () => void) {
    if (!pending) {
      pending = [];
      queueMicrotask(commit);
    }
    if (done) pending.push(done);
  }
  // A query can replace every result twice as different providers answer.
  // Discard the detached rows immediately, keeping the expensive context
  // only until the owning scroll page goes away.
  let disposed = false;
  let cleanup: number | undefined;
  // Each removed row holds one-off uploads whose source canvases have
  // already been discarded. They can never be reused by another row.
  const collect = () => {
    cleanup = undefined;
    if (!disposed) root.renderer.cleanup(true);
  };
  // A rail can create the viewport before the control observer attaches.
  // Remember its handoff request even if a button releases the final layer.
  let reuseCatalog = false;
  function dispose(reuse: boolean) {
    if (disposed || layers.size) return;
    disposed = true;
    afterLayout.length = 0;
    viewports.delete(page);
    resize.disconnect();
    observed.clear();
    position.disconnect();
    sample.disconnect();
    page.removeEventListener("scroll", scroll);
    window.clearTimeout(cleanup);
    root.renderer.off("frameTick", commitBand);
    root.renderer.off("contextLost", invalidate);
    root.renderer.off("outOfMemory", invalidate);
    root.release(
      healthy &&
        (reuse ||
          reuseCatalog ||
          ((detailPage || catalogPage || toolbar || root.borrowed) && !!owner?.aborted)),
    );
    // A parked Home keeps its first child so restoring the catalog
    // doesn't restyle its siblings. The canvas was detached by release.
    if (
      page.firstElementChild === port &&
      page.hasAttribute("data-home-page") &&
      page.closest("[data-layer-inactive]")
    ) {
      port.hidden = true;
      port.removeAttribute("style");
      delete port.dataset.sceneScroll;
      port.dataset.sceneReserved = "";
    } else port.remove();
  }
  let healthy = true;
  const invalidate = () => {
    healthy = false;
  };
  root.renderer.on("contextLost", invalidate);
  root.renderer.on("outOfMemory", invalidate);
  owner?.addEventListener("abort", () => dispose(false), { once: true });
  let serial = 0;
  return (host: HTMLElement, width: number, height: number, scope?: string) => {
    if (disposed) throw new Error("Scroll page already closed");
    if (port.hidden) {
      bottom = 0;
      requested = sceneBandTop(0, viewport, bufferHeight, bottom, offset);
      place();
      port.hidden = false;
    }
    const id = ++serial;
    const nodes = new Map<string, SceneNode>();
    const translate = lightningHost(host, width, nodes, root.renderer, sceneStyles(host, scope));
    const layer: Layer = { host, top: 0 };
    layers.add(layer);
    membershipChanged = true;
    const link = (view: { node: SceneNode } | null) => {
      layer.node = view?.node;
      if (
        layer.node &&
        (host.classList.contains("harbor-row-track") ||
          host.hasAttribute("data-css-tabs") ||
          host.dataset.sceneCatalog === "standard-feed")
      )
        layer.node.clipping = true;
    };
    return {
      ...root,
      nodes,
      // Share the rendered scroll sample with sticky input ranges. Even a
      // short catalog inside the overscan buffer needs cursor updates.
      onViewport(listener: NonNullable<Layer["onViewport"]>) {
        layer.onViewport = listener;
        ranges.add(layer);
      },
      render(tree: ReactElement, committed: () => void) {
        if (!layers.has(layer)) return;
        layer.element = createElement(
          "lng-view",
          { key: id, ref: link, style: { w: width, h: height, color: 0 } },
          createElement(SceneHost.Provider, { value: translate }, tree),
        );
        render(() => {
          if (layers.has(layer)) committed();
        });
      },
      release(reuse: boolean) {
        if (!layers.delete(layer)) return;
        if (reuse && (catalogPage || detailPage)) reuseCatalog = true;
        ranges.delete(layer);
        if (!layers.size && (!owner || owner.aborted)) {
          dispose(reuse);
          return;
        }
        window.clearTimeout(cleanup);
        cleanup = window.setTimeout(collect, 750);
        port.hidden = !layers.size;
        membershipChanged = true;
        render();
      },
    };
  };
}

export async function mountScrollScene(
  page: HTMLElement,
  host: HTMLElement,
  width: number,
  height: number,
  theme: string,
  owner?: AbortSignal,
) {
  let viewport = viewports.get(page);
  if (!viewport) {
    viewport = createViewport(page, theme, owner);
    viewports.set(page, viewport);
  }
  // Only scene trees supply the complete palette, dimensions and typography.
  // Projected controls have independent live CSS and must stay local.
  const scope = theme === "controls" ? undefined : activeProfileId() + "/" + width + "/" + theme;
  const rail = (await viewport)(host, width, height, scope);
  if (scope) Object.assign(rail, detailTemplates(rail.surface, scope));
  return rail;
}
