import { isBigPictureActive } from "../big-picture";
import { registerSceneCanvas } from "./scene-backdrop";
import { createElement, useDeferredValue, useLayoutEffect, type ReactElement } from "react";
import { createRoot, LightningViewElement } from "@plextv/react-lightning";
import { sceneFlexbox } from "./lightning-flexbox";
import type { Node as SceneNode } from "@solidtv/renderer";
import { RendererMain, noteSceneTransition } from "@/lib/lightning-engine";
import { activeProfileId } from "@/lib/active-profile-id";
import { SceneHost } from "./jsx-runtime";
import { cardTemplates, trackMeasure } from "./card-template";
import { lightningHost, sceneStyles } from "./lightning-host";
import {
  SceneCache,
  CatalogArtwork,
  sceneBuffer,
  controlBuffer,
  panelBuffer,
  railBufferHeight,
} from "./scene-cache";

// Keep measurements with the reusable GL surface. The draw functions capture
// resolved CSS and local paths only. They must never hold an outgoing page.
function compiler(surface: HTMLDivElement, theme: string) {
  return {
    theme,
    templates: cardTemplates(surface),
    measure: trackMeasure(surface),
    resolve: sceneStyles(surface),
  };
}

async function createSurface(surface: HTMLDivElement, width: number, height: number, key: string) {
  const root = await createRoot(surface, {
    plugins: [sceneFlexbox],
    includeCanvasFontRenderer: false,
    isPrimaryRenderer: false,
    fonts: [],
    appWidth: width,
    appHeight: height,
    devicePhysicalPixelRatio: 1,
    deviceLogicalPixelRatio: 1,
    clearColor: 0,
    boundsMargin: 0,
    textureProcessingTimeLimit: 1,
    // Harbor decodes posters in its own worker. Catalogs and controls
    // upload prepared pixels, so a second worker per GL context sits idle.
    numImageWorkers: 0,
    textureMemory: {
      criticalThreshold: 114000000,
      targetThresholdLevel: 0.55,
      cleanupInterval: 3000,
    },
  });
  const renderer = root.renderer as unknown as RendererMain;
  if (!(renderer instanceof RendererMain)) {
    root.unmount();
    throw new Error("Unexpected renderer");
  }

  registerSceneCanvas(renderer);
  const artwork = new CatalogArtwork();
  renderer.on("criticalCleanup", artwork.clear);
  function destroy() {
    renderer.off("criticalCleanup", artwork.clear);
    artwork.clear();
    renderer.unmount(root, LightningViewElement.allElements);
    surface.remove();
  }
  return {
    key,
    root,
    renderer,
    surface,
    destroy,
    artwork,
    lease: 0,
    css: undefined as ReturnType<typeof compiler> | undefined,
    previousCss: undefined as ReturnType<typeof compiler> | undefined,
  };
}

// Keep at most one idle renderer per size class. Its GL context and shaders are reusable,
// but React state, theme probes and node references belong to a single screen.
type Surface = Awaited<ReturnType<typeof createSurface>>;
const catalogs = new SceneCache<Surface>(document);
// The empty toolbar has no shelf textures. Keep its compiled programs
// across pauses on Home, where opening Search would recreate the context.
const controls = new SceneCache<Surface>(document, "foreground");
// The keyboard overlays a live filter bar, so the two must never evict each other.
const panels = new SceneCache<Surface>(document, "foreground");
let generation = 0;
let preparedToolbar = false;

// The tab strip keeps its own renderer. The first filter bar otherwise
// creates a second context during a tab change (over 120 ms on LG).
function prepareToolbar(): void {
  if (preparedToolbar || !document.getElementById("harbor-boot")) return;
  preparedToolbar = true;
  window.setTimeout(() => {
    if (document.hidden || !isBigPictureActive() || !document.getElementById("harbor-boot")) return;
    const host = document.createElement("div");
    // Use the same short-lived cache, profile key and loss handlers as a
    // real toolbar. Failure leaves the next mount free to try on demand.
    void mountSceneRoot(host, innerWidth, Math.floor(innerHeight / 4), "controls", { pinned: true })
      .then((scene) => {
        scene.release(true);
        // Yield between context creations. Once the splash is gone, let
        // the first real panel allocate its surface instead of blocking input.
        requestAnimationFrame(() => {
          if (document.hidden || !isBigPictureActive() || !document.getElementById("harbor-boot"))
            return;
          const size = panelBuffer(innerWidth, innerHeight);
          void mountSceneRoot(document.createElement("div"), size.width, size.height, "controls", {
            pinned: true,
          })
            .then((panel) => panel.release(true))
            .catch(() => {});
        });
      })
      .catch(() => {});
  }, 0);
}

// Lightning awaits its input before enqueueing the React update. Defer
// inside the reconciler so both tab entry and additional shelves can
// yield to the current glide. Keep the callback with its own tree, or a
// later page could start binding posters to the previous page's nodes.
function CatalogFrame(next: { tree: ReactElement; commit: () => void }) {
  const frame = useDeferredValue(next, null);
  useLayoutEffect(() => {
    frame?.commit();
  }, [frame]);
  return frame?.tree ?? null;
}

export async function mountSceneRoot(
  host: HTMLElement,
  width: number,
  height: number,
  theme: string,
  {
    pinned = false,
    catalog = false,
    outerWidth = width,
  }: {
    pinned?: boolean;
    catalog?: boolean;
    outerWidth?: number;
  } = {},
) {
  const picture = isBigPictureActive();
  noteSceneTransition();
  const toolbar =
    theme === "controls"
      ? controlBuffer(width, height, innerWidth, innerHeight, picture)
      : undefined;
  const buffer =
    toolbar ?? sceneBuffer(width, height, innerWidth, innerHeight, catalog || theme === "catalog");
  const idle = !toolbar ? catalogs : toolbar.width < innerWidth ? panels : controls;
  const reusable = !!toolbar || theme !== "controls";
  const profile = activeProfileId();
  const key = JSON.stringify([profile, buffer.width]);
  // A simultaneous UI panel must not evict a parked catalog.
  let previous = reusable ? idle.take(key) : undefined;
  // The viewport can shrink independently for different hero heights.
  // Never project beyond the logical area the shaders were compiled for.
  if (previous && previous.renderer.settings.appHeight < height) {
    previous.destroy();
    previous = undefined;
  }
  // Full-page controls in Big Picture replace the catalog. Borrow its GL
  // context only if it already exists and can crop to the measured panel.
  // Dialogs and short strips can overlap a catalog and keep their own lease.
  if (
    !reusable &&
    picture &&
    height >= innerHeight * 0.4 &&
    width <= innerWidth &&
    host.closest("[data-bp-root] main") &&
    !host.closest("[data-bp-dialog],[role=dialog]")
  ) {
    previous = catalogs.borrow(
      JSON.stringify([profile, innerWidth]),
      (scene) => scene.renderer.settings.appHeight >= height,
    );
  }
  const borrowed = !reusable && !!previous;
  const surface = previous?.surface ?? document.createElement("div");
  surface.style.cssText = pinned ? "position:absolute;inset:0;pointer-events:none" : "";
  surface.style.height = height + "px";
  surface.style.width = width + "px";
  surface.style.overflow = "hidden";
  // The backing store already matches the CSS pixel grid. Avoid a second
  // filtering pass over text when a fractional scroll origin is composited.
  if (picture && theme === "controls" && !toolbar && devicePixelRatio === 1)
    surface.style.imageRendering = "pixelated";
  if (previous) {
    surface.style.visibility = "hidden";
    surface.dataset.reused = "true";
    previous.renderer.off("contextLost", idle.clear);
    previous.renderer.off("outOfMemory", idle.clear);
  }
  host.append(surface);
  const handle =
    previous ??
    (await createSurface(surface, buffer.width, buffer.height, key).catch((error) => {
      surface.remove();
      throw error;
    }));
  const { root, renderer } = handle;
  if (picture && catalog && !previous) prepareToolbar();
  const lease = ++generation;
  handle.lease = lease;
  renderer.catalogActive = catalog;
  // Even a small resize synchronizes with the GPU on the LG. Keep the
  // toolbar buffer stable and let the surface clip it at 1:1 scale.
  if (picture && !catalog && host.hasAttribute("data-scene-home")) {
    // Grids and search results alternate between inset and full-bleed
    // widths. Keep their common buffer through the handoff. The surface
    // clips it to the measured CSS box, including the suggestion gutters.
    renderer.fitViewport(buffer.width, Math.min(buffer.height, renderer.settings.appHeight));
  } else if (!toolbar) {
    const backingHeight =
      picture && catalog && width === innerWidth
        ? Math.min(
            renderer.settings.appHeight,
            railBufferHeight(height, innerHeight, renderer.canvas.height),
          )
        : height;
    // A catalog can mount before or after its scrollbar appears. Reserve
    // the gutter in GL so the same canvas survives either layout. The
    // clipping surface and all scene coordinates still use clientWidth.
    const backingWidth = Math.min(buffer.width, Math.max(width, outerWidth));
    renderer.fitViewport(backingWidth, backingHeight);
  }
  const nodes = new Map<string, SceneNode>();
  // Search and the catalog alternate on the same canvas. Keep the last
  // two sets of measurements with it, never the originating page.
  if (handle.css?.theme !== theme) {
    const next =
      handle.previousCss?.theme === theme ? handle.previousCss : compiler(surface, theme);
    handle.previousCss = handle.css;
    handle.css = next;
  }
  const { templates, measure, resolve } = handle.css;
  const translate = lightningHost(surface, width, nodes, renderer, resolve);
  // Plex assigns the first host instance to renderer.root. Removing that
  // instance destroys the native root, even if the canvas is still attached.
  const stage = (child?: ReactElement) =>
    createElement("lng-view", { style: { w: width, h: height, color: 0 } }, child);
  let released = false;
  let reveal = 0;
  return {
    surface,
    borrowed,
    artwork: handle.artwork,
    templates,
    measure,
    renderer,
    nodes,
    render(tree: ReactElement, committed: () => void) {
      if (released) return;
      const content = createElement(SceneHost.Provider, { value: translate, key: lease }, tree);
      const commit = () => {
        if (released) return;
        committed();
        if (previous && surface.style.visibility && !reveal) {
          renderer.requestRender();
          reveal = requestAnimationFrame(() => {
            surface.style.visibility = "";
          });
        }
      };
      if (picture && catalog)
        void root.render(stage(createElement(CatalogFrame, { key: lease, tree: content, commit })));
      else void root.render(stage(content), commit);
    },
    release(reuse: boolean) {
      if (released) return;
      released = true;
      noteSceneTransition();
      cancelAnimationFrame(reveal);
      renderer.catalogActive = false;
      surface.remove();
      if (
        !reuse ||
        (!reusable && !borrowed) ||
        document.hidden ||
        picture !== isBigPictureActive()
      ) {
        handle.destroy();
        return;
      }
      // Drop the outgoing component tree even when no new view is requested.
      void root.render(stage(), () => {
        // A catalog handoff can reuse keyed glyphs. Let the normal LRU
        // budget apply while the next lease is active, but trim idle roots.
        renderer.cleanup(handle.lease === lease);
      });
      renderer.on("contextLost", idle.clear);
      renderer.on("outOfMemory", idle.clear);
      idle.park(handle);
    },
  };
}
