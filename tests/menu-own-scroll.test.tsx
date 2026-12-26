import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const blank = new Proxy({}, { get: () => () => null }) as Record<string, unknown>;
const { AnchoredMenu } = evaluateModule("src/components/anchored-menu.tsx", {
  "react-dom": { createPortal: (children: React.ReactNode) => children },
  "@/components/tv-modal-close": blank,
  "@/lib/back-intercept": { pushBackHandler: () => () => {} },
});

function Page() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} />
      <AnchoredMenu
        anchorRef={{ current: null }}
        open={open}
        onClose={() => setOpen(false)}
        position={{ x: 10, y: 10 }}
      >
        <button role="menuitem" />
      </AnchoredMenu>
    </>
  );
}

test("a menu at the place of a click stays open while its own list scrolls, and goes when the page does", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, {
      requestAnimationFrame: window.requestAnimationFrame.bind(window),
      cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    });
    await render(<Page />);
    const item = () => document.querySelector<HTMLElement>('[role="menuitem"]');
    await act(() => document.querySelector<HTMLElement>("button")!.click());
    assert.ok(item());
    const scroll = (el: Element) => act(() => void el.dispatchEvent(new window.Event("scroll")));
    await scroll(item()!.parentElement!);
    assert.ok(item(), "its own list");
    await scroll(document.getElementById("root")!);
    assert.equal(item() === null, true, "the page under it");
  });
});
