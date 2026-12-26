import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { useReaderChrome } from "../src/views/manga/manga-reader/hooks/use-reader-chrome";
import { consumeBack, hasBackHandlers } from "../src/lib/back-intercept";
import { ReaderBar } from "../src/views/manga/manga-reader/reader-bar";

function Fixture() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { chromeOpen, showChrome } = useReaderChrome(menuOpen);
  const noop = () => {};
  return (
    <div data-shown={chromeOpen} onTouchMove={showChrome}>
      <ReaderBar
        visible={chromeOpen}
        chapters={[
          { id: "a", chapter: "1", title: "" },
          { id: "b", chapter: "2", title: "" },
        ]}
        index={0}
        onJumpChapter={noop}
        onChapterMenuOpenChange={setMenuOpen}
        fullscreen={false}
        onToggleFullscreen={noop}
        onOpenSettings={noop}
        onExit={noop}
        onOpenDetail={noop}
        nightReading={false}
        onToggleNightReading={noop}
      />
    </div>
  );
}

test("the reader bars stay up while the chapter list is open", async (t) => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  const { window } = dom;
  const { document: doc } = window;
  const raf = (fn: FrameRequestCallback) => Number(setTimeout(() => fn(0), 0));
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const values: Record<string, unknown> = {
    window,
    document: doc,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    requestAnimationFrame: raf,
    cancelAnimationFrame: clearTimeout,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const prior = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  window.setTimeout = globalThis.setTimeout as typeof window.setTimeout;
  window.clearTimeout = globalThis.clearTimeout as typeof window.clearTimeout;

  const root = createRoot(doc.getElementById("root")!);
  const shown = () => doc.querySelector("[data-shown]")!.getAttribute("data-shown") === "true";
  const wait = (ms: number) => act(async () => t.mock.timers.tick(ms));
  try {
    await act(async () => root.render(<Fixture />));
    assert.equal(shown(), true);
    assert.ok(doc.querySelector('[aria-label="Control from your phone"]'));

    await wait(2000);
    await act(async () =>
      doc
        .querySelector("[data-manga-reader-bar]")!
        .dispatchEvent(new window.Event("touchmove", { bubbles: true })),
    );
    await wait(2000);
    assert.equal(shown(), true, "a touch on the bars counts as activity");

    await act(async () =>
      doc.querySelector<HTMLButtonElement>("[data-manga-reader-chapters] > button")!.click(),
    );
    await wait(60_000);
    assert.ok(doc.querySelector("[data-manga-reader-chapter-menu]"));
    assert.equal(shown(), true, "an open chapter list keeps the bars up");

    await act(async () => {
      doc.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
    });
    assert.equal(doc.querySelector("[data-manga-reader-chapter-menu]"), null);
    assert.equal(shown(), true);
    await wait(2700);
    assert.equal(shown(), false, "the bars hide again after the list closes");

    assert.equal(hasBackHandlers(), false);
    await act(async () =>
      doc.querySelector<HTMLButtonElement>("[data-manga-reader-chapters] > button")!.click(),
    );
    await act(async () => assert.equal(consumeBack(), true));
    assert.equal(doc.querySelector("[data-manga-reader-chapter-menu]"), null, "Back closes it");
    assert.equal(hasBackHandlers(), false);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    window.close();
  }
});
