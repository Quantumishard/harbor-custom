import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { JSDOM } from "jsdom";

type Rect = { x: number; y: number; width: number; height: number };
type Flight = { el: HTMLElement; frames: { transform: string }[]; onfinish: (() => void) | null };

let dom: JSDOM;
let flights: Flight[];
let reduced: boolean;
const saved = { ...Object.getOwnPropertyDescriptors(globalThis) };

function place(el: Element, r: Rect) {
  el.getBoundingClientRect = () =>
    ({ ...r, left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height }) as DOMRect;
}

beforeEach(() => {
  dom = new JSDOM(
    `<!doctype html><body>
      <div data-bp-top-bar><svg id="mark" viewBox="0 0 48 48" data-boot-dock="mark"></svg></div>
      <svg id="still" viewBox="0 0 700 642.88"></svg>
      <div id="harbor-boot"></div></body>`,
    { url: "http://localhost/" },
  );
  flights = [];
  reduced = false;
  const { window } = dom;
  Object.assign(window, { innerWidth: 1920, innerHeight: 1080 });
  window.matchMedia = () => ({ matches: reduced }) as MediaQueryList;
  window.HTMLElement.prototype.animate = function (this: HTMLElement, frames: never) {
    const flight: Flight = { el: this, frames, onfinish: null };
    flights.push(flight);
    return flight as unknown as Animation;
  };
  for (const [name, value] of Object.entries({
    window,
    document: window.document,
    localStorage: window.localStorage,
    getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: (fn: () => void) => fn(),
  }))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  place(byId("mark"), { x: 110, y: 40, width: 48, height: 48 });
  place(byId("still"), { x: 860, y: 392, width: 200, height: 200 });
});

afterEach(() => {
  for (const name of ["window", "document", "localStorage", "getComputedStyle"]) {
    if (saved[name]) Object.defineProperty(globalThis, name, saved[name]);
    else Reflect.deleteProperty(globalThis, name);
  }
  dom.window.close();
});

const byId = (id: string) => dom.window.document.getElementById(id)!;
const copies = () => dom.window.document.querySelectorAll(".tv-dock-copy").length;
const { dockTvMark, leaveWebOsSplash } = await import("../src/lib/boot-splash/tv-dock.ts");
const dock = () => dockTvMark(byId("still") as unknown as SVGSVGElement);

test("the intro's logo flies into the top bar's, which shows once it has landed", async () => {
  assert.equal(dock(), true);
  assert.equal(byId("mark").hasAttribute("data-boot-hidden"), true);
  assert.equal(byId("still").style.visibility, "hidden");
  assert.equal(copies(), 1);
  // 200 px wide drawn in the middle of its box, onto a 48 px mark: moved and shrunk to it.
  const [, x, y, scale] = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(
    flights[0].frames[1].transform,
  )!;
  assert.ok(Math.abs(Number(scale) - 48 / 200) < 0.001);
  assert.ok(Math.abs(Number(x) - (110 - 860)) < 0.5);
  assert.ok(Number(y) < 0);
  flights[0].onfinish!();
  assert.equal(byId("mark").hasAttribute("data-boot-hidden"), false);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(copies(), 0);
});

test("a flight whose end is never reported still gives the logo back", async () => {
  dock();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(byId("mark").hasAttribute("data-boot-hidden"), false);
  assert.equal(copies(), 0);
});

const reasons: Record<string, () => void> = {
  "the animation is switched off": () =>
    dom.window.localStorage.setItem("harbor.launch-animation.v1", "off"),
  "motion is reduced": () => {
    reduced = true;
  },
  "a dialog is open": () => {
    dom.window.document.body.insertAdjacentHTML("beforeend", "<div data-bp-dialog></div>");
  },
  "the profile picker is open": () => {
    dom.window.document.body.insertAdjacentHTML("beforeend", "<i data-bp-who-tile></i>");
  },
  "the bar shows a custom logo": () => byId("mark").removeAttribute("data-boot-dock"),
  "the bar is scrolled away": () => place(byId("mark"), { x: 110, y: -60, width: 48, height: 48 }),
};
for (const [why, arrange] of Object.entries(reasons)) {
  test(`nothing flies when ${why}`, () => {
    arrange();
    assert.equal(dock(), false);
    assert.equal(byId("still").style.visibility, "");
    let dismissed = 0;
    leaveWebOsSplash(() => dismissed++);
    assert.equal(dismissed, 1, "the start screen fades instead");
    assert.equal(copies(), 0);
    assert.equal(byId("mark").hasAttribute("data-boot-hidden"), false);
  });
}

test("a start screen that is still arriving, or already gone, just fades", () => {
  let dismissed = 0;
  leaveWebOsSplash(() => dismissed++);
  byId("harbor-boot").remove();
  leaveWebOsSplash(() => dismissed++);
  assert.equal(dismissed, 2);
  assert.equal(copies(), 0);
});
