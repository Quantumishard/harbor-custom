import assert from "node:assert/strict";
import test from "node:test";
import { observeSegmentThumb } from "../src/views/settings/segment-thumb";

test("a TV settings commit reads no geometry until layout and never rereads after placing the highlight", () => {
  let writes = false;
  let lateRead = false;
  let read = false;
  let changed: () => void = () => assert.fail();
  let stopped = false;
  const animations: object[][] = [];
  const observer = class {
    constructor(run: () => void) {
      changed = run;
    }
    observe() {}
    disconnect() {
      stopped = true;
    }
  };
  const button = (left: number) =>
    new Proxy(
      { offsetLeft: left, offsetWidth: 40, offsetHeight: 30, offsetTop: 2 },
      {
        get(target, key) {
          read = true;
          if (writes) lateRead = true;
          return Reflect.get(target, key);
        },
      },
    );
  const style = new Proxy({} as Record<string, string>, {
    set(target, key, value) {
      writes = true;
      return Reflect.set(target, key, value);
    },
  });
  const thumb = { style, animate: (steps: object[]) => animations.push(steps) };
  const wrap = { ownerDocument: { defaultView: { ResizeObserver: observer } } };
  const stop = observeSegmentThumb({
    thumb: thumb as unknown as HTMLElement,
    wrap: wrap as unknown as HTMLElement,
    buttons: [button(4), button(48)] as HTMLButtonElement[],
    previous: 0,
    active: 1,
    afterLayout: true,
  });
  assert.equal(read, false);
  changed();
  assert.equal(lateRead, false);
  assert.equal(style.left, "48px");
  assert.equal(style.height, "30px");
  assert.equal(animations.length, 1);
  assert.deepEqual(animations[0][1], { left: "4px", width: "84px", offset: 0.5 });
  changed();
  assert.equal(animations.length, 1);
  stop?.();
  assert.ok(stopped);
});

test("wrapping, reduced motion and missing observers keep the selected option visible", () => {
  for (const reduced of [false, true]) {
    const animations: Keyframe[][] = [];
    const style: Record<string, string> = {};
    const thumb = { style, animate: (steps: Keyframe[]) => animations.push(steps) };
    const wrap = { ownerDocument: { defaultView: { matchMedia: () => ({ matches: reduced }) } } };
    const buttons = [
      { offsetLeft: 10, offsetWidth: 80, offsetHeight: 30, offsetTop: 3 },
      { offsetLeft: 6, offsetWidth: 70, offsetHeight: 40, offsetTop: 35 },
    ];
    observeSegmentThumb({
      thumb: thumb as unknown as HTMLElement,
      wrap: wrap as unknown as HTMLElement,
      buttons: buttons as HTMLButtonElement[],
      previous: 0,
      active: 1,
      afterLayout: true,
    });
    assert.deepEqual(style, {
      left: "6px",
      width: "70px",
      height: "40px",
      top: "35px",
      opacity: "1",
    });
    assert.deepEqual(
      animations,
      reduced
        ? []
        : [
            [
              { left: "10px", width: "80px", top: "3px" },
              { left: "6px", width: "70px", top: "35px" },
            ],
          ],
    );
  }
});
