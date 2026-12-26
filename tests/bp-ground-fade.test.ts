import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness";

test("the detail fade tracks scroll without repainting the whole page on older TVs", () => {
  for (const mix of [false, true]) {
    let paint!: () => void;
    class Observer {
      constructor(callback: () => void) {
        paint = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    const hook = hookHarness(
      "src/views/big-picture/detail/use-bp-ground-fade.ts",
      "useBpGroundFade",
      {},
      { CSS: { supports: () => mix }, ResizeObserver: Observer },
    );
    const page = Object.assign(new EventTarget(), { clientHeight: 1000, scrollTop: 0 });
    const style: Partial<CSSStyleDeclaration> = {};
    hook.render({ current: page }, "show").current = { style };
    for (const [scroll, alpha] of [
      [0, 0],
      [225, 0.5],
      [790, 1],
      [90, 0.2],
    ]) {
      page.scrollTop = scroll;
      page.dispatchEvent(new Event("scroll"));
      paint();
      if (mix) {
        assert.equal(style.willChange, undefined);
        assert.equal(style.opacity, undefined);
        assert.equal(
          style.backgroundColor,
          `color-mix(in oklab, var(--bp-page) ${alpha * 100}%, transparent)`,
        );
      } else {
        assert.equal(style.willChange, "opacity");
        assert.equal(style.backgroundColor, "var(--bp-page)");
        assert.equal(style.opacity, String(alpha));
      }
    }
    hook.unmount();
  }
});
