import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Script, createContext } from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(path.join(root, "src/views/manga/manga-reader/flipbook.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function makeHarness({ responseStatuses = [200] } = {}) {
  const calls = [];
  const bitmapCalls = [];
  const pdfCalls = [];
  const leafCalls = [];
  let fetchIndex = 0;
  let originals = 0;
  class VendorMain {
    loadPage(index, size, callback) {
      this.fetchAndCacheImage(this.options.pages[index].src).then((bitmap) =>
        this.pageLoaded({ index, size, imageBitmap: bitmap }, callback),
      );
    }
    pageLoaded(page, callback) {
      callback.call(this, page);
    }
    async fetchAndCacheImage() {
      originals++;
      return { from: "original" };
    }
  }
  const module = { exports: {} };
  const window = { FLIPBOOK: { Main: VendorMain }, __TAURI_INTERNALS__: {} };
  const context = createContext({
    window,
    module,
    exports: module.exports,
    console,
    setTimeout,
    URL,
    Blob,
    createImageBitmap: async (blob, options) => {
      bitmapCalls.push({ blob, options });
      return { from: "native-image", size: blob.size, width: 800, height: 1200 };
    },
    require(name) {
      if (name === "./book-leaf-images") {
        return {
          bookLeafLoader: (url) =>
            url.startsWith("http://localhost:1420/__harbor_book_leaf/")
              ? async () => {
                  leafCalls.push(url);
                  return { from: "book-leaf", url };
                }
              : undefined,
        };
      }
      if (name === "./chapter-image-cache") {
        return {
          chapterImageBlob: async (...args) => {
            calls.push(args);
            const status = responseStatuses[Math.min(fetchIndex++, responseStatuses.length - 1)];
            if (status === "decode") throw "read: error decoding response body";
            if (status !== 200) throw new Error(`Image request failed: HTTP ${status}`);
            return new Blob(["bitmap-data"], { type: "image/png" });
          },
        };
      }
      if (name === "@/lib/manga/plugins/adapter") {
        return { pageHeadersFor: () => ({ Referer: "https://batcave.biz/" }) };
      }
      if (name === "./image-request-headers") {
        return {
          isBatcaveImageUrl: (value) => {
            try {
              const address = new URL(value);
              return address.protocol === "https:" && address.hostname === "img.batcave.biz";
            } catch {
              return false;
            }
          },
        };
      }
      if (name === "@/lib/ebook/pdf-flipbook-pages") {
        return {
          isPdfFlipbookPageUrl: (value) => /^harbor-pdf-page:\d+\/\d+$/.test(value),
          loadPdfFlipbookPageBitmap: async (url) => {
            pdfCalls.push(url);
            return { from: "pdf-page", url };
          },
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  new Script(compiled, { filename: "flipbook.transpiled.js" }).runInContext(context);
  return {
    guard: module.exports.guardPageLoaded,
    VendorMain,
    calls,
    bitmapCalls,
    pdfCalls,
    leafCalls,
    get originals() {
      return originals;
    },
  };
}

test("vendor flipbook uses the shared reader image cache for a protected page", async () => {
  const h = makeHarness();
  h.guard();
  h.guard(); // patch is idempotent across remounts
  const vendor = new h.VendorMain();
  vendor.options = { bitmapResizeHeight: 2048, bitmapResizeQuality: "high" };
  const url = "https://img.batcave.biz/img/38567/273703/1234.jpg?s=signed";
  const [a, b] = await Promise.all([
    vendor.fetchAndCacheImage(url),
    vendor.fetchAndCacheImage(url),
  ]);
  assert.equal(a.from, "native-image");
  assert.equal(a, b);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0][0], url);
  assert.equal(h.calls[0][1].Referer, "https://batcave.biz/");
  assert.equal(h.bitmapCalls[0].options.resizeHeight, 2048);
  assert.equal(h.bitmapCalls[0].options.resizeQuality, "high");
  assert.equal(h.originals, 0);
  const other = await vendor.fetchAndCacheImage("https://other-source.example/1.jpg");
  assert.equal(other.from, "original");
  assert.equal(h.originals, 1);
});

test("vendor image cache removes a failed image promise so the same page can retry", async () => {
  const h = makeHarness({ responseStatuses: [403, 200] });
  h.guard();
  const vendor = new h.VendorMain();
  const url = "https://img.batcave.biz/img/38567/273703/5678.jpg?s=signed";
  await assert.rejects(vendor.fetchAndCacheImage(url), /HTTP 403/);
  const bitmap = await vendor.fetchAndCacheImage(url);
  assert.equal(bitmap.from, "native-image");
  assert.equal(h.calls.length, 2);
});

test("PDF flipbook resolves synthetic pages on demand and caches each texture", async () => {
  const h = makeHarness();
  h.guard();
  const vendor = new h.VendorMain();
  const url = "harbor-pdf-page:9/3";
  const [a, b] = await Promise.all([
    vendor.fetchAndCacheImage(url),
    vendor.fetchAndCacheImage(url),
  ]);
  assert.equal(a.from, "pdf-page");
  assert.equal(a, b);
  assert.deepEqual(h.pdfCalls, [url]);
  const next = await vendor.fetchAndCacheImage("harbor-pdf-page:9/4");
  assert.equal(next.from, "pdf-page");
  assert.deepEqual(h.pdfCalls, [url, "harbor-pdf-page:9/4"]);
  assert.equal(h.originals, 0);
  assert.equal(h.calls.length, 0);
  assert.equal(h.bitmapCalls.length, 0);
});

test("mapped book leaves resolve lazily, coalesce requests and do not alter PDF or native image routing", async () => {
  const h = makeHarness();
  h.guard();
  const vendor = new h.VendorMain();
  const url = "http://localhost:1420/__harbor_book_leaf/1/2";
  const [a, b] = await Promise.all([
    vendor.fetchAndCacheImage(url),
    vendor.fetchAndCacheImage(url),
  ]);
  assert.equal(a.from, "book-leaf");
  assert.equal(a, b);
  assert.deepEqual(h.leafCalls, [url]);
  assert.equal(h.originals, 0);
  assert.equal(h.calls.length, 0);
  assert.equal(h.bitmapCalls.length, 0);
  assert.equal(h.pdfCalls.length, 0);
});

test("WebGL page load settles a rejected native response and can retry the same page", async () => {
  const h = makeHarness({ responseStatuses: ["decode", 200] });
  h.guard();
  const vendor = new h.VendorMain();
  const page = { src: "https://img.batcave.biz/img/38567/273703/5678.jpg?s=signed" };
  vendor.options = { viewMode: "webgl", matchProtocol: false, pages: [page] };
  const load = () => new Promise((resolve) => vendor.loadPage(0, 2048, resolve));
  assert.equal(await load(), undefined);
  assert.equal(page.imgLoaded, undefined);
  assert.equal(vendor.imageCache.has(page.src), false);
  const loaded = await load();
  assert.equal(loaded.imageBitmap.from, "native-image");
  assert.equal(page.imgLoaded, true);
  assert.equal(h.calls.length, 2);
});
