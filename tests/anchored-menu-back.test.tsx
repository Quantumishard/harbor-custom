import assert from "node:assert/strict";
import test from "node:test";
import { useRef, useState, type ReactNode } from "react";
import * as intercept from "../src/lib/back-intercept.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const { AnchoredMenu } = evaluateModule("src/components/anchored-menu.tsx", {
  "react-dom": { createPortal: (children: ReactNode) => children },
  "@/components/tv-modal-close": { TvMenuKeys: () => null },
  "@/lib/back-intercept": intercept,
});

/** A menu with a second one in it; every draw hands them a new `onClose`. */
function Page({ backdrop }: { backdrop: boolean }) {
  const [open, setOpen] = useState({ outer: false, inner: false });
  const outer = useRef<HTMLButtonElement>(null);
  const inner = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={outer} onClick={() => setOpen({ outer: true, inner: false })} />
      <AnchoredMenu
        anchorRef={outer}
        open={open.outer}
        backdrop={backdrop}
        onClose={() => setOpen((now) => ({ ...now, outer: false }))}
      >
        <button ref={inner} id="more" onClick={() => setOpen((now) => ({ ...now, inner: true }))} />
        <AnchoredMenu
          anchorRef={inner}
          open={open.inner}
          onClose={() => setOpen((now) => ({ ...now, inner: false }))}
        >
          <i id="deep" />
        </AnchoredMenu>
      </AnchoredMenu>
    </>
  );
}

const withMenus = (backdrop: boolean, run: (tools: any) => Promise<void>) =>
  withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, {
      requestAnimationFrame: window.requestAnimationFrame.bind(window),
      cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    });
    await render(<Page backdrop={backdrop} />);
    const back = async () => {
      let taken = false;
      await act(() => {
        taken = intercept.consumeBack();
      });
      return taken;
    };
    const shown = () => [!!document.querySelector("#more"), !!document.querySelector("#deep")];
    const press = (at: string) => act(() => document.querySelector<HTMLElement>(at)!.click());
    await run({ document, window, act, back, shown, press });
  });

test("Back closes the menu on top, then the one below, then means the page", () =>
  withMenus(true, async ({ back, shown, press }) => {
    assert.equal(intercept.hasBackHandlers(), false);
    await press("button");
    await press("#more");
    assert.deepEqual(shown(), [true, true]);
    assert.equal(await back(), true);
    assert.deepEqual(shown(), [true, false]);
    assert.equal(await back(), true);
    assert.deepEqual(shown(), [false, false]);
    assert.equal(await back(), false);
  }));

test("the press of the mouse's Back button beside a menu leaves the closing to Back", () =>
  withMenus(false, async ({ document, window, act, back, shown, press }) => {
    const pointer = (button: number) =>
      act(() => {
        document.body.dispatchEvent(
          new window.MouseEvent("pointerdown", { button, bubbles: true }),
        );
      });
    await press("button");
    await pointer(3);
    assert.equal(await back(), true, "the page stays");
    assert.deepEqual(shown(), [false, false]);
    await press("button");
    await pointer(0);
    assert.deepEqual(shown(), [false, false], "any other press beside it closes it");
  }));

const { Dropdown } = evaluateModule("src/components/dropdown.tsx", {
  "react-dom": { createPortal: (children: ReactNode) => children },
  "lucide-react": { Check: () => null, ChevronDown: () => null },
  "@/lib/keyboard-navigation": { advanceFocus: (el: HTMLElement) => el.focus() },
  "@/lib/keyboard-navigation/geometry": { getDirection: () => null, isBackKey: () => false },
  "@/lib/back-intercept": intercept,
});

test("the mouse's Back button beside an open drop-down list closes the list, not the page", () =>
  withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, {
      requestAnimationFrame: window.requestAnimationFrame.bind(window),
      cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
      getComputedStyle: window.getComputedStyle.bind(window),
    });
    Object.assign(window, { matchMedia: () => ({ matches: true }) });
    const options = ["a", "b"].map((value) => ({ value, label: value }));
    await render(<Dropdown value="a" options={options} onChange={() => {}} />);
    const trigger = document.querySelector("button")!;
    const isOpen = () => document.querySelectorAll("button").length > 1;
    const pointer = (button: number) =>
      act(() => {
        for (const type of ["pointerdown", "mousedown"])
          document.body.dispatchEvent(new window.MouseEvent(type, { button, bubbles: true }));
      });
    await act(() => trigger.click());
    assert.equal(isOpen(), true);
    await pointer(3);
    assert.equal(intercept.hasBackHandlers(), true, "the list is there still for the Back");
    await act(() => {
      assert.equal(intercept.consumeBack(), true);
    });
    assert.equal(isOpen(), false);
    await act(() => trigger.click());
    await pointer(0);
    assert.equal(isOpen(), false, "any other press beside it closes it");
  }));

test("a menu left open on a page that is out of sight does not eat the Back", () =>
  withMenus(true, async ({ document, back, shown, press }) => {
    await press("button");
    document.querySelector("button").checkVisibility = () => false;
    assert.equal(await back(), false);
    assert.deepEqual(shown(), [false, false]);
  }));
