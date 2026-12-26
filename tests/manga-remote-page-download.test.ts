import assert from "node:assert/strict";
import test from "node:test";
import {
  downloadablePageNumbers,
  fetchPageDownload,
  savePageDownload,
  readPageDownloadDestination,
  writePageDownloadDestination,
  pageDownloadRequestId,
} from "../src/views/mobile/manga-remote/page-download";
import { JSDOM } from "jsdom";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF1sAAAAASUVORK5CYII=",
  "base64",
);

test("single page and RTL spread downloads select only valid original page numbers", () => {
  const urls = ["/one", "/two", "/three", ""];
  assert.deepEqual(downloadablePageNumbers(urls, 1), [2]);
  assert.deepEqual(downloadablePageNumbers(urls, 1, [3, 2]), [3, 2]);
  assert.deepEqual(downloadablePageNumbers(urls, 1, [3, 3, 0, 4, 7]), [3]);
  assert.deepEqual(downloadablePageNumbers(urls, 4), []);
});

test("downloads exactly one original image, uses the actual raster extension and sanitizes the filename", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(png, { headers: { "content-type": "application/octet-stream" } });
  };
  try {
    const page = await fetchPageDownload("https://example.test/page.jpg", "A/B", "Ch: 7", 2);
    assert.deepEqual(calls, ["/manga-img?u=https%3A%2F%2Fexample.test%2Fpage.jpg"]);
    assert.equal(page.filename, "A_B - Ch_ 7 - Page 002.png");
    assert.equal(page.blob.type, "image/png");
    assert.deepEqual(Buffer.from(await page.blob.arrayBuffer()), png);
    await fetchPageDownload("/manga-original/fixture", "A", "7", 1);
    assert.equal(calls[1], "/manga-original/fixture");
    globalThis.fetch = async () => new Response("<html>invalid image</html>");
    await assert.rejects(fetchPageDownload("/bad", "A", "7", 1), /Invalid manga image/);
    globalThis.fetch = async () => new Response("missing", { status: 404 });
    await assert.rejects(fetchPageDownload("/missing", "A", "7", 1), /Page unavailable/);
  } finally {
    globalThis.fetch = original;
  }
});

test("the phone browser receives a single attachment with a meaningful filename", () => {
  const dom = new JSDOM("<body></body>");
  const prior = { document: globalThis.document, window: globalThis.window };
  const clicked: string[] = [];
  Object.assign(globalThis, { document: dom.window.document, window: dom.window });
  dom.window.HTMLAnchorElement.prototype.click = function () {
    clicked.push(this.download);
  };
  const timers: (() => void)[] = [];
  dom.window.setTimeout = ((callback: () => void) => {
    timers.push(callback);
    return 1;
  }) as typeof dom.window.setTimeout;
  try {
    savePageDownload({ filename: "Page 002.png", blob: new Blob([png], { type: "image/png" }) });
    assert.deepEqual(clicked, ["Page 002.png"]);
    assert.equal(dom.window.document.querySelectorAll("a").length, 0);
    assert.equal(timers.length, 1);
    timers[0]();
  } finally {
    Object.assign(globalThis, prior);
    dom.window.close();
  }
});

test("the remembered destination survives a new reader and can be cleared", () => {
  const dom = new JSDOM("", { url: "http://localhost:11471/reader" });
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: dom.window.localStorage,
  });
  try {
    assert.equal(readPageDownloadDestination(), null);
    writePageDownloadDestination("phone");
    assert.equal(readPageDownloadDestination(), "phone");
    writePageDownloadDestination("pc");
    assert.equal(readPageDownloadDestination(), "pc");
    writePageDownloadDestination(null);
    assert.equal(readPageDownloadDestination(), null);
    assert.match(pageDownloadRequestId(), /^[a-f0-9]{32}$/);
    assert.notEqual(pageDownloadRequestId(), pageDownloadRequestId());
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
    dom.window.close();
  }
});
