import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { useReaderFullscreen } from "../src/views/mobile/manga-read/hooks/use-reader-fullscreen";

async function run(
  mode: "native" | "reject" | "unsupported",
  fn: (h: {
    button: HTMLButtonElement;
    root: HTMLElement;
    doc: Document;
    externalExit: () => void;
    render: (enabled: boolean) => Promise<void>;
  }) => Promise<void>,
) {
  const dom = new JSDOM("<div id='root'></div>");
  const doc = dom.window.document;
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, { window: dom.window, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
  let native: Element | null = null;
  Object.defineProperty(doc, "fullscreenElement", { get: () => native });
  function externalExit() {
    native = null;
    doc.dispatchEvent(new dom.window.Event("fullscreenchange"));
  }
  if (mode !== "unsupported") {
    Object.defineProperty(doc.documentElement, "requestFullscreen", {
      value: async () => {
        if (mode === "reject") throw new Error("Fullscreen denied");
        native = doc.documentElement;
        doc.dispatchEvent(new dom.window.Event("fullscreenchange"));
      },
    });
    Object.defineProperty(doc, "exitFullscreen", { value: async () => externalExit() });
  }
  function Fixture({ enabled }: { enabled: boolean }) {
    const [hidden, setHidden] = useState(false);
    const { fullscreen, toggleFullscreen } = useReaderFullscreen(enabled, setHidden);
    return (
      <div data-fullscreen={fullscreen} data-hidden={hidden}>
        <button onClick={toggleFullscreen}>Toggle</button>
        <img src="/manga-upscaled/fixture" />
      </div>
    );
  }
  const root = createRoot(doc.getElementById("root")!);
  const render = (enabled: boolean) => act(async () => root.render(<Fixture enabled={enabled} />));
  try {
    await render(true);
    await fn({
      button: doc.querySelector("button")!,
      root: doc.querySelector("[data-fullscreen]")!,
      doc,
      externalExit,
      render,
    });
  } finally {
    await act(async () => root.unmount());
    assert.equal(native, null);
    Object.assign(globalThis, prior);
    dom.window.close();
  }
}

for (const mode of ["native", "reject", "unsupported"] as const) {
  test(`fullscreen ${mode}: hides chrome, retains content, restores on exit`, async () => {
    await run(mode, async ({ button, root, doc }) => {
      const img = root.querySelector("img");
      await act(async () => button.click());
      assert.equal(root.dataset.fullscreen, "true");
      assert.equal(root.dataset.hidden, "true");
      assert.equal(Boolean(doc.fullscreenElement), mode === "native");
      assert.equal(root.querySelector("img"), img);
      await act(async () => button.click());
      assert.equal(root.dataset.fullscreen, "false");
      assert.equal(root.dataset.hidden, "false");
      assert.equal(doc.fullscreenElement, null);
      assert.equal(root.querySelector("img"), img);
    });
  });
}
test("external native exit and reader closure restore controls", async () => {
  await run("native", async ({ button, root, doc, externalExit, render }) => {
    await act(async () => button.click());
    await act(async () => externalExit());
    assert.equal(root.dataset.fullscreen, "false");
    assert.equal(root.dataset.hidden, "false");
    await act(async () => button.click());
    await render(false);
    assert.equal(root.dataset.fullscreen, "false");
    assert.equal(doc.fullscreenElement, null);
  });
});
