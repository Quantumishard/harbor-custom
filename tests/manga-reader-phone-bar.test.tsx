import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { ReaderBar } from "../src/views/manga/manga-reader/reader-bar";

test("the reader on a phone does not offer to continue on a phone", () => {
  const { window } = new JSDOM("", { url: "http://localhost/?mobile=1" });
  const prior = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value: window, configurable: true });
  const noop = () => {};
  try {
    const html = renderToStaticMarkup(
      <ReaderBar
        visible
        chapters={[{ id: "a", chapter: "1", title: "" }]}
        index={0}
        onJumpChapter={noop}
        fullscreen={false}
        onToggleFullscreen={noop}
        onOpenSettings={noop}
        onExit={noop}
        onOpenDetail={noop}
        nightReading={false}
        onToggleNightReading={noop}
      />,
    );
    assert.match(html, /aria-label="Reader settings"/);
    assert.doesNotMatch(html, /Control from your phone/);
  } finally {
    if (prior) Object.defineProperty(globalThis, "window", prior);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
