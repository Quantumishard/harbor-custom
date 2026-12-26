import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { act, renderElement } from "./helpers/picker-dom.tsx";
import "./helpers/window-keys.tsx";

type Seen = (entries: { target: Element; isIntersecting: boolean }[]) => void;
const watched = new Map<Element, Seen>();
let within: unknown;
globalThis.IntersectionObserver = class {
  told: Seen;
  constructor(told: Seen, options?: { root?: unknown }) {
    this.told = told;
    within = options?.root ?? "the window";
  }
  observe(el: Element) {
    watched.set(el, this.told);
  }
  unobserve(el: Element) {
    watched.delete(el);
  }
  disconnect() {}
} as never;
const show = (seen: boolean) =>
  act(() => watched.forEach((told, target) => told([{ target, isIntersecting: seen }])));

/** What the browser's own animations of an element do, as far as the needle asks for it. */
class Spin {
  state = "running";
  play() {
    this.state = "running";
  }
  pause() {
    this.state = "paused";
  }
  cancel() {
    this.state = "idle";
  }
}
let spins: Spin[] = [];
window.HTMLElement.prototype.animate = (() => {
  spins.push(new Spin());
  return spins.at(-1);
}) as never;
window.matchMedia = (() => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
})) as never;
globalThis.DOMMatrix = class {
  a = 1;
  b = 0;
} as never;

const { DiscoverIcon } = await import("@/components/icons/discover-icon");

async function icon(t: TestContext) {
  spins = [];
  const { unmount } = await renderElement(<DiscoverIcon active />);
  t.after(unmount);
  return () => spins.map((spin) => spin.state);
}

test("the needle of Discover rests while its menu is out of the window", async (t) => {
  const now = await icon(t);
  assert.deepEqual(now(), ["running"]);
  await show(false);
  assert.deepEqual(now(), ["paused"]);
});

test("the needle is measured against the window, not against the list it stands in", async (t) => {
  const { unmount } = await renderElement(
    <div style={{ overflowY: "auto" }}>
      <DiscoverIcon active />
    </div>,
  );
  t.after(unmount);
  assert.equal(within === "the window", true);
});

test("the needle turns on where it was once the menu comes back", async (t) => {
  const now = await icon(t);
  await show(false);
  await show(true);
  assert.deepEqual(now(), ["running"]);
});

test("nobody watches a needle that is gone", async () => {
  watched.clear();
  const { unmount } = await renderElement(<DiscoverIcon active />);
  assert.equal(watched.size, 1);
  await unmount();
  assert.equal(watched.size, 0);
});
