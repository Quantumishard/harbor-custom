import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useOptimisticPage } from "../src/views/mobile/manga-remote/use-optimistic-page";
import { spreadAt, visibleSpreadNumbers } from "../src/lib/manga/spread-layout";

test("book remote never flashes the previous spread while a slow turn is being acknowledged", async () => {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost:11471/reader" });
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let now = 0,
    nextId = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  dom.window.setTimeout = ((fn: () => void, ms = 0) => {
    const id = ++nextId;
    timers.set(id, { at: now + ms, fn });
    return id;
  }) as typeof dom.window.setTimeout;
  dom.window.clearTimeout = ((id: number) => timers.delete(id)) as typeof dom.window.clearTimeout;
  const advanceTime = async (ms: number) => {
    now += ms;
    await act(async () => {
      for (const [id, t] of [...timers])
        if (t.at <= now) {
          timers.delete(id);
          t.fn();
        }
    });
  };
  const root = createRoot(dom.window.document.getElementById("root")!);
  const groups = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
  ];
  let action: (dir: "next" | "prev") => void = () => {};
  function Fixture({
    page,
    seq,
    scope,
    connected,
  }: {
    page: number;
    seq: number;
    scope: string;
    connected: boolean;
  }) {
    const p = useOptimisticPage(page, 8, scope, seq, groups, true, connected);
    action = p.advance;
    return <span>{visibleSpreadNumbers(spreadAt(groups, p.displayPage), true, 8).join("-")}</span>;
  }
  const render = (page: number, seq: number, scope = "chapter/book", connected = true) =>
    act(async () =>
      root.render(<Fixture page={page} seq={seq} scope={scope} connected={connected} />),
    );
  const label = () => dom.window.document.querySelector("span")?.textContent;
  try {
    await render(0, 1);
    assert.equal(label(), "2-1");
    await act(async () => action("next"));
    assert.equal(label(), "4-3");
    await render(0, 2); // unrelated upscale/zoom snapshot
    await advanceTime(701);
    assert.equal(label(), "4-3");
    await advanceTime(300);
    assert.equal(label(), "4-3");
    await render(2, 3);
    assert.equal(label(), "4-3");
    await advanceTime(3000);
    assert.equal(label(), "4-3");

    // A second turn can be queued before the first reaches the host.
    await act(async () => {
      action("next");
      action("next");
    });
    assert.equal(label(), "8-7");
    await advanceTime(2200);
    await render(4, 4);
    assert.equal(label(), "8-7");
    await advanceTime(1000);
    assert.equal(label(), "8-7");
    await render(6, 5);
    assert.equal(label(), "8-7");

    // Failed command rolls back after a bounded delay; a new chapter or
    // disconnect cancels immediately and cannot carry over a prediction.
    await act(async () => action("prev"));
    assert.equal(label(), "6-5");
    await advanceTime(2499);
    assert.equal(label(), "6-5");
    await advanceTime(1);
    assert.equal(label(), "8-7");
    await act(async () => action("prev"));
    await render(0, 6, "other/book");
    assert.equal(label(), "2-1");
    await act(async () => action("next"));
    await render(0, 6, "other/book", false);
    assert.equal(label(), "2-1");
  } finally {
    await act(async () => root.unmount());
    Object.assign(globalThis, prior);
    dom.window.close();
  }
});
