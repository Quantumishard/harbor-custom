import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ProxiedImg } from "../src/views/mobile/manga-read/proxied-img";
import { createBookLiveImages } from "../src/views/manga/manga-reader/book-live-images";

test("a phone page retains its original until a live upgrade decodes; stale and failed results cannot replace it", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost:11471/reader" });
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    Image: globalThis.Image,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  const jobs = new Map<string, { resolve: () => void; reject: () => void }>();
  class FakeImage {
    src = "";
    naturalWidth = 480;
    decode() {
      return new Promise<void>((resolve, reject) =>
        jobs.set(this.src, { resolve, reject: () => reject(new Error("unavailable")) }),
      );
    }
  }
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Image: FakeImage,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = createRoot(dom.window.document.getElementById("root")!);
  const image = () => dom.window.document.querySelector("img")!;
  const render = (url: string, enhancedUrl?: string | null) =>
    act(async () => root.render(<ProxiedImg url={url} enhancedUrl={enhancedUrl} />));
  try {
    await render("/original-1.png");
    const original = image();
    assert.equal(original.getAttribute("src"), "/original-1.png");
    Object.defineProperty(original, "naturalWidth", { value: 240, configurable: true });
    await act(async () => original.dispatchEvent(new dom.window.Event("load")));
    assert.equal(original.getAttribute("width"), "240");
    await render("/original-1.png", "/manga-upscaled/fast");
    assert.equal(image(), original);
    assert.equal(image().getAttribute("src"), "/original-1.png");
    await act(async () => jobs.get("/manga-upscaled/fast")!.resolve());
    assert.equal(image().getAttribute("src"), "/manga-upscaled/fast");
    assert.equal(image().getAttribute("width"), "240");
    await render("/original-1.png", "/manga-upscaled/best");
    assert.equal(image().getAttribute("src"), "/manga-upscaled/fast");
    await act(async () => jobs.get("/manga-upscaled/best")!.reject());
    assert.equal(image().getAttribute("src"), "/manga-upscaled/fast");
    await render("/original-1.png", "/manga-upscaled/stale");
    await render("/original-2.png");
    await act(async () => jobs.get("/manga-upscaled/stale")!.resolve());
    assert.equal(image().getAttribute("src"), "/original-2.png");
  } finally {
    await act(async () => root.unmount());
    Object.assign(globalThis, prior);
    dom.window.close();
  }
});

test("book live images update decoded WebGL textures in place, preserve their crop, and restore originals on removal", async () => {
  const original = { width: 240, height: 360 };
  const texture = {
    image: original as unknown,
    needsUpdate: false,
    repeat: { x: 0.5 },
    offset: { x: 0.5 },
  };
  const material = { map: texture };
  const materials = [{}, {}, {}, {}, material, {}];
  const book = {
    options: { pages: [{ src: "/original.png" }] },
    Book: {
      pages: [{ indexF: 0, sizeFront: 2048, cube: { material: materials } }],
      needsUpdate: false,
    },
    page: 7,
    zoom: 2,
  };
  const jobs = new Map<string, (bitmap: ImageBitmap) => void>();
  const closed: string[] = [];
  const make = (name: string) =>
    ({ width: 480, height: 720, close: () => closed.push(name) }) as ImageBitmap;
  const live = createBookLiveImages((url) => new Promise((resolve) => jobs.set(url, resolve)));
  const tick = (url: string | null) => live.tick(book, ["/original.png"], [url]);
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  tick("/fast");
  await settle();
  assert.equal(texture.image, original);
  const fast = make("fast");
  jobs.get("/fast")!(fast);
  await settle();
  tick("/fast");
  assert.equal(texture.image, fast);
  assert.equal(texture.needsUpdate, true);
  assert.equal(book.Book.needsUpdate, true);
  assert.equal(texture.offset.x, 0.5);
  assert.equal(texture.repeat.x, 0.5);
  assert.equal(book.page, 7);
  assert.equal(book.zoom, 2);
  tick("/best");
  await settle();
  assert.equal(texture.image, fast);
  const best = make("best");
  jobs.get("/best")!(best);
  await settle();
  tick("/best");
  assert.equal(texture.image, best);
  assert.deepEqual(closed, ["fast"]);
  tick(null);
  assert.equal(texture.image, original);
  assert.deepEqual(closed, ["fast", "best"]);
  live.dispose();
});

test("book prepares future leaf images before sheet allocation and retains them when turning", async () => {
  const pages = ["/p1", "/p2", "/p3"],
    overrides = ["/fast1", "/fast2", "/fast3"];
  const loads: string[] = [],
    closed: string[] = [];
  const images = new Map<string, ImageBitmap>();
  const live = createBookLiveImages(async (url) => {
    loads.push(url);
    const bitmap = { width: 512, height: 640, close: () => closed.push(url) } as ImageBitmap;
    images.set(url, bitmap);
    return bitmap;
  });
  live.tick(null, pages, overrides);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(loads, overrides);
  const original = { width: 256, height: 320 };
  const texture = { image: original as unknown, needsUpdate: false };
  const sheet = {
    indexF: 1,
    sizeFront: 2048,
    cube: { material: [{}, {}, {}, {}, { map: texture }, {}] },
  };
  const book = {
    options: { pages: pages.map((src) => ({ src })) },
    Book: { pages: [sheet], needsUpdate: false },
  };
  live.tick(book, pages, overrides);
  assert.equal(texture.image, images.get("/fast2"));
  assert.equal(loads.length, 3);
  assert.deepEqual(closed, []);
  // Recycling a sheet must not wait for a new asynchronous decode.
  sheet.indexF = 2;
  texture.image = original;
  live.tick(book, pages, [null, "/fast2", "/fast3"]);
  assert.equal(texture.image, images.get("/fast3"));
  assert.deepEqual(closed, ["/fast1"]);
  live.dispose();
  assert.equal(texture.image, original);
  assert.equal(closed.length, 3);
});
