import { noteSceneTransition } from "@/lib/lightning-engine";
import { requestPosterBitmap } from "@/lib/scene/poster-bitmap";
import type { PosterImage } from "@/lib/poster-scene-layout";
import { getBigPictureState, routeKey, subscribeBigPicture } from "@/lib/big-picture";
import { resolvedRadius } from "@/lib/scene/theme-css";
import { decodeSceneImage, loadSceneImage, releaseSceneImage } from "@/lib/scene/local-artwork";
import {
  canvasSource,
  RasterPool,
  ResidentCards,
  TextureUploads,
} from "@/lib/scene/texture-uploads";
import { createElement } from "react";
import type { Node as SceneNode, Texture } from "@solidtv/renderer";
import { hoverPreviewEnter, hoverPreviewLeave } from "@/lib/hover-preview/store";
import type { PreviewAnchor } from "@/lib/hover-preview/store-types";
import { tvFocus } from "@/lib/keyboard-navigation";
import { scrollWebOsRow } from "@/lib/keyboard-navigation/webos-scroll";
import { activeProfileId } from "@/lib/active-profile-id";
import { recoverBpFocus } from "../big-picture/bp-focus-core";
import { publishBpMeta } from "../big-picture/bp-focus-meta";
import { BP_META_SETTLE_MS } from "../big-picture/bp-backdrop-commit";
import { markBpRingMoved } from "../big-picture/bp-ring-motion";
import { bpCardArt } from "../big-picture/bp-art";
import {
  type firstPosters,
  type QueuedPoster,
  openingPosters,
  nextShelfPosters,
  releaseSkippedPosters,
  orderPosters,
  takeDecodedPoster,
  posterBatch,
  recentPosterBitmaps,
  posterSource,
} from "./first-posters";
import { ShelfGlide } from "./shelf-glide";
import { SceneTree } from "./scene-tree";
import { pagePaintQueue } from "@/lib/scene/page-paint-queue";
import { stagePosters, type PosterFace } from "@/lib/scene/staged-posters";
import { SceneArtwork, SceneCache } from "@/lib/scene/scene-cache";
import { mountScrollScene } from "@/lib/scene/scroll-scene";
import { mountSceneRoot } from "@/lib/scene/scene-root";
import {
  layoutScene,
  nextScenePage,
  canExtendShelves,
  canRepaintShelves,
  repaintablePrefix,
  isGridAppend,
  insertedPosterShelf,
  stableCatalogRows,
  scenePaintItems,
  cardPaintKey,
  sceneHit,
  findSelection,
  shelfWindow,
  feedWindow,
  shelfResidency,
  idleShelfPrefix,
  IDLE_CATALOG_LIMIT,
  idleCatalogSlots,
  idleCoverPrefix,
  inGlideWindow,
  nextGlideShelf,
  glidePreparationDelay,
  shelfPrefix,
  nearestColumn,
  openingCard,
  posterLimit,
  keepParkedShelf,
  type SceneSelection,
  moveInScene,
  restoreSceneCursor,
  type SceneRow,
  type Direction,
  type Cursor,
} from "./scene-model";
import {
  drawCaption,
  drawCard,
  drawRing,
  drawSearchPlate,
  drawShade,
  type Palette,
} from "./scene-paint";

export type SceneController = {
  remember: () => void;
  focusRail: (button: HTMLButtonElement) => void;
  blur: () => void;
  update: (rows: SceneRow[]) => void;
  dispose: () => void;
};
// SolidTV uses the settings object's identity to reuse a per-node controller.
const zoomSettings = { duration: 310, easing: (t: number) => ease(t, 1) };
const feedOffsets = new WeakMap<HTMLElement, number>();
const returning = new Map<string, SceneSelection>();
const cache = new SceneCache<{
  key: string;
  rows: SceneRow[];
  destroy(reuse?: boolean): void;
  resume(target: HTMLElement, onFailure: () => void, next: SceneRow[]): SceneController;
}>(document);

const clamp = (v: number, max: number) => Math.min(Math.max(0, max), Math.max(0, v));
const ease = (elapsed: number, duration: number) =>
  1 - Math.pow(1 - clamp(elapsed / duration, 1), 3);

function catalogMetrics(host: HTMLElement) {
  const probe = host.querySelector<HTMLElement>("[data-scene-metrics]");
  const track = probe?.lastElementChild;
  const heading = probe?.firstElementChild;
  if (!probe || !track || !heading) return;
  const css = getComputedStyle(track);
  const title = getComputedStyle(heading);
  const sizes = {
    inset: Math.round(parseFloat(css.paddingLeft)),
    gap: Math.round(parseFloat(css.columnGap)),
    poster: (track.firstElementChild as HTMLElement).offsetWidth,
    wide: (track.lastElementChild as HTMLElement).offsetWidth,
    label: Math.round(
      parseFloat(title.height) + parseFloat(title.marginBottom) + parseFloat(css.paddingTop),
    ),
    after: Math.round(
      parseFloat(css.paddingBottom) +
        parseFloat(css.marginBottom) +
        parseFloat(getComputedStyle(probe).rowGap),
    ),
  };
  return sizes.wide && sizes.poster && Object.values(sizes).every(Number.isFinite)
    ? sizes
    : undefined;
}

export async function mountScene(
  host: HTMLElement,
  picture: boolean,
  fail: () => void,
  initialRows: SceneRow[],
  posters?: ReturnType<typeof firstPosters>,
): Promise<SceneController> {
  const search = !!initialRows[0]?.searchShape;
  const grid = host.dataset.sceneCatalog === "grid";
  const feed = host.dataset.sceneCatalog === "standard-feed";
  const standardCatalog = !feed && !grid && !picture && !!host.dataset.sceneCatalog;
  const range = standardCatalog ? host.closest<HTMLElement>("[data-scene-range]") : null;
  const page = range?.closest<HTMLElement>("[data-catalog-page]");

  const inline = host.dataset.sceneCatalog === "detail";
  // Leave the shared hero in place. Only draw the moving rows and the
  // transparent overlap into which an outgoing row fades.
  const railBox = host.dataset.sceneSharedHero && host.closest("[data-bp-row]");
  const overlap = railBox
    ? Math.max(0, -Math.round(parseFloat(getComputedStyle(railBox).marginTop) || 0))
    : 0;
  const railOnly = picture || inline || grid || standardCatalog || feed;
  const width = host.clientWidth,
    height = host.clientHeight;
  // Dense Standard catalogs have roughly twice as many posters per screen
  // as Big Picture. Keep two screens pinned and a third ready for scrolling.
  const preloadHeight = standardCatalog ? height * 0.6 : height;
  const metrics = feed
    ? {
        inset: 8,
        gap: 20,
        poster: Number(host.dataset.sceneWidth),
        wide: 0,
        label: 20,
        caption: Number(host.dataset.sceneCaption),
        after: 20,
      }
    : catalogMetrics(host);
  const style = getComputedStyle(host);
  const token = (key: string, other: string) => style.getPropertyValue(key).trim() || other;
  const radius = token(
    search || initialRows[0]?.episodes ? "--bp-r-md" : picture ? "--bp-r-xs" : "--poster-radius",
    "12px",
  );
  const focusStroke = token("--bp-focus-stroke", "");
  const palette: Palette = {
    focus: focusStroke && CSS.supports("color", focusStroke) ? focusStroke : undefined,
    picture,
    ink: token("--color-ink", "white"),
    muted: token("--color-ink-muted", "#d1d1d4"),
    canvas: token("--color-canvas", "#101112"),
    raised: initialRows[0]?.episodes
      ? token("--bp-panel", token("--color-surface", "#191b1c"))
      : token("--color-raised", "#272933"),
    accent: token("--color-accent", "white"),
    font: style.fontFamily,
    radius: resolvedRadius(host, radius, parseFloat(style.fontSize)) ?? 12,
  };
  const memoryKey =
    activeProfileId() +
    "/" +
    (grid
      ? (picture ? "bp-grid/" : "grid/") + initialRows[0].title
      : (host.dataset.sceneScope ??
        host.dataset.sceneCatalog ??
        (search ? "search" : picture ? "picture" : "standard")));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const theme = JSON.stringify([
    host.dataset.sceneTheme,
    metrics,
    palette,
    innerWidth,
    innerHeight,
    document.documentElement.lang,
    reduced,
  ]);
  const sceneKey = JSON.stringify([memoryKey, width, height, theme]);
  // Scroll layers share the page renderer. Its existing bounded artwork
  // cache can keep painted posters after their React nodes are gone.
  const scrollCatalog = standardCatalog || feed;
  const warm =
    !inline &&
    !feed &&
    cache.take(picture && !grid && !search ? sceneKey : "", (previous) => previous.destroy(true));
  if (warm) {
    if (warm.rows.length === initialRows.length && canRepaintShelves(warm.rows, initialRows))
      return warm.resume(host, fail, initialRows);
    warm.destroy(true);
  }

  // The sticky button handles input. Position the catalog sprites at the
  // flow origin of the full range, alongside the other layers on this page.
  const scroller = feed
    ? host.closest<HTMLElement>("[data-catalog-page]")
    : (page ?? (inline && host.closest<HTMLElement>("[data-bp-detail-scroll]")));
  if ((feed || standardCatalog) && (!scroller || !scroller.clientWidth || !scroller.clientHeight))
    throw new Error("Missing catalog scrollport");
  const catalogSurface = picture && !inline && !search && !grid && !feed;
  const sharedCatalog = catalogSurface || standardCatalog;
  const prioritizePosters = sharedCatalog || grid || (feed && !!initialRows[0]?.stageRefresh);
  const standardHome = !picture && !railOnly && !search;
  const shared =
    scroller && scroller.clientWidth && scroller.clientHeight
      ? await mountScrollScene(scroller, range ?? host, width, height, theme)
      : undefined;
  const scene =
    shared ??
    (await mountSceneRoot(host, width, height, theme, {
      pinned: search,
      catalog: catalogSurface || standardHome,
    }));
  const { renderer, nodes, surface, templates, measure } = scene;
  const texture = (canvas: HTMLCanvasElement) =>
    renderer.createTexture("ImageTexture", {
      // The 2.0.11 uploader forwards this TexImageSource directly to WebGL.
      src: canvasSource(canvas).read,
    });
  const shade = search || railOnly ? null : texture(drawShade(palette));
  let rows: SceneRow[] = [],
    layout = layoutScene([], width, height, picture),
    limits: number[] = [],
    starts: number[] = [];
  let cursor: Cursor = { row: 0, col: 0 };

  let restore = returning.get(memoryKey);
  let openingHome =
    !restore &&
    catalogSurface &&
    !host.dataset.sceneCatalog &&
    !!document.getElementById("harbor-boot");
  // Standard Home can receive Continue Watching after a cached catalog.
  // Keep the top of the page anchored until focus or scrolling establishes
  // a selection, just as for an embedded rail below the active row.
  let entered = !!restore || (!standardHome && host.dataset.sceneHome !== "shelves");
  const positions = new Map<string, number>();
  let focusedRail: HTMLButtonElement | null = null;
  let refocus = false;
  const priorFocus = document.activeElement;
  returning.delete(memoryKey);
  let heroTimer = 0;
  let active = false,
    disposed = false,
    parked = false,
    failed = false,
    revision = 0,
    moving = false,
    scheduled = 0;
  let scroll = 0,
    target = 0,
    origin = 0,
    start = 0,
    toX = 0;
  const glide = new ShelfGlide();
  const rowGlide = new ShelfGlide();
  let glidingRows = false;
  let slot = 0,
    artTime = 0,
    heroKey = "",
    request = 0;
  let previous: SceneNode | undefined;
  let shrinking: SceneNode | undefined;
  const zooms: ReturnType<SceneNode["animateProp"]>[] = [];
  function stopZoom() {
    while (zooms.length) zooms.pop()!.stop();
  }
  function zoomTo(node: SceneNode | undefined, scale: number, instant: boolean) {
    if (!node || node.id < 0) return;
    if (instant || reduced) node.scale = scale;
    else zooms.push(node.animateProp("scale", scale, zoomSettings));
  }
  let browsingRows = false;
  let rowDirection = 0;
  let warmedLanding = false;
  let warmedCovers = 0;
  let wheelScroll = false;
  let slidingRow = 0;
  let slidingKey: string | undefined;
  let slidingTrack: SceneNode | undefined;
  const slots: (SceneNode | undefined)[][] = [];
  // A late row can shift the catalog before React commits the new strips.
  // Only the retained prefix still has the right indices during that gap.
  let boundRows = 0;
  // Keep the same node references as the sprite slots. Resolving a new
  // string key per row per frame adds garbage throughout a vertical glide.
  const rowNodes: (SceneNode | undefined)[] = [];
  type CardUpload = {
    tx: Texture;
    source: ReturnType<typeof canvasSource>;
    hasImage: boolean;
    artworkKey?: string;
  };
  const uploads = new TextureUploads<CardUpload>();
  const movedUploads = new Map<string, CardUpload>();
  const cards = new ResidentCards();
  // A held D-pad can cross the eviction boundary just like a wheel.
  // Keep only unpinned GPU handles when a row leaves the resident window.
  const reversals = page || catalogSurface ? new SceneArtwork(8 * 1024 * 1024) : undefined;
  const rasters = new RasterPool();
  const resident = new Set<number>();
  // SolidTV keeps pinned textures even after React removes their nodes.
  // Release the old window before a smaller layout or a new tab takes over.
  const transferable = new WeakMap<Texture, string>();
  function releaseCards(start: number, mode: "release" | "park" | "reorder") {
    for (let i = start; i < slots.length; i++) {
      resident.delete(i);
      const first = starts[i] ?? 0;
      for (let j = first; j < first + slots[i].length; j++) {
        const node = slots[i][j % slots[i].length];
        if (node?.texture) {
          const texture = node.texture;
          const bytes = disposed ? cards.retire(texture) : cards.release(texture);
          const key = mode === "park" && transferable.get(texture);
          if (key && bytes) {
            // A tab can be revisited after browsing back to the top. Reserve
            // the second Down before distant idle warmups consume its budget.
            const front = frontCard(i, j);
            const next =
              !front &&
              catalogSurface &&
              openingCard(layout.shelves, i, j, layout.inset, width, height, 2);
            scene.artwork.park(key, node, bytes, front, next);
          } else if (
            mode === "reorder" &&
            bytes &&
            (transferable.has(texture) || (search && loaded.has(node)))
          ) {
            const prior = prepared.get(node);
            if (prior) {
              // A feed can insert a row above an entire loaded viewport.
              // Borrow all GPU-only faces until prepare() claims the new
              // viewport and trims the leftovers, including moved search hits.
              recent.set(prior, texture);
              prepared.delete(node);
              // The catalog can keep gliding while React reconciles. Leave
              // the old pixels attached until the new strip commits.
              if (!sharedCatalog) node.texture = null;
            }
          }
        }
        if (node) {
          const pending = uploads.cancel(node);
          if (
            pending &&
            mode === "reorder" &&
            (catalogSurface || (standardCatalog && pending.artworkKey))
          ) {
            // A row can move between drawing its poster and the GL upload
            // completing. Rebind by paint key during the next prepare pass.
            const key = prepared.get(node);
            if (key) movedUploads.set(key, pending);
            prepared.delete(node);
          }
          loaded.delete(node);
        }
      }
    }
  }
  function dropShelf(i: number) {
    if (!resident.delete(i)) return;
    for (const node of slots[i] ?? []) {
      if (!node) continue;
      uploads.cancel(node);
      if (!node.texture) {
        prepared.delete(node);
        continue;
      }
      const bytes = cards.retire(node.texture, rasters);
      if (reversals && bytes) {
        const key = prepared.get(node);
        if (key) reversals.park(key, node, bytes, false);
      }
      node.texture = null;
      node.alpha = 0;
      prepared.delete(node);
      loaded.delete(node);
    }
  }
  let trimTimer = 0;
  function trimParkedCatalog() {
    if (!parked || disposed) return;
    for (const [i, shelf] of layout.shelves.entries()) {
      if (keepParkedShelf(shelf, scroll, target, layout.hero, height)) continue;
      dropShelf(i);
    }
    renderer.cleanup(true);
  }
  let pointerFrame = 0;
  let lastPoint: { x: number; y: number } | undefined;
  let pointerFocus = false;
  let preview: PreviewAnchor | undefined;
  function leavePreview() {
    if (!preview) return;
    hoverPreviewLeave(preview);
    preview = undefined;
  }
  // Share the normal desktop dwell, metadata, artwork and panel. Its
  // anchor is measured only when the preview actually opens.
  function previewCard({ row, col }: Cursor) {
    leavePreview();
    if (picture || rows[row].wide || rows[row].items[col].seeAll) return;
    const anchor: PreviewAnchor = {
      get isConnected() {
        return preview === anchor && host.isConnected && !parked && !disposed;
      },
      getBoundingClientRect() {
        const rect = host.getBoundingClientRect();
        const s = layout.shelves[row];
        const x = (nodes.get("track" + row)?.x ?? layout.inset) + col * s.step + s.pad;
        const y = s.top + s.label - scroll;
        return new DOMRect(
          rect.left + (x * rect.width) / width,
          rect.top + (y * rect.height) / height,
          (s.w * rect.width) / width,
          (s.h * rect.height) / height,
        );
      },
    };
    preview = anchor;
    hoverPreviewEnter(rows[row].items[col].meta, anchor);
  }
  let lastFrame = 0;
  const loaded = new Set<SceneNode>();
  // Reuse recently recycled cards on direction changes. Leave them evictable
  // under GPU pressure and bound retained source canvases to this scene.
  const recent = new Map<string, Texture>();
  const prepared = new WeakMap<SceneNode, string>();
  // A slot can move between items. Cache the content key for each item
  // until the layout or catalog changes, including across preload passes.
  let keys: string[][] = [];
  const paintItem = scenePaintItems();
  const identity = (i: number, j: number) => {
    const shelf = (keys[i] ??= []);
    if (shelf[j] !== undefined) return shelf[j];
    return (shelf[j] = paintKey(rows[i], i, j));
  };
  function paintKey(row: SceneRow, i: number, j: number) {
    const item = paintItem(row.items[j], row.ranked);
    return cardPaintKey(row, item, layout.shelves[i]);
  }
  const waitingColor = search ? token("--bp-plate-lo", palette.raised) : "";
  const plates = new Map<string, Texture>();
  function resetCard(node: SceneNode, row: number) {
    const shelf = layout.shelves[row];
    if (!search || !shelf.shape) {
      node.texture = null;
      node.alpha = 0;
      return;
    }
    let plate = plates.get(shelf.shape);
    if (!plate) {
      plate = texture(drawSearchPlate(shelf, palette.radius, waitingColor));
      plates.set(shelf.shape, plate);
    }
    node.texture = plate;
    node.alpha = 1;
  }
  const rings = new Map<string, Texture>();
  // Unpressed toggles share a single translated hover affordance per row.
  // Pressed toggles already have their indicator in the card texture.
  const overlayRings = new Map<SceneRow["focusOverlay"], { plain: Texture; hover: Texture }>();
  type PosterLoad = {
    row: number;
    col: number;
    success: boolean;
    current: () => boolean;
    request?: ReturnType<typeof requestPosterBitmap>;
    image?: HTMLImageElement;
    cancel?: () => void;
    paint?: (ok: boolean) => void;
  };
  const loads = new Map<string, PosterLoad>();
  // Queries and streaming catalogs can change before a decode completes.
  // Preserve unchanged requests but free slots occupied by obsolete artwork.
  function pruneLoads(all = false) {
    for (const [id, load] of loads) {
      const { image, current, cancel, paint, request } = load;
      if (!all && current()) continue;
      loads.delete(id);
      if (paint) {
        const index = decoded.indexOf(load);
        if (index >= 0) decoded.splice(index, 1);
      }
      if (!all && request && !image) {
        if (search && (posters ??= posterBatch()).adopt(request)) continue;
        if (prioritizePosters && boundRows < slots.length && fetching.adopt(request, 16)) continue;
      }
      cancel?.();
      releaseSceneImage(image);
    }
  }
  const decoded: PosterLoad[] = [];
  // A Standard catalog can receive its first poster in the same frame as
  // a DOM shelf. Measure new CSS templates after that shelf has laid out.
  const pageRasters = standardCatalog || feed ? pagePaintQueue(window, host) : undefined;
  let rasterFrame = 0;
  function scheduleRaster() {
    if (pageRasters) pageRasters.add(rasterize, rasterize);
    else if (!rasterFrame) rasterFrame = requestAnimationFrame(rasterize);
  }
  const ahead = new Map<number, ReturnType<typeof nextShelfPosters>>();
  const fetching = posterBatch();
  const decodedSearch = search ? recentPosterBitmaps() : undefined;
  function releaseAhead(from = 0) {
    for (const [row, batch] of ahead) {
      if (row < from) continue;
      batch.clear();
      ahead.delete(row);
    }
  }
  function cancelArtwork() {
    decodedSearch?.clear();
    fetching.clear();
    releaseAhead();
    cancelRefresh();
    pageRasters?.remove(rasterize);
    cancelAnimationFrame(rasterFrame);
    rasterFrame = 0;
    decoded.length = 0;
    pruneLoads(true);
    queue = [];
  }
  function rasterize() {
    rasterFrame = 0;
    if (disposed || parked || leaving || !host.isConnected) return;
    // Leave the glide a single paint unless a fast first draw leaves
    // room for a second visible card. SolidTV still budgets GL uploads.
    const opening = !host.dataset.sceneReady && (prioritizePosters || search || feed);
    const nearby = prioritizePosters && (queue[0]?.priority ?? 0) > 0;
    const urgent = moving && catalogSurface;
    const limit = decoded.length < 2 ? 1 : moving ? (urgent ? 2 : 1) : opening ? 3 : nearby ? 2 : 1;
    const deadline = limit > 1 ? performance.now() + (urgent ? 1.5 : opening ? 4 : 2) : 0;
    const visible = prioritizePosters || search ? inViewport : undefined;
    for (let i = 0; i < limit; i++) {
      if (i && (!decoded.length || performance.now() >= deadline)) break;
      const load = takeDecodedPoster(decoded, visible, urgent && i > 0);
      if (!load) break;
      load.paint?.(load.success);
    }
    if (decoded.length) scheduleRaster();
  }
  let queue: QueuedPoster[] = [];
  let wheelTime = -Infinity;

  function show(id: string, tx: Texture) {
    const node = nodes.get(id);
    if (!node) return;
    node.texture = tx;
    node.alpha = 1;
  }
  function backdrop() {
    const m = rows[cursor.row].items[cursor.col].meta;
    const url = (m.background || m.poster)?.replace(/\/t\/p\/(original|w\d+)\//, "/t/p/w1280/");
    const key = [m.id, m.name, m.description, url].join("|");
    if (heroKey === key) return;
    heroKey = key;
    show("label", texture(drawCaption(m, palette)));
    const ticket = ++request;
    if (!url) {
      artTime = 0;
      nodes.get("back0")!.alpha = nodes.get("back1")!.alpha = 0;
      return;
    }
    const next = nodes.get("back" + (1 - slot))!;
    next.alpha = 0;
    next.textureOptions = { resizeMode: { type: "cover" } };
    const tx = renderer.createTexture("ImageTexture", { src: url });
    const ready = () => {
      if (disposed || parked || ticket !== request || next.texture !== tx) return;
      slot = 1 - slot;
      artTime = performance.now();
      draw();
    };
    uploads.cancel(next);
    next.texture = tx;
    if (tx.state === "loaded") ready();
    else {
      uploads.watch(next, tx, (ok) => {
        if (ok) ready();
      });
      tx.load();
    }
  }

  function placeHeaders() {
    const headers = range?.querySelector<HTMLElement>("[data-scene-headers]");
    if (!headers) return;
    for (const child of headers.querySelectorAll<HTMLElement>("[data-scene-header]")) {
      const shelf = layout.shelves[Number(child.dataset.sceneHeader)];
      if (!shelf) continue;
      child.style.top = shelf.top + "px";
      child.style.left = layout.inset + "px";
    }
  }

  function paintFrame(now: number, initialize = false) {
    moving = false;
    const rail = nodes.get("rail"),
      track = slidingTrack;
    if (disposed || !rail || !track) return;
    const elapsed = now - start;
    const f = reduced ? 1 : ease(elapsed, 310);
    if (wheelScroll && f < 1) {
      // New detents retarget the same motion. Restarting a tween at zero
      // leaves a stationary frame at each input on webOS.
      scroll += (target - scroll) * (1 - Math.exp(-Math.max(0, now - lastFrame) / 60));
    } else if (glidingRows && f < 1) {
      scroll = rowGlide.position(now);
    } else scroll = origin + (target - origin) * f;
    lastFrame = now;
    const vertical = !page && rail.y !== -scroll;
    if (vertical) rail.y = -scroll;
    if (!picture && !railOnly) nodes.get("hero")!.y = -scroll;
    else if (overlap && (vertical || initialize)) {
      for (let i = 0; i < boundRows; i++) {
        const shelf = rowNodes[i];
        if (!shelf) continue;
        const y = layout.shelves[i].top - scroll;
        const alpha = clamp(Math.min(y / overlap, (height * 0.965 - y) / (height * 0.04)), 1);
        if (shelf.alpha !== alpha) shelf.alpha = alpha;
      }
    }
    track.x = reduced ? toX : glide.position(now);
    if (artTime) {
      const mix = reduced ? 1 : ease(now - artTime, 350);
      nodes.get("back" + slot)!.alpha = mix;
      const prior = nodes.get("back" + (1 - slot))!;
      prior.alpha = prior.texture?.state === "loaded" ? 1 - mix : 0;
      if (mix === 1) artTime = 0;
    }
    moving = f < 1 || !!artTime;
  }
  function draw() {
    if (disposed) return;
    moving = true;
    renderer.requestRender();
  }
  // SolidTV already schedules the next frame during a zoom. Only wake it
  // when the independent shelf motion or backdrop outlasts that animation.
  function idle() {
    if (!disposed && moving) renderer.requestRender();
    else if (refresh && replacement) queueMicrotask(commitRefresh);
  }
  function tick(_: unknown, { time }: { time: number }) {
    if (disposed) return;
    if (search && committed === revision && host.style.visibility === "hidden")
      host.style.removeProperty("visibility");
    if (moving) paintFrame(time);
  }
  renderer.on("idle", idle);
  renderer.on("frameTick", tick);
  function card(row: number, col: number) {
    if (row >= boundRows || col < starts[row] || col >= starts[row] + limits[row]) return;
    return slots[row]?.[col % limits[row]];
  }
  function restoreTexture(row: number, node: SceneNode, key: string) {
    const cached = recent.get(key);
    if (!cached) return false;
    recent.delete(key);
    if (cached.state !== "loaded" || !cards.retain(cached)) return false;
    resident.add(row);
    uploads.cancel(node);
    if (node.texture && node.texture !== cached) cards.release(node.texture);
    prepared.set(node, key);
    cached.preventCleanup = true;
    node.texture = cached;
    node.alpha = 1;
    loaded.add(node);
    return true;
  }
  const feedContainer = feed ? host.parentElement : null;
  let feedLeft = feedContainer ? (feedOffsets.get(feedContainer) ?? 0) : 0;
  function shiftWindow(row: number, col: number) {
    const s = layout.shelves[row];
    const pageWindow = feedContainer
      ? feedWindow(rows[row].items.length, s.columns, feedLeft, col)
      : null;
    if (pageWindow && feedContainer) {
      feedLeft = pageWindow.left;
      feedOffsets.set(feedContainer, feedLeft);
    }
    const { first, length } =
      pageWindow ?? shelfWindow(rows[row].items.length, s.columns, col, s.episode);
    const old = starts[row];
    if (first === old) {
      // A held Right can outrun the vertical warm-up timer.
      const end =
        s.episode || (feed && active) ? first + length : posterLimit(s.columns, first, length, col);
      let added = false;
      for (let j = end - 1; j >= (feed ? feedLeft : col); j--) {
        const node = card(row, j);
        if (!node || prepared.get(node) === identity(row, j) || loads.has(row + "/" + j)) continue;
        // Selection runs before prepare() on a tab return. Claim the
        // selected cards before any of them can start a redundant decode.
        if (!restoreArtwork(row, j, node)) {
          queue.unshift({ row, col: j });
          added = true;
        }
      }
      if (added) pump();
      return;
    }
    starts[row] = first;
    // Yoga lays out a fixed set of slots. Only recycle the cards that
    // crossed an edge. Growing the React tree here stalls the input frame.
    for (let j = first; j < first + length; j++) {
      if (j >= old && j < old + length) continue;
      const node = card(row, j);
      if (!node) continue;
      uploads.cancel(node);
      const prior = prepared.get(node);
      if (node.texture) {
        cards.release(node.texture);
        if (
          prior &&
          loaded.has(node) &&
          node.texture.state === "loaded" &&
          s.w * (s.h + s.caption) <= 160000
        ) {
          recent.set(prior, node.texture);
          if (recent.size > 12) recent.delete(recent.keys().next().value!);
        }
        node.texture = null;
      }
      node.x = j * s.step + s.pad;
      node.scale = 1;
      if (restoreArtwork(row, j, node)) continue;
      resetCard(node, row);
      prepared.delete(node);
      loaded.delete(node);
      queue.unshift({ row, col: j });
    }
    pump();
  }
  let loadTimer = 0;
  function currentPageRequest() {
    return nextScenePage(rows[cursor.row], cursor.col, layout.shelves[cursor.row]?.columns ?? 0);
  }
  function loadNextPage() {
    loadTimer = 0;
    currentPageRequest()?.();
  }
  function schedulePage(delay: number) {
    if (delay && currentPageRequest()) {
      if (!loadTimer) loadTimer = window.setTimeout(loadNextPage, delay);
    } else if (loadTimer) {
      window.clearTimeout(loadTimer);
      loadTimer = 0;
    }
  }
  function publishSelection() {
    const item = rows[cursor.row]?.items[cursor.col];
    if (item && !rows[cursor.row].trackClass && active && !disposed && !parked)
      publishBpMeta(item.meta, item.resumeItem);
  }
  function labelRail(row: SceneRow, col: number) {
    const item = row.items[col];
    if (item.pressed !== undefined) focusedRail?.setAttribute("aria-pressed", String(item.pressed));
    else focusedRail?.removeAttribute("aria-pressed");
    if (row.focusOverlay) {
      const pair = overlayRings.get(row.focusOverlay);
      const ring = nodes.get("ring" + cursor.row);
      if (pair && ring) ring.texture = item.pressed ? pair.plain : pair.hover;
    }
    const note = item.episode?.countdown ?? ((row.cast || row.cell) && item.meta.description);
    focusedRail?.setAttribute(
      "aria-label",
      (item.episode?.tag ?? row.title) + " — " + item.meta.name + (note ? ", " + note : ""),
    );
  }
  function select(
    next: Cursor,
    instant = false,
    source: "nav" | "wheel" | "pointer" = "nav",
    preserveGlide = false,
  ) {
    // Canvas steps retain the same DOM focus, bypassing applyBpFocus.
    // Keep the same backdrop pause and artwork scheduling as DOM rows.
    if (!instant && active) {
      noteSceneTransition();
      if (picture) markBpRingMoved(host);
    }
    if (!instant || source !== "nav") openingHome = false;
    const pointer = source === "pointer",
      wheel = source === "wheel";
    if (!nodes.has("rail") || !rows[next.row]) return;
    if (next.row >= boundRows) {
      pendingSelection = { next, instant, source };
      if (committed === revision) extend(next.row);
      return;
    }
    pendingSelection = undefined;
    if (standardHome && wheel) entered = true;
    if (next.row > 0 && (!standardHome || next.row !== cursor.row || !instant)) browsingRows = true;
    const fromPointer = !!host.dataset.sceneHover;
    if (!pointer) cancelPointer();
    const changedRow = cursor.row !== next.row;
    const advancing = next.row > cursor.row;
    const acrossRows =
      !pointer && !(grid && Math.abs(next.col - cursor.col) > 1) && !instant && changedRow;
    if (acrossRows) {
      const current = nodes.get("track" + cursor.row);
      if (current && cursor.row === slidingRow && !fromPointer) current.x = toX;
      const destX = nodes.get("track" + next.row)?.x ?? layout.inset;
      const destination = rows[next.row];
      const remembered = destination.trackClass ? positions.get(destination.key) : undefined;
      const col =
        remembered != null && remembered < destination.items.length
          ? remembered
          : rows[cursor.row].trackClass && rows[cursor.row].items.length === 1
            ? 0
            : nearestColumn(
                layout.shelves[cursor.row],
                current?.x ?? layout.inset,
                cursor.col,
                layout.shelves[next.row],
                destX,
                rows[next.row].items.length,
              );
      next = { row: next.row, col };
    }
    const old = nodes.get("ring" + cursor.row);
    stopZoom();
    if (old) old.alpha = 0;
    if (shrinking && shrinking.id >= 0) shrinking.scale = 1;
    shrinking = active && !instant ? previous : undefined;
    if (!shrinking && previous && previous.id >= 0) previous.scale = 1;
    cursor = next;
    const { row, col } = cursor;
    const s = layout.shelves[row],
      track = nodes.get("track" + row),
      ring = nodes.get("ring" + row);
    if (!s || !track || !ring) return;
    if (!pointer) {
      // shiftWindow primes the active shelf immediately. Defer the full
      // catalog sweep until repeated sideways input has settled.
      if (!instant && !wheel && !acrossRows && scheduled) {
        window.clearTimeout(scheduled);
        scheduled = 0;
      }
      shiftWindow(row, col);
    }
    previous = card(row, col);
    if (previous === shrinking) shrinking = undefined;
    // Native animations keep SolidTV in its animation loop. Otherwise
    // each manual tick enters idle and synchronously checks GPU errors.
    ring.alpha = active ? 1 : 0;
    ring.scale = previous?.scale ?? 1;
    const scale = active ? (picture ? 1.045 : 1.04) : 1;
    zoomTo(previous, scale, instant);
    zoomTo(ring, scale, instant);
    zoomTo(shrinking, 1, instant);
    // A hover moves only the decoration. Keep the current scroll/slide
    // clock and slot window intact, including when pointing across rows.
    if (!pointer) {
      slidingRow = row;
      slidingKey = rows[row].key;
      slidingTrack = track;
      if (wheel && (!wheelScroll || !moving)) lastFrame = performance.now();
      wheelScroll = wheel;
      let fromX = track.x;
      toX =
        layout.inset -
        clamp(
          s.episode
            ? col * s.step + layout.inset - (width - s.w) / 2
            : feed
              ? feedLeft * s.step
              : (col + 1) * s.step - s.gap - width + layout.inset * 2,
          rows[row].items.length * s.step - s.gap - width + layout.inset * 2,
        );
      if (
        (acrossRows || fromPointer) &&
        fromX + col * s.step + s.pad >= 0 &&
        fromX + col * s.step + s.pad + s.w <= width
      )
        toX = fromX;
      if (Math.abs(fromX - toX) > width + (feed ? s.gap : 0)) fromX = toX;
      const now = performance.now();
      const slideStart = now - (instant ? 500 : 0);
      if (!preserveGlide) start = slideStart;
      const horizontal = !instant && !wheel && !acrossRows && !fromPointer && fromX !== toX;
      glide.step(fromX, toX, slideStart, lastFrame, horizontal);
      origin = scroll;
      if (inline) target = 0;
      else if (!wheel)
        target =
          picture && !grid
            ? s.top - layout.hero
            : row === 0
              ? 0
              : clamp(s.top + (s.label + s.h) / 2 - height / 2, layout.height - height);
      if (page && range) {
        // Use the same scroll position for Back to Top, the Magic Remote and
        // D-pad navigation. Only the horizontal glide belongs to the scene.
        if (!wheel && (active || refocus || !instant)) {
          if (rangeStart == null) measureRange();
          const top = (rangeStart ?? 0) + target;
          scrollWebOsRow(page, Math.round(top), instant || reduced ? "auto" : "smooth");
        }
        target = scroll;
      }
      // A held Down should carry the previous frame's velocity just like
      // Right. Leave scrollports and free wheel motion on their own clocks.
      if (preserveGlide) rowGlide.rebase(target);
      else {
        glidingRows = acrossRows && !page && !wheel && !inline && target !== scroll;
        rowGlide.step(scroll, target, start, lastFrame, glidingRows);
      }
    }
    ring.x = col * s.step + s.pad - 7;
    host.setAttribute("aria-label", rows[row].title + " — " + rows[row].items[col].meta.name);
    host.dataset.scenePosition = row + "/" + col;
    if (inline || (active && rows[row].trackClass)) positions.set(rows[row].key, col);
    if (inline && focusedRail) labelRail(rows[row], col);
    const shelf = rows[row];
    if (active) {
      entered = true;
      shelf.items[col].focus?.();
    }
    schedulePage(!instant || grid ? 100 : 0);
    if (feed && !pointer) reportEdges();
    if (picture && !search && host.dataset.sceneShelf !== rows[row].key) {
      host.dataset.sceneShelf = rows[row].key;
      host.dispatchEvent(new Event("harbor:scene-shelf"));
    }
    window.clearTimeout(heroTimer);
    if (railOnly) {
      // Publish focus immediately for the quick panel and detail seed.
      // The hero subscribes to the shared ring settle signal for visuals.
      if (active && (host.dataset.sceneSharedHero || host.dataset.sceneCatalog === "anime"))
        publishSelection();
      else if (active && picture && !grid && !inline && !search)
        heroTimer = window.setTimeout(publishSelection, BP_META_SETTLE_MS);
    } else if (!search) {
      if (!heroKey || instant || (!pointer && !picture && row === 0)) backdrop();
      else if (pointer && row === 0) heroTimer = window.setTimeout(backdrop, BP_META_SETTLE_MS);
    }
    if (instant) {
      paintFrame(performance.now(), true);
    } else if (pointer) renderer.requestRender();
    else draw();
    if (!instant || changedRow) schedule(changedRow || wheel, advancing);
  }

  function inViewport(row: number, col: number) {
    const s = layout.shelves[row];
    const y = s.top + s.label - target;
    if (y >= height || y + s.h <= (picture ? layout.hero : 0)) return false;
    return columnVisible(row, col);
  }
  function columnVisible(row: number, col: number) {
    const s = layout.shelves[row];
    const x = row === slidingRow ? toX : (nodes.get("track" + row)?.x ?? layout.inset);
    const left = x + s.step * col + s.pad;
    return left < width && left + s.w > 0;
  }
  function ready() {
    if (host.dataset.sceneReady || !layout.shelves.length) return;
    for (const [i, s] of layout.shelves.entries()) {
      if (s.top + s.label - target >= height) break;
      for (let j = starts[i]; j < starts[i] + limits[i]; j++) {
        if (!inViewport(i, j)) continue;
        const node = card(i, j);
        if (
          !node ||
          uploads.has(node) ||
          node.texture?.state !== "loaded" ||
          prepared.get(node) !== identity(i, j)
        )
          return;
      }
    }
    host.dataset.sceneReady = "true";
    // The last opening grid textures can still be in the GPU queue.
    // Let other surfaces postpone their synchronous idle checks.
    if (grid) noteSceneTransition();
    // Reserve the screen edge before the first Down.
    // Keep its textures out of the GL cache until the user moves.
    if (!leaving && !parked && initialWindow()) fetchNextShelf(catalogSurface);
    if (
      picture &&
      host.dataset.bpFocus === "true" &&
      document.activeElement === document.body &&
      host.isConnected
    )
      recoverBpFocus();
    scheduleAhead();
    if (refocus || (grid && !picture)) {
      refocus = false;
      if (
        document.documentElement.dataset.inputModality === "keys" &&
        (document.activeElement === document.body ||
          (document.activeElement === priorFocus &&
            host.closest("[data-catalog-page]")?.contains(priorFocus))) &&
        host.isConnected &&
        !host.closest("[inert],[data-layer-inactive]")
      )
        tvFocus(host);
    }
  }
  function uploadCard(
    node: SceneNode,
    row: number,
    col: number,
    key: string,
    image: PosterImage | null,
    artworkKey?: string,
    images?: (HTMLImageElement | null)[],
  ) {
    const s = layout.shelves[row];
    const item = paintItem(rows[row].items[col], rows[row].ranked);
    const hasImage = !!image || !!images?.length;
    let tx: Texture;
    let source: ReturnType<typeof canvasSource>;
    try {
      const bitmap = drawCard(
        s,
        item,
        palette,
        image,
        templates,
        item.template ?? rows[row].template,
        images,
        rasters.take(Math.ceil(s.w), Math.ceil(s.h + s.caption)),
      );

      source = canvasSource(bitmap);
      tx = renderer.createTexture("ImageTexture", { src: source.read });
    } catch {
      unavailable();
      return;
    }
    bindCard(node, row, col, key, {
      tx,
      source,
      hasImage,
      artworkKey: image ? artworkKey : undefined,
    });
  }
  function bindCard(node: SceneNode, row: number, col: number, key: string, upload: CardUpload) {
    const { tx, source, hasImage, artworkKey } = upload;
    if (node.texture && loaded.delete(node)) {
      cards.release(node.texture);
      resetCard(node, row);
    }
    resident.add(row);
    prepared.set(node, key);
    uploads.preload(
      node,
      tx,
      (ok) => {
        if (disposed || prepared.get(node) !== key || card(row, col) !== node) return;
        if (!ok) {
          if (hasImage) uploadCard(node, row, col, key, null);
          else unavailable();
          return;
        }
        tx.preventCleanup = residency(row) === "pin";
        node.texture = tx;
        node.alpha = 1;
        cards.adopt(tx, source, rasters, catalogEntry);
        if (artworkKey && cards.has(tx)) transferable.set(tx, artworkKey);
        loaded.add(node);
        host.dataset.sceneTextures = String(loaded.size);
        ready();
      },
      upload,
    );
  }
  let reused = 0;
  function opening(row: number, col: number) {
    return openingCard(layout.shelves, row, col, layout.inset, width, height);
  }
  function frontCard(row: number, col: number) {
    const s = layout.shelves[row];
    return (
      opening(row, col) ||
      (Math.abs(row - cursor.row) <= 1 &&
        Math.abs(col - (row === cursor.row ? cursor.col : 0)) < s.columns)
    );
  }
  function transferKey(row: number, col: number, key: string, shelf = rows[row]) {
    const item = shelf.items[col];
    // Search shares the catalog budget. Keep only the painted texture.
    // The current provider response owns activation, focus and labels.
    if (search && !shelf.searchFailure) return sceneKey + key;
    if (item.template && item.paintKey != null && (grid || (scrollCatalog && item.resolveMarks)))
      return sceneKey + key;
    return (catalogSurface || (feed && shelf.stageRefresh)) &&
      (item.resolveMarks ||
        item.marks ||
        shelf.key === "services" ||
        (!item.template && !shelf.template))
      ? sceneKey + key
      : undefined;
  }

  // Resolve every available texture before filling the network slots. A
  // handful of new posters must not delay the rest of a reordered row.
  function restoreArtwork(row: number, col: number, node: SceneNode) {
    const key = identity(row, col);
    const pending = movedUploads.size ? movedUploads.get(key) : undefined;
    if (pending) {
      movedUploads.delete(key);
      if (pending.tx.state !== "failed" && pending.tx.state !== "freed") {
        bindCard(node, row, col, key, pending);
        return true;
      }
    }
    if (recent.size && restoreTexture(row, node, key)) {
      reused++;
      return true;
    }
    const artworkKey = transferKey(row, col, key);
    const cached =
      (artworkKey &&
        (replacement?.take(artworkKey, cards) ?? scene.artwork.take(artworkKey, cards))) ??
      reversals?.take(
        key,
        cards,
        catalogSurface && residency(row) === "pin" ? makeRoomForReversal : undefined,
      );
    if (cached) {
      resident.add(row);
      uploads.cancel(node);
      if (node.texture) cards.release(node.texture);
      reused++;
      if (artworkKey) transferable.set(cached, artworkKey);
      prepared.set(node, key);
      node.texture = cached;
      node.alpha = 1;
      loaded.add(node);
      return true;
    }
    return false;
  }

  // Keep previously uploaded textures for reversals. Only throttle new
  // work, including idle jobs still queued when the next glide begins.
  function deferPoster(row: number) {
    return (
      catalogSurface &&
      browsingRows &&
      !!warmTimer &&
      !inGlideWindow(layout.shelves, cursor.row, row, height)
    );
  }

  function queuedSource(row: number, col: number) {
    const item = rows[row].items[col],
      s = layout.shelves[row];
    if (!item.artwork) return bpCardArt(posterSource(rows[row], item), item.artWidth ?? s.w, s.h);
  }

  function pump() {
    if (boundRows < slots.length) return;
    while (queue.length && !disposed && !parked && !leaving) {
      // Decoded cards awaiting a paint slot no longer occupy a decoder.
      // Keep fetching the next visible columns during a glide, bounded to
      // one extra batch of three small posters. Distant work still waits.
      if (
        loads.size >= 5 &&
        (!prioritizePosters ||
          !queue[0].priority ||
          loads.size >= 8 ||
          loads.size - decoded.length >= 5)
      )
        break;
      const entry = queue.shift()!;
      const { row, col } = entry;
      if (deferPoster(row)) continue;
      const item = rows[row]?.items[col],
        s = layout.shelves[row],
        id = row + "/" + col;
      const node = card(row, col);
      if (!item || !node || loads.has(id) || prepared.get(node) === identity(row, col)) continue;
      const key = identity(row, col);
      if (restoreTexture(row, node, key)) {
        host.dataset.sceneTextures = String(loaded.size);
        continue;
      }
      const artworkKey = transferKey(row, col, key);
      const original = posterSource(rows[row], item);
      const src = entry.src ?? bpCardArt(original, item.artWidth ?? s.w, s.h);
      const originalArt = item.originalArt ?? (original !== src ? original : undefined);
      const started =
        src && !item.artwork
          ? (posters?.take(src) ??
            decodedSearch?.take(src) ??
            fetching.take(src) ??
            ahead.get(row)?.take(src))
          : undefined;
      // A speculative request can fail before its slot is mounted. Keep
      // the same image identity so the guarded retry below still runs.
      const request =
        started && "bitmap" in started
          ? started
          : !started && src && !item.artwork
            ? requestPosterBitmap(src)
            : undefined;
      let bitmap: ImageBitmap | null = null;
      const current = () =>
        !!rows[row]?.items[col] &&
        card(row, col) === node &&
        identity(row, col) === key &&
        residency(row) !== "release";
      // Track the request itself. Successful bitmap loads never need a
      // DOM image, its event handlers or an empty src to clean up.
      const load: PosterLoad = {
        row,
        col,
        success: false,
        current,
        request,
        cancel: request?.cancel,
      };
      loads.set(id, load);
      let images: (HTMLImageElement | null)[] | undefined;
      const upload = (ok: boolean) => {
        if (loads.get(id) !== load) return;
        const { image } = load;
        loads.delete(id);
        if (!disposed && !parked && current())
          uploadCard(
            node,
            row,
            col,
            key,
            ok ? (bitmap ?? image ?? null) : null,
            artworkKey,
            images,
          );
        if (decodedSearch && request && bitmap && !disposed && !parked && !leaving)
          decodedSearch.keep(request, bitmap);
        else request?.cancel();
        releaseSceneImage(image);
        if (images) for (const layer of images) releaseSceneImage(layer);
        if (disposed || parked) return;
        pump();
        if (search && posters && !queue.length && committed === revision) {
          posters.clear();
          posters = undefined;
        }
      };
      const complete = (ok: boolean) => {
        if (disposed || parked || loads.get(id) !== load) return;
        if (reduced || !current()) {
          upload(ok);
          return;
        }
        // A group of cached images can finish in a single event turn.
        load.success = ok;
        load.paint = upload;
        decoded.push(load);
        scheduleRaster();
        if (prioritizePosters && queue[0]?.priority) pump();
      };
      if (item.artwork) {
        // Multiple images share a single queue slot and texture. Stay
        // within the same decode concurrency as a normal poster.
        const art = item.artwork;
        let pending: HTMLImageElement | undefined;
        const abort = new AbortController();
        load.cancel = () => {
          abort.abort();
          releaseSceneImage(pending);
          if (images) for (const layer of images) releaseSceneImage(layer);
        };
        const collect = async () => {
          const urls = await art(abort.signal);
          images = [];
          for (const url of urls) {
            if (loads.get(id) !== load || !current()) break;
            if (!url) {
              images.push(null);
              continue;
            }
            pending = new Image();
            pending.decoding = "async";
            pending.referrerPolicy = "no-referrer";
            try {
              await decodeSceneImage(pending, url);
              images.push(pending);
            } catch {
              images.push(null);
            }
          }
        };
        void collect().then(
          () => complete(false),
          () => complete(false),
        );
        continue;
      }
      if (request) {
        void request.bitmap().then((decodedImage) => {
          if (loads.get(id) !== load) return;
          if (decodedImage) {
            bitmap = decodedImage;
            complete(true);
          } else {
            // Keep ordinary image, original-size and episode fallback paths.
            startImage();
          }
        });
      } else if (started && !("bitmap" in started)) startImage(started);
      else if (src) startImage();
      else queueMicrotask(() => complete(false));

      function startImage(prior?: HTMLImageElement) {
        const image = prior ?? new Image();
        load.image = image;
        image.decoding = "async";
        image.referrerPolicy = "no-referrer";
        const decode = () => {
          // onload can precede decode. Do not block the navigation frame
          // synchronously decoding posters inside drawImage.
          if (image.decode)
            void image.decode().then(
              () => complete(true),
              () => complete(!!image.naturalWidth),
            );
          else complete(true);
        };
        let alternative = 0;
        let early = prior;
        const retry = () => {
          image.onload = decode;
          image.onerror = retry;
          if (early && src && current()) {
            // The early request skips the native route. Try the whole path once.
            early = undefined;
            loadSceneImage(image, src);
            return;
          }
          const fallback = item.episode?.alternatives[alternative++];
          if (fallback && current()) loadSceneImage(image, bpCardArt(fallback, s.w) ?? fallback);
          else if (originalArt && alternative++ === 0 && src !== originalArt && current())
            loadSceneImage(image, originalArt);
          else {
            if (current()) item.onArtError?.();
            complete(false);
          }
        };
        if (prior && image.complete) {
          if (image.naturalWidth) decode();
          else
            queueMicrotask(() => {
              if (loads.get(id) === load) retry();
            });
        } else {
          image.onload = decode;
          image.onerror = retry;
          if (!prior && src) loadSceneImage(image, src);
        }
      }
    }
    // A decode on a different row can drain the old queue before the
    // glide's delayed preparation pass has claimed its speculative batch.
    if (ahead.size && !queue.length) {
      for (const [row, batch] of ahead) {
        if (!batch.queued) continue;
        batch.clear();
        ahead.delete(row);
      }
    }
    if (!prioritizePosters) return;
    if (disposed || parked || leaving || !queue[0]?.priority) {
      if (fetching.size) fetching.clear();
      return;
    }
    fetching.prime(
      rows,
      layout.shelves,
      queue,
      ahead,
      catalogSurface && rowDirection > 0 && !!warmTimer,
    );
  }
  let offscreen = standardCatalog && typeof IntersectionObserver !== "undefined";
  const approach = offscreen
    ? new IntersectionObserver(
        ([entry]) => {
          if (!entry || disposed || parked) return;
          // Top Picks and Continue Watching can mount after the catalog.
          // Reevaluate when either moves the catalog below the fold.
          const outside = entry.intersectionRatio < 0.25;
          if (outside === offscreen) return;
          offscreen = outside;
          if (slots.length) prepare();
        },
        { threshold: 0.25 },
      )
    : undefined;
  // The initial catalog needs the visible shelves plus a few Down presses.
  // A user passing through tabs should not evict all the other tabs' art.
  function initialWindow() {
    return !browsingRows && (standardHome || ((catalogSurface || search) && cursor.row === 0));
  }
  function residency(i: number) {
    const distance = Math.abs(layout.shelves[i].top - layout.shelves[cursor.row].top);
    if (!warmedLanding && initialWindow() && distance > preloadHeight * 2.25) return "keep";
    const belowFold = offscreen && !active;
    const state = shelfResidency(
      distance,
      belowFold ? height : preloadHeight,
      moving || !!warmTimer,
      belowFold,
      catalogSurface && initialWindow(),
    );
    if (i < warmedCovers && i > cursor.row && state !== "pin") {
      if (initialWindow() && !moving && !warmTimer) return "warm";
      // Don't throw away the prepared rows on the first Down.
      if (state === "release") return "keep";
    }
    return state;
  }
  // Up revisits the previous rows before prepare reaches the far end of
  // the list. Reuse their GPU pixels without expanding the pinned window.
  function makeRoomForReversal(bytes: number) {
    if (initialWindow() || (!moving && !warmTimer)) return;
    while (cards.available < bytes) {
      let farthest = -1;
      let distance = 0;
      for (const i of resident) {
        const shelf = layout.shelves[i];
        if (!shelf || keepParkedShelf(shelf, scroll, target, layout.hero, height)) continue;
        const gap = Math.abs(shelf.top - layout.shelves[cursor.row].top);
        if (gap <= distance || residency(i) === "pin") continue;
        farthest = i;
        distance = gap;
      }
      if (farthest === -1) return;
      dropShelf(farthest);
    }
  }
  function prepare() {
    if (disposed || parked || leaving || boundRows < slots.length) return;
    pruneLoads();
    queue = [];
    const initial = !host.dataset.sceneReady;
    const entering = catalogSurface && initialWindow();
    for (let i = 0; i < slots.length; i++) {
      const s = layout.shelves[i];
      const state = residency(i);
      if (state === "release") {
        dropShelf(i);
        continue;
      }
      if ((state === "keep" || deferPoster(i)) && !resident.has(i)) continue;
      const batch = ahead.get(i);
      if (batch && state !== "keep" && !deferPoster(i)) batch.queued = true;
      const near = state === "pin";
      // Use the existing slot window on the selected rail. Starting a
      // decode on each of the first few Right presses can trigger GC in
      // the middle of the glide. Other rails keep their smaller lookahead.
      const prime =
        picture && !grid && !search && !inline && i === cursor.row && !moving && !warmTimer;
      const end =
        s.episode || prime || (feed && active)
          ? starts[i] + limits[i]
          : posterLimit(s.columns, starts[i], limits[i], i === cursor.row ? cursor.col : 0);
      for (let j = starts[i]; j < starts[i] + limits[i]; j++) {
        const node = card(i, j);
        if (!node) continue;
        if (uploads.has(node) && prepared.get(node) === identity(i, j)) continue;
        const tx = node.texture;
        if (tx && tx.preventCleanup !== near && !cards.has(tx)) tx.preventCleanup = near;
        if (state === "keep" || (j >= end && !prepared.has(node))) continue;
        if (tx && prepared.get(node) === identity(i, j)) {
          if (near && tx.state !== "loaded") tx.load();
        } else if (!loads.has(i + "/" + j) && !restoreArtwork(i, j, node)) {
          // The spare columns of closer rails must not hold up the next Down.
          // Compute each priority once, outside the sort comparator.
          const priority =
            (initial || prioritizePosters) && inViewport(i, j)
              ? 3
              : entering && opening(i, j)
                ? 2
                : prioritizePosters && columnVisible(i, j) && Math.abs(i - cursor.row) <= 3
                  ? 1
                  : 0;
          queue.push({ row: i, col: j, priority });
        }
      }
    }
    if (committed === revision) {
      movedUploads.clear();
      while (recent.size > 12) recent.delete(recent.keys().next().value!);
    }
    if (replacement && !refresh) {
      replacement.clear();
      replacement = undefined;
    }
    if (reused && host.dataset.sceneReused !== String(reused))
      host.dataset.sceneReused = String(reused);
    if (loaded.size) host.dataset.sceneTextures = String(loaded.size);
    else delete host.dataset.sceneTextures;
    if (ahead.size) releaseSkippedPosters(ahead, cursor.row);
    orderPosters(queue, cursor.row, warmTimer ? rowDirection : 0);
    // A direction change or a provider refresh can replace the entire
    // queue. Release obsolete reservations before filling it again.
    if (fetching.size) {
      const keep = new Set<string>();
      for (let i = 0; i < 16 && queue[i]?.priority; i++) {
        const { row, col } = queue[i];
        const src = queuedSource(row, col);
        queue[i].src = src;
        if (src) keep.add(src);
      }
      fetching.clear(keep);
    }
    pump();
    // The current viewport has first claim on the network. Start the next
    // strips while its posters decode, before the first Down can arrive.
    if (initial && entering && !leaving) fetchNextShelf(true);
    // A provider update may move an in-flight poster behind five busy
    // decoders. Keep its slot for the next batch, dropping stale requests.
    if (search && posters?.size && queue.length) {
      const next = new Set<string>();
      for (let index = 0; index < 5 && index < queue.length; index++) {
        const { row, col } = queue[index];
        const src = queuedSource(row, col);
        if (src) next.add(src);
      }
      posters.clear(next);
    } else {
      posters?.clear();
      posters = undefined;
    }
    ready();
    // The first commit already covers the viewport plus the next row.
    // Grow it in scheduleAhead() or as soon as navigation starts.
    if (
      committed === revision &&
      (standardHome ? !initialWindow() : !(catalogEntry || search) || cursor.row > 0 || moving)
    )
      extend(cursor.row);
    if (!moving && !warmTimer && host.dataset.sceneReady) scheduleAhead();
  }
  function prepareScheduled() {
    scheduled = 0;
    // A held direction never enters renderer idle. Leave room for the
    // next shelves before a critical sweep would clear the tab cache too.
    // Normal cleanup respects pins and SolidTV's two-second grace period.
    if (catalogSurface && !disposed && !parked && !leaving && reversals) {
      const { memUsed, criticalThreshold } = renderer.memoryInfo();
      if (criticalThreshold && memUsed + reversals.budget >= criticalThreshold)
        renderer.cleanup(false);
    }
    prepare();
  }
  let warmTimer = 0;
  function warmShelves() {
    warmTimer = 0;
    commitRefresh();
    prepare();
  }
  function schedule(vertical: boolean, advancing: boolean) {
    rowDirection = vertical && prioritizePosters ? (advancing ? 1 : -1) : 0;
    if (vertical && !advancing && ahead.size) releaseAhead(cursor.row + 1);
    if (vertical && aheadTimer) {
      window.clearTimeout(aheadTimer);
      aheadTimer = 0;
    }
    // A 310ms glide can finish between repeat events. Do not start the
    // distant prefetch pass in that gap.
    window.clearTimeout(warmTimer);
    warmTimer = window.setTimeout(warmShelves, 620);
    // Throttle rather than debounce. Holding Down must keep priming shelves.
    if (vertical && scheduled && advancing && catalogSurface) {
      // A repeat can arrive just before the previous glide's timer fires.
      // Keep the network moving without running layout on the input path.
      fetchNextShelf(true);
    }
    if (vertical && !scheduled) {
      const mounted = catalogSurface && !reduced && moving && slots.length > cursor.row + 2;
      const delay = mounted
        ? glidePreparationDelay(layout.shelves, cursor.row, height, resident, advancing)
        : 180;
      scheduled = window.setTimeout(prepareScheduled, delay);
      // With two mounted rows ahead there is time to spread the requests
      // out. Starting eight fetches on keydown can stall the first frame.
      if (advancing) fetchNextShelf(mounted);
    }
  }
  // A native scroll can cross a screen before the next focus change.
  // Start the next batch sooner without increasing texture residency.
  function shelfLead() {
    return standardCatalog && !offscreen ? height * 0.9 : preloadHeight;
  }
  function fetchNextShelf(speculative = false) {
    if (!prioritizePosters) return;
    const idle =
      speculative && typeof window.requestIdleCallback === "function" ? window : undefined;
    // A slow poster can occupy a decoder for several Down presses.
    // Reserve one more strip without adding any GPU slots.
    const limit = catalogSurface && idle ? 2 : 1;
    if (ahead.size) releaseSkippedPosters(ahead, cursor.row);
    if (ahead.size >= limit) return;
    const missing =
      catalogSurface && browsingRows && speculative
        ? nextGlideShelf(layout.shelves, cursor.row, height, slots.length, resident)
        : undefined;
    const first = missing ?? slots.length;
    if (first <= cursor.row || first >= rows.length) return;
    if (
      missing === undefined &&
      shelfPrefix(layout.shelves, cursor.row + 1, shelfLead(), first) <= first
    )
      return;
    for (let row = first; row < Math.min(first + limit, rows.length) && ahead.size < limit; row++) {
      if (ahead.has(row) || resident.has(row)) continue;
      ahead.set(
        row,
        nextShelfPosters(
          rows[row],
          layout.shelves[row],
          width - layout.inset,
          (col) => {
            if (loads.has(row + "/" + col) || resident.has(row)) return true;
            if (fetching.size) {
              const src = queuedSource(row, col);
              if (src && fetching.has(src)) return true;
            }
            const key = transferKey(row, col, identity(row, col));
            return !!key && scene.artwork.has(key);
          },
          undefined,
          // During a glide yield between requests. At launch a busy
          // main thread can delay idle callbacks past the first few rows.
          catalogSurface && !host.dataset.sceneReady ? undefined : idle,
        ),
      );
    }
  }
  // Prepare the next batch of React elements while the user is reading,
  // leaving the existing just-in-time path for continuous navigation.
  let aheadTimer = 0;
  function scheduleAhead() {
    if (aheadTimer || (offscreen && !active) || disposed || parked) return;
    // Only expand a landing page after a dwell. A brief tab visit should
    // not consume the texture budget of the next page.
    const landing = catalogSurface && initialWindow() && slots.length >= 3;
    const expandLayout = landing && warmedLanding;
    if (!landing) {
      if (slots.length >= rows.length) return;
      const next = layout.shelves[slots.length].top - layout.shelves[cursor.row].top;
      if (next > preloadHeight * (initialWindow() ? 2.25 : 5)) return;
    } else if (expandLayout && warmedCovers >= Math.min(rows.length, IDLE_CATALOG_LIMIT)) return;
    aheadTimer = window.setTimeout(
      () => {
        aheadTimer = 0;
        if (
          disposed ||
          parked ||
          leaving ||
          moving ||
          warmTimer ||
          committed !== revision ||
          (!landing && slots.length >= rows.length)
        )
          return;
        const count = expandLayout
          ? idleCatalogSlots(slots.length, rows.length)
          : idleShelfPrefix(layout.shelves, cursor.row, preloadHeight, slots.length, landing);
        const previous = warmedCovers;
        if (landing) {
          if (!initialWindow()) return;
          // The cleanup target includes the renderer baseline and reusable
          // tab textures. Leave space for a whole working set before the
          // hard limit, even when an idle cleanup has just hit its target.
          const { memUsed, criticalThreshold } = renderer.memoryInfo();
          if (criticalThreshold && memUsed + cards.budget > criticalThreshold) return;
          if (expandLayout && !loads.size && !queue.length && !decoded.length) {
            warmedCovers = idleCoverPrefix(
              layout.shelves,
              limits,
              warmedCovers,
              Math.min(count, warmedCovers + 2, IDLE_CATALOG_LIMIT),
              cards.available,
            );
          } else if (!warmedLanding) {
            warmedLanding = true;
            while (warmedCovers < count && residency(warmedCovers) === "pin") warmedCovers++;
          } else if (count === slots.length) {
            scheduleAhead();
            return;
          }
        }
        // A restored tab may already have all its React rows. Let the
        // artwork catch up without committing the identical tree again.
        if (count === slots.length) {
          if (warmedCovers > previous) prepare();
          return;
        }
        revision++;
        renderScene(false, slots.length, count);
      },
      expandLayout ? 1100 : landing ? 1800 : 480,
    );
  }
  let committed = 0;
  let pendingCatalog: SceneRow[] | undefined;
  let pendingSelection:
    | { next: Cursor; instant: boolean; source: "nav" | "wheel" | "pointer" }
    | undefined;
  function extend(row: number) {
    const count = shelfPrefix(layout.shelves, row, shelfLead(), slots.length);
    if (count <= slots.length) return;
    revision++;
    renderScene(false, slots.length, count);
  }
  const catalogEntry = picture && !grid && !inline && !search;
  function renderScene(
    append = false,
    retained = 0,
    count = inline
      ? rows.length
      : shelfPrefix(
          layout.shelves,
          cursor.row,
          preloadHeight,
          slots.length,
          initialWindow() || (catalogEntry && !slots.length)
            ? search
              ? "search"
              : "catalog"
            : false,
        ),
  ) {
    const version = revision;
    // releaseCards already skipped this prefix. Dropping a retained slot
    // here would strand its texture in ResidentCards until the page closes.
    retained = Math.min(retained, slots.length, rows.length);
    count = Math.max(count, retained);
    scene.render(
      createElement(SceneTree, {
        rows: rows.slice(0, count),
        layout,
        width,
        height: page ? Math.max(height, layout.height) : height,
        picture,
        limits,
        retained,
        detail: inline,
      }),
      () => {
        if (disposed || revision !== version) return;
        if (!nodes.has("rail")) {
          unavailable();
          return;
        }
        committed = version;
        if (shade && !retained) show("shade", shade);
        slots.length = count;
        rowNodes.length = count;
        boundRows = count;
        for (let i = retained; i < count; i++) {
          const s = layout.shelves[i];
          rowNodes[i] = nodes.get("row" + i);
          const cells = (slots[i] ??= []);
          cells.length = limits[i];
          for (let j = 0; j < cells.length; j++) {
            const cell = nodes.get(i + "/" + j);
            cells[j] = cell;
            if (!cell) continue;
            if (!prepared.has(cell)) {
              // A reused slot may still display its previous poster.
              // Detach it in the same frame that prepare rebinds the row.
              if (search || (sharedCatalog && cell.texture)) resetCard(cell, i);
              continue;
            }
            if (uploads.has(cell) && prepared.get(cell) === identity(i, j)) continue;
            if (
              prepared.get(cell) !== identity(i, j) ||
              cell.texture?.state !== "loaded" ||
              !cards.retain(cell.texture)
            ) {
              uploads.cancel(cell);
              prepared.delete(cell);
              loaded.delete(cell);
              if (cell.texture) cards.release(cell.texture);
              resetCard(cell, i);
            } else loaded.add(cell);
          }
          const track = nodes.get("track" + i);
          if (i === slidingRow) slidingTrack = track;
          if (track) track.x = layout.inset;
          const key = s.w + "-" + s.h + (s.episode ? "-episode" : "");
          if (!rings.has(key)) rings.set(key, texture(drawRing(s, palette)));
          const node = nodes.get("ring" + i);
          const plain = rings.get(key)!;
          if (node) node.texture = plain;
          const overlay = rows[i].focusOverlay;
          if (overlay && overlayRings.get(overlay)?.plain !== plain) {
            const hover = texture(drawRing(s, palette, (c) => templates(c, overlay, null)));
            overlayRings.set(overlay, { plain, hover });
          }
        }
        host.dataset.sceneRows = String(rows.length);
        // A page can arrive mid-glide. Preserve the active animation clock
        // and selection when its destination is unchanged.
        if (pendingSelection) {
          const { next, instant, source } = pendingSelection;
          pendingSelection = undefined;
          select(next, instant, source);
        } else if (inline && focusedRail) focusRail(focusedRail);
        else if (!append && !retained) {
          // A provider can insert a shelf above the selection mid-step.
          // Rebind the new nodes now, but keep the rail's animation clock.
          const sameGlide =
            catalogSurface && moving && glidingRows && slidingKey === rows[cursor.row]?.key;
          select(cursor, true, "nav", sameGlide);
        } else if (grid) schedulePage(160);
        if (page) pageScrolled();
        prepare();
        if (pendingCatalog && !parked && !disposed && committed === revision) {
          const next = pendingCatalog;
          pendingCatalog = undefined;
          update(next);
        } else if (refresh && replacement) commitRefresh();
      },
    );
  }
  let replacement: SceneArtwork | undefined;
  let refresh:
    | { row: number; insertion: boolean; next: SceneRow[]; cancel: () => void }
    | undefined;
  function cancelRefresh() {
    refresh?.cancel();
    refresh = undefined;
    replacement?.clear();
    replacement = undefined;
  }

  function update(next: SceneRow[]) {
    // A progressive response can race the extra shelves being mounted
    // during a glide. Let the in-flight tree commit before reconciling it.
    if ((prioritizePosters || search) && slots.length && committed !== revision) {
      pendingCatalog = next;
      return;
    }
    if (next === rows && !grid) {
      if (refresh) cancelRefresh();
      return;
    }
    if ((catalogSurface || (feed && !feedLeft)) && !leaving && loaded.size) {
      // An out-of-order provider can insert a shelf into the visible
      // portion of a glide. Keep the existing rows interactive until the
      // new posters are uploaded, just as for a refreshed ranking.
      const added =
        catalogSurface && host.dataset.sceneReady ? insertedPosterShelf(rows, next) : -1;
      const insertion = added >= 0 && !!slots[added] && !starts[added] && inViewport(added, 0);
      let i = insertion ? added : rows.findIndex((row) => row.stageRefresh);
      // Top 10 can refresh while the cached ranking is already on screen.
      // Its numerals belong to positions, so only stage new poster faces.
      if (i < 0 && catalogSurface)
        i = rows.findIndex(
          (row, index) =>
            row.ranked &&
            next[index]?.ranked &&
            row.key === next[index].key &&
            !!slots[index] &&
            inViewport(index, 0),
        );
      const incoming = next[i];
      if (
        i >= 0 &&
        (insertion ||
          ((incoming?.stageRefresh || (catalogSurface && incoming?.ranked)) &&
            incoming.key === rows[i].key &&
            !incoming.wide &&
            incoming.ranked === rows[i].ranked &&
            !starts[i] &&
            slots[i]?.some((node) => node && loaded.has(node)) &&
            inViewport(i, 0) &&
            incoming.items.some(
              (item, j) => item.meta.id !== rows[i].items[j]?.meta.id && inViewport(i, j),
            )))
      ) {
        // Keep accepting other rows and badge updates while this shelf loads.
        const interim = next.slice();
        if (insertion) interim.splice(i, 1);
        else interim[i] = rows[i];
        updateRows(interim);
        if (
          refresh &&
          refresh.insertion === insertion &&
          refresh.row === i &&
          stableCatalogRows([refresh.next[i]], [incoming])
        ) {
          refresh.next = next;
          return;
        }
        cancelRefresh();
        const faces: PosterFace[] = [];
        const s = layout.shelves[i];
        for (let j = 0; j < incoming.items.length && inViewport(i, j); j++) {
          const item = paintItem(incoming.items[j], incoming.ranked);
          const key = transferKey(i, j, paintKey(incoming, i, j), incoming);
          if (!key) {
            faces.length = 0;
            break;
          }
          if (
            catalogSurface &&
            slots[i].some(
              (node) => node?.texture?.state === "loaded" && transferable.get(node.texture) === key,
            )
          )
            continue;
          faces.push({
            key,
            url: bpCardArt(item.meta.poster || item.meta.background, item.artWidth ?? s.w),
            draw: (image) =>
              drawCard(
                s,
                item,
                palette,
                image,
                templates,
                item.template ?? incoming.template,
                undefined,
                rasters.take(Math.ceil(s.w), Math.ceil(s.h + s.caption)),
              ),
          });
        }
        if (
          faces.length &&
          faces.length * Math.ceil(s.w) * Math.ceil(s.h + s.caption) * 4 <= 6 * 1024 * 1024
        ) {
          const cancel = stagePosters(
            faces,
            rasters,
            (src) => renderer.createTexture("ImageTexture", { src }),
            (art) => {
              if (!refresh || disposed || parked || leaving) return;
              replacement = art;
              commitRefresh();
            },
            host,
          );
          refresh = { row: i, insertion, next, cancel };
          return;
        }
      }
    }
    if (refresh) cancelRefresh();
    updateRows(next);
  }
  function commitRefresh() {
    if (
      !refresh ||
      !replacement ||
      moving ||
      committed !== revision ||
      (refresh.insertion ? !!warmTimer : active && refresh.row === cursor.row)
    )
      return;
    const next = refresh.next;
    refresh = undefined;
    updateRows(next);
  }
  function updateRows(next: SceneRow[]) {
    if (next === rows && !grid) return;
    const prefix = stableCatalogRows(rows, next);
    if (ahead.size) releaseAhead(prefix);
    if (prefix === rows.length && prefix === next.length) {
      rows = next;
      if (grid) schedulePage(160);
      return;
    }
    if (
      !restore &&
      nodes.has("rail") &&
      committed === revision &&
      (canRepaintShelves(rows, next, prefix) ||
        ((standardCatalog || feed || (catalogSurface && rows[prefix]?.onEndReached)) &&
          canExtendShelves(rows, next, limits)))
    ) {
      for (let i = prefix; i < rows.length; i++) {
        if (rows[i] !== next[i]) keys[i] = [];
      }
      rows = next;
      const row = rows[cursor.row];
      if (feed) reportEdges();
      host.setAttribute("aria-label", row.title + " — " + row.items[cursor.col].meta.name);
      if (inline && focusedRail) labelRail(row, cursor.col);
      prepare();
      return;
    }
    const append = grid && !restore && nodes.has("rail") && isGridAppend(rows, next);
    let retained = 0;
    if (
      (picture || standardCatalog) &&
      !grid &&
      !inline &&
      !restore &&
      committed === revision &&
      slots.length > 0
    ) {
      // Big Picture anchors the selected rail at a fixed height. Removing
      // rows below it does not change that alignment. Standard clamps to
      // the bottom of the page and must remeasure on shrink.
      // Badge resolution can change in the same batch as new rows.
      // Preserve the strip and glide, but recompute changed paint keys.
      const compatible = sharedCatalog ? repaintablePrefix(rows, next, prefix) : prefix;
      if (
        cursor.row < compatible &&
        (entered || cursor.row === 0) &&
        (picture || next.length >= rows.length)
      )
        retained = Math.min(compatible, slots.length);
      for (let i = prefix; i < retained; i++) keys[i] = [];
    }
    if (openingHome && !document.getElementById("harbor-boot")) openingHome = false;
    const saved = restore && findSelection(next, restore);
    if (!saved && feed && !rows.length && feedLeft) {
      cursor = { row: 0, col: Math.min(feedLeft, next[0].items.length - 1) };
    } else if (saved) {
      if (inline) positions.set(next[saved.row].key, saved.col);
      cursor = saved;
      refocus = standardCatalog || feed;
      restore = undefined;
    } else if (next[0].episodes && !rows.length) {
      cursor = {
        row: 0,
        col: Math.max(0, Math.min(next[0].episodes.start, next[0].items.length - 1)),
      };
      positions.set(next[0].key, cursor.col);
    } else
      cursor =
        !entered || (search && !active)
          ? { row: 0, col: 0 }
          : restoreSceneCursor(rows, next, cursor, openingHome);
    for (let i = retained; i < starts.length; i++) {
      if (!starts[i]) continue;
      for (let slot = 0; slot < limits[i]; slot++) {
        const node = nodes.get(i + "/" + slot);
        if (node) node.x = slot * layout.shelves[i].step + layout.shelves[i].pad;
      }
    }
    if (!append) {
      // Live data can move a whole row (e.g. Continue Watching arrives
      // after cached picks). Transfer its posters by paint identity just
      // as on a tab return, even if React replaces the underlying slots.
      movedUploads.clear();
      recent.clear();
      releaseCards(
        retained,
        standardCatalog || (picture && !grid && !inline) ? "reorder" : "release",
      );
      boundRows = retained;
      keys.length = retained;
      warmedCovers = Math.min(warmedCovers, retained);
      if (!retained) warmedLanding = false;
    }
    pendingSelection = undefined;
    revision++;
    rows = next;
    layout = layoutScene(rows, width, height, picture, railOnly, overlap, measure, metrics);
    if (range) range.style.height = Math.max(height, layout.height) + "px";
    if (standardCatalog) placeHeaders();
    limits = rows.map((r, i) =>
      feed
        ? feedWindow(r.items.length, layout.shelves[i].columns, 0, 0).length
        : shelfWindow(r.itemCount ?? r.items.length, layout.shelves[i].columns, 0).length,
    );
    starts = rows.map((_, i) => (i < retained ? starts[i] : 0));
    queue = [];
    pruneLoads();
    if (!append && !retained) {
      // The canvas still contains the last query until the next GL draw.
      if (search) {
        host.style.visibility = "hidden";
        if (!loads.size && !posters?.size && !leaving && !parked)
          posters = openingPosters(rows, layout.shelves, undefined, (i, j) => {
            const key = identity(i, j);
            if (recent.has(key) || scene.artwork.has(sceneKey + key)) return true;
            const src = queuedSource(i, j);
            return !!src && !!decodedSearch?.has(src);
          });
      }
      loaded.clear();
      delete host.dataset.sceneReady;
    }
    // Progressive feeds frequently add several batches entirely below
    // the mounted window. The current React tree is already complete.
    if (
      (catalogEntry || standardCatalog || search) &&
      retained &&
      retained === slots.length &&
      retained >=
        shelfPrefix(layout.shelves, cursor.row, preloadHeight, 0, search ? "search" : "catalog")
    ) {
      committed = revision;
      host.dataset.sceneRows = String(rows.length);
      prepare();
      return;
    }
    // Overlap the first requests with React Lightning's initial commit.
    // Returning to a warm tab should not fetch its resident cards again.
    if (prioritizePosters && !slots.length && !posters && !cursor.row && !cursor.col) {
      posters = openingPosters(
        rows,
        layout.shelves,
        undefined,
        (i, j) => {
          const key = transferKey(i, j, identity(i, j));
          return !!key && scene.artwork.has(key);
        },
        5,
        catalogSurface || grid ? opening : undefined,
      );
    }
    renderScene(append, retained);
  }
  function jumpToShelf(event: Event) {
    const row = rows.findIndex((r) => r.key === (event as CustomEvent<string>).detail);
    if (row < 0) return;
    restore = undefined;
    event.preventDefault();
    select({ row, col: 0 }, true);
  }
  function move(event: Event) {
    const direction = (event as CustomEvent<Direction>).detail;
    const next = moveInScene(rows, pendingSelection?.next ?? cursor, direction);
    if (next) {
      event.preventDefault();
      restore = undefined;
      active = true;
      select(next);
    }
  }
  // Reading the position of a sticky element forces Chromium to resolve the
  // scroll constraints on every frame. Only its flow origin can change when
  // new headers, recommendations or the catalog itself change size.
  let rangeStart: number | undefined;
  function measureRange() {
    if (!range || !page || disposed || !page.clientHeight) return;
    rangeStart = Math.round(
      page.scrollTop +
        range.getBoundingClientRect().top -
        page.getBoundingClientRect().top -
        (page.clientHeight - height),
    );
  }
  let pageTop = 0;
  function pageScrolled() {
    const rail = nodes.get("rail");
    if (!rail || !page || !rows.length || disposed || rangeStart == null) return;
    const offset = clamp(pageTop - rangeStart, layout.height - height);
    if (offset === scroll) return;
    origin = target = scroll = offset;
    if (!active) {
      let row = 0;
      while (row + 1 < rows.length && layout.shelves[row + 1].top < offset + height / 2) row++;
      if (row !== cursor.row)
        select({ row, col: Math.min(cursor.col, rows[row].items.length - 1) }, true, "wheel");
    }
  }
  function reportEdges() {
    const s = layout.shelves[0];
    host.dispatchEvent(
      new CustomEvent("harbor:scene-edges", {
        bubbles: true,
        detail: {
          prev: toX < layout.inset,
          next: toX + s.step * rows[0].items.length - s.gap > width - layout.inset + 1,
        },
      }),
    );
  }
  function stepPage(e: Event) {
    if (!rows.length) return;
    const direction = Math.sign((e as CustomEvent<number>).detail);
    const count = rows[0].items.length,
      columns = layout.shelves[0].columns;
    const { left } = feedWindow(count, columns, feedLeft, cursor.col, direction);
    if (left === feedLeft) return;
    select({ row: 0, col: direction > 0 ? left + columns - 1 : left });
  }
  function wheel(e: WheelEvent) {
    if (feed) {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && rows.length) {
        if (performance.now() - wheelTime > 100) {
          wheelTime = performance.now();
          const next = moveInScene(rows, cursor, e.deltaX > 0 ? "right" : "left");
          if (next) select(next);
        }
      }
      return;
    }
    if (!rows.length || !e.deltaY) return;
    if (page) {
      if (active) blur();
      return;
    }
    e.preventDefault();
    restore = undefined;
    const now = performance.now();
    if (picture) {
      if (now - wheelTime < 230) return;
      wheelTime = now;
      const next = moveInScene(rows, cursor, e.deltaY > 0 ? "down" : "up");
      if (next) select(next);
    } else {
      active = false;
      target = clamp(target + Math.sign(e.deltaY) * 64, layout.height - height);
      let row = 0;
      while (row + 1 < rows.length && layout.shelves[row + 1].top < target + height / 2) row++;
      select({ row, col: Math.min(cursor.col, rows[row].items.length - 1) }, false, "wheel");
    }
  }
  function hit(x: number, y: number) {
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const p = sceneHit(
      layout.shelves,
      ((x - rect.left) * width) / rect.width,
      ((y - rect.top) * height) / rect.height + scroll,
      (row) => (nodes.get("row" + row)?.alpha ? nodes.get("track" + row)?.x : undefined),
    );
    if (!p || !rows[p.row]?.items[p.col] || !card(p.row, p.col)?.alpha) return null;
    return p;
  }
  function cancelPointer() {
    leavePreview();
    if (pointerFrame) cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    if (host.dataset.sceneHover) delete host.dataset.sceneHover;
  }
  function leave() {
    lastPoint = undefined;
    if (host.dataset.sceneHover) blur();
    else cancelPointer();
  }
  function point(next: Cursor) {
    const same = cursor.row === next.row && cursor.col === next.col;
    if (same && host.dataset.sceneHover && document.activeElement === host) return;
    if (document.activeElement !== host) {
      pointerFocus = true;
      try {
        host.focus({ preventScroll: true });
      } finally {
        pointerFocus = false;
      }
    }
    const entering = !active;
    active = true;
    restore = undefined;
    select(next, false, "pointer");
    if (feed && entering) prepare();
    host.dataset.sceneHover = host.dataset.scenePosition;
    previewCard(next);
  }
  function pointerMove(e: PointerEvent) {
    if (
      e.buttons ||
      e.pointerType === "touch" ||
      (lastPoint?.x === e.clientX && lastPoint.y === e.clientY)
    )
      return;
    lastPoint = { x: e.clientX, y: e.clientY };
    if (pointerFrame) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      if (!lastPoint || disposed || parked) return;
      const next = hit(lastPoint.x, lastPoint.y);
      if (next) point(next);
      else if (active) blur();
    });
  }
  function pointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const next = hit(e.clientX, e.clientY);
    if (next) point(next);
    else e.preventDefault();
  }
  function contextMenu(e: MouseEvent) {
    const at = e.clientX || e.clientY ? hit(e.clientX, e.clientY) : cursor;
    if (at) rows[at.row]?.items[at.col]?.contextMenu?.(e);
  }
  function click(e: MouseEvent) {
    if (e.detail) {
      const next = hit(e.clientX, e.clientY);
      if (!next) {
        if (standardCatalog) {
          const rect = host.getBoundingClientRect();
          const y = ((e.clientY - rect.top) * height) / rect.height + scroll;
          const i = layout.shelves.findIndex((s) => y >= s.top && y < s.top + s.label);
          if (i >= 0 && e.clientX - rect.left < width / 2 && rows[i].viewAll) {
            remember(i);
            rows[i].viewAll?.();
          }
        }
        return;
      }
      if (picture) select(next, true);
      else point(next);
    }
    const shelf = rows[cursor.row],
      item = shelf?.items[cursor.col];
    if (!item) return;
    leavePreview();
    remember();
    item.activate();
  }
  function remember(index = cursor.row) {
    const shelf = rows[index],
      item = shelf?.items[index === cursor.row ? cursor.col : 0];
    if (item) returning.set(memoryKey, { shelf: shelf.key, title: item.meta.id });
  }
  function focusRail(button: HTMLButtonElement) {
    focusedRail = button;
    active = true;
    const row = rows.findIndex((r) => r.key === button.dataset.bpRowKey);
    if (row < 0) return;
    const col = Math.min(positions.get(rows[row].key) ?? 0, rows[row].items.length - 1);
    select({ row, col }, true);
  }
  function focus() {
    if (pointerFocus) return;
    active = true;
    if (rows.length) select(cursor);
  }
  function blur() {
    focusedRail = null;
    cancelPointer();
    if (!picture) window.clearTimeout(heroTimer);
    active = false;
    if (refresh && replacement) queueMicrotask(commitRefresh);
    stopZoom();
    const ring = nodes.get("ring" + cursor.row);
    if (ring) ring.alpha = 0;
    zoomTo(previous, 1, true);
    zoomTo(shrinking, 1, true);
    draw();
  }
  let leaving = false;
  let stopWatchingRoute: (() => void) | undefined;
  function currentPage() {
    const { active, stack } = getBigPictureState();
    return active ? routeKey(stack[stack.length - 1]) : null;
  }
  function attach() {
    // React defers mounting the destination. Stop feeding the old page's
    // decode queue as soon as navigation starts, including during a glide.
    leaving = false;
    const setAway = (away: boolean) => {
      if (away === leaving) return;
      leaving = away;
      if (away) {
        cancelArtwork();
        return;
      }
      // Back can reveal the existing scroll page without remounting the
      // scene. Restore before the shell chooses its default hero button.
      const saved = scrollCatalog && returning.get(memoryKey);
      if (saved) {
        returning.delete(memoryKey);
        const match = findSelection(rows, saved);
        const focus = document.activeElement;
        if (
          match &&
          document.documentElement.dataset.inputModality === "keys" &&
          (!focus ||
            focus === document.body ||
            focus.closest("[data-layer-inactive],[inert],[hidden]")) &&
          host.isConnected &&
          !host.closest("[data-layer-inactive],[inert],[hidden]")
        ) {
          rangeStart = undefined;
          cursor = match;
          tvFocus(host);
        }
      }
      if (slots.length && committed === revision) prepare();
    };
    if (picture) {
      const pageKey = currentPage();
      stopWatchingRoute = subscribeBigPicture(() => setAway(currentPage() !== pageKey));
    } else {
      // Standard parks Home and Discover at their full size. A resize
      // observer alone never sees those pages leave the screen.
      const layer = host.closest(".harbor-layer-active,[data-layer-inactive]");
      if (layer) {
        const sync = () => setAway(layer.hasAttribute("data-layer-inactive"));
        const observer = new MutationObserver(sync);
        observer.observe(layer, { attributeFilter: ["data-layer-inactive"] });
        stopWatchingRoute = () => observer.disconnect();
        sync();
      }
    }
    active = document.activeElement === host;
    host.addEventListener("harbor:scene-move", move);
    host.addEventListener("harbor:scene-jump", jumpToShelf);
    if (feed) host.addEventListener("harbor:scene-page", stepPage);
    if (page && range && shared) {
      shared.onViewport((top, origin, viewportHeight) => {
        pageTop = top;
        rangeStart = origin - (viewportHeight - height);
        pageScrolled();
      });
    }
    host.addEventListener("wheel", wheel, { passive: !!page || feed });
    if (!picture) {
      host.addEventListener("contextmenu", contextMenu);
      host.addEventListener("pointermove", pointerMove, { passive: true });
      host.addEventListener("pointerleave", leave);
      host.addEventListener("pointerdown", pointerDown);
    }
    host.addEventListener("click", click);
    host.addEventListener("focus", focus);
    host.addEventListener("blur", blur);
  }
  function unavailable() {
    failed = true;
    if (parked) cache.clear();
    else if (!disposed) fail();
  }
  function destroy(reuse = false) {
    window.clearTimeout(trimTimer);
    disposed = true;
    releaseAhead();
    posters?.clear();
    approach?.disconnect();
    uploads.clear();
    releaseCards(0, reuse && !failed ? "park" : "release");
    renderer.off("idle", idle);
    renderer.off("frameTick", tick);
    renderer.off("contextLost", unavailable);
    renderer.off("outOfMemory", unavailable);
    scene.release(!failed && (!parked || reuse));
  }
  function resume(target: HTMLElement, onFailure: () => void, next: SceneRow[]) {
    window.clearTimeout(trimTimer);
    host = target;
    fail = onFailure;
    keys.length = Math.min(keys.length, stableCatalogRows(rows, next));
    rows = next;
    parked = false;
    returning.delete(memoryKey);
    restore = undefined;
    host.append(surface);
    host.dataset.sceneRows = String(rows.length);
    host.dataset.sceneTextures = String(loaded.size);
    attach();
    select(cursor, true);
    prepare();
    draw();
    return controller;
  }
  const controller: SceneController = {
    focusRail,
    blur,
    remember,
    update,
    dispose() {
      pendingCatalog = undefined;
      if (disposed || parked) return;
      // The rail remembers only the canvas button. Keep its selected poster
      // across tab switches, just as when returning from a detail page.
      if (entered && host.dataset.sceneHome === "shelves" && rows.length) remember();
      stopZoom();
      stopWatchingRoute?.();
      stopWatchingRoute = undefined;
      cancelArtwork();
      pageRasters?.close();
      rasters.clear();
      movedUploads.clear();
      recent.clear();
      window.clearTimeout(heroTimer);
      moving = false;
      window.clearTimeout(loadTimer);
      window.clearTimeout(scheduled);
      window.clearTimeout(warmTimer);
      warmTimer = 0;
      window.clearTimeout(aheadTimer);
      aheadTimer = 0;
      scheduled = 0;
      host.removeEventListener("harbor:scene-move", move);
      host.removeEventListener("harbor:scene-jump", jumpToShelf);
      if (feed) host.removeEventListener("harbor:scene-page", stepPage);
      host.removeEventListener("wheel", wheel);
      cancelPointer();
      lastPoint = undefined;
      host.removeEventListener("contextmenu", contextMenu);
      host.removeEventListener("pointermove", pointerMove);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("pointerdown", pointerDown);
      host.removeEventListener("click", click);
      host.removeEventListener("focus", focus);
      host.removeEventListener("blur", blur);
      if (
        inline ||
        grid ||
        search ||
        !picture ||
        !getBigPictureState().active ||
        failed ||
        !host.dataset.sceneReady
      ) {
        destroy(
          !!host.dataset.sceneReady &&
            (scrollCatalog || ((grid || search) && getBigPictureState().active)),
        );
        return;
      }
      const { stack } = getBigPictureState();
      const destination = stack[stack.length - 1]?.kind;
      if (
        catalogSurface &&
        (destination === "detail" ||
          destination === "live" ||
          destination === "sports" ||
          destination === "settings")
      ) {
        // These pages can use the catalog's GL context without its shelf
        // tree. Hand off the loaded posters before releasing those nodes.
        remember();
        destroy(true);
        return;
      }
      // A parked scene is dropped once enough other pages have opened, and Back
      // then builds a new one, which needs the row and title.
      if (catalogSurface && entered && rows.length) remember();
      parked = true;
      // A decode may finish while detached. Ignore its callback and
      // resolve the latest art once on return, even on a cache hit.
      request++;
      if (nodes.get("back" + (1 - slot))?.texture?.state === "loading") heroKey = "";
      surface.remove();
      cache.park({ key: sceneKey, rows, resume, destroy });
      // A direct tab switch reuses the renderer. Only trim if the catalog
      // actually stays behind a detail page with its own WebGL context.
      if (!disposed) trimTimer = window.setTimeout(trimParkedCatalog, 250);
    },
  };
  attach();
  approach?.observe(host);
  renderer.on("contextLost", unavailable);
  renderer.on("outOfMemory", unavailable);
  return controller;
}
