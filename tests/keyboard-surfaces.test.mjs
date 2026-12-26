import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  applyBpFocus,
  bpAnchorX,
  bpFirstFocusable,
  bpFocusScope,
  bpOverlayOpen,
  bpRailStep,
  markBpInteracted,
  releaseBpFocusCache,
  setBpAnchorFrom,
} from "../src/views/big-picture/bp-focus-core.ts";
import { getFocusable } from "../src/lib/keyboard-navigation.ts";
import { ensureBigPictureTokens } from "../src/views/big-picture/bp-tokens.ts";

test("lazy Big Picture defaults mount before existing theme styles", (t) => {
  const { window } = new JSDOM(
    '<head><style id="harbor-custom-css"></style><style id="harbor-theme-css"></style></head>',
  );
  const previous = globalThis.document;
  globalThis.document = window.document;
  t.after(() => {
    globalThis.document = previous;
    window.close();
  });
  ensureBigPictureTokens();
  ensureBigPictureTokens();
  assert.deepEqual(
    [...document.head.children].map((node) => node.id),
    ["harbor-big-picture-tokens", "harbor-custom-css", "harbor-theme-css"],
  );
});

test("webOS remembers the action center without measuring after the ring changes", (t) => {
  const { window } = new JSDOM(`<html data-harbor-webos><body>
    <section data-bp-row data-bp-hero-actions>
      <button data-bp-focusable data-bp-action-primary></button>
      <button data-bp-focusable data-bp-action-icon></button>
    </section></body></html>`);
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window, document: window.document });
  t.after(() => {
    releaseBpFocusCache();
    Object.assign(globalThis, previous);
    window.close();
  });
  const [play, action] = window.document.querySelectorAll("button");
  let left = 112;
  const reads = [];
  action.getBoundingClientRect = () => {
    reads.push(action.hasAttribute("data-bp-focus"));
    return new window.DOMRect(left, 100, 48, 48);
  };
  play.getBoundingClientRect = () => new window.DOMRect(0, 100, 100, 48);
  markBpInteracted();
  assert.ok(applyBpFocus(action, { dir: "right", silent: true }));
  setBpAnchorFrom(action);
  assert.equal(bpAnchorX(), 136);
  assert.deepEqual(reads, [false]);
  setBpAnchorFrom(play);
  assert.equal(bpAnchorX(), 50);
  left = 132;
  markBpInteracted();
  setBpAnchorFrom(action);
  assert.equal(bpAnchorX(), 156);
});

test("Down from detail actions enters the first usable row even if it spans the screen", (t) => {
  const { window } = new JSDOM(`<main data-bp-detail-scroll>
    <section data-bp-hero-actions>
      <button data-bp-focusable data-bp-action-primary></button>
      <button data-bp-focusable data-bp-action-icon></button>
    </section>
    <div data-bp-detail-rail>
      <div data-bp-rail-row="0"></div>
      <div data-bp-rail-row="1"><button data-bp-row data-bp-row-key="episodes" data-bp-focusable></button></div>
      <div data-bp-rail-row="2"><button data-bp-row data-bp-row-key="crew" data-bp-focusable></button></div>
    </div>
  </main>`);
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
  };
  Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement });
  t.after(() => {
    Object.assign(globalThis, previous);
    window.close();
  });
  const [play, action, episodes, crew] = window.document.querySelectorAll("button");
  play.getBoundingClientRect = () => new window.DOMRect(0, 100, 120, 50);
  action.getBoundingClientRect = () => new window.DOMRect(930, 100, 60, 50);
  episodes.getBoundingClientRect = () => new window.DOMRect(0, 300, 1920, 440);
  crew.getBoundingClientRect = () => new window.DOMRect(20, 780, 150, 80);
  for (const source of [play, action]) {
    assert.equal(bpRailStep(source, "up"), null);
    const pick = bpRailStep(source, "down");
    assert.equal(pick?.el, episodes);
    pick.revert();
  }
  assert.equal(bpRailStep(episodes, "up")?.el, action);
  action.setAttribute("inert", "");
  assert.equal(bpRailStep(episodes, "up")?.el, play);
  episodes.setAttribute("data-bp-disabled", "true");
  const pick = bpRailStep(play, "down");
  assert.equal(pick?.el, crew);
  pick.revert();
});

test("Big Picture seeding skips blocked cells and stops measuring at the first usable target", (t) => {
  const { window } = new JSDOM(
    '<main><div inert><button data-bp-focusable></button></div><button data-bp-focusable style="visibility:hidden"></button><button data-bp-focusable></button><button data-bp-focusable></button></main>',
  );
  const previous = globalThis.window;
  globalThis.window = window;
  t.after(() => {
    globalThis.window = previous;
    window.close();
  });
  const root = window.document.querySelector("main");
  const cells = root.querySelectorAll("button");
  const reads = [];
  cells.forEach((cell, index) => {
    cell.getBoundingClientRect = () => {
      reads.push(index);
      return new window.DOMRect(0, 0, 80, 32);
    };
  });
  assert.equal(bpFirstFocusable(root), cells[2]);
  assert.deepEqual(reads, [1, 2]);
});

test("focus scopes reuse structural lookups but see synchronous portal changes", (t) => {
  const { window } = new JSDOM("<main><button></button></main><aside></aside>");
  const { document } = window;
  Object.assign(globalThis, { document, window, HTMLElement: window.HTMLElement });
  t.after(() => window.close());
  const root = document.querySelector("main");
  const other = document.querySelector("aside");
  const top = t.mock.method(document, "querySelectorAll");
  const first = t.mock.method(document, "querySelector");
  const local = t.mock.method(root, "querySelectorAll");
  const probe = () => {
    assert.equal(bpOverlayOpen(), false);
    assert.equal(bpFocusScope(root), root);
    getFocusable();
  };
  probe();
  const scans = () =>
    top.mock.calls.filter((c) => c.arguments[0] === "[data-tv-focus-scope]").length +
    first.mock.callCount() +
    local.mock.callCount();
  const initial = scans();
  root.firstElementChild.setAttribute("data-tv-focused", "true");
  probe();
  assert.equal(scans(), initial);
  const panel = document.createElement("div");
  panel.setAttribute("data-bp-dialog", "");
  root.append(panel);
  assert.equal(bpFocusScope(root), panel);
  other.append(panel);
  assert.equal(bpFocusScope(root), root);
  panel.toggleAttribute("data-harbor-context-layer", true);
  assert.equal(bpOverlayOpen(), true);
  panel.remove();
  assert.equal(bpOverlayOpen(), false);
  root.firstElementChild.getBoundingClientRect = () => new window.DOMRect(0, 0, 100, 100);
  root.firstElementChild.getClientRects = () => [{}];
  const scope = document.createElement("div");
  root.append(scope);
  scope.getClientRects = () => [{}];
  scope.getBoundingClientRect = () => new window.DOMRect(0, 0, 100, 100);
  getFocusable();
  scope.setAttribute("data-tv-focus-scope", "");
  assert.equal(getFocusable().length, 0);
  scope.hidden = true;
  assert.equal(getFocusable().length, 1);
});
