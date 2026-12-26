import assert from "node:assert/strict";
import test from "node:test";
import {
  readerKeyAction,
  readerScrollTarget,
} from "../src/views/manga/manga-reader/reader-keyboard.ts";
import { useReaderPaging } from "../src/views/manga/manga-reader/hooks/use-reader-paging.ts";

const next = { kind: "turn", dir: "next" },
  prev = { kind: "turn", dir: "prev" };
const scroll = (axis: string, direction: number) => ({ kind: "scroll", axis, direction });
test("vertical strips scroll vertically and left/right jump through source pages", () => {
  for (const rtl of [false, true]) {
    assert.deepEqual(readerKeyAction("ArrowDown", "long", rtl, true), scroll("y", 1));
    assert.deepEqual(readerKeyAction("ArrowUp", "long", rtl, true), scroll("y", -1));
    assert.deepEqual(readerKeyAction("ArrowRight", "long", rtl, true), rtl ? prev : next);
    assert.deepEqual(readerKeyAction("ArrowLeft", "long", rtl, true), rtl ? next : prev);
  }
});
test("horizontal strips scroll in physical arrow direction, and up/down handle vertical overflow or page jumps", () => {
  for (const rtl of [false, true]) {
    assert.deepEqual(readerKeyAction("ArrowLeft", "long-h", rtl, false), scroll("x", -1));
    assert.deepEqual(readerKeyAction("ArrowRight", "long-h", rtl, false), scroll("x", 1));
    assert.deepEqual(readerKeyAction("ArrowDown", "long-h", rtl, false), next);
    assert.deepEqual(readerKeyAction("ArrowUp", "long-h", rtl, false), prev);
    assert.deepEqual(readerKeyAction("ArrowDown", "long-h", rtl, true), scroll("y", 1));
  }
});
test("single, double and book modes turn in reading direction, with vertical zoom scrolling", () => {
  for (const mode of ["paged", "double", "book"] as const) {
    assert.deepEqual(readerKeyAction("ArrowRight", mode, false, false), next);
    assert.deepEqual(readerKeyAction("ArrowLeft", mode, false, false), prev);
    assert.deepEqual(readerKeyAction("ArrowLeft", mode, true, false), next);
    assert.deepEqual(readerKeyAction("ArrowRight", mode, true, false), prev);
    assert.deepEqual(readerKeyAction("ArrowDown", mode, true, false), next);
    assert.deepEqual(readerKeyAction("ArrowUp", mode, false, false), prev);
    assert.deepEqual(readerKeyAction(" ", mode, true, false), next);
    assert.equal(readerKeyAction("Escape", mode, true, false), undefined);
  }
  assert.deepEqual(readerKeyAction("ArrowDown", "paged", true, true), scroll("y", 1));
  assert.deepEqual(readerKeyAction("ArrowUp", "double", false, true), scroll("y", -1));
  assert.deepEqual(readerKeyAction("ArrowDown", "book", true, true), next);
});
test("rapid scrolling accumulates target, stays within bounds, and handles negative RTL scroll offsets", () => {
  assert.equal(readerScrollTarget(0, undefined, 800, 5000, "y", false, 1), 144);
  assert.equal(readerScrollTarget(0, undefined, 2160, 9000, "y", false, 1), 240);
  assert.equal(readerScrollTarget(40, 144, 800, 5000, "y", false, 1), 288);
  assert.equal(readerScrollTarget(4150, undefined, 800, 5000, "y", false, 1), 4200);
  assert.equal(readerScrollTarget(0, undefined, 800, 5000, "y", false, -1), 0);
  assert.equal(readerScrollTarget(0, undefined, 1000, 5000, "x", true, -1), -180);
  assert.equal(readerScrollTarget(-60, -180, 1000, 5000, "x", true, -1), -360);
  assert.equal(readerScrollTarget(-100, undefined, 1000, 5000, "x", true, 1), 0);
});
test("discrete navigation uses actual double-page spread boundaries rather than advancing a single page", () => {
  let page = 0;
  const spreads = [[0, 1], [2], [3, 4]];
  const make = () =>
    useReaderPaging({
      paged: true,
      double: true,
      total: 5,
      currentPage: page,
      spreads,
      lastStart: 3,
      nextIndex: null,
      prevIndex: null,
      autoNext: false,
      setCurrentPage: (v) => {
        page = typeof v === "function" ? v(page) : v;
      },
      onChangeIndex: () => {},
      pageEls: { current: [] },
      scrollRef: { current: null },
    });
  make().nextPage();
  assert.equal(page, 2);
  make().nextPage();
  assert.equal(page, 3);
  make().prevPage();
  assert.equal(page, 2);
  make().prevPage();
  assert.equal(page, 0);
});
