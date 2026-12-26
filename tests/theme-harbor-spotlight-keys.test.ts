// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { JSDOM } from "jsdom";

// The shell's own focus engine on a picks row as Harbor draws it: the real spotlight card (one
// stop, two mouse-only buttons), then poster cards, then another row. JSDOM has no layout, so
// every element gets the box it has on a 1920 wide page (cell 170 px, spotlight 3 cells + 2 gaps,
// as tall as the poster cards with their captions).
const dom = new JSDOM(
  `<main>
    <div data-row="picks">
      <div id="slot"></div>
      <button id="pick2" type="button">Pick 2</button>
      <button id="pick3" type="button">Pick 3</button>
    </div>
    <div data-row="next">
      <button id="below1" type="button">Below 1</button>
      <button id="below2" type="button">Below 2</button>
    </div>
  </main>`,
  { url: "http://localhost/", pretendToBeVisual: true },
);
const w = dom.window;
Object.assign(globalThis, {
  window: w,
  document: w.document,
  HTMLElement: w.HTMLElement,
  Element: w.Element,
  Node: w.Node,
  Event: w.Event,
  KeyboardEvent: w.KeyboardEvent,
  MouseEvent: w.MouseEvent,
  localStorage: w.localStorage,
  getComputedStyle: w.getComputedStyle.bind(w),
  requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  IS_REACT_ACT_ENVIRONMENT: true,
});

type Box = [number, number, number, number];
const BOXES: Record<string, Box> = {
  spot: [48, 600, 550, 315],
  start: [72, 850, 150, 40],
  save: [232, 850, 40, 40],
  pick2: [618, 600, 170, 315],
  pick3: [808, 600, 170, 315],
  below1: [48, 980, 170, 315],
  below2: [238, 980, 170, 315],
};
function nameOf(el: HTMLElement): string {
  if (el.hasAttribute("data-harbor-spotlight")) return "spot";
  const card = el.closest("[data-harbor-spotlight]");
  if (card && el.tagName === "BUTTON")
    return el === card.querySelector("button") ? "start" : "save";
  return el.id;
}
const rect = (el: HTMLElement) => {
  const [left, top, width, height] = BOXES[nameOf(el)] ?? [0, 0, 0, 0];
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
};
w.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
  return rect(this) as DOMRect;
};
w.HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
  return (BOXES[nameOf(this)] ? [rect(this)] : []) as unknown as DOMRectList;
};
w.HTMLElement.prototype.scrollIntoView = () => {};
Object.defineProperty(w, "innerWidth", { value: 1920, configurable: true });
Object.defineProperty(w, "innerHeight", { value: 1080, configurable: true });

// React DOM and the engine read the page when they load, so they come after it.
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { moveFocus } = await import("../src/lib/keyboard-navigation.ts");
const { spotlightModule } = await import("./helpers/harbor-spotlight.ts");

const { HarborSpotlightCard } = spotlightModule({ opened: [], saved: [], menus: [] });
const root = createRoot(w.document.getElementById("slot") as HTMLElement);
await React.act(async () => {
  root.render(
    React.createElement(HarborSpotlightCard, {
      meta: { id: "mal:1", type: "series", name: "Frieren", poster: "poster.jpg" },
    }),
  );
});

const spot = () => w.document.querySelector("[data-harbor-spotlight]") as HTMLElement;
const el = (id: string) => w.document.getElementById(id) as HTMLElement;
const active = () => {
  const now = w.document.activeElement as HTMLElement | null;
  return now ? nameOf(now) : "";
};

test("the real card is one stop with two buttons that are not stops", () => {
  assert.ok(spot());
  assert.equal(spot().querySelectorAll("button").length, 2);
});

test("Right from the spotlight reaches the second pick, Left comes back", () => {
  spot().focus();
  assert.equal(active(), "spot");
  moveFocus("right");
  assert.equal(active(), "pick2");
  moveFocus("left");
  assert.equal(active(), "spot");
});

test("the spotlight's buttons are never reached by arrows", () => {
  el("pick3").focus();
  for (const dir of ["left", "left", "left", "right", "right"] as const) {
    moveFocus(dir);
    assert.notEqual(active(), "start");
    assert.notEqual(active(), "save");
  }
});

test("Down from the spotlight leaves the row", () => {
  spot().focus();
  moveFocus("down");
  assert.match(active(), /^below/);
});
