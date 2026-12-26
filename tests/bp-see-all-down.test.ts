import assert from "node:assert/strict";
import { after, test } from "node:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM(
  `<!doctype html><body><div data-bp-root>
    <section data-bp-row data-bp-row-key="cw">
      <button id="link" data-bp-focusable data-bp-row-see-all></button>
      <div data-bp-scroll-x>
        <button id="lead" data-bp-focusable data-bp-restore-key="label:cw"></button>
        <button id="one" data-bp-focusable data-bp-restore-key="a"></button>
        <button id="two" data-bp-focusable data-bp-restore-key="b"></button>
      </div>
    </section>
  </div></body>`,
  { url: "http://localhost/", pretendToBeVisual: true },
);
const { window } = dom;
for (const name of ["window", "document", "getComputedStyle", "HTMLElement", "Element", "Node"])
  Object.defineProperty(globalThis, name, {
    value: name === "window" ? window : (window as never)[name],
    configurable: true,
    writable: true,
  });
[...window.document.querySelectorAll("button")].forEach((el, i) => {
  el.getBoundingClientRect = () =>
    ({ x: i * 100, y: 0, width: 80, height: 80, left: i * 100, top: 0 }) as DOMRect;
});
after(() => window.close());

const { setBpRailRoute } = await import("../src/views/big-picture/bp-focus-core.ts");
const { rememberBpRowPosition } = await import("../src/views/big-picture/bp-restore.ts");
const { bpSeeAllExit } = await import("../src/views/big-picture/bp-row-see-all.ts");

test("Down from a row's link enters that row, at the card it was left on", () => {
  const link = window.document.getElementById("link") as unknown as HTMLElement;
  setBpRailRoute("home");
  assert.equal(bpSeeAllExit(link, "down")?.id, "one", "its first title, past the lead tile");
  rememberBpRowPosition("home", "cw", "b");
  assert.equal(bpSeeAllExit(link, "down")?.id, "two");
  assert.equal(bpSeeAllExit(link, "up"), null);
});
