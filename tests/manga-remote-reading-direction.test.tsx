import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  useMangaGestures,
  type MangaGestureInput,
} from "../src/views/mobile/manga-remote/use-manga-gestures";
import { tapTurnDirection } from "../src/views/mobile/manga-remote/gesture-math";

function fixture() {
  const dom = new JSDOM("<div id='root'></div>", { pretendToBeVisual: true });
  const win = dom.window;
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.defineProperty(win, "innerWidth", { value: 400 });
  win.matchMedia = (() => ({ matches: false })) as typeof win.matchMedia;
  Object.assign(globalThis, {
    window: win,
    document: win.document,
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const turns: string[] = [];
  const drags: Array<[boolean, string]> = [];
  let toggles = 0;
  function Surface({ input }: { input: MangaGestureInput }) {
    const { surfaceRef, handlers, visual } = useMangaGestures(input);
    return createElement("div", {
      ref: surfaceRef,
      ...handlers,
      "data-hint": visual.hintDir ?? "",
    });
  }
  const root = createRoot(win.document.getElementById("root")!);
  const surface = () => win.document.querySelector<HTMLDivElement>("[data-hint]")!;
  const input: MangaGestureInput = {
    rtl: false,
    canPrev: true,
    canNext: true,
    zoom: 1,
    canZoom: false,
    reduce: true,
    axis: "x",
    tapZones: true,
    onTurn: (dir) => turns.push(dir),
    onZoom() {},
    onToggleChrome() {
      toggles++;
    },
    onDrag() {},
    onDragEnd(commit, dir) {
      drags.push([commit, dir]);
    },
  };
  async function render(patch: Partial<MangaGestureInput>) {
    await act(async () => root.render(createElement(Surface, { input: { ...input, ...patch } })));
    surface().getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 400,
      bottom: 800,
      width: 400,
      height: 800,
      toJSON() {},
    });
  }
  async function pointer(type: string, x: number, y = 400) {
    const e = new win.MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
    Object.defineProperty(e, "pointerId", { value: 1 });
    await act(async () => surface().dispatchEvent(e));
  }
  async function tap(x: number) {
    await pointer("pointerdown", x);
    await pointer("pointerup", x);
  }
  async function swipe(x: number, to: number, y = 400, endY = y) {
    await pointer("pointerdown", x, y);
    await pointer("pointermove", to, endY);
    const hint = surface().dataset.hint;
    await pointer("pointerup", to, endY);
    return hint;
  }
  return {
    turns,
    drags,
    render,
    tap,
    swipe,
    toggles: () => toggles,
    pointer,
    async dispose() {
      await act(async () => root.unmount());
      Object.assign(globalThis, prior);
      win.close();
    },
  };
}

test("remote tap zones match desktop boundaries", () => {
  for (const rtl of [false, true]) {
    assert.equal(tapTurnDirection(0.34, rtl), rtl ? "next" : "prev");
    assert.equal(tapTurnDirection(0.35, rtl), null);
    assert.equal(tapTurnDirection(0.65, rtl), null);
    assert.equal(tapTurnDirection(0.66, rtl), rtl ? "prev" : "next");
  }
});

test("single and double-page remote gestures honor live direction changes", async () => {
  const f = fixture();
  try {
    await f.render({ rtl: false, tapZones: true });
    await f.tap(80);
    await f.tap(320);
    await f.tap(200);
    assert.deepEqual(f.turns, ["prev", "next"]);
    assert.equal(f.toggles(), 1);
    assert.equal(await f.swipe(300, 100), "next");
    assert.equal(await f.swipe(100, 300), "prev");
    await f.render({ rtl: true, tapZones: true });
    await f.tap(80);
    await f.tap(320);
    await f.tap(200);
    assert.equal(f.toggles(), 2);
    assert.equal(await f.swipe(100, 300), "next");
    assert.equal(await f.swipe(300, 100), "prev");
    assert.deepEqual(f.turns, ["prev", "next", "next", "prev", "next", "prev", "next", "prev"]);
  } finally {
    await f.dispose();
  }
});

test("RTL boundary checks prevent illegal previous turns, without blocking next", async () => {
  const f = fixture();
  try {
    await f.render({ rtl: true, canPrev: false });
    await f.tap(320);
    await f.swipe(300, 100);
    assert.deepEqual(f.turns, []);
    await f.tap(80);
    await f.swipe(100, 300);
    assert.deepEqual(f.turns, ["next", "next"]);
  } finally {
    await f.dispose();
  }
});

test("vertical swipes still use physical up/down; book reduced-motion turns honor RTL", async () => {
  const f = fixture();
  try {
    await f.render({ rtl: true, axis: "y", tapZones: false });
    await f.swipe(200, 200, 650, 150);
    await f.swipe(200, 200, 150, 650);
    await f.render({ rtl: true, axis: "x", progressive: true, tapZones: false });
    await f.swipe(100, 300);
    await f.swipe(300, 100);
    assert.deepEqual(f.turns, ["next", "prev", "next", "prev"]);
  } finally {
    await f.dispose();
  }
});

test("animated book mode preserves RTL logical commit and cancellation direction", async () => {
  const f = fixture();
  try {
    await f.render({ rtl: true, reduce: false, progressive: true, tapZones: false });
    await f.swipe(100, 300);
    assert.deepEqual(f.drags, [[true, "next"]]);
    await f.pointer("pointerdown", 300);
    await f.pointer("pointermove", 100);
    await f.pointer("pointercancel", 100);
    assert.deepEqual(f.drags, [
      [true, "next"],
      [false, "prev"],
    ]);
    assert.deepEqual(f.turns, []);
  } finally {
    await f.dispose();
  }
});
