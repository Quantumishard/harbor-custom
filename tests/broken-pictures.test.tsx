import assert from "node:assert/strict";
import test from "node:test";
import { act, renderElement } from "./helpers/picker-dom.tsx";

const { markBrokenPictures } = await import("@/lib/broken-pictures");

const tell = (picture: Element, what: "error" | "load") =>
  act(() => void picture.dispatchEvent(new window.Event(what)));

test("a picture that did not come is marked until one does", async (t) => {
  markBrokenPictures(document);
  let failed = 0;
  const { unmount } = await renderElement(
    <img alt="" src="https://pictures.test/1.jpg" onError={() => (failed += 1)} />,
  );
  t.after(unmount);
  const picture = document.querySelector("img")!;
  assert.equal(picture.hasAttribute("data-broken"), false);

  await tell(picture, "error");
  assert.equal(picture.hasAttribute("data-broken"), true);
  assert.equal(failed, 1);

  await tell(picture, "load");
  assert.equal(picture.hasAttribute("data-broken"), false);
});

test("only pictures are marked", async (t) => {
  markBrokenPictures(document);
  const { unmount } = await renderElement(<video />);
  t.after(unmount);
  const video = document.querySelector("video")!;
  await tell(video, "error");
  assert.equal(video.hasAttribute("data-broken"), false);
});

test("a picture that did not come is asked for again when the line is back", async (t) => {
  markBrokenPictures(document);
  const { unmount } = await renderElement(
    <>
      <img alt="" src="https://pictures.test/gone.jpg" />
      <img alt="" src="https://pictures.test/there.jpg" />
    </>,
  );
  t.after(unmount);
  const [gone, there] = document.querySelectorAll("img");
  await tell(gone, "error");
  await tell(there, "load");

  // A browser asks whenever the address is set, also when it is the same one.
  const asked = new window.MutationObserver(() => {});
  asked.observe(document, { subtree: true, attributeFilter: ["src"] });
  window.dispatchEvent(new window.Event("online"));
  const pictures = new Set(asked.takeRecords().map((record) => record.target));
  assert.ok(pictures.has(gone));
  assert.equal(pictures.size, 1);
  assert.equal(gone.src, "https://pictures.test/gone.jpg");
});
