import assert from "node:assert/strict";
import test from "node:test";
import { collageBackdrop, retryCollageBackdrop } from "../src/lib/image-rung";

test("small collages use a thumbnail and retry its original URL only once", () => {
  const image = { src: collageBackdrop("tt123") } as HTMLImageElement;
  assert.match(image.src, /background\/small\/tt123\/img$/);
  retryCollageBackdrop(image);
  assert.equal(image.src, collageBackdrop("tt123", 640));
  assert.match(image.src, /background\/medium\//);
  retryCollageBackdrop(image);
  assert.equal(image.src, collageBackdrop("tt123", 640));
});

test("LG collages use the app raster size even on a high-density panel", () => {
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  try {
    Object.assign(globalThis, {
      devicePixelRatio: 2,
      document: { documentElement: { dataset: {} } },
    });
    assert.match(collageBackdrop("tt123"), /background\/medium\//);
    document.documentElement.dataset.harborWebos = "";
    assert.match(collageBackdrop("tt123"), /background\/small\//);
    assert.match(collageBackdrop("tt123", 640), /background\/medium\//);
  } finally {
    for (const key of ["devicePixelRatio", "document"]) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
