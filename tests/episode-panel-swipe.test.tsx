import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act } from "react";

const dom = new JSDOM("<!doctype html><div id=root></div>", {
  url: "http://localhost/?mobile-preview=1",
  pretendToBeVisual: true,
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  Element: dom.window.Element,
  HTMLElement: dom.window.HTMLElement,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { settlesOpen, usePanelSwipe } =
  await import("../src/components/player/episode-panel/use-panel-swipe.ts");

function Harness({ initial }: { initial: boolean }) {
  const [open, setOpen] = React.useState(initial);
  const panel = React.useRef<HTMLElement>(null);
  const scrim = React.useRef<HTMLButtonElement>(null);
  const handle = React.useRef<HTMLButtonElement>(null);
  usePanelSwipe({
    panel,
    scrim,
    handle,
    side: "right",
    open,
    handleVisible: !open,
    onOpen: () => setOpen(true),
    onClose: () => setOpen(false),
  });
  return (
    <>
      <button ref={handle} id="handle" />
      <button ref={scrim} />
      <aside ref={panel} id="panel" data-open={open}>
        <p id="body" />
        <input id="input" />
      </aside>
    </>
  );
}

async function mount(initial: boolean) {
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<Harness initial={initial} />));
  const panel = document.getElementById("panel")!;
  Object.defineProperty(panel, "offsetWidth", { value: 390 });
  const isOpen = () => panel.dataset.open === "true";
  async function swipe(from: string, points: [x: number, y: number, t: number][]) {
    const target = document.getElementById(from)!;
    const fire = (type: string, x: number, y: number, t: number) => {
      const event = new dom.window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        touches: { value: type === "touchend" ? [] : [{ clientX: x, clientY: y }] },
        timeStamp: { value: t },
      });
      target.dispatchEvent(event);
      return event;
    };
    await act(async () => {
      fire("touchstart", ...points[0]);
      for (const point of points.slice(1)) fire("touchmove", ...point);
    });
    const translate = panel.style.translate;
    await act(async () => void fire("touchend", ...points.at(-1)!));
    return translate;
  }
  return { swipe, isOpen, unmount: () => act(async () => root.unmount()) };
}

test("the panel follows a pull on its handle and opens", async () => {
  const view = await mount(false);
  const during = await view.swipe("handle", [
    [380, 400, 0],
    [330, 402, 40],
    [185, 404, 120],
  ]);
  assert.equal(during, "50% 0");
  assert.equal(view.isOpen(), true);
  await view.unmount();
});

test("a slow short pull, a vertical drag and a pull elsewhere leave it closed", async () => {
  const view = await mount(false);
  await view.swipe("handle", [
    [380, 400, 0],
    [360, 400, 300],
    [340, 400, 700],
  ]);
  assert.equal(view.isOpen(), false);
  await view.swipe("handle", [
    [380, 400, 0],
    [370, 300, 40],
    [100, 200, 90],
  ]);
  assert.equal(view.isOpen(), false);
  await view.swipe("body", [
    [380, 400, 0],
    [100, 400, 90],
  ]);
  assert.equal(view.isOpen(), false);
  await view.unmount();
});

test("an open panel is pushed back with a swipe, but not from a text field", async () => {
  const view = await mount(true);
  const away: [number, number, number][] = [
    [100, 400, 0],
    [160, 400, 40],
    [330, 400, 120],
  ];
  await view.swipe("input", away);
  assert.equal(view.isOpen(), true);
  await view.swipe("body", away);
  assert.equal(view.isOpen(), false);
  await view.unmount();
});

test("a flick decides by direction and a resting finger by distance", () => {
  assert.equal(settlesOpen(0.2, 0.9), true);
  assert.equal(settlesOpen(0.8, -0.9), false);
  assert.equal(settlesOpen(0.6, 0), true);
  assert.equal(settlesOpen(0.4, 0), false);
});
