// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { beforeEach, mock } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import ts from "typescript";
import * as dismiss from "../src/lib/hover-preview/dismiss-listeners.ts";
import * as timing from "../src/lib/hover-preview/timing.ts";

const { window } = new JSDOM(
  "<!doctype html><html><body><div id=app></div><button id=a>a</button><button id=b>b</button></body></html>",
  { url: "http://localhost/", pretendToBeVisual: true },
);
Object.assign(globalThis, {
  window,
  document: window.document,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  Node: window.Node,
  Event: window.Event,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  IS_REACT_ACT_ENVIRONMENT: true,
});
window.HTMLElement.prototype.scrollIntoView = () => {};
window.HTMLElement.prototype.getBoundingClientRect = () =>
  ({ left: 0, top: 0, right: 100, bottom: 150, width: 100, height: 150 }) as DOMRect;

const { createRoot } = await import("react-dom/client");
const { moveFocus, useKeyboardNavigation } = await import("../src/lib/keyboard-navigation.ts");
function Navigation() {
  useKeyboardNavigation({ enabled: true });
  return null;
}
await React.act(async () => createRoot(document.querySelector("#app")!).render(<Navigation />));

const store = {} as typeof import("../src/lib/hover-preview/store.ts");
new Function(
  "require",
  "exports",
  ts.transpileModule(
    readFileSync(new URL("../src/lib/hover-preview/store.ts", import.meta.url), "utf8"),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText,
)((name: string) => {
  if (name === "./dismiss-listeners") return dismiss;
  if (name === "./timing") return timing;
  if (name === "../platform") return { isTvBuild: () => false };
  if (name === "../scroll-activity") return { isPageMoving: () => false };
  if (name === "./preview-data")
    return {
      assemblePreviewData: () => ({
        isFinal: () => true,
        data: () => ({}),
        markOpened() {},
        cancel() {},
      }),
    };
  return {};
}, store);

mock.timers.enable({ apis: ["setTimeout"] });
window.setTimeout = globalThis.setTimeout as unknown as typeof window.setTimeout;
window.clearTimeout = globalThis.clearTimeout as typeof window.clearTimeout;

const card = (id: string) => document.getElementById(id)!;
const film = (id: string) => ({ id, type: "movie", name: id }) as const;
let under: HTMLElement | null = null;
for (const el of [card("a"), card("b")]) {
  const matches = el.matches.bind(el);
  el.matches = (selector: string) => (selector === ":hover" ? el === under : matches(selector));
}

let x = 0;
function movePointer() {
  const event = new window.MouseEvent("pointermove", { bubbles: true, screenX: (x += 5) });
  (under ?? document.body).dispatchEvent(event);
}
/** The browser sends this for a card that comes to lie under the pointer, moved or not. */
function enter(id: string) {
  under = card(id);
  store.hoverPreviewEnter(film(id), under);
}
function rest() {
  mock.timers.tick(2000);
}
const shown = () => {
  const { status, payload } = store.getHoverPreviewSnapshot();
  return status === "open" ? payload!.meta.id : null;
};

beforeEach(() => {
  under = null;
  store.closeHoverPreview();
  store.setHoverPreviewGates({
    enabled: true,
    finePointer: true,
    viewClear: true,
    searchClosed: true,
    menuClosed: true,
  });
  movePointer();
  movePointer();
});

test("the big card closes when the keys take over and stays closed under a resting pointer", () => {
  enter("a");
  rest();
  assert.equal(shown(), "a");
  moveFocus("right");
  assert.equal(shown(), null);
  enter("a");
  rest();
  assert.equal(shown(), null);
});

test("a big card that is about to open does not open once the keys took over", () => {
  enter("a");
  moveFocus("right");
  rest();
  assert.equal(shown(), null);
});

test("the big card opens again when the pointer moves on the card it rested on", () => {
  enter("a");
  rest();
  moveFocus("right");
  rest();
  movePointer();
  rest();
  assert.equal(shown(), "a");
});

test("nothing opens when the pointer moves after the page changed under it", () => {
  enter("a");
  rest();
  moveFocus("right");
  under = null;
  movePointer();
  rest();
  assert.equal(shown(), null);
});

test("a card reached with the keys still opens its big card", () => {
  moveFocus("right");
  const el = card("b");
  const matches = el.matches;
  el.matches = (selector: string) => selector === ":focus-visible" || matches(selector);
  store.hoverPreviewFocus(film("b"), el);
  rest();
  assert.equal(shown(), "b");
  moveFocus("left");
  assert.equal(shown(), "b", "the keys were in use already");
});
