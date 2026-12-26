import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

// The My Devices page on a TV: a nav bar over two cards whose buttons sit at different heights.
const BOXES: Record<string, [x: number, y: number, w: number, h: number]> = {
  bar: [0, 0, 1920, 110],
  live: [756, 22, 70, 70],
  search: [929, 22, 70, 70],
  cancel: [713, 395, 494, 64],
  forget: [713, 471, 494, 64],
  next: [1288, 547, 127, 64],
};

let dom: JSDOM;
beforeEach(() => {
  dom = new JSDOM(
    `<!doctype html><body><div data-bp-root>
      <nav id="bar" data-bp-top-bar><button id="live"></button><button id="search"></button></nav>
      <main><button id="cancel"></button><button id="forget"></button><button id="next"></button></main>
    </div></body>`,
    { url: "http://localhost/", pretendToBeVisual: true },
  );
  const { window } = dom;
  for (const [id, [x, y, width, height]] of Object.entries(BOXES)) {
    const el = window.document.getElementById(id)!;
    el.setAttribute("data-bp-focusable", "");
    el.getBoundingClientRect = () =>
      ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }) as DOMRect;
  }
  window.document.getElementById("bar")!.removeAttribute("data-bp-focusable");
  for (const name of ["window", "document", "getComputedStyle", "HTMLElement", "Element", "Node"])
    Object.defineProperty(globalThis, name, {
      value: name === "window" ? window : (window as never)[name],
      configurable: true,
      writable: true,
    });
});
afterEach(() => dom.window.close());

const { candidatesFor, measureFocusables, markBpInteracted } =
  await import("../src/views/big-picture/bp-focus-core.ts");

function press(from: string, dir: "left" | "right" | "up" | "down") {
  markBpInteracted();
  const root = dom.window.document.querySelector<HTMLElement>("[data-bp-root]")!;
  const el = dom.window.document.getElementById(from)!;
  return candidatesFor(el, measureFocusables(root), dir).map((c) => c.id);
}

test("Right between cards goes to the next card, never up into the nav", () => {
  assert.deepEqual(press("cancel", "right"), ["next"]);
  assert.deepEqual(press("next", "right"), []);
  assert.equal(press("next", "left")[0], "forget");
  assert.ok(!press("next", "left").some((id) => id === "live" || id === "search"));
});

test("the nav keeps its own sideways moves, and Up still reaches it", () => {
  assert.equal(press("live", "right")[0], "search");
  assert.equal(press("search", "left")[0], "live");
  assert.ok(press("cancel", "up").includes("live"));
});
