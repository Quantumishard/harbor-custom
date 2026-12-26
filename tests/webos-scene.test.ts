import { labelTexture } from "../src/lib/scene/text-layer";
import { bpCardArt } from "../src/views/big-picture/bp-art";
import { posterClient, requestPosterBitmap } from "../src/lib/scene/poster-bitmap";
import { enterBigPicture, exitBigPicture } from "../src/lib/big-picture";
import {
  nextShelfPosters,
  releaseSkippedPosters,
  orderPosters,
  takeDecodedPoster,
  firstPosters,
  posterBatch,
  recentPosterBitmaps,
  openingPosters,
  episodePosters,
} from "../src/views/home/first-posters";
import { stagePosters } from "../src/lib/scene/staged-posters";
import { approachShelf } from "../src/lib/scene/panel-window";
import { isPackageImage, loadSceneImage, releaseSceneImage } from "../src/lib/scene/local-artwork";
import { createElement } from "react";
import assert from "node:assert/strict";
import { collectionSceneItem } from "../src/views/big-picture/bp-collection-card";
import { EventEmitter } from "node:events";
import type { Node as SceneNode, Texture } from "@solidtv/renderer";
import test from "node:test";
import { gridTracks } from "../src/lib/scene/css-grid";
import {
  backgroundLayers,
  linearLayer,
  resolveAlphaStops,
  tokenBackground,
} from "../src/lib/scene/css-gradient";
import {
  findSelection,
  canExtendShelves,
  canRepaintShelves,
  repaintablePrefix,
  isGridAppend,
  insertedPosterShelf,
  stableCatalogRows,
  catalogItems,
  catalogPosters,
  catalogShelf,
  scenePaintItems,
  cardPaintKey,
  searchSceneReader,
  markedSearchRows,
  shelfWindow,
  feedWindow,
  shelfResidency,
  inGlideWindow,
  nextGlideShelf,
  glidePreparationDelay,
  idleShelfPrefix,
  idleCatalogSlots,
  idleCoverPrefix,
  shelfPrefix,
  nearestColumn,
  nextScenePage,
  posterLimit,
  openingCard,
  keepParkedShelf,
  posterGridRows,
  gridSceneRows,
  layoutScene,
  sceneHit,
  moveInScene,
  restoreSceneCursor,
  sceneRows,
  orderSceneRows,
} from "../src/views/home/scene-model";
import {
  flexStyles,
  placeFlexLabel,
  lightningHost,
  sceneStyles,
  spriteStripRef,
  translateStyle,
} from "../src/lib/scene/lightning-host";
import type { HomeRow } from "../src/views/home/home-types";
import {
  SceneCache,
  SceneArtwork,
  CatalogArtwork,
  sceneBuffer,
  railBufferHeight,
  controlBuffer,
} from "../src/lib/scene/scene-cache";
import {
  canvasSource,
  RasterPool,
  ResidentCards,
  TextureUploads,
} from "../src/lib/scene/texture-uploads";
import { JSDOM } from "jsdom";
import { ShelfGlide } from "../src/views/home/shelf-glide";

test("label textures share pixels across positions and preserve theme, copy and padding", () => {
  const measure = { font: "", measureText: () => ({ width: 150 }) as TextMetrics };
  const style = {
    fontSize: 20,
    fontFamily: "Harbor",
    paddingLeft: 12,
    paddingRight: 8,
    paddingTop: 2,
    color: "white",
  };
  const label = labelTexture("Movies", style, 160, measure);
  assert.equal(label.w, 160);
  assert.equal(label.h, 31);
  assert.equal(measure.font, "500 20px Harbor");
  const key = label.props.key;
  assert.equal(labelTexture("Movies", { ...style, top: 30 }, 160, measure).props.key, key);
  assert.notEqual(
    labelTexture("Movies", { ...style, color: "orange" }, 160, measure).props.key,
    key,
  );
  assert.notEqual(
    labelTexture("Movies", { ...style, paddingLeft: 8, paddingRight: 12 }, 160, measure).props.key,
    key,
  );
  assert.notEqual(labelTexture("Films", style, 160, measure).props.key, key);
  const prior = globalThis.document;
  const calls: unknown[][] = [];
  try {
    const ctx = {
      fillText(...args: unknown[]) {
        calls.push(args);
      },
    };
    Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx }) } });
    const canvas = label.props.src();
    assert.deepEqual([canvas.width, canvas.height], [160, 31]);
    assert.deepEqual(calls, [["Movies", 12, 16.5, 140]]);
  } finally {
    Object.assign(globalThis, { document: prior });
  }
});

test("catalog root and tracks share one style pass while retaining scoped theme styles", () => {
  const { window } = new JSDOM(
    '<style>#scope .clip{overflow:hidden}#scope section{opacity:.75}#scope div{padding:4px}</style><div id="scope"></div>',
  );
  const host = window.document.querySelector<HTMLElement>("#scope")!;
  const prior = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  const reads: number[] = [];
  try {
    Object.assign(globalThis, {
      document: window.document,
      getComputedStyle: (el: Element) => {
        reads.push(host.childElementCount);
        return window.getComputedStyle(el);
      },
    });
    const resolve = sceneStyles(host);
    assert.equal(resolve("main", "clip").overflow, "hidden");
    assert.equal(resolve("div", "").paddingLeft, 4);
    assert.equal(resolve("section", "").opacity, 0.75);
    assert.deepEqual(reads, [3, 3, 3]);
    assert.equal(host.childElementCount, 0);
  } finally {
    Object.assign(globalThis, prior);
    window.close();
  }
});

test("scroll layers reuse measured catalog styles only within the same theme and host", () => {
  const { window } = new JSDOM(
    "<style>.day section{opacity:.75}.night section{opacity:.5}button.day section{opacity:.25}</style><main></main>",
  );
  const prior = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  let reads = 0;
  try {
    Object.assign(globalThis, {
      document: window.document,
      getComputedStyle: (el: Element) => {
        reads++;
        return window.getComputedStyle(el);
      },
    });
    const mount = (tag: string, className: string, key?: string) => {
      const host = window.document.createElement(tag);
      host.className = className;
      window.document.body.append(host);
      const resolve = sceneStyles(host, key);
      resolve("main", "overflow-hidden");
      const opacity = resolve("section", "").opacity;
      host.remove();
      return opacity;
    };
    assert.equal(mount("div", "day", "catalog-1"), 0.75);
    assert.equal(mount("div", "day", "catalog-1"), 0.75);
    assert.equal(reads, 3);
    assert.equal(mount("div", "night", "catalog-1"), 0.5);
    assert.equal(mount("button", "day", "catalog-1"), 0.25);
    assert.equal(reads, 9);
    window.document.querySelector("style")!.textContent = ".day section{opacity:.95}";
    assert.equal(mount("div", "day", "catalog-2"), 0.95);
    assert.equal(mount("div", "day"), 0.95);
    assert.equal(mount("div", "day"), 0.95);
    assert.equal(reads, 18);
  } finally {
    Object.assign(globalThis, prior);
    window.close();
  }
});

test("a reusable text texture follows the resolved glyphs and theme, not its track position", () => {
  const { window } = new JSDOM("<main></main>");
  const host = window.document.querySelector("main")!;
  const prior = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  try {
    Object.assign(globalThis, {
      document: window.document,
      getComputedStyle: window.getComputedStyle.bind(window),
    });
    const render = lightningHost(host, 1920, new Map(), {} as Parameters<typeof lightningHost>[3]);
    function glyph(left = 0, value = "1", color = "white", insetInlineStart = "18%") {
      const element = render({
        tag: "span",
        style: { fontSize: "200px", fontFamily: "Oswald", color, insetInlineStart },
        textLayer: { width: 200, height: 180, left, runs: [{ value }], mask: [], maxWidth: 0.25 },
      });
      assert.ok(element);
      const props = element.props as {
        texture: { props: { key: string; src: () => HTMLCanvasElement } };
        style: { x: number };
      };
      assert.equal(props.style.x, left);
      assert.equal(typeof props.texture.props.src, "function");
      return props.texture.props.key;
    }
    const key = glyph();
    assert.equal(glyph(280), key);
    assert.notEqual(glyph(0, "2"), key);
    assert.notEqual(glyph(0, "1", "red"), key);
    assert.notEqual(glyph(0, "1", "white", "-3%"), key);
    assert.equal(host.childElementCount, 0);
  } finally {
    Object.assign(globalThis, prior);
    window.close();
  }
});

test("rank ink and token colors survive a catalog remount within the same theme", () => {
  const { window } = new JSDOM("<main></main>");
  const prior = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
  let reads = 0;
  try {
    Object.assign(globalThis, {
      document: window.document,
      getComputedStyle(el: Element) {
        reads++;
        return window.getComputedStyle(el);
      },
    });
    function mount(scope: string, color: string, width = 200) {
      const host = document.createElement("section");
      host.style.setProperty("--color-canvas", color);
      document.body.replaceChildren(host);
      const render = lightningHost(
        host,
        1920,
        new Map(),
        {} as Parameters<typeof lightningHost>[3],
        sceneStyles(host, scope),
      );
      const rank = render({
        tag: "span",
        style: { fontSize: "200px", fontFamily: "Oswald", color: "transparent" },
        textLayer: {
          width,
          height: 180,
          left: 0,
          runs: [{ value: "1" }, { value: "0", color: "var(--color-canvas)" }],
          mask: [],
          maxWidth: 0.52,
        },
      });
      assert.ok(rank);
      assert.equal(host.childElementCount, 0);
      return (rank.props as { texture: { props: { key: string } } }).texture.props.key;
    }
    const key = mount("rank-day", "white");
    assert.match(key, /white/);
    const first = reads;
    assert.equal(mount("rank-day", "white"), key);
    assert.equal(reads, first);
    assert.notEqual(mount("rank-day", "white", 240), key);
    assert.ok(reads > first);
    assert.match(mount("rank-night", "purple"), /purple/);
    assert.equal(mount("rank-day", "white"), key);
    assert.match(mount("rank-missing", ""), /"value":"0"}/);
  } finally {
    Object.assign(globalThis, prior);
    window.close();
  }
});

test("a card drops its backing store only after upload and while it can stay pinned", () => {
  const cards = new ResidentCards(400);
  const texture = () => ({ state: "loaded", preventCleanup: true }) as Texture;
  const first = texture(),
    second = texture();
  const canvas = { width: 10, height: 10 } as HTMLCanvasElement;
  const a = canvasSource(canvas),
    b = canvasSource({ ...canvas } as HTMLCanvasElement);
  first.preventCleanup = false;
  cards.adopt(first, a);
  assert.ok(a.read());
  first.preventCleanup = true;
  cards.adopt(first, a);
  assert.equal(a.read(), null);
  assert.equal(canvas.width, 0);
  assert.equal(cards.retain(first), true);
  assert.equal(cards.available, 0);
  cards.adopt(second, b);
  assert.ok(b.read());
  cards.release(first);
  assert.equal(cards.available, 400);
  cards.adopt(second, b);
  assert.equal(b.read(), null);
  assert.equal(cards.retain(first), false);
  cards.release(second);
  assert.equal(cards.retain(first), true);
  assert.equal(first.preventCleanup, true);
  cards.release(first);
  Object.assign(first, { state: "freed" });
  assert.equal(cards.retain(first), false);
});

test("tab artwork transfers a single pin and evicts the oldest texture by byte budget", () => {
  const art = new SceneArtwork(800);
  const make = () => ({ state: "loaded", preventCleanup: false }) as Texture;
  const a = make(),
    b = make(),
    c = make();
  const slot = { texture: a };
  art.park("a", slot, 400);
  assert.equal(slot.texture, null);
  art.park("b", { texture: b }, 400);
  assert.equal(a.preventCleanup, true);
  const cards = new ResidentCards(400);
  assert.equal(art.take("a", cards), a);
  assert.equal(art.take("a", cards), undefined);
  assert.equal(a.preventCleanup, true);
  assert.equal(cards.has(a), true);
  assert.equal(art.take("b", cards), undefined);
  cards.release(a);
  art.park("a", { texture: a }, 400);
  art.park("c", { texture: c }, 400);
  assert.equal(b.preventCleanup, false);
  assert.equal(art.take("b", cards), undefined);
  Object.assign(a, { state: "freed" });
  assert.equal(art.take("a", cards), undefined);
  assert.equal(a.preventCleanup, false);
  assert.equal(art.take("c", cards), c);
  cards.release(c);
  assert.equal(c.preventCleanup, false);
});

test("a recommendation refresh publishes only a complete row and releases abandoned pins", () => {
  const frames: FrameRequestCallback[] = [];
  const host = {} as HTMLElement;
  let layout: (() => void) | undefined;
  const hooks = {
    window: {
      setTimeout,
      clearTimeout,
      requestAnimationFrame: (f: FrameRequestCallback) => frames.push(f),
      cancelAnimationFrame: () => {},
    },
    ResizeObserver: class {
      callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe(target: HTMLElement) {
        assert.equal(target, host);
        layout = this.callback;
      }
      disconnect() {
        layout = undefined;
      }
    },
  };
  const previous = Object.keys(hooks).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  Object.assign(globalThis, hooks);
  const pool = new RasterPool();
  const textures: Array<EventEmitter & { preventCleanup: boolean }> = [];
  const results: SceneArtwork[] = [];
  const start = () =>
    stagePosters(
      ["a", "b"].map((key) => ({
        key,
        draw: () => ({ width: 12, height: 24 }) as HTMLCanvasElement,
      })),
      pool,
      () => {
        const tx = Object.assign(new EventEmitter(), {
          state: "loaded",
          preventCleanup: false,
          load() {},
        });
        textures.push(tx);
        return tx as unknown as Texture;
      },
      (art) => results.push(art),
      host,
    );
  function draw(time: number) {
    const before = textures.length;
    frames.shift()!(time);
    assert.equal(textures.length, before);
    assert.ok(layout);
    layout();
    assert.equal(layout, undefined);
  }
  try {
    const cancel = start();
    draw(0);
    textures[0].emit("loaded");
    assert.equal(textures[0].preventCleanup, true);
    draw(16);
    cancel();
    assert.equal(textures[0].preventCleanup, false);
    assert.deepEqual(textures[1].eventNames(), []);
    textures[1].emit("loaded");
    assert.equal(results.length, 0);
    const close = start();
    try {
      draw(32);
      textures[2].emit("loaded");
      assert.equal(results.length, 0);
      draw(48);
      textures[3].emit("loaded");
      assert.equal(results.length, 1);
      const owner = new ResidentCards();
      assert.equal(results[0].take("a", owner), textures[2]);
      assert.equal(results[0].take("b", owner), textures[3]);
    } finally {
      close();
    }
    const abandon = start();
    frames.shift()!(64);
    assert.ok(layout);
    abandon();
    assert.equal(layout, undefined);
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("catalog lookahead reuses live pixels without competing with the visible pin budget", () => {
  const art = new CatalogArtwork();
  const cards = new ResidentCards();
  const make = () => ({ state: "loaded", preventCleanup: true }) as Texture;
  const first = make(),
    second = make(),
    lost = make();
  const size = 10 * 1024 * 1024;
  art.park("first", { texture: first }, size, true);
  art.park("second", { texture: second }, size, false);
  art.park("lost", { texture: lost }, size, false);
  assert.equal(first.preventCleanup, true);
  assert.equal(second.preventCleanup, false);
  assert.ok(art.has("first") && art.has("second"));
  Object.assign(lost, { state: "freed" });
  assert.equal(art.has("lost"), false);
  assert.equal(art.take("lost", cards), undefined);
  assert.equal(art.take("second", cards), second);
  assert.equal(art.has("second"), false);
  assert.equal(second.preventCleanup, true);
  art.clear();
  assert.equal(first.preventCleanup, false);
  assert.equal(second.preventCleanup, true);
});

test("warm tab pins share the lookahead budget and yield to pressure or a new owner", () => {
  const art = new CatalogArtwork();
  const make = () => ({ state: "loaded", preventCleanup: true }) as Texture;
  const mib = 1024 * 1024;
  const first = make(),
    second = make(),
    distant = make(),
    visible = make();
  art.park("visible", { texture: visible }, 8 * mib, true);
  art.park("distant", { texture: distant }, 14 * mib, false);
  art.park("first", { texture: first }, 8 * mib, false, true);
  assert.ok(art.has("distant"));
  assert.equal(distant.preventCleanup, false);
  assert.equal(first.preventCleanup, true);
  art.park("second", { texture: second }, 6 * mib, false, true);
  assert.equal(art.has("distant"), false);
  assert.equal(art.take("first", new ResidentCards()), first);
  assert.equal(art.has("first"), false);
  assert.equal(second.preventCleanup, true);
  art.clear();
  assert.equal(second.preventCleanup, false);
  assert.equal(visible.preventCleanup, false);
  assert.equal(first.preventCleanup, true);
});

test("renderer memory pressure releases parked pins without disturbing active cards", () => {
  const art = new SceneArtwork(800);
  const cards = new ResidentCards(400);
  const a = { state: "loaded", preventCleanup: false } as Texture;
  const b = { state: "loaded", preventCleanup: false } as Texture;
  art.park("a", { texture: a }, 400);
  art.park("b", { texture: b }, 400);
  assert.equal(art.take("a", cards), a);
  art.clear();
  assert.equal(a.preventCleanup, true);
  assert.equal(b.preventCleanup, false);
  assert.equal(art.take("b", cards), undefined);
  art.park("b", { texture: b }, 400);
  assert.equal(b.preventCleanup, true);
  art.clear();
  assert.equal(b.preventCleanup, false);
});

test("a reversal can reclaim a discarded poster without holding a GPU pin", () => {
  const art = new SceneArtwork(800);
  const cards = new ResidentCards(400);
  const poster = { state: "loaded", preventCleanup: true } as Texture;
  const slot = { texture: poster };
  assert.ok(cards.claim(poster, 400));
  art.park("first", slot, cards.release(poster)!, false);
  assert.equal(poster.preventCleanup, false);
  assert.equal(slot.texture, null);
  assert.equal(art.take("first", cards), poster);
  assert.equal(poster.preventCleanup, true);
  art.park("second", { texture: poster }, cards.release(poster)!, false);
  Object.assign(poster, { state: "freed" });
  assert.equal(art.take("second", cards), undefined);
  assert.equal(cards.has(poster), false);
});

test("a reversal can swap a distant pin for live artwork within a full budget", () => {
  const art = new SceneArtwork(400);
  const cards = new ResidentCards(400);
  const distant = { state: "loaded", preventCleanup: false } as Texture;
  const returning = { state: "loaded", preventCleanup: false } as Texture;
  assert.ok(cards.claim(distant, 400));
  const swap = (bytes: number) => {
    assert.equal(bytes, 400);
    art.park("distant", { texture: distant }, cards.release(distant)!, false);
  };
  art.park("return", { texture: returning }, 400, false);
  assert.equal(art.take("missing", cards, swap), undefined);
  assert.equal(art.take("return", cards), undefined);
  assert.equal(cards.has(distant), true);
  assert.equal(art.take("return", cards, swap), returning);
  assert.equal(cards.available, 0);
  assert.equal(distant.preventCleanup, false);
  assert.equal(returning.preventCleanup, true);
  assert.equal(art.has("distant"), true);
  Object.assign(distant, { state: "freed" });
  assert.equal(
    art.take("distant", cards, () => assert.fail()),
    undefined,
  );
});

test("a distant card lends its backing store only after leaving the shelf", () => {
  const art = new SceneArtwork(800);
  const pool = new RasterPool();
  const cards = new ResidentCards(400);
  const poster = { state: "loaded", preventCleanup: false } as Texture;
  const bitmap = { width: 10, height: 10 } as HTMLCanvasElement;
  const source = canvasSource(bitmap);
  cards.adopt(poster, source, pool);
  assert.ok(source.read());
  assert.equal(pool.take(10, 10), undefined);
  const bytes = cards.retire(poster, pool);
  assert.equal(bytes, 400);
  assert.equal(source.read(), null);
  assert.equal(pool.take(10, 10), bitmap);
  art.park("card", { texture: poster }, bytes, false);
  assert.equal(poster.preventCleanup, false);
  assert.equal(art.take("card", cards), poster);
  assert.equal(cards.has(poster), true);
  assert.equal(cards.retire(poster, pool), 400);
  assert.equal(pool.take(10, 10), undefined);
});

test("warm posters release duplicate pixels only within the existing GPU budget", () => {
  const cards = new ResidentCards(400);
  const pool = new RasterPool();
  const warm = () => ({ state: "loaded", preventCleanup: false }) as Texture;
  const first = warm(),
    second = warm();
  const bitmap = { width: 10, height: 10 } as HTMLCanvasElement;
  const a = canvasSource(bitmap),
    b = canvasSource({ ...bitmap } as HTMLCanvasElement);
  cards.adopt(first, a, pool, true);
  assert.equal(first.preventCleanup, true);
  assert.equal(a.read(), null);
  assert.equal(pool.take(10, 10), bitmap);
  cards.adopt(second, b, pool, true);
  assert.equal(second.preventCleanup, false);
  assert.ok(b.read());
  assert.equal(cards.retire(second), 400);
  assert.equal(b.read(), null);
  assert.equal(cards.has(first), true);
  assert.equal(cards.release(first), 400);
  assert.equal(first.preventCleanup, false);
});

test("batched scene slots keep their spacing and only retire their own textures", () => {
  const nodes = new Map<string, SceneNode>();
  const parent = {} as SceneNode;
  const pins: { preventCleanup: boolean }[] = [];
  let destroyed = 0;
  const bind = spriteStripRef(
    {
      createNode(props) {
        assert.equal(props?.parent, parent);
        const texture = { preventCleanup: true };
        pins.push(texture);
        return {
          ...props,
          id: pins.length,
          texture,
          destroy: () => destroyed++,
        } as unknown as SceneNode;
      },
    },
    nodes,
    { prefix: "2/", count: 3, offset: 58, step: 200, width: 112, height: 168 },
  );
  bind({ node: parent });
  assert.deepEqual(
    [...nodes.values()].map((n) => n.x),
    [58, 258, 458],
  );
  const replacement = {} as SceneNode;
  nodes.set("2/1", replacement);
  bind(null);
  bind(null);
  assert.equal(destroyed, 3);
  assert.ok(pins.every((t) => !t.preventCleanup));
  assert.deepEqual([...nodes.entries()], [["2/1", replacement]]);
});

test("the shared track binds its focus ring above the poster layer and leaves a replacement intact", () => {
  const nodes = new Map<string, SceneNode>();
  const parent = { w: 800, h: 200 } as SceneNode;
  const children: SceneNode[] = [];
  const bind = spriteStripRef(
    {
      createNode(props) {
        const node = {
          ...props,
          id: children.length + 1,
          destroy() {
            this.id = -1;
          },
        };
        children.push(node as unknown as SceneNode);
        return node as unknown as SceneNode;
      },
    },
    nodes,
    {
      prefix: "1/",
      count: 2,
      offset: 0,
      step: 200,
      width: 110,
      height: 200,
      ring: { id: "ring1", margin: 7, height: 168 },
    },
  );
  bind({ node: parent });
  const layer = children[0];
  assert.equal(layer.parent, parent);
  assert.equal(layer.w, 800);
  assert.equal(nodes.get("1/0")?.parent, layer);
  const ring = nodes.get("ring1")!;
  assert.equal(ring, children.at(-1));
  assert.equal(ring.parent, parent);
  assert.deepEqual([ring.y, ring.w, ring.h, ring.alpha], [-7, 124, 182, 0]);
  const replacement = {} as SceneNode;
  nodes.set("ring1", replacement);
  bind(null);
  assert.ok(children.every((child) => child.id === -1));
  assert.deepEqual([...nodes], [["ring1", replacement]]);
});

test("offscreen texture uploads detach both callbacks on completion, recycling and disposal", () => {
  const uploads = new TextureUploads();
  const slot = {} as SceneNode;
  const results: boolean[] = [];
  const start = () => {
    const emitter = new EventEmitter();
    slot.texture = emitter as unknown as Texture;
    uploads.watch(slot, slot.texture, (ok) => results.push(ok));
    return emitter;
  };
  const loaded = start();
  loaded.emit("loaded");
  assert.deepEqual(loaded.eventNames(), []);
  const failed = start();
  failed.emit("failed");
  assert.deepEqual(failed.eventNames(), []);
  const old = start();
  const [late] = old.listeners("loaded");
  const current = start();
  assert.deepEqual(old.eventNames(), []);
  late();
  current.emit("loaded");
  const pending = start();
  uploads.clear();
  assert.deepEqual(pending.eventNames(), []);
  assert.deepEqual(results, [true, false, true]);
});

test("a poster changing slots mid-upload keeps its pixels and only binds to the new slot", () => {
  const uploads = new TextureUploads<{ texture: Texture }>();
  const original = { texture: null } as SceneNode;
  const next = { texture: null } as SceneNode;
  let started = 0;
  const emitter = Object.assign(new EventEmitter(), {
    state: "initial",
    preventCleanup: false,
    load() {
      this.state = "loading";
      started++;
    },
  });
  const texture = emitter as unknown as Texture;
  const payload = { texture };
  const bind = (slot: SceneNode) =>
    uploads.preload(
      slot,
      texture,
      (ok) => {
        if (ok) slot.texture = texture;
      },
      payload,
    );
  bind(original);
  const [old] = emitter.listeners("loaded");
  assert.equal(uploads.cancel(original), payload);
  assert.equal(uploads.cancel(original), undefined);
  bind(next);
  old();
  assert.equal(original.texture, null);
  assert.equal(emitter.preventCleanup, true);
  emitter.state = "loaded";
  emitter.emit("loaded");
  assert.equal(next.texture, texture);
  assert.equal(uploads.has(next), false);
  // An upload can also finish in between React commits.
  bind(original);
  assert.equal(original.texture, texture);
  assert.equal(started, 1);
  assert.deepEqual(emitter.eventNames(), []);
  assert.equal(emitter.preventCleanup, false);
});

test("a pending upload keeps the plate in place and releases its pin when a slot is recycled", () => {
  const uploads = new TextureUploads();
  const plate = {} as Texture;
  const slot = { texture: plate } as SceneNode;
  const start = () => {
    const emitter = new EventEmitter();
    const texture = Object.assign(emitter, {
      preventCleanup: false,
      load() {
        assert.equal(this.preventCleanup, true);
      },
    }) as unknown as Texture;
    uploads.preload(slot, texture, (ok) => {
      if (ok) slot.texture = texture;
    });
    return { texture, emitter };
  };
  const old = start();
  assert.equal(uploads.has(slot), true);
  const fresh = start();
  assert.equal(old.texture.preventCleanup, false);
  old.emitter.emit("loaded");
  assert.equal(slot.texture, plate);
  fresh.emitter.emit("loaded");
  assert.equal(slot.texture, fresh.texture);
  assert.equal(uploads.has(slot), false);
  assert.equal(fresh.texture.preventCleanup, false);
  const stale = start();
  slot.texture = plate;
  stale.emitter.emit("loaded");
  assert.equal(slot.texture, plate);
  const last = start();
  uploads.clear();
  assert.equal(last.texture.preventCleanup, false);
});

test("detail lookahead grows after entry and disconnects on admission or disposal", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const root = {} as HTMLElement;
  const card = {} as HTMLElement;
  const calls: string[] = [];
  const fire: Array<() => void> = [];
  function observe(activate: () => void, options: IntersectionObserverInit) {
    assert.equal(options.root, root);
    fire.push(activate);
    return {
      observe(el: Element) {
        assert.equal(el, card);
        calls.push(options.rootMargin!);
      },
      disconnect() {
        calls.push("stop");
      },
    };
  }
  const mount = () => calls.push("start");
  const cancel = approachShelf(card, root, 1000, mount, observe);
  assert.deepEqual(calls, ["1400px 0px"]);
  t.mock.timers.tick(2500);
  assert.deepEqual(calls, ["1400px 0px", "stop", "2050px 0px"]);
  fire[1]();
  fire[0]();
  cancel();
  assert.deepEqual(calls.slice(3), ["stop", "start"]);
  calls.length = 0;
  approachShelf(card, root, 1000, mount, observe);
  fire[2]();
  t.mock.timers.tick(3000);
  assert.deepEqual(calls, ["1400px 0px", "stop", "start"]);
  calls.length = 0;
  approachShelf(card, root, 1000, mount, observe)();
  t.mock.timers.tick(3000);
  fire[3]();
  assert.deepEqual(calls, ["1400px 0px", "stop"]);
});

test("the first Down includes clipped posters on both edges of a mixed catalog", () => {
  const shelves = [216, 565, 875, 1305].map((top) => ({ top, label: 58, step: 252, pad: 0 }));
  const visible = (row: number, col: number) => openingCard(shelves, row, col, 110, 1920, 714);
  assert.ok(visible(2, 7));
  assert.ok(!visible(2, 8));
  assert.ok(!visible(3, 0));
  shelves[2].pad = 46;
  assert.ok(!visible(2, 7));
  shelves[2].top = 1005;
  assert.ok(!visible(2, 0));
  assert.ok(openingCard(shelves.slice(0, 1), 0, 0, 110, 1920, 714));
});

test("the second Down reserves the next clipped shelf without pinning distant warmups", () => {
  const shelves = [216, 565, 875, 1305, 1735].map((top) => ({ top, label: 58, step: 252, pad: 0 }));
  const reserve = (row: number, col: number) => openingCard(shelves, row, col, 110, 1920, 714, 2);
  assert.ok(reserve(3, 7));
  assert.ok(!reserve(3, 8));
  assert.ok(!reserve(4, 0));
  assert.ok(openingCard(shelves.slice(0, 2), 1, 0, 110, 1920, 714, 2));
});

test("the first commit skips distant rows and grows ahead of input, jumps and restoration", () => {
  const shelves = Array.from({ length: 60 }, (_, i) => ({ top: 216 + i * 400 }));
  const entry = shelfPrefix(shelves, 0, 700, 0, "catalog");
  assert.equal(entry, 4);
  assert.equal(shelfPrefix(shelves, 0, 700, 0, "search"), 3);
  assert.equal(shelfPrefix([{ top: 0 }, { top: 1900 }], 0, 700, 0, "catalog"), 1);
  assert.ok(shelves[entry - 1].top >= 700);
  assert.ok(shelves[entry].top > 1050);
  const first = shelfPrefix(shelves, 0, 700, 0);
  assert.ok(entry < first);
  assert.equal(shelfPrefix(shelves, 1, 700, entry), first + 1);
  assert.equal(first, 7);
  assert.equal(shelfPrefix(shelves, 0, 700, first), first);
  assert.equal(shelfPrefix(shelves, 1, 700, first), first);
  assert.equal(shelfPrefix(shelves, 4, 700, first), 11);
  assert.equal(shelfPrefix(shelves, 41, 700, 0), 48);
  assert.equal(shelfPrefix(shelves, 55, 700, 0), 60);
  assert.equal(shelfPrefix(shelves.slice(0, 2), 0, 700, first), 2);
});

test("idle shelf preparation stops at the residency boundary and caps each batch", () => {
  const home = [0, 356, 672, 1109, 1546, 1855, 2292, 2729, 3166, 3603].map((top) => ({ top }));
  assert.equal(idleShelfPrefix(home, 0, 714, 4, true), 7);
  assert.equal(idleShelfPrefix(home, 0, 714, 6, true), 7);
  assert.equal(idleShelfPrefix(home, 0, 714, 7, false), 9);
  assert.equal(idleShelfPrefix(home, 0, 714, 9, false), 9);
  assert.equal(idleShelfPrefix(home, 1, 714, 9, false), 10);
  assert.equal(idleShelfPrefix(home, 4, 714, 10, false), 10);
});

test("idle catalog layout builds small batches without preloading distant covers", () => {
  assert.equal(idleCatalogSlots(7, 22), 9);
  assert.equal(idleCatalogSlots(7, 8), 8);
  assert.equal(idleCatalogSlots(16, 80), 16);
  assert.equal(idleCatalogSlots(21, 80), 21);
  assert.equal(shelfResidency(4 * 720, 720, false, false, true), "keep");
  assert.equal(shelfResidency(3 * 720, 720, false, false, true), "pin");
  assert.equal(shelfResidency(4 * 720, 720, false), "warm");
});

test("idle cover batches must fit in the previous pin budget, including the caption", () => {
  const rows = Array.from({ length: 4 }, () => ({ w: 90.5, h: 120, caption: 13.5, columns: 7 }));
  const bytes = 91 * 134 * 4;
  assert.equal(idleCoverPrefix(rows, [12, 12, 12, 12], 1, 3, bytes * 8 - 1), 1);
  assert.equal(idleCoverPrefix(rows, [12, 12, 12, 12], 1, 3, bytes * 8), 2);
  assert.equal(idleCoverPrefix(rows, [12, 12, 3, 12], 1, 3, bytes * 11), 3);
  assert.equal(idleCoverPrefix(rows, [12, 12, 3, 12], 1, 3, bytes * 30), 3);
});

test("cover lookahead follows the next unpainted row even when the layout is far ahead", () => {
  const rows = Array.from({ length: 18 }, (_, i) => ({ top: i * 420 }));
  const loaded = new Set([0, 1, 2, 3, 4, 5]);
  assert.equal(nextGlideShelf(rows, 3, 720, 16, loaded), 6);
  assert.equal(nextGlideShelf(rows, 1, 720, 16, loaded), undefined);
  assert.equal(nextGlideShelf(rows, 3, 720, 6, loaded), undefined);
  assert.equal(nextGlideShelf(rows, 17, 720, 18, loaded), undefined);
  assert.equal(nextGlideShelf(rows, 14, 720, 18, loaded), 15);
});

test("only a forward glide with missing cover rows prepares before the next repeat", () => {
  const shelves = Array.from({ length: 12 }, (_, i) => ({ top: i * 420 }));
  const loaded = new Set([1, 2, 3, 4]);
  const delay = (forward: boolean, row = 1) =>
    glidePreparationDelay(shelves, row, 720, loaded, forward);
  assert.ok(delay(true) > 310);
  loaded.delete(4);
  assert.ok(delay(true) < 310);
  assert.ok(delay(false) > 310);
  assert.ok(delay(true, 11) > 310);
  loaded.add(4);
  assert.ok(delay(true) > 310);
  // A compact rail can expose a fourth row inside the same window.
  assert.ok(glidePreparationDelay(shelves, 1, 1080, loaded, true) < 310);
});

test("glides admit three steps in either direction and cover short tracks", () => {
  for (const stride of [240, 420, 700]) {
    const shelves = Array.from({ length: 21 }, (_, i) => ({ top: i * stride }));
    for (const direction of [-1, 1]) {
      const count = Math.max(3, Math.floor(1440 / stride));
      assert.equal(inGlideWindow(shelves, 10, 10 + count * direction, 720), true);
      assert.equal(inGlideWindow(shelves, 10, 10 + (count + 1) * direction, 720), false);
    }
  }
});

test("long catalogs keep a bounded working set with room for a reversal", () => {
  for (const height of [497, 714, 1080]) {
    assert.equal(shelfResidency(height, height, false, true), "pin");
    assert.equal(shelfResidency(2 * height, height, false, true), "keep");
    assert.equal(shelfResidency(7 * height, height, false, true), "release");
    assert.equal(shelfResidency(3 * height, height, true), "pin");
    assert.equal(shelfResidency(4 * height, height, true), "keep");
    assert.equal(shelfResidency(4 * height, height, false), "warm");
    assert.equal(shelfResidency(5.5 * height, height, false), "keep");
    assert.equal(shelfResidency(7 * height, height, true), "release");
    assert.equal(shelfResidency(7 * height, height, false), "release");
  }
});

test("a held direction carries shelf speed through input boundaries and stops on target", () => {
  for (const interval of [100, 160, 230]) {
    const glide = new ShelfGlide();
    let x = 0;
    for (let i = 0; i < 10; i++) {
      const start = i * interval;
      const before = x;
      glide.retarget(x, -(i + 1) * 247, start, i ? interval : 0);
      assert.ok(Math.abs(glide.position(start) - x) < 0.001);
      for (let t = 10; t <= interval; t += 10) {
        const next = glide.position(start + t);
        assert.ok(next < x);
        if (i >= 6) assert.ok(Math.abs(((x - next) * interval) / 10 - 247) < 5);
        x = next;
      }
      assert.ok(x < before);
    }
    assert.equal(glide.position(10 * interval + 80), -2470);
  }
});

test("inserting or removing a shelf keeps the selected title on the same glide", () => {
  for (const delta of [-437, 437]) {
    for (const elapsed of [8, 140, 275]) {
      const original = new ShelfGlide();
      const moved = new ShelfGlide();
      for (const glide of [original, moved]) {
        glide.step(874, 1311, 0, 0, true);
        glide.position(elapsed);
      }
      moved.rebase(1311 + delta);
      for (let time = elapsed; time <= 320; time += 8) {
        assert.ok(Math.abs(moved.position(time) - delta - original.position(time)) < 0.001);
      }
      assert.equal(moved.position(320), 1311 + delta);
    }
  }
});

test("uneven rows keep moving between remote repeats and restart after a stalled frame", () => {
  const glide = new ShelfGlide();
  let y = 0;
  let last = 0;
  let now = 0;
  for (const target of [238, 482, 926, 1360, 1580]) {
    glide.step(y, target, now, last, true);
    assert.equal(glide.position(last), y);
    for (let tick = now + 8; tick < now + 180; tick += 16) {
      const next = glide.position(tick);
      assert.ok(next > y && next <= target);
      y = next;
      last = tick;
    }
    now += 180;
  }
  glide.step(y, 1870, now + 100, last, true);
  assert.equal(glide.position(now + 100), y);
  assert.equal(glide.position(now + 410), 1870);
  glide.step(1870, 1870, now + 425, now + 410, false);
  glide.step(1870, 1450, now + 450, now + 440, true);
  assert.equal(glide.position(now + 450), 1870);
  assert.equal(glide.position(now + 760), 1450);
});

test("shelf reversal and interrupted short slides never overshoot", () => {
  const glide = new ShelfGlide();
  glide.retarget(0, -250, 0, 0);
  const x = glide.position(110);
  glide.retarget(x, 0, 110, 110);
  assert.equal(glide.position(108), x);
  assert.ok(glide.position(130) > x);
  const from = glide.position(180);
  glide.retarget(from, from + 1, 180, 70);
  for (let t = 180; t <= 350; t++) {
    const value = glide.position(t);
    assert.ok(value >= from && value <= from + 1);
  }
  assert.equal(glide.position(350), from + 1);
});

test("parking protects the visible shelves and neighbors in either glide direction", () => {
  for (const [from, to] of [
    [800, 1200],
    [1200, 800],
  ]) {
    const keep = (top: number) =>
      keepParkedShelf({ top, label: 40, h: 300, caption: 40 }, from, to, 400, 1080);
    assert.equal(keep(0), false);
    assert.equal(keep(800), true);
    assert.equal(keep(1200), true);
    assert.equal(keep(2000), true);
    assert.equal(keep(2400), true);
    assert.equal(keep(2800), false);
  }
});

test("a panel borrows only an idle catalog that matches the profile and fits its viewport", () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  let destroyed = 0;
  const scene = { key: "profile-a", height: 864, destroy: () => destroyed++ };
  const cache = new SceneCache<typeof scene>(page);
  cache.park(scene);
  try {
    assert.equal(
      cache.borrow("profile-b", () => true),
      undefined,
    );
    assert.equal(
      cache.borrow("profile-a", (s) => s.height >= 1080),
      undefined,
    );
    assert.equal(destroyed, 0);
    assert.equal(
      cache.borrow("profile-a", (s) => s.height >= 800),
      scene,
    );
    assert.equal(
      cache.borrow("profile-a", () => true),
      undefined,
    );
    cache.park(scene);
    page.dispatchEvent(new Event("visibilitychange"));
    assert.equal(
      cache.borrow("profile-a", () => true),
      undefined,
    );
    assert.equal(destroyed, 1);
  } finally {
    cache.clear();
  }
});

test("switching layouts releases only idle surfaces before the next page mounts", () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const cache = new SceneCache(page);
  const destroyed: string[] = [];
  const scene = (key: string) => ({ key, destroy: () => destroyed.push(key) });
  cache.park(scene("standard"));
  try {
    enterBigPicture();
    assert.deepEqual(destroyed, ["standard"]);
    const live = scene("live");
    cache.park(live);
    assert.equal(cache.take("live"), live);
    cache.park(scene("picture"));
  } finally {
    exitBigPicture();
  }
  assert.deepEqual(destroyed, ["standard", "picture"]);
  assert.equal(cache.take("picture"), undefined);
});

test("the small controls context stays warm while browsing but is released in the background", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const cache = new SceneCache(page, "foreground");
  let destroyed = 0;
  const scene = { key: "toolbar", destroy: () => destroyed++ };
  cache.park(scene);
  try {
    t.mock.timers.tick(60_000);
    assert.equal(cache.take("toolbar"), scene);
    assert.equal(destroyed, 0);
    cache.park(scene);
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    assert.equal(cache.take("toolbar"), undefined);
    assert.equal(destroyed, 1);
  } finally {
    cache.clear();
  }
});

test("a parked scene has a single owner and expires when unused", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const cache = new SceneCache(page);
  const destroyed: string[] = [];
  const scene = (key: string) => ({ key, destroy: () => destroyed.push(key) });
  const first = scene("first");
  cache.park(first);
  assert.equal(cache.take("first"), first);
  assert.equal(cache.take("first"), undefined);
  const recycled: string[] = [];
  cache.park(scene("movies"));
  assert.equal(
    cache.take("shows", (previous) => recycled.push(previous.key)),
    undefined,
  );
  assert.deepEqual(recycled, ["movies"]);
  t.mock.timers.tick(30001);
  assert.deepEqual(destroyed, []);
  cache.park(scene("expired"));
  t.mock.timers.tick(30001);
  cache.park(scene("old profile"));
  assert.equal(cache.take("new profile"), undefined);
  cache.park(scene("replaced"));
  cache.park(scene("background"));
  page.hidden = true;
  page.dispatchEvent(new Event("visibilitychange"));
  cache.park(scene("hidden"));
  assert.deepEqual(destroyed, ["expired", "old profile", "replaced", "background", "hidden"]);
});

function catalog(key: string, count: number): HomeRow {
  return {
    key,
    name: key,
    type: "movie",
    page: 1,
    hasMore: false,
    metas: Array.from({ length: count }, (_, i) => ({
      id: key + i,
      name: "Title " + i,
      type: "movie",
    })),
  };
}
test("the opening hero starts decoding while its strip is being measured", async (t) => {
  const row = catalog("picks", 9);
  row.metas.forEach((m, i) => {
    m.poster = "https://cdn.myanimelist.net/images/anime/1/" + i + ".jpg";
  });
  const [shelf] = sceneRows([row], new Set(), [], "", () => {});
  const previous = Object.getOwnPropertyDescriptor(globalThis, "createImageBitmap");
  let decoded = 0,
    released = 0;
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "createImageBitmap", previous);
    else Reflect.deleteProperty(globalThis, "createImageBitmap");
  });
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: async () => {
      decoded++;
      return { close: () => released++ };
    },
  });
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, blob: async () => new Blob() }));
  const batch = firstPosters(shelf, 150);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(decoded, 5);
  const claimed = batch.take(row.metas[0].poster!);
  assert.ok(claimed && "bitmap" in claimed);
  assert.ok(await claimed.bitmap());
  assert.equal(decoded, 5);
  batch.clear();
  assert.equal(released, 4);
  claimed.cancel();
  assert.equal(released, 5);
});

test("the opening shelf claims matching requests once and releases unclaimed images", () => {
  const row = catalog("picks", 9);
  const src = "https://image.tmdb.org/t/p/original/";
  row.metas = row.metas.map((meta, i) => ({ ...meta, poster: src + i + ".jpg" }));
  const [shelf] = sceneRows([row], new Set(), [], "", () => {});
  shelf.items[1].meta.poster = "file:///not-public";
  shelf.items[2].meta.poster = shelf.items[0].meta.poster;
  const images: HTMLImageElement[] = [];
  const batch = firstPosters(shelf, 150, () => {
    const image = {
      removeAttribute() {
        this.src = "";
      },
      src: "",
    } as HTMLImageElement;
    images.push(image);
    return image;
  });
  assert.equal(images.length, 3);
  const first = images[0].src;
  assert.equal(images[0].referrerPolicy, "no-referrer");
  assert.equal(images[0].decoding, "async");
  assert.equal(batch.take(src + "0.jpg"), undefined);
  assert.equal(batch.take(first), images[0]);
  assert.equal(batch.take(first), undefined);
  assert.equal(batch.size, 2);
  batch.start(shelf, shelf.items[0], { w: 150 });
  batch.start(shelf, shelf.items[0], { w: 150 });
  batch.start(shelf, shelf.items[1], { w: 150 });
  assert.equal(batch.size, 3);
  assert.equal(batch.take(first), images[3]);
  batch.clear();
  assert.equal(batch.size, 0);
  assert.deepEqual(
    images.map((i) => i.src),
    [first, "", "", first],
  );
});
test("search preloads a wide hero and four posters at their actual sizes", () => {
  const rows = sceneRows([catalog("hero", 1), catalog("row", 9)], new Set(), [], "", () => {});
  rows[0].wide = true;
  const base = "https://image.tmdb.org/t/p/original/";
  rows[0].items[0].meta.background = base + "backdrop.jpg";
  for (const row of rows)
    for (const item of row.items) item.meta.poster = base + item.meta.id + ".jpg";
  const images: HTMLImageElement[] = [];
  openingPosters(
    rows,
    [
      { w: 576, h: 324 },
      { w: 204, h: 306 },
    ],
    () => {
      const image = {} as HTMLImageElement;
      images.push(image);
      return image;
    },
  );
  assert.equal(images.length, 5);
  assert.match(images[0].src, /backdrop.jpg$/);
  assert.match(images[1].src, /row0.jpg$/);
  assert.notEqual(images[0].src.split("/").at(-2), images[1].src.split("/").at(-2));
});
test("a projected shelf can reclaim one resident face without a second texture pin", () => {
  const art = new CatalogArtwork();
  const original = { state: "loaded", preventCleanup: true } as Texture;
  const slot: { texture: Texture | null } = { texture: original };
  art.park("control", slot, 256, true);
  assert.equal(slot.texture, null);
  assert.equal(art.takeControl("control"), original);
  assert.equal(art.takeControl("control"), undefined);
  art.clear();
  assert.equal(original.preventCleanup, true);
});

test("a Standard catalog can reclaim its exact face without reusing ratings, media types or award art", () => {
  const art = new CatalogArtwork();
  const owner = new ResidentCards();
  const slot = { texture: { state: "loaded", preventCleanup: true } as Texture | null };
  const original = slot.texture;
  const shelf = { w: 148, h: 222, pad: 0, caption: 30 };
  const row = sceneRows([catalog("anime", 1)], new Set(), [], "", () => {})[0];
  const item = {
    ...row.items[0],
    template: () => {
      throw new Error("a cache lookup must not render");
    },
    paintKey: "caption",
    marks: {
      local: false,
      ribbon: { side: "left" as const, image: { src: "a.svg" } as HTMLImageElement },
    },
    meta: { ...row.items[0].meta, type: "movie", name: "A|B", background: "C", imdbRating: "7.5" },
  };
  const key = cardPaintKey(row, item, shelf);
  art.park("home" + key, slot, 148 * 252 * 4, true);
  for (const variant of [
    { ...item, meta: { ...item.meta, type: "series" } },
    { ...item, meta: { ...item.meta, imdbRating: "7.8" } },
    { ...item, meta: { ...item.meta, background: "C|A", name: "B" } },
    {
      ...item,
      marks: {
        ...item.marks,
        ribbon: { ...item.marks.ribbon, image: { src: "b.svg" } as HTMLImageElement },
      },
    },
    { ...item, paintKey: "no-caption" },
  ])
    assert.equal(art.has("home" + cardPaintKey(row, variant, shelf)), false);
  assert.equal(
    art.take("home" + cardPaintKey(row, { ...item, activate: () => {} }, shelf), owner),
    original,
  );
});

test("search transfers only matching artwork, badges, shapes and typography to the next visit", () => {
  const art = new CatalogArtwork();
  const owner = new ResidentCards();
  const slot = { texture: { state: "loaded", preventCleanup: true } as Texture | null };
  const original = slot.texture;
  const shelf = { w: 220, h: 330, pad: 0, caption: 20 };
  const row = {
    ...sceneRows([catalog("movies", 1)], new Set(), [], "", () => {})[0],
    searchShape: "poster" as const,
  };
  const item = row.items[0];
  const key = cardPaintKey(row, item, shelf);
  art.park("midnight" + key, slot, 220 * 350 * 4, true);
  assert.equal(slot.texture, null);
  assert.equal(art.has("day" + key), false);
  for (const variant of [
    { ...item, meta: { ...item.meta, poster: "different" } },
    { ...item, meta: { ...item.meta, description: "summary" } },
    { ...item, meta: { ...item.meta, name: "updated" } },
    { ...item, paintKey: "installed" },
    { ...item, marks: { label: "dub", bookmark: "off" as const, local: false } },
  ])
    assert.equal(art.has("midnight" + cardPaintKey(row, variant, shelf)), false);
  assert.notEqual(cardPaintKey(row, item, { ...shelf, w: 222 }), key);
  assert.notEqual(cardPaintKey({ ...row, searchShape: "wide" }, item, shelf), key);
  const fresh = { ...item, activate: () => {} };
  assert.equal(art.take("midnight" + cardPaintKey(row, fresh, shelf), owner), original);
  assert.equal(art.has("midnight" + key), false);
});

test("catalog startup skips GPU hits without preloading beyond the opening slots", () => {
  const rows = sceneRows([catalog("tab", 10)], new Set(), [], "", () => {});
  for (const item of rows[0].items)
    item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
  const images: HTMLImageElement[] = [];
  openingPosters(
    rows,
    [{ w: 220, h: 330 }],
    () => {
      const image = {} as HTMLImageElement;
      images.push(image);
      return image;
    },
    (i, j) => i === 0 && j !== 2,
  );
  assert.equal(images.length, 1);
  assert.match(images[0].src, /tab2.jpg$/);
});

test("warm catalog requests follow the first Down before spare horizontal columns", () => {
  const rows = sceneRows(
    [catalog("first", 12), catalog("second", 12), catalog("far", 12)],
    new Set(),
    [],
    "",
    () => {},
  );
  for (const row of rows)
    for (const item of row.items)
      item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
  const images: HTMLImageElement[] = [];
  openingPosters(
    rows,
    [{ w: 220 }, { w: 220 }, { w: 220 }],
    () => {
      const image = {} as HTMLImageElement;
      images.push(image);
      return image;
    },
    (i, j) => i === 0 && j < 2,
    5,
    (i, j) => i < 2 && j < 3,
  );
  assert.deepEqual(
    images.map((image) => image.src.split("/").at(-1)),
    ["first2.jpg", "second0.jpg", "second1.jpg", "second2.jpg"],
  );
});

test("catalog aliases reuse only the matching lookup and leave the normal card untouched", () => {
  const meta = catalog("titles", 1).metas[0];
  const items = catalogItems((m, lookup) => ({ meta: m, paintKey: lookup, activate: () => {} }));
  const plain = items(meta),
    first = items(meta, "First");
  assert.equal(items(meta, "First"), first);
  assert.equal(items(meta, "Second").paintKey, "Second");
  assert.equal(items(meta), plain);
  assert.notEqual(first, plain);
});
test("catalog layout and late feed updates leave distant poster handlers unallocated", () => {
  const data = Array.from({ length: 22 }, (_, i) => catalog("shelf" + i, 70));
  const posters = catalogPosters(() => {}, undefined);
  const create = posters.cards;
  let count = 0;
  posters.cards = (metas, n) => {
    count += n;
    return create(metas, n);
  };
  const ranks = new Set([data[0].key]);
  const build = () => orderSceneRows(data, sceneRows(data, ranks, [], "", posters));
  const rows = build();
  const layout = layoutScene(rows, 1920, 600, true, true);
  assert.equal(layout.shelves.length, 22);
  assert.equal(stableCatalogRows(rows, build()), 22);
  assert.equal(count, 0);
  assert.equal(rows[0].items.length, 10);
  assert.equal(rows[1].items.length, 70);
  assert.equal(rows[2].items.length, 70);
  assert.equal(count, 150);
  assert.equal(build()[0].items, rows[0].items);
  assert.equal(count, 150);
  const [changed] = sceneRows([{ ...data[0], name: "Edited" }], new Set(), [], "", posters);
  assert.equal(changed.title, "Edited");
  assert.equal(changed.items.length, 70);
  assert.equal(changed.ranked, false);
  assert.equal(rows[0].items.length, 10);
});

test("standard catalog shares poster setup but uses the latest See all action and label", () => {
  const data = catalog("shared", 12);
  const posters = catalogPosters(() => {}, undefined);
  let pressed = "";
  const build = (tag: string, moreLabel = "All", lookupNames?: Record<string, string>) =>
    catalogShelf(
      {
        key: data.key,
        title: "Movies",
        ranked: true,
        wide: false,
        viewAll: () => {
          pressed = tag;
        },
      },
      { metas: [...data.metas], cards: posters.cards, moreLabel, lookupNames },
    );
  const old = build("old");
  const fresh = build("new");
  assert.equal(stableCatalogRows([old], [fresh]), 1);
  assert.equal(fresh.itemCount, 11);
  assert.equal(fresh.items.length, 11);
  fresh.items[10].activate();
  assert.equal(pressed, "new");
  assert.equal(old.items[10].meta.name, "All");
  assert.equal(posters.cards(data.metas, 10).length, 10);
  const localized = build("next", "Tout");
  assert.equal(stableCatalogRows([fresh], [localized]), 0);
  assert.equal(localized.items[10].meta.name, "Tout");
  const shorter = catalogShelf(
    { key: data.key, title: "Movies", ranked: true, wide: false },
    { metas: data.metas.slice(0, 4), cards: posters.cards },
  );
  assert.equal(shorter.items.length, 4);
});

test("progressive catalog updates reuse items only for the same metadata and handlers", () => {
  const row = catalog("feed", 5);
  const calls: string[] = [];
  const posters = catalogPosters((meta) => calls.push(meta.name), undefined);
  const first = sceneRows([row], new Set(), [], "", posters);
  const next = sceneRows([catalog("prefix", 3), row], new Set(), [], "", posters);
  assert.equal(first[0].items, next[1].items);
  assert.equal(posters.cards([...row.metas], 5), first[0].items);
  assert.notEqual(posters.cards(row.metas, 3), first[0].items);
  const swapped = [row.metas[0], row.metas[2], row.metas[1]];
  assert.equal(posters.cards(swapped, 3)[1], first[0].items[2]);
  assert.equal(first[0].items.length, 5);
  assert.equal(first[0].items[1], next[1].items[1]);
  const changed = posters.item({ ...row.metas[1], name: "Updated" });
  assert.notEqual(changed, next[1].items[1]);
  changed.activate();
  const newer = catalogPosters(() => calls.push("new handler"), undefined);
  newer.item(row.metas[1]).activate();
  assert.deepEqual(calls, ["Updated", "new handler"]);
});
test("cast and recommendations share a surface without overlapping their hit targets", () => {
  const rows = sceneRows(
    [catalog("cast", 20), catalog("related", 10)],
    new Set(),
    [],
    "",
    () => {},
  );
  rows[0].cast = true;
  for (const width of [1280, 1920]) {
    const { shelves, inset, height } = layoutScene(rows, width, 1080, true, true);
    const [people, posters] = shelves;
    assert.equal(people.w, width / 10);
    assert.ok(people.h > people.w * 1.5);
    assert.ok(posters.top > people.label + people.h);
    assert.ok(height > posters.top + posters.label + posters.h);
    assert.deepEqual(
      sceneHit(shelves, inset + people.step + 1, people.label + 1, () => inset),
      { row: 0, col: 1 },
    );
    assert.deepEqual(
      sceneHit(shelves, inset + 1, posters.top + posters.label + 1, () => inset),
      { row: 1, col: 0 },
    );
  }
});

test("Standard inserts the pinned Top 10 after resume without borrowing a catalog", () => {
  const source = catalog("popular", 13);
  let selected = "";
  const resume = { meta: source.metas[12], progress: 0.25, activate: () => {} };
  const result = sceneRows(
    [catalog("other", 5)],
    new Set(),
    [resume],
    "Resume",
    (m) => {
      selected = m.id;
    },
    { title: "Top 10", metas: source.metas },
  );
  assert.deepEqual(
    result.map((r) => r.key),
    ["cw", "top10", "other"],
  );
  assert.equal(result[1].items.length, 10);
  result[1].items[9].activate();
  assert.equal(selected, "popular9");
});
test("shared hero overlap keeps full size cards and moves hit targets with the rows", () => {
  const full = layoutScene(rows, 1920, 1080, true);
  const lower = layoutScene(rows, 1920, 650, true, true, 216);
  assert.equal(lower.hero, 216);
  assert.equal(lower.shelves[0].top, 216);
  assert.equal(lower.shelves[0].w, full.shelves[0].w);
  assert.equal(lower.shelves[1].top - lower.hero, full.shelves[1].top - full.hero);
  assert.equal(
    sceneHit(lower.shelves, lower.inset + 1, 100, () => lower.inset),
    null,
  );
});

test("a catalog under the interactive Anime hero keeps full-size cards and does not reserve a second hero", () => {
  const full = layoutScene(rows, 1920, 1080, true);
  const embedded = layoutScene(rows, 1920, 450, true, true);
  assert.equal(embedded.hero, 0);
  assert.equal(embedded.shelves[0].top, 0);
  assert.equal(embedded.shelves[0].w, full.shelves[0].w);
  assert.equal(embedded.shelves[0].h, full.shelves[0].h);
  assert.equal(embedded.shelves[1].top, full.shelves[1].top - full.hero);
});
test("the hero caption and rank gutter follow the viewport in both layouts", () => {
  for (const picture of [true, false])
    for (const height of [720, 1080, 2160]) {
      const {
        heroCaption: box,
        hero,
        shelves: [s],
      } = layoutScene(rows, (height * 16) / 9, height, picture);
      assert.ok(box.top + box.height <= hero + s.label);
      assert.equal(box.width, Math.round((720 * height) / 1080));
      assert.ok(Math.abs(s.w / (s.w + s.pad) - 0.6) < 0.005);
    }
});
test("Search shares result actions and lays out a rail without a Home hero", () => {
  let opened = "";
  const slots = (["hero", "wide", "people", "card", "banner", "poster"] as const).map((shape) => ({
    key: shape,
    shape,
    title: shape,
    state: "ok",
    cells: catalog(shape, 13).metas.map((meta) => ({
      scene: {
        meta,
        activate: () => {
          opened = meta.id;
        },
      },
    })),
  }));
  const searchSceneRows = searchSceneReader((cells) => cells);
  const results = searchSceneRows(slots);
  const { shelves, hero } = layoutScene(results, 1920, 680, true);
  assert.equal(hero, 0);
  assert.equal(shelves[0].top, 0);
  assert.equal(shelves[1].w, 365);
  assert.ok(shelves[2].h > shelves[2].w);
  assert.equal(shelves[3].h, 92);
  assert.equal(shelves[5].h, 306);
  results[1].items[10].activate();
  assert.equal(opened, "wide10");
  assert.equal(searchSceneRows([{ ...slots[0], state: "failed" }]).length, 0);
  assert.equal(searchSceneRows([{ ...slots[0], cells: [{}] }]).length, 0);
  assert.deepEqual(
    searchSceneRows([{ ...slots[0], state: "pending", cells: [] }, slots[1]]).map((row) => row.key),
    ["wide"],
  );
});
test("late search replies keep unchanged poster faces and replace old actions and badges", () => {
  let reads = 0;
  let opened = "";
  const cells = (name: string) => [
    {
      scene: {
        meta: { id: "id", type: "movie" as const, name },
        activate: () => {
          opened = name;
        },
        template: poster,
      },
    },
  ];
  function poster(): never {
    throw new Error("Unexpected rasterization");
  }
  const read = searchSceneReader((items: ReturnType<typeof cells>) => {
    reads++;
    return items;
  });
  const slot = {
    key: "movies",
    shape: "poster" as const,
    title: "A",
    state: "ok",
    cells: cells("first"),
  };
  const other = { ...slot, key: "other", cells: cells("second") };
  const mark = markedSearchRows(poster, () => undefined);
  const original = read([slot])[0];
  const face = mark(original);
  const next = read([other, { ...slot }]);
  assert.equal(reads, 2);
  assert.equal(next[1], original);
  assert.equal(mark(next[1]), face);
  const changed = markedSearchRows(poster, () => undefined)(next[1]);
  assert.notEqual(changed.items[0].resolveMarks, face.items[0].resolveMarks);
  const replacement = read([{ ...slot, cells: cells("updated") }])[0];
  mark(replacement).items[0].activate();
  assert.equal(opened, "updated");
  assert.equal(read([{ ...slot, title: "B" }])[0].title, "B");
  assert.deepEqual(read([{ ...slot, state: "failed" }]), []);
});

test("a failed search source keeps surrounding result actions and its retry in the same scene", () => {
  let action = "";
  const item = (id: string) => ({
    meta: { id, type: "other" as const, name: id },
    activate: () => {
      action = id;
    },
  });
  const slot = {
    key: "first",
    shape: "wide" as const,
    title: "one",
    state: "ok",
    cells: [{ scene: item("open") }],
  };
  const failed = {
    ...slot,
    key: "addon",
    state: "failed",
    cells: [],
    failure: { label: "failure", item: item("retry") },
  };
  const searchSceneRows = searchSceneReader((cells) => cells);
  const rows = searchSceneRows([slot, failed, { ...slot, key: "last" }]);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].searchFailure, "failure");
  rows[1].items[0].activate();
  assert.equal(action, "retry");
  rows[2].items[0].activate();
  assert.equal(action, "open");
  assert.equal(searchSceneRows([slot, { ...failed, failure: undefined }]).length, 0);
  assert.equal(searchSceneRows([slot, { ...failed, state: "ok" }]).length, 1);
});

const data = [catalog("long", 23), catalog("short", 2)];
const rows = sceneRows(data, new Set(["long"]), [], "Resume", () => {});

test("Big Picture uses CSS track sizes even when the final visible card is partial", () => {
  const metrics = { inset: 110, poster: 220, wide: 442, label: 57, after: 50, gap: 32 };
  const catalog = [
    { ...rows[0], wide: true, ranked: false },
    { ...rows[0], wide: false, ranked: false },
  ];
  const { shelves, inset } = layoutScene(catalog, 1920, 714, true, true, 0, undefined, metrics);
  assert.equal(inset, 110);
  assert.equal(shelves[0].w, 442);
  assert.equal(shelves[0].columns, 4);
  assert.equal(shelves[1].w, 220);
  assert.equal(shelves[1].columns, 7);
  assert.equal(shelves[1].top, 57 + 249 + 50);
  assert.equal(shelves[1].step, 252);
});

test("opening episode stills follow the resume window and skip deferred artwork", () => {
  const [row] = sceneRows([catalog("series", 16)], new Set(), [], "", () => {});
  for (const [i, item] of row.items.entries()) {
    item.meta.poster = "https://example.org/" + i + ".jpg";
    item.episode = { number: i + 1, tag: "", facts: "", watched: false, alternatives: [] };
  }
  row.items[8].artwork = async () => [];
  function opened(start: number) {
    const images: HTMLImageElement[] = [];
    episodePosters({ ...row, episodes: { start, anime: false } }, { w: 336, h: 343 }, () => {
      const image = {} as HTMLImageElement;
      images.push(image);
      return image;
    });
    return images.map((image) => image.src);
  }
  const urls = row.items.map((item) => item.meta.poster);
  assert.deepEqual(opened(-1), urls.slice(0, 5));
  assert.deepEqual(opened(7), [urls[5], urls[6], urls[7], urls[9]]);
  assert.deepEqual(opened(15), urls.slice(11));
});

test("episode shelves keep centered hit targets and reuse slots across a long season", () => {
  for (const anime of [true, false]) {
    const episodes = {
      ...rows[0],
      key: "episodes",
      wide: true,
      ranked: false,
      episodes: { anime, start: 0 },
      items: Array.from({ length: 170 }, (_, i) => ({
        meta: { id: String(i), type: "other" as const, name: String(i) },
        episode: {
          number: i + 1,
          tag: String(i + 1),
          facts: "",
          watched: false,
          synopsis: "Text",
          alternatives: [],
        },
        activate() {},
      })),
    };
    const layout = layoutScene([episodes], 1920, 1080, true, true);
    const s = layout.shelves[0];
    assert.ok(s.episode);
    assert.equal(s.w, 336);
    const withCountdown = (countdown: string) => ({
      ...episodes,
      items: episodes.items.map((item) => ({ ...item, episode: { ...item.episode, countdown } })),
    });
    const soon = [withCountdown("In 2 min")];
    const next = [withCountdown("In 1 min")];
    assert.equal(layoutScene(soon, 1920, 1080, true, true).shelves[0].h, s.h + 26);
    assert.equal(stableCatalogRows(soon, next), 0);
    assert.equal(canRepaintShelves(soon, next), true);
    assert.equal(canRepaintShelves(next, [episodes]), false);
    assert.equal(layout.hero, 0);
    assert.ok(s.label + s.h < layout.height);
    const track = (1920 - s.w) / 2 - 62 * s.step;
    assert.deepEqual(
      sceneHit(layout.shelves, 960, s.label + s.h - 1, () => track),
      { row: 0, col: 62 },
    );
    assert.equal(
      sceneHit(layout.shelves, 960 + s.w / 2 + 2, s.label + 5, () => track),
      null,
    );
    const win = shelfWindow(170, s.columns, 62, true);
    assert.ok(win.first <= 57 && win.first + win.length > 67);
    assert.ok(win.length < 15);
    assert.deepEqual(moveInScene([episodes], { row: 0, col: 62 }, "right"), { row: 0, col: 63 });
  }
});

test("a late poster shelf can borrow the next shelf's geometry without expanding unloaded rows", () => {
  const posters = catalogPosters(() => {}, undefined);
  const create = posters.cards;
  let expanded = 0;
  posters.cards = (metas, count) => {
    expanded++;
    return create(metas, count);
  };
  const data = ["first", "late", "last"].map((name) => catalog(name, 20));
  const [first, late, last] = sceneRows(data, new Set(), [], "", posters);
  const before = [first, last];
  assert.equal(insertedPosterShelf(before, [first, late, last]), 1);
  assert.equal(insertedPosterShelf(before, [first, last, late]), -1);
  assert.equal(insertedPosterShelf(before, [last, late, first]), -1);
  assert.equal(insertedPosterShelf(before, [first, late]), -1);
  assert.equal(expanded, 0);
  assert.equal(insertedPosterShelf(before, [first, { ...late, ranked: true }, last]), -1);
  assert.equal(insertedPosterShelf([first, { ...last, wide: true }], [first, late, last]), -1);
  assert.equal(insertedPosterShelf(before, [first, first, last]), -1);
});

test("live catalog updates retain only a visually unchanged prefix", () => {
  const first = rows[0];
  const second = rows[1];
  const clone = {
    ...first,
    items: first.items.map((item) => ({ ...item, meta: { ...item.meta }, activate() {} })),
  };
  assert.equal(stableCatalogRows([first], [clone, second]), 1);
  assert.equal(stableCatalogRows(rows, [clone, { ...second, title: "New" }]), 1);
  assert.equal(stableCatalogRows(rows, [second, first]), 0);
  assert.equal(stableCatalogRows(rows, [{ ...first, ranked: !first.ranked }]), 0);
  assert.equal(stableCatalogRows(rows, [{ ...first, gridColumns: 4 }]), 0);
  const cast = { ...first, cast: true };
  const person = { ...clone, cast: true };
  person.items[0].meta.description = "Updated role";
  assert.equal(stableCatalogRows([cast], [person]), 0);
  const toggled = { ...cast, items: cast.items.map((item) => ({ ...item, pressed: true })) };
  assert.equal(stableCatalogRows([cast], [toggled]), 0);
  assert.equal(canRepaintShelves([cast], [toggled]), true);
  assert.equal(stableCatalogRows([first], [clone]), 1);
  clone.items[0].rank = 501;
  assert.equal(stableCatalogRows([first], [clone]), 0);
  clone.items[0].rank = first.items[0].rank;
  clone.items[0].meta.poster = "changed";
  assert.equal(canRepaintShelves([first], [clone]), true);
  assert.equal(canRepaintShelves([first], [{ ...clone, gridColumns: 7 }]), false);
  assert.equal(canRepaintShelves([first], [{ ...clone, trackClass: "new" }]), false);
  assert.equal(
    canRepaintShelves([first], [{ ...clone, items: [...clone.items].reverse() }]),
    false,
  );
  assert.equal(canRepaintShelves([first], [clone, second]), false);
  assert.equal(stableCatalogRows(rows, [clone]), 0);
  assert.equal(repaintablePrefix([first], [clone, second]), 1);
  assert.equal(repaintablePrefix(rows, [clone]), 1);
  assert.equal(repaintablePrefix(rows, [clone, { ...second, title: "New" }]), 1);
  assert.equal(repaintablePrefix(rows, [second, first]), 0);
  assert.equal(repaintablePrefix(rows, [clone, second], 1), 2);
});
test("catalog reuse compares visible card marks by value", () => {
  const row = rows[0];
  const marks = { label: "New", bookmark: "off" as const, local: false };
  const marked = (state: NonNullable<(typeof row.items)[number]["marks"]>) => ({
    ...row,
    items: [{ ...row.items[0], marks: state }, ...row.items.slice(1)],
  });
  const before = [marked(marks)];
  assert.equal(stableCatalogRows(before, [marked({ ...marks })]), 1);
  assert.equal(stableCatalogRows(before, [row]), 0);
  assert.equal(stableCatalogRows(before, [marked({ ...marks, label: "" })]), 0);
  assert.equal(stableCatalogRows(before, [marked({ ...marks, local: true })]), 0);
  assert.equal(stableCatalogRows(before, [marked({ ...marks, watched: "topEnd" })]), 0);
  assert.equal(stableCatalogRows(before, [marked({ ...marks, bookmark: "topStart" })]), 0);
  const image = {} as HTMLImageElement;
  const left = marked({ ...marks, ribbon: { image, side: "left" } });
  const right = marked({ ...marks, ribbon: { image, side: "right" } });
  assert.equal(stableCatalogRows(before, [left]), 0);
  assert.equal(stableCatalogRows([left], [right]), 0);
});

test("computed CSS grid tracks accept fractional rounding and reject incompatible layouts", () => {
  const tracks = (gridTemplateColumns: string, columnGap = "18.25px") =>
    gridTracks({ gridTemplateColumns, columnGap, rowGap: "12px" });
  assert.deepEqual(tracks("194.9px 195px 195px"), { columns: 3, gap: 18.25, rowGap: 12 });
  assert.equal(tracks("190px 100px"), null);
  assert.equal(tracks("190px 190px", "normal"), null);
  assert.equal(tracks("none"), null);
  assert.equal(tracks("0px 0px"), null);
});

test("sectioned CSS grids keep headings with the first line and preserve paging across groups", () => {
  const items = Array.from({ length: 15 }, (_, i) => ({
    meta: { type: "movie" as const, id: String(i), name: "Card" },
    activate() {},
  }));
  const tracks = { columns: 3, gap: 14, rowGap: 18 };
  const more = () => {};
  const groups = [
    { key: "a", heading: "Recently added", items: items.slice(0, 5) },
    { key: "b", heading: "Earlier", wide: true, items: items.slice(5) },
  ];
  const rows = gridSceneRows("History", groups, tracks, more);
  assert.deepEqual(
    rows.map((r) => r.items.length),
    [3, 2, 3, 3, 3, 1],
  );
  assert.deepEqual(
    rows.map((r) => r.gridHeading),
    ["Recently added", undefined, "Earlier", undefined, undefined, undefined],
  );
  assert.equal(rows[1].onEndReached, undefined);
  assert.equal(rows[2].onEndReached, more);
  assert.equal(nextScenePage(rows[2], 0, tracks.columns), more);
  assert.equal(nextScenePage(rows[1], 0, tracks.columns), undefined);
  const shelf = { ...rows[2], items };
  assert.equal(nextScenePage(shelf, 0, tracks.columns), undefined);
  assert.equal(nextScenePage(shelf, items.length - tracks.columns - 1, tracks.columns), undefined);
  assert.equal(nextScenePage(shelf, items.length - tracks.columns, tracks.columns), more);
  const layout = layoutScene(rows, 956, 640, true, true);
  const [first, second, wide] = layout.shelves;
  const wideGrid = layoutScene(rows, 1728, 850, true, true);
  assert.ok(wideGrid.inset >= 5.5 + (wideGrid.shelves[0].w + 14) * 0.0225);
  assert.equal(first.w, 300);
  assert.equal(first.h, 450);
  assert.equal(second.top + second.label - first.label - first.h, 18);
  assert.equal(wide.h, 169);
  assert.deepEqual(moveInScene(rows, { row: 1, col: 1 }, "right"), { row: 2, col: 0 });
  assert.deepEqual(gridSceneRows("History", groups, { ...tracks, columns: 0 }), []);
});

test("the grid preserves a partial row and loads the next page before its edge", () => {
  const cards = Array.from({ length: 43 }, (_, i) => ({
    meta: { type: "movie" as const, id: String(i), name: "Card" },
    activate: () => {},
  }));
  const more = () => {};
  const grid = posterGridRows("Results", cards, 8, more);
  assert.deepEqual(
    grid.map((r) => r.items.length),
    [8, 8, 8, 8, 8, 3],
  );
  const first = posterGridRows("Results", cards.slice(0, 19), 8, more);
  assert.ok(isGridAppend(first, grid));
  const copied = cards.map((item) => ({ ...item, meta: { ...item.meta } }));
  assert.ok(isGridAppend(first, posterGridRows("Results", copied, 8)));
  copied[2].meta.name = "Updated";
  assert.equal(isGridAppend(first, posterGridRows("Results", copied, 8)), false);
  const narrow = posterGridRows("Results", cards, 5);
  assert.deepEqual(restoreSceneCursor(grid, narrow, { row: 1, col: 7 }), { row: 3, col: 0 });
  assert.equal(isGridAppend(grid, first), false);
  assert.equal(isGridAppend(first, posterGridRows("Results", [...cards].reverse(), 8)), false);
  assert.equal(grid[0].onEndReached, undefined);
  assert.equal(grid[2].onEndReached, more);
  assert.deepEqual(moveInScene(grid, { row: 0, col: 7 }, "right"), { row: 1, col: 0 });
  assert.deepEqual(moveInScene(grid, { row: 4, col: 7 }, "down"), { row: 5, col: 2 });
  const layout = layoutScene(grid, 1728, 850, true, true);
  assert.equal(layout.hero, 0);
  assert.equal(layout.shelves[0].columns, 8);
  assert.equal(layout.shelves[0].step * 8 - layout.shelves[0].gap + 2 * layout.inset <= 1728, true);
});

test("appending a page keeps the recycled track and the current column", () => {
  const items = Array.from({ length: 20 }, (_, i) => ({
    meta: { id: String(i), type: "movie" as const, name: "Movie" },
    activate: () => {},
  }));
  const action = { ...items[0], meta: { ...items[0].meta, id: "more" }, seeAll: true };
  const initial = { ...rows[1], items: [...items, action], capacity: 31, onEndReached: () => {} };
  const longer = { ...initial, items: [...items, ...items.slice(0, 10), action] };
  assert.ok(canExtendShelves([initial], [longer], [14]));
  assert.deepEqual(restoreSceneCursor([initial], [longer], { row: 0, col: 20 }), {
    row: 0,
    col: 20,
  });
  assert.equal(canExtendShelves([initial], [longer], [21]), false);
  assert.equal(
    canExtendShelves([initial], [{ ...longer, items: [...longer.items].reverse() }], [14]),
    false,
  );
  assert.equal(
    canExtendShelves([initial], [{ ...longer, items: [...longer.items, action] }], [14]),
    false,
  );
});

test("the same live catalog model drives both layouts and honors numbered rows", () => {
  assert.equal(rows[0].items.length, 10);
  for (const picture of [true, false]) {
    const { shelves, hero, inset } = layoutScene(rows, 1920, 1080, picture);
    assert.equal(shelves[0].top, hero);
    assert.ok(shelves[1].top > shelves[0].top + shelves[0].h);
    assert.ok(shelves[0].pad > 0);
    const { columns, step, gap } = shelves[0];
    const available = 1920 - 2 * inset;
    assert.ok((columns - 1) * step - gap < available);
    assert.ok(columns * step - gap >= available);
  }
});
test("only an untouched Home landing follows a row inserted under the splash", () => {
  const next = [{ ...rows[1], key: "cw" }, ...rows];
  const first = { row: 0, col: 0 };
  assert.deepEqual(restoreSceneCursor(rows, next, first, true), first);
  assert.deepEqual(restoreSceneCursor(rows, next, first), { row: 1, col: 0 });
  assert.deepEqual(restoreSceneCursor(rows, next, { row: 0, col: 3 }, true), { row: 1, col: 3 });
});
test("the remote leaves the scene at the edges, and activation is separate", () => {
  assert.equal(moveInScene(rows, { row: 0, col: 0 }, "up"), null);
  assert.equal(moveInScene(rows, { row: 1, col: 0 }, "left"), null);
  assert.deepEqual(moveInScene(rows, { row: 0, col: 7 }, "down"), { row: 1, col: 1 });
  let id = "";
  const updated = sceneRows([catalog("new", 3), ...data], new Set(), [], "Resume", (m) => {
    id = m.id;
  });
  const restored = restoreSceneCursor(rows, updated, { row: 0, col: 3 });
  assert.deepEqual(restored, { row: 1, col: 3 });
  assert.equal(id, "");
  updated[restored.row].items[restored.col].activate();
  assert.equal(id, "long3");
});
test("a bounded set of card slots covers the viewport across both ends and wraparound", () => {
  for (const n of [1, 7, 11, 100])
    for (let col = 0; col < n; col++) {
      const { first, length } = shelfWindow(n, 7, col);
      assert.ok(length <= 12 && first >= 0 && first + length <= n);
      assert.ok(first <= Math.max(0, col - 7) && first + length > Math.min(n - 1, col + 2));
      assert.equal(new Set(Array.from({ length }, (_, i) => (first + i) % length)).size, length);
    }
});
test("Down from the seventeenth card lands on a visible card and Up returns to it", () => {
  const [s] = layoutScene([{ ...rows[0], ranked: false }], 1920, 1080, true).shelves;
  const x = 110 - 10 * s.step;
  assert.equal(nearestColumn(s, x, 16, s, 110, 50), 6);
  assert.equal(nearestColumn(s, 110, 6, s, x, 50), 16);
  assert.equal(nearestColumn(s, x, 16, s, 110, 2), 1);
});
test("the enlarged Big Picture poster stays above the footer", () => {
  const [s] = layoutScene(rows, 1920, 1080, true).shelves;
  assert.ok(s.top + s.label + s.h * 1.023 + 7 <= 1080 - 91);
});
test("poster preparation covers the visible edge and stays ahead of horizontal input", () => {
  assert.equal(posterLimit(7, 0, 12, 0), 8);
  assert.equal(posterLimit(7, 0, 12, 6), 10);
  assert.equal(posterLimit(7, 8, 12, 16), 20);
  assert.equal(posterLimit(7, 0, 2, 0), 2);
});
test("Back can wait for the selected shelf and restore by title after reordering", () => {
  const saved = { shelf: "long", title: "long3" };
  assert.equal(findSelection(rows.slice(1), saved), undefined);
  assert.equal(findSelection([{ ...rows[0], items: [] }], saved), undefined);
  assert.deepEqual(findSelection([rows[1], rows[0]], saved), { row: 1, col: 3 });
});
test("simple flex labels preserve Yoga placement and defer sizing or theme overrides", () => {
  const row = {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "nowrap",
    justifyContent: "space-between",
    paddingLeft: 110,
    paddingRight: 110,
  } as const;
  const label = { flexGrow: 0, flexShrink: 1, display: "block" };
  const place = (parent = {}, child = {}, w = 205) =>
    placeFlexLabel({ ...row, ...parent }, { ...label, ...child }, 1920, 44, w, 41);
  assert.deepEqual(place(), { x: 110, y: 2 });
  assert.deepEqual(
    place({ paddingLeft: 53.6, justifyContent: "flex-start", paddingTop: 2, paddingBottom: 1 }),
    { x: 54, y: 2 },
  );
  for (const override of [
    { alignItems: "baseline" },
    { flexDirection: "row-reverse" },
    { justifyContent: "center" },
    { flexWrap: "wrap" },
    { paddingLeft: "10%" },
  ])
    assert.equal(place(override), undefined);
  for (const override of [
    { marginRight: 7 },
    { flexGrow: 1 },
    { flexBasis: 0 },
    { alignSelf: "end" },
    { display: "none" },
    { transform: "scale(1.1)" },
  ])
    assert.equal(place({}, override), undefined);
  assert.equal(place({}, {}, 1701), undefined);
});

test("flex layout preserves gap overrides, no shrink, and CSS alignment defaults", () => {
  const flex = flexStyles({
    gap: 20,
    rowGap: 0,
    flexShrink: 0,
    alignItems: "normal",
    justifyContent: "normal",
  });
  assert.deepEqual(
    [flex.rowGap, flex.columnGap, flex.flexShrink, flex.alignItems, flex.justifyContent],
    [0, 20, 0, "stretch", "flex-start"],
  );
});
test("resolved shelf boxes preserve Plex positioning and isolate different theme paints", () => {
  const light = { backgroundColor: "white", overflow: "hidden", opacity: 0.75 };
  const dark = { backgroundColor: "black", overflow: "visible", opacity: 1 };
  const render = lightningHost(
    {} as HTMLElement,
    1920,
    new Map(),
    {} as Parameters<typeof lightningHost>[3],
    (_tag, name) => (name === "light" ? light : dark),
  );
  for (const [name, overrides] of [
    ["light", { width: 240.5, top: -8, opacity: 0, height: 210, left: 0 }],
    ["dark", { width: 0, top: 0, left: 33.5 }],
    ["light", { left: 9, top: 0 }],
    ["light", { transform: "scale(1.05)", width: 240 }],
    ["dark", { left: "10px", overflow: "hidden" }],
    ["dark", { backgroundColor: "#bb9900" }],
    ["light", {}],
  ] as const) {
    const el = render({ tag: "div", className: name, style: overrides });
    assert.ok(el);
    assert.deepEqual(
      (el.props as { style: unknown }).style,
      translateStyle({
        ...(name === "light" ? light : dark),
        ...overrides,
      }),
    );
  }
});

test("Plex translates resolved CSS values to the retained scene", () => {
  const parsed = translateStyle({
    left: 14,
    top: 4,
    width: 220,
    height: 330,
    opacity: 0.75,
    backgroundColor: "rgb(244, 162, 92)",
    transform: "scale(1.03)",
    overflow: "hidden",
  });
  assert.deepEqual(
    [
      parsed.x,
      parsed.y,
      parsed.w,
      parsed.h,
      parsed.alpha,
      parsed.color,
      parsed.scaleX,
      parsed.clipping,
    ],
    [14, 4, 220, 330, 0.75, 0xf4a25cff, 1.03, true],
  );
});

test("The Magic Remote hits only painted cells, including ranks and captions, during a slide", () => {
  for (const picture of [true, false]) {
    const { shelves, inset } = layoutScene(rows, 1920, 1080, picture);
    const [rank, plain] = shelves;
    const track = (i: number) => (i === 0 ? inset - rank.step * 1.5 : inset);
    const y = rank.top + rank.label;
    const x = track(0) + rank.step * 3;
    assert.deepEqual(sceneHit(shelves, x + 1, y, track), { row: 0, col: 3 });
    assert.deepEqual(sceneHit(shelves, x + rank.pad + rank.w / 2, y + rank.h - 1, track), {
      row: 0,
      col: 3,
    });
    assert.equal(sceneHit(shelves, x + rank.pad + rank.w + 1, y, track), null);
    assert.equal(sceneHit(shelves, x, y - 1, track), null);
    assert.equal(
      sceneHit(shelves, x, y, () => undefined),
      null,
    );
    const bottom = plain.top + plain.label + plain.h;
    assert.deepEqual(
      sceneHit(shelves, inset, bottom + 1, track),
      picture ? null : { row: 1, col: 0 },
    );
    assert.equal(sceneHit(shelves, inset - 1, bottom - 1, track), null);
    assert.equal(sceneHit(shelves, inset, bottom + plain.caption, track), null);
  }
});

test("CSS scene gradients preserve computed colors, direction and layered paint order", () => {
  const [base, shade] = backgroundLayers(
    "linear-gradient(to top, rgba(1, 2, 3, 0.5), rgb(4, 5, 6), transparent 80%), linear-gradient(to right, red 20px, blue)",
    200,
    100,
  );
  assert.deepEqual([shade.x0, shade.y0, shade.x1, shade.y1], [100, 100, 100, 0]);
  assert.deepEqual(shade.stops, [
    { color: "rgba(1, 2, 3, 0.5)", at: 0 },
    { color: "rgb(4, 5, 6)", at: 0.4 },
    { color: "transparent", at: 0.8 },
  ]);
  assert.deepEqual([base.x0, base.y0, base.x1, base.y1], [0, 50, 200, 50]);
  assert.equal(base.stops[0].at, 0.1);
  assert.equal(linearLayer("linear-gradient(90deg, red, blue)", 200, 100)?.x1, 200);
  assert.deepEqual(backgroundLayers("none", 200, 100), []);
  assert.throws(() => backgroundLayers("url(test)", 200, 100));
});

test("a CSS track keeps measured spacing before a regular shelf", () => {
  const mixed = [{ ...rows[1], trackClass: "flex", template: () => createElement("div") }, rows[1]];
  const { shelves } = layoutScene(mixed, 1920, 864, true, true, 0, () => {
    return { w: 340, h: 191, gap: 19, before: 28, after: 22 };
  });
  assert.equal(shelves[0].step, 359);
  assert.equal(shelves[0].label, 28);
  assert.equal(shelves[1].top, 269);
  const home = layoutScene(
    [{ ...mixed[0], trackHeading: true }, mixed[1]],
    1920,
    864,
    true,
    true,
    0,
    () => ({ w: 340, h: 191, gap: 19, before: 28, after: 22 }),
  );
  assert.equal(home.shelves[0].label, 68);
  assert.equal(home.shelves[1].top, 309);
});

test("gradient textures resolve elliptical radii and off-canvas origins", () => {
  const [layer] = backgroundLayers(
    "radial-gradient(120% 78% at 12% -10%, rgb(4, 5, 6), transparent 58%)",
    200,
    100,
  );
  assert.deepEqual([layer.x0, layer.y0, layer.x1, layer.y1], [24, -10, 264, 68]);
  assert.equal(layer.stops[1].at, 0.58);
});

test("default circles and ellipses reach the farthest corner and repeated rings retain their pitch", () => {
  const [circle, ellipse, rings] = backgroundLayers(
    "repeating-radial-gradient(circle at 20% 50%, transparent 0px, transparent 8px, white 10px), radial-gradient(ellipse at 20% 50%, black, transparent), radial-gradient(circle at 20% 50%, black, white)",
    100,
    120,
  );
  assert.equal(circle.type, "radial");
  assert.equal(ellipse.type, "radial");
  assert.equal(rings.type, "radial");
  assert.equal(circle.rx, 100);
  assert.equal(circle.ry, 100);
  assert.equal(ellipse.rx, 80 * Math.SQRT2);
  assert.equal(ellipse.ry, 60 * Math.SQRT2);
  assert.equal(rings.stops.length, 30);
  assert.equal(rings.stops[4].at * rings.rx, 18);
  assert.equal(rings.stops.at(-1)?.at, 1);
  assert.throws(() =>
    backgroundLayers(
      "repeating-radial-gradient(circle at 50% 50%, black 0px, white 0.01px)",
      800,
      600,
    ),
  );
});

test("texture reads only use bundled artwork paths", () => {
  assert.equal(isPackageImage("./awards/trophy.png"), true);
  for (const path of [
    "./awards/../private.png",
    "./awards/a%2fb.png",
    "file:///other.svg",
    "./awards/icon.html",
    "./awards/a.svg?other",
    "https://example.org/awards/trophy.png",
  ])
    assert.equal(isPackageImage(path), false);
});

test("a packaged service icon survives tab changes without re-reading it or re-creating its URL", async (t) => {
  const path = "./provider-icons/test-provider.svg";
  const location = Object.getOwnPropertyDescriptor(globalThis, "location");
  const xhr = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
  let reads = 0;
  const created = t.mock.method(URL, "createObjectURL", () => "blob:service");
  const revoked = t.mock.method(URL, "revokeObjectURL", () => {});
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: new URL("file:///apps/harbor/index.html"),
  });
  Object.defineProperty(globalThis, "XMLHttpRequest", {
    configurable: true,
    value: class {
      response = new Blob(["icon"]);
      onload?: () => void;
      open() {}
      send() {
        reads++;
        this.onload?.();
      }
    },
  });
  try {
    function image() {
      return { onload() {}, decode: async () => {} } as unknown as HTMLImageElement;
    }
    const first = image();
    const duplicate = image();
    loadSceneImage(first, path);
    loadSceneImage(duplicate, path);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(first.src, "blob:service");
    assert.equal(duplicate.src, first.src);
    releaseSceneImage(first);
    releaseSceneImage(duplicate);
    const next = image();
    loadSceneImage(next, path);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(next.src, "blob:service");
    assert.equal(reads, 1);
    assert.equal(created.mock.callCount(), 1);
    assert.equal(revoked.mock.callCount(), 0);
    loadSceneImage(image(), "./awards/trophy.png");
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(revoked.mock.callCount(), 1);
  } finally {
    if (location) Object.defineProperty(globalThis, "location", location);
    else Reflect.deleteProperty(globalThis, "location");
    if (xhr) Object.defineProperty(globalThis, "XMLHttpRequest", xhr);
    else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
  }
});

test("imported provider images must resolve to a known asset in this package", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: new URL("file:///apps/harbor/index.html"),
  });
  try {
    const base = "file:///apps/harbor/assets/";
    assert.equal(isPackageImage(base + "tmdb-D3Vr1g09.png"), true);
    assert.equal(isPackageImage(base + "stremio-D3Vr1g09.png"), true);
    assert.equal(isPackageImage(base + "stremio-../outside.png"), false);
    for (const url of [
      "file:///apps/another/assets/tmdb-D3Vr1g09.png",
      base + "other-D3Vr1g09.png",
      base + "tmdb-D3Vr1g09.png?extra",
      base + "../tmdb-D3Vr1g09.png",
      base + "tmdb-D3Vr1g09.svg",
      base + "sports-D3Vr1g09.svg",
      base + "sports-D3Vr1g09.svg?extra",
      base + "unrelated-D3Vr1g09.svg",
      "file:///apps/another/assets/sports-D3Vr1g09.svg",
    ])
      assert.equal(isPackageImage(url), false);
  } finally {
    if (previous) Object.defineProperty(globalThis, "location", previous);
    else Reflect.deleteProperty(globalThis, "location");
  }
});

test("CSS row heights size compact cards independently of poster aspect ratio", () => {
  const tracks = gridTracks({
    gridTemplateColumns: "536px 536px 536px",
    columnGap: "15px",
    rowGap: "12px",
    gridAutoRows: "96px",
  });
  assert.ok(tracks);
  const compact = { ...rows[1], gridColumns: 3, gridTracks: tracks };
  const layout = layoutScene([compact, compact], 1666, 608, true, true);
  assert.equal(layout.shelves[0].h, 96);
  assert.equal(layout.shelves[1].top, 108);
});

test("only prepared posters resolve marks, and mark updates reuse the layout", () => {
  let calls = 0;
  const paint = scenePaintItems();
  const item = {
    ...rows[0].items[0],
    resolveMarks: () => {
      calls++;
      return { label: "A", bookmark: "off" as const, local: true };
    },
  };
  const shelf = { ...rows[0], items: [item] };
  const changed = { ...shelf, items: [{ ...item, resolveMarks: () => undefined }] };
  assert.equal(stableCatalogRows([shelf], [changed]), 0);
  assert.equal(canRepaintShelves([shelf], [changed]), true);
  assert.equal(calls, 0);
  assert.equal(paint(item, false).marks?.label, "A");
  assert.equal(paint(item, false).marks?.label, "A");
  assert.equal(calls, 1);
  assert.equal(paint(changed.items[0], false).marks, undefined);
});

test("alternating Big Picture hero heights keep one physical buffer and preserve larger views", () => {
  assert.equal(railBufferHeight(497, 1080), 720);
  assert.equal(railBufferHeight(714, 1080), 720);
  assert.equal(railBufferHeight(331, 720), 480);
  assert.equal(railBufferHeight(150, 1080), 150);
  assert.equal(railBufferHeight(1944, 1080), 1944);
  assert.equal(railBufferHeight(714, 1080, 864), 864);
  assert.equal(railBufferHeight(714, 1080, 1944), 720);
  assert.equal(railBufferHeight(900, 1080, 864), 900);
  assert.equal(railBufferHeight(150, 1080, 864), 150);
});

test("major catalog views share the GL buffer without stretching or enlarging small panels", () => {
  for (const [width, height] of [
    [1920, 714],
    [1920, 497],
    [1728, 655],
    [1920, 799],
    [1920, 864],
  ]) {
    assert.deepEqual(sceneBuffer(width, height, 1920, 1080), { width: 1920, height: 864 });
    assert.deepEqual(sceneBuffer(width, height, 1920, 1080, true), { width: 1920, height: 1944 });
  }
  for (const [width, height] of [
    [1920, 1080],
    [1200, 600],
    [1850, 108],
    [2160, 1090],
  ]) {
    assert.deepEqual(sceneBuffer(width, height, 1920, 1080), { width, height });
  }
});

test("only completed uploads can lend their exact-size raster to another card", () => {
  const pool = new RasterPool(),
    cards = new ResidentCards();
  const canvas = { width: 290, height: 400 } as HTMLCanvasElement;
  const pixels = canvasSource(canvas);
  const tx = { state: "loading", preventCleanup: true } as Texture;
  cards.adopt(tx, pixels, pool);
  assert.equal(pool.take(290, 400), undefined);
  Object.assign(tx, { state: "loaded" });
  cards.adopt(tx, pixels, pool);
  assert.equal(pixels.read(), null);
  assert.equal(pool.take(400, 290), undefined);
  assert.equal(pool.take(290, 400), canvas);
  assert.equal(pool.take(290, 400), undefined);
  pool.recycle(canvas);
  pool.clear();
  assert.equal(canvas.width, 0);
});

test("inline CSS cells share measured dimensions and repaint only changed credits", () => {
  const cell = { w: 222, h: 450, gap: 26, before: 28, after: 22 };
  const item = {
    meta: { id: "m1", name: "Title", type: "movie" as const },
    activate: () => {},
    paintKey: "tmdb7",
  };
  const row = { key: "credits", title: "Movies", wide: false, ranked: false, cell, items: [item] };
  const { shelves } = layoutScene([row, row], 1920, 1080, true, true);
  assert.equal(shelves[0].w, 222);
  assert.equal(shelves[0].h, 450);
  assert.equal(shelves[0].step, 248);
  assert.equal(shelves[1].top, 68 + 450 + 22 + 28);
  const updated = { ...row, items: [{ ...item, paintKey: "imdb8" }] };
  assert.equal(stableCatalogRows([row, row], [row, updated]), 1);
  assert.ok(canRepaintShelves([row], [updated]));
  assert.ok(!canRepaintShelves([row], [{ ...row, cell: { ...cell, w: 200 } }]));
});

test("older TV gradients retain theme RGB and multiply alpha only on transparent stops", () => {
  const original =
    "linear-gradient(color-mix(in oklab, var(--bp-page) 60%, transparent) 45%, transparent)";
  assert.equal(
    resolveAlphaStops(original, () => "rgba(16, 28, 30, 0.5)"),
    "linear-gradient(rgba(16, 28, 30, 0.3) 45%, transparent)",
  );
  const mixed = "color-mix(in srgb, var(--ink) 70%, white)";
  assert.equal(
    resolveAlphaStops(mixed, () => "rgb(1, 2, 3)"),
    mixed,
  );
});

test("Home shares rail order as live and personalized rows arrive", () => {
  const order = ["cw", "services", "live", "first", "collections", "last"].map((key) => ({ key }));
  const shelf = (key: string) => ({
    key,
    title: key,
    wide: true,
    ranked: false,
    items: [{ meta: { id: key, name: key, type: "movie" as const }, activate: () => {} }],
  });
  const rows = [
    shelf("first"),
    shelf("last"),
    undefined,
    shelf("collections"),
    { ...shelf("cw"), items: [] },
  ];
  assert.deepEqual(
    orderSceneRows(order, rows).map((row) => row.key),
    ["first", "collections", "last"],
  );
  assert.deepEqual(
    orderSceneRows(order, [...rows, shelf("live"), shelf("services"), shelf("cw")]).map(
      (row) => row.key,
    ),
    order.map((row) => row.key),
  );
});

test("feed arrows advance full pages and retain every slot crossing the scrollport", () => {
  for (let count = 1; count < 64; count++) {
    for (const columns of [1, 4, 9, 12]) {
      const end = Math.max(0, count - columns);
      for (let old = 0; old <= end; old++) {
        for (const direction of [-1, 1]) {
          const { left, first, length } = feedWindow(count, columns, old, old, direction);
          assert.equal(left, Math.min(end, Math.max(0, old + direction * columns)));
          assert.ok(first <= Math.min(old, left));
          assert.ok(first + length >= Math.min(count, Math.max(old, left) + columns));
          assert.ok(first + length <= count);
          const cursor = direction === 1 ? Math.min(count - 1, left + columns - 1) : left;
          assert.equal(feedWindow(count, columns, old, cursor).left, left);
        }
      }
    }
  }
  assert.equal(feedWindow(30, 9, 9, 12).left, 9);
  assert.equal(feedWindow(30, 9, 9, 8).left, 8);
  assert.equal(feedWindow(30, 9, 9, 18).left, 10);
});

test("webOS retains translucent Tailwind overlays and respects a themed replacement", () => {
  const color = "rgb(17, 18, 19)";
  const style = {
    backgroundColor: color,
    getPropertyValue: (name: string) => (name === "--bp-void" ? " " + color : ""),
  };
  const classes = "flex bg-[var(--bp-void)]/55 text-ink";
  assert.equal(tokenBackground(style, classes), "rgba(17, 18, 19, 0.55)");
  assert.equal(tokenBackground(style, "hover:" + classes.slice(5)), color);
  assert.equal(
    tokenBackground({ ...style, backgroundColor: "rgb(0, 0, 0)" }, classes),
    "rgb(0, 0, 0)",
  );
});

test("small control strips share a shader viewport without taking the catalog or a full panel", () => {
  const picture = controlBuffer(1700, 256, 1920, 1080, true);
  assert.deepEqual(picture, { width: 1920, height: 270 });
  assert.deepEqual(controlBuffer(1700, 185, 1920, 1080, true), picture);
  assert.equal(controlBuffer(1700, 271, 1920, 1080, true), undefined);
  const controls = controlBuffer(1548, 104, 1920, 1080);
  assert.deepEqual(controls, { width: 1920, height: 216 });
  assert.deepEqual(controlBuffer(1117, 54, 1920, 1080), controls);
  assert.equal(controlBuffer(1920, 217, 1920, 1080), undefined);
  assert.equal(controlBuffer(1921, 80, 1920, 1080), undefined);
  assert.deepEqual(controlBuffer(1024, 72, 1280, 720), { width: 1280, height: 144 });
});

test("a compact Big Picture panel fits a separate surface within the toolbar pixel budget", () => {
  const panel = controlBuffer(1212, 404, 1920, 1080, true);
  assert.deepEqual(panel, { width: 1280, height: 405 });
  assert.deepEqual(controlBuffer(1180, 322, 1920, 1080, true), panel);
  assert.deepEqual(controlBuffer(1280, 405, 1920, 1080, true), panel);
  assert.equal(controlBuffer(1281, 405, 1920, 1080, true), undefined);
  assert.equal(controlBuffer(1212, 406, 1920, 1080, true), undefined);
  assert.equal(controlBuffer(1212, 404, 1920, 1080), undefined);
  assert.deepEqual(controlBuffer(1212, 260, 1920, 1080, true), { width: 1920, height: 270 });
});

test("a glide paints the entering edge before earlier offscreen decodes without dropping them", () => {
  const cells = [
    { row: 0, col: 6 },
    { row: 3, col: 8 },
    { row: 3, col: 6 },
    { row: 3, col: 7 },
  ];
  const ready = cells.slice();
  const visible = (row: number, col: number) => row === 3 && col < 8;
  assert.equal(takeDecodedPoster(ready, visible), cells[2]);
  assert.equal(takeDecodedPoster(ready, visible), cells[3]);
  assert.equal(takeDecodedPoster(ready, visible, true), undefined);
  assert.deepEqual(ready, cells.slice(0, 2));
  assert.equal(takeDecodedPoster(ready, visible), cells[0]);
  assert.equal(takeDecodedPoster(ready), cells[1]);
  assert.equal(takeDecodedPoster(ready, visible), undefined);
});

test("a late shelf behind the glide does not evict posters entering from ahead", () => {
  // At row 4 a provider inserts row 2. Only sixteen pending posters can
  // survive the reorder, including the last two columns of row 5.
  const queue = [2, 5, 6, 7].flatMap((row) =>
    Array.from({ length: row === 5 ? 2 : 8 }, (_, col) => ({
      row,
      col,
      priority: row === 5 ? 3 : 1,
    })),
  );
  const order = (direction: number) => {
    const sorted = queue.slice();
    orderPosters(sorted, 4, direction);
    return sorted.map((slot) => slot.row);
  };
  assert.deepEqual(order(1).slice(0, 16), [5, 5, ...Array(8).fill(6), ...Array(6).fill(7)]);
  assert.deepEqual(order(-1).slice(0, 10), [5, 5, ...Array(8).fill(2)]);
  assert.deepEqual(order(0).slice(0, 10), [5, 5, ...Array(8).fill(2)]);
});

test("jumping over unmounted rows frees both reservations and keeps queued artwork", () => {
  const canceled: number[] = [];
  const ahead = new Map(
    [2, 3, 4, 8, 9].map(
      (row) =>
        [
          row,
          {
            queued: row === 3,
            exhausted: false,
            take: () => undefined,
            clear: () => canceled.push(row),
          },
        ] as const,
    ),
  );
  releaseSkippedPosters(ahead, 8);
  assert.deepEqual(canceled, [2, 4]);
  assert.deepEqual([...ahead.keys()], [3, 8, 9]);
  releaseSkippedPosters(ahead, 8);
  assert.deepEqual(canceled, [2, 4]);
});

test("a catalog queue can claim two upcoming strips without refetching either", () => {
  const rows = sceneRows([catalog("one", 4), catalog("two", 4)], new Set(), [], "", () => {});
  const shelf = { w: 220, h: 330, step: 252, pad: 0 };
  const images: HTMLImageElement[] = [];
  const ahead = new Map(
    rows.map((row, index) => {
      for (const item of row.items)
        item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
      return [
        index,
        nextShelfPosters(
          row,
          shelf,
          252,
          () => false,
          () => {
            const image = { src: "" } as HTMLImageElement;
            images.push(image);
            return image;
          },
        ),
      ] as const;
    }),
  );
  const batch = posterBatch(() => {
    throw new Error("duplicate fetch");
  });
  batch.prime(
    rows,
    [shelf, shelf],
    [
      { row: 1, col: 0, priority: 3 },
      { row: 0, col: 0, priority: 1 },
    ],
    ahead,
  );
  assert.equal(images.length, 2);
  for (const image of images) assert.equal(batch.take(image.src), image);
  assert.equal(batch.size, 0);
});

test("catalog fetches stay one visible strip ahead of decoding and reuse speculative requests", () => {
  const rows = sceneRows([catalog("first", 16), catalog("next", 16)], new Set(), [], "", () => {});
  for (const row of rows)
    for (const item of row.items)
      item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
  const images: HTMLImageElement[] = [];
  const batch = posterBatch(() => {
    const image = { src: "" } as HTMLImageElement;
    images.push(image);
    return image;
  });
  const ahead = new Map([
    [
      1,
      nextShelfPosters(
        rows[1],
        { w: 220, h: 330, step: 252, pad: 0 },
        252,
        () => false,
        () => ({ src: "" }) as HTMLImageElement,
      ),
    ],
  ]);
  const shelves = [{ w: 220 }, { w: 220 }];
  const queue = Array.from({ length: 12 }, (_, col) => ({ row: 0, col, priority: 1 }));
  batch.prime(rows, shelves, queue, ahead);
  assert.equal(batch.size, 8);
  batch.prime(rows, shelves, queue, ahead);
  assert.equal(images.length, 8);
  assert.equal(batch.take(images[0].src), images[0]);
  queue.shift();
  batch.prime(rows, shelves, queue, ahead);
  assert.equal(images.length, 9);
  assert.match(images[8].src, /first8.jpg$/);
  batch.clear();
  batch.prime(
    rows,
    shelves,
    [
      { row: 1, col: 0, priority: 3 },
      { row: 0, col: 9, priority: 1 },
      { row: 0, col: 10, priority: 0 },
    ],
    ahead,
  );
  assert.equal(batch.size, 2);
  assert.match(images[9].src, /first9.jpg$/);
  batch.clear();
  // A held Down can cross two strips before another preparation pass.
  const advance = Array.from({ length: 20 }, (_, i) => ({
    row: Math.floor(i / 10),
    col: i % 10,
    priority: 1,
  }));
  batch.prime(rows, shelves, advance, ahead, true);
  assert.equal(batch.size, 16);
  batch.clear();
});

test("a shifting decode queue sizes each reserved poster once until its next layout", () => {
  const rows = sceneRows([catalog("rail", 12)], new Set(), [], "", () => {});
  let reads = 0;
  for (const item of rows[0].items) {
    const url = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
    Object.defineProperty(item.meta, "poster", {
      get() {
        reads++;
        return url;
      },
    });
  }
  const batch = posterBatch(() => ({ src: "" }) as HTMLImageElement);
  const queue = Array.from({ length: 12 }, (_, col) => ({ row: 0, col, priority: 1 }));
  const shelves = [{ w: 220 }];
  batch.prime(rows, shelves, queue);
  assert.equal(reads, 8);
  for (let i = 0; i < 4; i++) {
    queue.shift();
    batch.prime(rows, shelves, queue);
  }
  assert.equal(reads, 12);
  batch.clear();
  batch.prime(rows, [{ w: 400 }], [{ row: 0, col: 0, priority: 1 }]);
  assert.equal(batch.has("https://image.tmdb.org/t/p/w500/rail0.jpg"), true);
  batch.clear();
});

test("the first Down can fetch clipped posters while the current shelf decodes", () => {
  const rows = sceneRows(
    [catalog("visible", 8), catalog("clipped", 8), catalog("extra", 8)],
    new Set(),
    [],
    "",
    () => {},
  );
  for (const row of rows)
    for (const item of row.items)
      item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
  const batch = posterBatch(() => ({ src: "" }) as HTMLImageElement);
  const queue = rows.flatMap((row, i) =>
    row.items.map((_, col) => ({ row: i, col, priority: 3 - i })),
  );
  const shelves = rows.map(() => ({ w: 220 }));
  batch.prime(rows, shelves, queue);
  assert.equal(batch.size, 16);
  queue.splice(0, 4);
  batch.prime(rows, shelves, queue);
  assert.equal(batch.size, 16);
  batch.clear();
  batch.prime(rows, shelves, queue);
  assert.equal(batch.size, 12);
  batch.clear();
});

test("vertical lookahead starts just the entering shelf, skipping GPU hits and releasing unused covers", () => {
  const [row] = sceneRows([catalog("advance", 16)], new Set(), [], "", () => {});
  for (const item of row.items)
    item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
  const images: HTMLImageElement[] = [];
  const next = nextShelfPosters(
    row,
    { w: 220, h: 330, step: 252, pad: 0 },
    1920 - 110,
    (col) => col === 0,
    () => {
      const image = {
        src: "",
        removeAttribute() {
          this.src = "";
        },
      } as HTMLImageElement;
      images.push(image);
      return image;
    },
  );
  assert.equal(images.length, 7);
  assert.match(images[0].src, /advance1.jpg$/);
  assert.match(images[6].src, /advance7.jpg$/);
  const ranked: number[] = [];
  nextShelfPosters(row, { w: 220, h: 330, step: 399, pad: 147 }, 1920 - 110, (i) => {
    ranked.push(i);
    return true;
  });
  assert.deepEqual(ranked, [0, 1, 2, 3, 4]);
  const claimed = next.take(images[0].src);
  next.clear();
  assert.equal(claimed, images[0]);
  assert.ok(claimed?.src);
  assert.ok(images.slice(1).every((i) => !i.src));
});

test("speculative shelf requests yield to the opening frame and stop on handoff", () => {
  const [row] = sceneRows([catalog("idle", 12)], new Set(), [], "", () => {});
  for (const item of row.items)
    item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
  const queued = new Map<number, IdleRequestCallback>();
  let id = 0;
  const idle = {
    requestIdleCallback(fn: IdleRequestCallback) {
      queued.set(++id, fn);
      return id;
    },
    cancelIdleCallback(key: number) {
      queued.delete(key);
    },
  };
  function run(ms: number, didTimeout = false) {
    const callback = queued.get(id)!;
    queued.delete(id);
    callback({ timeRemaining: () => ms, didTimeout });
  }
  const images: HTMLImageElement[] = [];
  const start = () =>
    nextShelfPosters(
      row,
      { w: 220, h: 330, step: 252, pad: 0 },
      1800,
      (col) => col === 0,
      () => {
        const image = {
          src: "",
          removeAttribute() {
            this.src = "";
          },
        } as HTMLImageElement;
        images.push(image);
        return image;
      },
      idle,
    );
  const batch = start();
  run(1);
  assert.equal(images.length, 0);
  run(10);
  assert.equal(images.length, 1);
  assert.match(images[0].src, /idle1.jpg$/);
  run(0, true);
  assert.equal(images.length, 2);
  assert.equal(batch.take(images[0].src), images[0]);
  assert.equal(queued.size, 0);
  batch.clear();
  assert.ok(images[0].src);
  assert.equal(images[1].src, "");
  start().clear();
  assert.equal(queued.size, 0);
});

test("a partially fetched shelf starts the remaining columns when the queue takes over", () => {
  const [row] = sceneRows([catalog("handoff", 8)], new Set(), [], "", () => {});
  for (const item of row.items)
    item.meta.poster = "https://image.tmdb.org/t/p/original/" + item.meta.id + ".jpg";
  const shelf = { w: 220, h: 330, step: 252, pad: 0 };
  const images: HTMLImageElement[] = [];
  const create = () => {
    const image = { src: "" } as HTMLImageElement;
    images.push(image);
    return image;
  };
  let idle: IdleRequestCallback | undefined;
  const posters = nextShelfPosters(row, shelf, 1920, () => false, create, {
    requestIdleCallback(fn: IdleRequestCallback) {
      idle = fn;
      return 1;
    },
    cancelIdleCallback() {
      idle = undefined;
    },
  });
  const ahead = new Map([[0, posters]]);
  posters.queued = true;
  releaseSkippedPosters(ahead, 0);
  assert.equal(ahead.size, 1);
  idle!({ timeRemaining: () => 10, didTimeout: false });
  const first = images[0];
  assert.equal(images.length, 1);
  const queue = row.items.map((_, col) => ({ row: 0, col, priority: 1 }));
  const batch = posterBatch(create);
  batch.prime([row], [shelf], queue, ahead);
  assert.equal(idle, undefined);
  releaseSkippedPosters(ahead, 0);
  assert.equal(ahead.size, 0);
  assert.equal(images.length, 8);
  assert.equal(batch.size, 8);
  assert.equal(batch.take(first.src), first);
  batch.clear();
});

test("a new shelf can reclaim a canceled prefetch without giving the old owner control", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: unknown[] = [];
  const worker = {
    postMessage(message: unknown) {
      sent.push(message);
    },
    terminate() {},
  } as Worker;
  const start = posterClient(worker, () => {});
  const previous = start("cover");
  previous.cancel();
  // A press can arrive after a complete 310 ms glide and a delayed frame.
  t.mock.timers.tick(390);
  const next = start("cover");
  previous.cancel();
  assert.equal(await previous.bitmap(), null);
  const decoding = next.bitmap();
  t.mock.timers.tick(500);
  assert.deepEqual(sent, [
    { id: 1, action: "fetch", src: "cover" },
    { id: 1, action: "decode" },
  ]);
  const image = { close() {} };
  worker.onmessage!({ data: { id: 1, bitmap: image } } as MessageEvent);
  assert.equal(await decoding, image);
  next.cancel();
  start("expired").cancel();
  t.mock.timers.tick(500);
  assert.deepEqual(sent.at(-1), { action: "cancel", id: 2 });
});

test("unclaimed prefetches stay bounded and are forgotten on worker failure", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const canceled: number[] = [];
  const worker = {
    postMessage({ action, id }: { action: string; id: number }) {
      if (action === "cancel") canceled.push(id);
    },
    terminate() {},
  } as Worker;
  const start = posterClient(worker, () => {});
  for (let i = 0; i < 10; i++) start(String(i)).cancel();
  assert.deepEqual(canceled, [1, 2]);
  worker.onmessageerror!({} as MessageEvent);
  t.mock.timers.tick(1000);
  assert.deepEqual(canceled, [1, 2]);
});

test("the poster worker waits for a decode slot and closes stale transfers", async () => {
  const sent: unknown[] = [];
  let disabled = 0,
    closed = 0;
  const worker = {
    postMessage(message: unknown) {
      sent.push(message);
    },
    terminate() {},
  } as Worker;
  const start = posterClient(worker, () => disabled++);
  const send = (id: number) =>
    worker.onmessage!({
      data: {
        id,
        bitmap: {
          close() {
            closed++;
          },
        },
      },
    } as MessageEvent);
  const a = start("a"),
    b = start("b");
  assert.deepEqual(sent, [
    { id: 1, action: "fetch", src: "a" },
    { id: 2, action: "fetch", src: "b" },
  ]);
  const waiting = a.bitmap();
  assert.equal(waiting, a.bitmap());
  a.cancel();
  assert.equal(await waiting, null);
  assert.deepEqual(sent.slice(2), [
    { id: 1, action: "decode" },
    { id: 1, action: "cancel" },
  ]);
  send(1);
  const visible = b.bitmap();
  send(2);
  assert.ok(await visible);
  b.cancel();
  b.cancel();
  assert.equal(closed, 2);
  const loading = start("c").bitmap(),
    queued = start("d");
  worker.onmessageerror!({} as MessageEvent);
  assert.equal(await loading, null);
  assert.equal(await queued.bitmap(), null);
  assert.equal(disabled, 1);
});

test("canceling a speculative poster releases its source without registering a viewport listener", () => {
  const [row] = sceneRows([catalog("temporary", 1)], new Set(), [], "", () => {});
  row.items[0].meta.poster = "https://example.org/art.jpg";
  const img = {
    src: "",
    removeAttribute() {
      assert.fail("Blink retains detached images when src is removed");
    },
  } as unknown as HTMLImageElement;
  const batch = posterBatch(() => img);
  batch.start(row, row.items[0], { w: 220 });
  assert.ok(img.src);
  batch.clear();
  assert.equal(img.src, "");
  assert.equal(img.onload, null);
  assert.equal(img.onerror, null);
});

test("a catalog insertion can move in-flight decodes into a partially primed batch", () => {
  const cancelled: number[] = [];
  const requests = Array.from({ length: 17 }, (_, i) => ({
    src: String(i),
    bitmap: async () => null,
    cancel: () => cancelled.push(i),
  }));
  const batch = posterBatch();
  for (const request of requests.slice(0, 5)) assert.ok(batch.adopt(request));
  assert.equal(batch.adopt(requests[5]), false);
  for (const request of requests.slice(5, 16)) assert.ok(batch.adopt(request, 16));
  assert.equal(batch.adopt(requests[16], 16), false);
  batch.clear(new Set(["1", "8"]));
  assert.equal(batch.take("8"), requests[8]);
  assert.equal(batch.take("1"), requests[1]);
  assert.deepEqual(cancelled, [0, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]);
});

test("a full decode queue preserves only requests that still have a waiting search result", () => {
  const canceled: string[] = [];
  const batch = posterBatch();
  function start(src: string) {
    const request = { src, bitmap: async () => null, cancel: () => canceled.push(src) };
    assert.ok(batch.adopt(request));
    return request;
  }
  start("obsolete");
  const waiting = start("moved");
  start("moved-again");
  batch.clear(new Set(["moved", "moved-again", "new"]));
  assert.deepEqual(canceled, ["obsolete"]);
  assert.equal(batch.take("moved"), waiting);
  batch.clear();
  assert.deepEqual(canceled, ["obsolete", "moved-again"]);
  assert.equal(batch.size, 0);
});

test("search can repaint moved results from bounded, short-lived decoded artwork", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const recent = recentPosterBitmaps(400);
  const closed: string[] = [];
  const image = (src: string, size = 5) => {
    const bitmap = {
      width: size,
      height: size,
      close: () => closed.push(src),
    } as unknown as ImageBitmap;
    const request = { src, bitmap: async () => bitmap, cancel: () => bitmap.close() };
    recent.keep(request, bitmap);
    return request;
  };
  const first = image("first");
  image("second");
  t.mock.timers.tick(350);
  assert.equal(recent.has("first"), true);
  const claimed = recent.take("first");
  assert.equal(claimed, first);
  assert.equal(recent.take("first"), undefined);
  assert.equal(await claimed!.bitmap(), await first.bitmap());
  image("third", 10);
  assert.deepEqual(closed, ["second"]);
  image("oversize", 11);
  assert.deepEqual(closed, ["second", "oversize"]);
  t.mock.timers.tick(1000);
  assert.deepEqual(closed, ["second", "oversize", "third"]);
  assert.equal(recent.has("third"), false);
  claimed!.cancel();
  image("last");
  image("last");
  recent.clear();
  t.mock.timers.tick(1000);
  assert.deepEqual(closed, ["second", "oversize", "third", "first", "last", "last"]);
});

test("poster prefetch waits for a paint slot and releases bitmaps exactly once", async () => {
  const src = "https://image.tmdb.org/t/p/w300/test.jpg";
  let decoded = 0,
    closed = 0,
    fetched = 0;
  const load: typeof fetch = async (_, init) => {
    fetched++;
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.referrerPolicy, "no-referrer");
    return new Response("poster");
  };
  const decode = async () => {
    decoded++;
    return { close: () => closed++ } as unknown as ImageBitmap;
  };
  for (const path of [src + "?v=a", "https://example.org/p.jpg", "file:///cover.jpg", src + ".svg"])
    assert.equal(requestPosterBitmap(path, decode, load), undefined);
  const pending = requestPosterBitmap(src, decode, load)!;
  assert.equal(fetched, 1);
  assert.equal(decoded, 0);
  const result = pending.bitmap();
  const moved = posterBatch();
  assert.ok(moved.adopt(pending));
  assert.equal(moved.adopt(pending), false);
  const claimed = moved.take(src);
  assert.ok(claimed && "bitmap" in claimed);
  moved.clear();
  assert.equal(claimed.bitmap(), result);
  assert.ok(await result);
  assert.equal(await claimed.bitmap(), await result);
  assert.equal(fetched, 1);
  assert.equal(decoded, 1);
  pending.cancel();
  pending.cancel();
  assert.equal(closed, 1);
  const unused = requestPosterBitmap(src, decode, load)!;
  unused.cancel();
  assert.equal(await unused.bitmap(), null);
  assert.equal(decoded, 1);
  const interrupted = requestPosterBitmap(
    src,
    async () => {
      interrupted.cancel();
      return decode();
    },
    load,
  )!;
  assert.equal(await interrupted.bitmap(), null);
  assert.equal(closed, 2);
  assert.equal(
    await requestPosterBitmap(
      src,
      async () => {
        throw Error("unsupported");
      },
      load,
    )!.bitmap(),
    null,
  );
  assert.equal(
    await requestPosterBitmap(
      src,
      decode,
      async () => new Response(null, { status: 404 }),
    )!.bitmap(),
    null,
  );
});

test("LG wide slots use the 500px rung for posters without shrinking hero art", () => {
  const globals = ["window", "document"].map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  try {
    Object.assign(globalThis, {
      window: { devicePixelRatio: 2 },
      document: { documentElement: { dataset: { harborWebos: "" } } },
    });
    const tmdb = "https://image.tmdb.org/t/p/original/poster.jpg";
    const meta = "https://images.metahub.space/poster/large/tt1234567/img";
    assert.equal(bpCardArt(tmdb, 161, 242), tmdb.replace("/original/", "/w185/"));
    assert.equal(bpCardArt(tmdb, 161, 290), tmdb.replace("/original/", "/w300/"));
    assert.equal(bpCardArt(tmdb, 180, 270), tmdb.replace("/original/", "/w300/"));
    assert.equal(bpCardArt(tmdb, 161, 91), tmdb.replace("/original/", "/w300/"));
    assert.equal(bpCardArt(meta, 442, 249), meta.replace("/large/", "/medium/"));
    assert.equal(bpCardArt(tmdb, 442, 249), tmdb.replace("/original/", "/w500/"));
    assert.equal(bpCardArt(tmdb, 442, 663), tmdb.replace("/original/", "/w780/"));
    assert.equal(bpCardArt(meta, 780, 438), meta);
    assert.equal(bpCardArt(meta, 220, 330), meta.replace("/large/", "/small/"));
  } finally {
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("the hero worker accepts public Fanart JPEGs only under the asset path", async () => {
  const load = async () => new Response("data");
  const decode = async () => ({ close() {} }) as ImageBitmap;
  const src = "https://assets.fanart.tv/fanart/title-123.jpg";
  for (const url of [
    src + "?secret=1",
    src.replace("/fanart/", "/other/"),
    src.replace("tv/", "tv.example/"),
  ]) {
    assert.equal(requestPosterBitmap(url, decode, load), undefined);
  }
  const request = requestPosterBitmap(src, decode, load);
  assert.ok(request);
  assert.ok(await request.bitmap());
  request.cancel();
});

test("collection cards can reuse artwork only while the displayed credits and image agree", () => {
  const entry = {
    key: "community:1",
    name: "A|B",
    byline: "Editor",
    source: "community" as const,
    image: "cover.webp?v=1",
    count: 3,
    open: {
      kind: "items" as const,
      name: "A|B",
      byline: "Editor",
      image: null,
      items: [],
      hidden: 0,
    },
  };
  const row = sceneRows([catalog("collections", 1)], new Set(), [], "", () => {})[0];
  const shelf = { w: 324, h: 182, pad: 0, caption: 0 };
  function identity(changes: Partial<typeof entry>) {
    const item = collectionSceneItem(
      { ...entry, ...changes },
      (label, vars) => label.replace("{count}", String(vars?.count)),
      () => {},
    );
    assert.ok(item.paintKey);
    return cardPaintKey(row, item, shelf);
  }
  const original = identity({});
  assert.equal(identity({ open: { ...entry.open, hidden: 3 } }), original);
  for (const change of [
    { name: "New" },
    { byline: "Other" },
    { count: 4 },
    { image: "cover.webp?v=2" },
  ]) {
    assert.notEqual(identity(change), original);
  }
});

test("community collection covers and backdrops decode without user credentials", async () => {
  const base = "https://harborcommunity.site/themes/api/images/";
  const src = base + "collection-covers/artist-list_1.webp?v=123";
  const load: typeof fetch = async (_input, init) => {
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.referrerPolicy, "no-referrer");
    return new Response("data");
  };
  const decode = async () => ({ close() {} }) as ImageBitmap;
  for (const url of [
    src + "#other",
    src + "&key=test",
    src.replace("v=123", "token=123"),
    src.replace(".site/", ".site.example/"),
    src.replace("collection-covers", "other"),
    src.replace("artist-", "../"),
  ]) {
    assert.equal(requestPosterBitmap(url, decode, load), undefined);
  }
  for (const url of [src, src.replace("collection-covers", "collection-bgs")]) {
    const request = requestPosterBitmap(url, decode, load);
    assert.ok(request);
    assert.ok(await request.bitmap());
    request.cancel();
  }
});

test("only known extensionless artwork and anime cover URLs use the bitmap loader", () => {
  const decode = async () => ({ close() {} }) as ImageBitmap;
  const load = async () => new Response("image");
  for (const src of [
    "https://images.metahub.space/poster/medium/tt1234567/img",
    "https://cdn.myanimelist.net/images/anime/123/456.webp",
    "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/test.jpg",
  ]) {
    const request = requestPosterBitmap(src, decode, load);
    assert.ok(request);
    request.cancel();
  }
  assert.equal(
    requestPosterBitmap("https://images.metahub.space/poster/medium/private/img", decode, load),
    undefined,
  );
});
