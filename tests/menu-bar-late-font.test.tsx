import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import type { ReactNode } from "react";
import { renderElement } from "./helpers/picker-dom.tsx";

// The player for animations draws on a canvas while it is loaded.
window.HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {} })) as never;

const { OverflowNav } = await import("@/chrome/nav-overflow");
const { ContextMenuProvider } = await import("@/lib/context-menu");
const { MidnightOverflowNav } = await import("@/themes/midnight/components/MidnightOverflowNav");

const LABELS = ["Home", "Movies", "Shows", "Anime", "Live TV"];
/** What a label is wide in the font that is there, in a bar of 300 px. */
let label = 0;
Object.defineProperties(HTMLElement.prototype, {
  clientWidth: { get: () => 300 },
  offsetWidth: { get: () => label },
  getBoundingClientRect: { value: () => ({ width: label }) },
});
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
const fonts = Object.assign(new window.EventTarget(), { ready: Promise.resolve(), forEach() {} });
Object.assign(document, { fonts });

const bars: [string, string, ReactNode][] = [
  [
    "the menu bar",
    "button.item",
    <OverflowNav
      moreClassName="more"
      entries={LABELS.map((name, i) => ({
        key: name,
        node: <button className="item">{name}</button>,
        label: name,
        active: i === 0,
        onSelect() {},
      }))}
    />,
  ],
  [
    "the menu bar of Midnight",
    "[data-midnight-item]",
    <ContextMenuProvider>
      <MidnightOverflowNav
        activeKey="Home"
        onNavigate={() => {}}
        entries={LABELS.map((name, i) => ({
          item: { id: name, view: name, label: name, render: () => null } as never,
          label: name,
          active: i === 0,
          gated: false,
          onSelect() {},
        }))}
      />
    </ContextMenuProvider>,
  ],
];

for (const [name, item, bar] of bars)
  test(`${name} makes room when a wider font comes late`, async (t) => {
    label = 40;
    const { unmount } = await renderElement(bar);
    t.after(unmount);
    const shown = () =>
      [...document.querySelectorAll(item)].filter((el) => !el.closest("[inert]")).length;
    assert.equal(shown(), LABELS.length);
    label = 100;
    await act(async () => void fonts.dispatchEvent(new Event("loadingdone")));
    assert.ok(shown() < LABELS.length, `${shown()} of ${LABELS.length} are still in the bar`);
  });
