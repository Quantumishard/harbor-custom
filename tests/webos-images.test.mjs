import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { watchRemovedImages } from "../src/lib/webos-images";

test("webOS releases unstarted artwork on a removed page or a recycled tile", async () => {
  const { window } = new JSDOM(`
    <main><section><img loading="lazy" src="episode"><img loading="lazy" src="cast" srcset="large 2x"></section>
    <img loading="lazy" src="tile"></main>`);
  const root = window.document.querySelector("main");
  const images = [...root.querySelectorAll("img")];
  const stop = watchRemovedImages(root);
  root.replaceChildren();
  await Promise.resolve();
  for (const image of images) {
    assert.equal(image.hasAttribute("src"), false);
    assert.equal(image.hasAttribute("srcset"), false);
  }
  stop();
  window.close();
});

test("moved, parked, eager and completed images keep their sources", async () => {
  const { window } = new JSDOM(`
    <main><section><img loading="lazy" src="moved"><img loading="lazy" src="done">
    <img src="eager"></section><aside hidden><img loading="lazy" src="parked"></aside></main>`);
  const root = window.document.querySelector("main");
  const images = [...root.querySelectorAll("img")];
  Object.defineProperty(images[1], "complete", { value: true });
  const stop = watchRemovedImages(root);
  root.querySelector("section").remove();
  root.append(images[0]);
  await Promise.resolve();
  stop();
  root.replaceChildren();
  await Promise.resolve();
  assert.deepEqual(
    images.map((image) => image.getAttribute("src")),
    ["moved", "done", "eager", "parked"],
  );
  window.close();
});
