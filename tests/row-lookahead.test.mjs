import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";

// Rows as the browser runs them while they are near but still off screen: it skips their contents
// (content-visibility), so the observers of their cells, their container and their track report
// nothing. Only the row itself is laid out.
async function withRows(
  run,
  { saved = null, webOS = false, catalog = false, scrolling = false } = {},
) {
  const dom = new JSDOM("<div id='app'></div>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    getComputedStyle: globalThis.getComputedStyle,
  };
  let frames = [];
  const timers = new Map();
  let id = 0;
  dom.window.setTimeout = (task, ms) => (timers.set(++id, { task, ms }), id);
  dom.window.clearTimeout = (timer) => timers.delete(timer);
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (task) => (frames.push({ id: ++id, task }), id),
    cancelAnimationFrame: (frame) => (frames = frames.filter((entry) => entry.id !== frame)),
  });
  Object.defineProperties(dom.window.HTMLElement.prototype, {
    clientWidth: { configurable: true, get: () => 1000 },
    scrollWidth: { configurable: true, get: () => Math.max(1000, 170 * (cellsIn(0)?.length ?? 0)) },
  });
  const page = { column: undefined, isRendered: false, phone: false };
  dom.window.getComputedStyle = () => ({ gridAutoColumns: page.column });
  globalThis.getComputedStyle = dom.window.getComputedStyle;
  dom.window.HTMLElement.prototype.checkVisibility = (options) =>
    !options?.contentVisibilityAuto || page.isRendered;
  const near = [];
  const seen = [];
  const cells = [];
  let observationTime = 0;
  const widths = [];
  const renders = [];
  const cellsRendered = [];
  const settings = {
    theme: { preset: "default" },
    posterScale: 1,
    rowTitleScale: 1,
    rowCardStyle: "poster",
    posterBackdropExpansion: false,
    posterDockMagnification: false,
  };
  const view = { rememberRowScroll: () => {}, recallRowScroll: () => saved };
  const mocks = {
    "@/lib/theme": { usesBuiltInStyles: () => true },
    "@/lib/platform": {
      isWebOsTv: () => webOS,
      isTvBuild: () => webOS,
      isMobilePhoneLayout: () => page.phone,
    },
    "react-dom": { flushSync: (task) => task() },
    react: {
      ...React,
      memo(component, compare) {
        return React.memo(function CountRender(props) {
          if (typeof props.column === "number") cellsRendered.push(props.column);
          return component(props);
        }, compare);
      },
    },
    "react/jsx-runtime": jsx,
    "@/lib/poster-dock": { resetPosterDock: () => {}, updatePosterDock: () => {} },
    "@/lib/visibility": {
      observeResize: (el, callback) => {
        widths.push({ el, callback });
        return () => {};
      },
      observeWithin: (el, margin, callback) => {
        const row = el.classList.contains("harbor-row-shell");
        const list = !row ? cells : parseFloat(margin) < 150 ? seen : near;
        const entry = { el, callback, margin };
        list.push(entry);
        return () => list.splice(list.indexOf(entry), 1);
      },
    },
    "@/lib/scroll-activity": { isScrollActive: () => scrolling, runAfterScroll: (task) => task() },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/i18n": { useT: () => (s) => s, useUiLanguage: () => "en", isRtl: () => false },
    "@/lib/view": { useViewActions: () => view },
    "lucide-react": { ChevronLeft: () => null, ChevronRight: () => null },
    "./nav-arrow": { NavChevron: () => null },
  };
  const code = ts.transpileModule(
    readFileSync(new URL("../src/components/row.tsx", import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", code)((name) => mocks[name] ?? {}, exports);
  const root = createRoot(document.querySelector("#app"));
  const Card = React.memo(({ name }) => {
    renders.push(name);
    const width = React.useContext(exports.RowCardWidthContext);
    return React.createElement("button", { "data-width": width ?? undefined }, name);
  });
  const cards = (name, count) =>
    Array.from({ length: count }, (_, i) =>
      React.createElement(Card, { key: i, name: `${name}${i}` }),
    );
  const buttons = () => [...document.querySelectorAll("main button:not([aria-label])")];
  const cellsIn = (row) => {
    const track = document.querySelectorAll(".harbor-row-track")[row];
    return track && [...track.children].map((el) => cells.find((entry) => entry.el === el));
  };
  // The test's screen is 768 high and a row 300.
  const place = (top) => ({ top, bottom: top + 300 });
  const api = {
    Row: exports.Row,
    ScrollRootContext: exports.ScrollRootContext,
    nearMargins: () => near.map(({ margin }) => margin),
    cellMargins: () => [...new Set(cells.map(({ margin }) => margin))],
    cards,
    renders,
    cellsRendered,
    phone: () => (page.phone = true),
    column: (value) => (page.column = value),
    browserRenders: (value) => (page.isRendered = value),
    skips: (name) =>
      !!buttons()
        .find((button) => button.textContent === name)
        ?.closest("[data-tv-skip]"),
    offset: () => document.querySelector(".harbor-row-track").scrollLeft,
    render: (...elements) =>
      React.act(() =>
        root.render(
          React.createElement(
            "main",
            catalog ? { "data-catalog-page": "" } : webOS ? { "data-home-page": "" } : null,
            ...elements,
          ),
        ),
      ),
    row: (name, count = 20, props = {}) =>
      React.createElement(exports.Row, { key: name, ...props }, ...cards(name, count)),
    // The row's own box is measured even while its contents are skipped.
    measure: (width = 1000) =>
      React.act(async () => {
        for (const { el, callback } of widths)
          if (el.classList.contains("harbor-row-shell")) callback({ width, height: 300 });
        await Promise.resolve();
      }),
    // The container only reports while the browser renders the row.
    container: (width) =>
      React.act(async () => {
        for (const { el, callback } of widths)
          if (el.classList.contains("group/row")) callback({ width, height: 300 });
        await Promise.resolve();
      }),
    near: (...tops) =>
      React.act(() =>
        tops.forEach((top, i) =>
          near[i].callback({ isIntersecting: true, boundingClientRect: place(top) }),
        ),
      ),
    far: () =>
      React.act(() =>
        near.forEach(({ callback }) =>
          callback({ isIntersecting: false, boundingClientRect: place(3000) }),
        ),
      ),
    // Blink 87 uses the scrollport's content box for an explicit root.
    atBottom: (index, top, contentBottom) =>
      React.act(() => {
        const { callback, margin } = seen[index];
        const parts = margin.split(" ").map(parseFloat);
        const edge = contentBottom + (parts[2] ?? parts[0]);
        callback({ isIntersecting: top < edge, boundingClientRect: place(top) });
      }),
    seen: (...rows) =>
      React.act(() => rows.forEach((isIntersecting, i) => seen[i]?.callback({ isIntersecting }))),
    // The observers of cells report in a row the browser renders; in one it skips they say no.
    rendered: (from, to) =>
      React.act(() =>
        cellsIn(0)
          .slice(from, to + 1)
          .forEach(({ callback }) =>
            callback({ isIntersecting: true, boundingClientRect: place(600) }),
          ),
      ),
    beside: (from, to) =>
      React.act(() => {
        const time = ++observationTime;
        cellsIn(0)
          .slice(from, to + 1)
          .forEach(({ callback }) =>
            callback({ time, isIntersecting: false, boundingClientRect: place(600) }),
          );
      }),
    skipped: (row = 0) =>
      React.act(() => {
        const time = ++observationTime;
        cellsIn(row).forEach(({ callback }) =>
          callback({ time, isIntersecting: false, boundingClientRect: place(0) }),
        );
      }),
    push: (offset) =>
      React.act(() => {
        const track = document.querySelector(".harbor-row-track");
        track.scrollLeft = offset;
        track.dispatchEvent(new dom.window.Event("scroll"));
      }),
    frame: (count = 1) =>
      React.act(async () => {
        // A slow render can span multiple callbacks before React commits.
        for (let i = 0; i < count; i++) {
          const due = frames;
          frames = [];
          due.forEach(({ task }) => task(0));
        }
        await Promise.resolve();
      }),
    settle: async () => {
      for (let i = 0; i < 12; i++) await api.frame();
    },
    framesWanted: () => frames.length,
    after: (ms) =>
      React.act(() => {
        for (const [timer, entry] of Array.from(timers))
          if (entry.ms <= ms && timers.delete(timer)) entry.task();
      }),
    built: (name = "") =>
      buttons()
        .map((button) => button.textContent)
        .filter((text) => text.startsWith(name)),
    width: (name) => buttons().find((button) => button.textContent === name)?.dataset.width,
  };
  try {
    await run(api);
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}
const names = (from, to, name = "card") =>
  Array.from({ length: to - from + 1 }, (_, i) => `${name}${from + i}`);

test("webOS prepares poster cells without animating unseen rows", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("first"), page.row("next"));
      await page.measure();
      await page.near(300, 1200);
      await page.seen(true, false);
      await page.settle();
      const [first, next] = document.querySelectorAll(".harbor-row-shell");
      assert.equal(first.hasAttribute("data-row-preparing"), false);
      assert.equal(next.hasAttribute("data-row-preparing"), true);
      assert.ok(page.built("next").length);
      // On a 1080 px LG the last 56 px are visible below the reported root.
      await page.atBottom(1, 1039, 1024);
      assert.equal(next.hasAttribute("data-row-preparing"), false);
      await page.seen(false, true);
      assert.equal(first.hasAttribute("data-row-preparing"), false);
    },
    { webOS: true, catalog: true },
  );
});

test("webOS bounds offscreen work even when a transition spans several frames", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("card"));
      await page.measure();
      await page.settle();
      await page.near(1200);
      await page.frame(4);
      assert.deepEqual(page.built(), names(0, 3));
      await page.frame(4);
      assert.deepEqual(page.built(), names(0, 7));
      assert.equal(page.framesWanted(), 0);
    },
    { webOS: true },
  );
});

// 1000 px hold six cards of 150 px with a gap of 20 px.
test("webOS uses the measured Home grid to prepare nearby cards on horizontal scroll", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("card"));
      await page.measure();
      await page.near(600);
      await page.settle();
      assert.deepEqual(page.cellMargins(), []);
      assert.deepEqual(page.built(), names(0, 7));
      const placeholders = document.querySelectorAll("[data-row-placeholder]");
      assert.ok(placeholders.length > 0);
      assert.ok(Array.from(placeholders).every((cell) => !cell.childElementCount));
      await page.push(510);
      await page.settle();
      assert.deepEqual(page.built(), names(0, 10));
      assert.equal(
        document.querySelectorAll("[data-row-placeholder]").length,
        placeholders.length - 3,
      );
      assert.ok(page.width("card9"));
    },
    { webOS: true },
  );
});

test("a phone row prepares a flick's worth of cards, the ones on screen first", async () => {
  await withRows(async (page) => {
    page.phone();
    await page.render(page.row("card", 20, { compactLookahead: true }));
    assert.deepEqual(page.nearMargins(), ["450px 0px"]);
    await page.measure();
    await page.near(600);
    await page.settle();
    assert.deepEqual(page.cellMargins(), ["1200px"]);
    assert.deepEqual(page.built(), names(0, 5));
  });
});

test("a near row builds the cards it will show although the browser still skips it", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.settle();
    assert.deepEqual(page.built(), [], "nothing is built for a row that is far away");
    await page.near(1400);
    await page.settle();
    assert.deepEqual(page.built(), names(0, 5));
  });
});

test("cards that were built ahead stay while their row is near and skipped, and go with it", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    await page.skipped();
    await page.after(60_000);
    assert.deepEqual(
      page.built(),
      names(0, 5),
      "an observer in a skipped row says nothing about its cards",
    );
    await page.far();
    await page.settle();
    await page.after(60_000);
    assert.deepEqual(page.built(), []);
  });
});

test("what is on screen is built first, wherever the rows were when their cards were queued", async () => {
  await withRows(async (page) => {
    await page.render(page.row("passed", 6), page.row("seen", 6));
    await page.measure();
    await page.settle();
    await page.near(700, 1040);
    await page.seen(false, true);
    await page.frame();
    assert.deepEqual(page.renders, names(0, 5, "seen"), "and nothing else in the same frame");
    await page.frame();
    assert.deepEqual(page.built("passed"), names(0, 0, "passed"), "the rest one by one");
    await page.settle();
    assert.deepEqual(page.built("passed"), names(0, 5, "passed"));
  });
});

test("a row that has left the screen gives way to the rows that are still to come", async () => {
  await withRows(async (page) => {
    await page.render(page.row("passed", 6), page.row("next", 6));
    await page.measure();
    await page.settle();
    await page.near(700, 1040);
    await page.skipped(0);
    await page.settle();
    assert.deepEqual(page.renders.slice(0, 6), names(0, 5, "next"));
    assert.deepEqual(page.built("passed"), names(0, 5, "passed"));
  });
});

test("the cards a row shows are built before the ones next to them", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.settle();
    await page.near(1400);
    await page.settle();
    await page.far();
    await page.after(60_000);
    await page.near(600);
    await page.seen(true);
    await page.rendered(6, 7);
    await page.frame();
    assert.deepEqual(page.built(), names(0, 5));
    await page.settle();
    assert.deepEqual(page.built(), names(0, 7));
  });
});

test("a row tells the cards it shows their width, and only those", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    await page.rendered(6, 6);
    await page.settle();
    assert.equal(page.width("card0"), "150.015625");
    assert.deepEqual(page.built(), names(0, 6));
    assert.equal(page.width("card6"), undefined, "its picture waits until it comes closer");
  });
});

test("a row that changes its width does not render its cards again", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    const before = page.renders.length;
    await page.measure(1180);
    await page.after(200);
    await page.settle();
    assert.equal(page.renders.length, before);
  });
});

test("a row that is far away is not measured", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.settle();
    assert.equal(page.framesWanted(), 0);
    await page.measure();
    assert.equal(page.framesWanted(), 0, "its width is kept for later");
    await page.near(1400);
    await page.settle();
    assert.equal(page.width("card0"), "150.015625");
    await page.measure();
    assert.equal(page.framesWanted(), 0, "only its height changed");
  });
});

test("a row that opens at a saved sideways position prepares the cards it shows there", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("card", 40, { scrollKey: "row" }));
      // Offsets are whole pixels: ten cards and gaps are 1700.16.
      await page.near(1400);
      await page.measure();
      await page.settle();
      assert.deepEqual(page.built(), names(10, 15));
    },
    { saved: 1700 },
  );
});

test("a row that was pushed sideways keeps the cards it shows, not the ones it showed first", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card", 40));
    await page.measure();
    await page.near(1400);
    await page.settle();
    await page.push(1700);
    await page.rendered(10, 15);
    await page.settle();
    await page.skipped();
    await page.after(60_000);
    assert.deepEqual(page.built(), names(10, 15));
  });
});

test("a cell that takes several columns counts with all of them", async () => {
  await withRows(async (page) => {
    const wide = React.createElement(
      "div",
      { key: "wide", style: { gridColumn: "span 4" } },
      page.cards("wide", 1),
    );
    await page.render(
      React.createElement(page.Row, { key: "row" }, wide, ...page.cards("card", 9)),
    );
    await page.measure();
    await page.settle();
    await page.near(1400);
    await page.settle();
    assert.deepEqual(page.built(), ["wide0", "card0", "card1"]);
    assert.equal(page.width("wide0"), "660.0625");
  });
});

test("a row that is near while it still shows placeholders keeps its saved position for its cards", async () => {
  await withRows(
    async (page) => {
      const row = (props, ...children) =>
        React.createElement(page.Row, { key: "row", scrollKey: "row", ...props }, ...children);
      const placeholders = Array.from({ length: 6 }, (_, i) =>
        React.createElement("div", { key: `empty${i}` }),
      );
      await page.render(row({ alwaysActive: true }, ...placeholders));
      await page.measure();
      await page.near(1400);
      await page.settle();
      await page.render(row({ alwaysActive: false }, ...page.cards("card", 40)));
      await page.settle();
      assert.equal(page.offset(), 1700);
      assert.deepEqual(page.built(), names(10, 15));
    },
    { saved: 1700 },
  );
});

test("a near row follows a new width once it has settled", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    for (const width of [1040, 1120, 1200]) await page.measure(width);
    assert.equal(page.framesWanted(), 0, "nothing while it still changes");
    await page.after(200);
    await page.settle();
    await page.far();
    await page.after(60_000);
    await page.near(1400);
    await page.settle();
    // 1200 px hold seven cards.
    assert.deepEqual(page.built(), names(0, 6));
  });
});

test("a row that was on screen before follows the new width too", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(100);
    await page.container(1000);
    await page.settle();
    await page.far();
    await page.after(60_000);
    await page.measure(1200);
    await page.after(200);
    await page.settle();
    await page.near(1400);
    await page.settle();
    assert.deepEqual(page.built(), names(0, 6));
  });
});

test("a theme that gives the track its own columns decides what is shown and how wide it is", async () => {
  await withRows(async (page) => {
    page.column("280px");
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    // 1000 px show four columns of 280 px with a gap of 20 px.
    assert.deepEqual(page.built(), names(0, 3));
    assert.equal(page.width("card0"), "280");
  });
});

test("a track whose columns have no fixed width prepares nothing", async () => {
  await withRows(async (page) => {
    page.column("minmax(0px, 1fr)");
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    assert.deepEqual(page.built(), []);
    await page.rendered(0, 2);
    await page.settle();
    assert.deepEqual(page.built(), names(0, 2), "its observers still do");
    assert.equal(page.width("card0"), undefined);
  });
});

test("arrow keys do not see a prepared card before its row is rendered", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    assert.equal(page.skips("card0"), true);
    await page.rendered(0, 5);
    assert.equal(page.skips("card0"), false);
  });
});

test("arrow keys see the cards of a row that was rendered before they were built", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(600);
    await page.rendered(0, 5);
    await page.settle();
    assert.deepEqual(page.built(), names(0, 5));
    assert.equal(page.skips("card0"), false);
  });
});

test("a manga row says that it shows placeholders, as the Discover and Music rails do", () => {
  const source = readFileSync(
    new URL("../src/views/manga/manga-poster-row.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /alwaysActive=\{alwaysActive \|\| items === null\}/);
});

test("a near row that the browser renders leaves its cards to their observers", async () => {
  await withRows(async (page) => {
    page.browserRenders(true);
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    assert.deepEqual(page.built(), []);
    await page.rendered(0, 6);
    await page.settle();
    assert.deepEqual(page.built(), names(0, 6));
  });
});

test("a rendered row reads the columns of its theme when it builds a card", async () => {
  await withRows(async (page) => {
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    assert.equal(page.width("card5"), "150.015625");
    // On screen the theme's script has made the columns narrower: eight of them are in view.
    page.browserRenders(true);
    page.column("100px");
    await page.rendered(0, 8);
    await page.settle();
    assert.equal(page.width("card7"), "100");
    assert.equal(page.width("card0"), "150.015625", "a card that is built keeps what it was told");
  });
});

test("a rendered row gives up cells that the columns of its theme push out of view", async () => {
  await withRows(async (page) => {
    page.browserRenders(true);
    await page.render(page.row("card"));
    await page.measure();
    await page.near(1400);
    await page.settle();
    await page.beside(0, 19);
    await page.rendered(0, 7);
    // The theme's script widens the track: four cards are in view, a fifth is next to them.
    page.column("280px");
    await page.beside(5, 7);
    await page.settle();
    assert.deepEqual(page.built(), names(0, 4));
  });
});

test("a row that was on screen when it came near keeps its cards when the browser skips it later", async () => {
  await withRows(async (page) => {
    page.browserRenders(true);
    await page.render(page.row("card"));
    await page.measure();
    await page.near(100);
    await page.settle();
    await page.rendered(0, 5);
    await page.settle();
    page.browserRenders(false);
    await page.skipped();
    await page.after(60_000);
    assert.deepEqual(page.built(), names(0, 5));
  });
});

test("Big Picture keeps only the Standard rows that were on screen", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("front"), page.row("ahead"));
      await page.measure();
      await page.near(300, 1100);
      await page.seen(true, false);
      await page.settle();
      const front = page.built("front");
      assert.ok(front.length && page.built("ahead").length);
      const main = document.querySelector("main");
      main.dataset.standardCovered = "";
      await page.seen(false, false);
      await page.far();
      await page.after(16000);
      assert.deepEqual(page.built("front"), front);
      assert.deepEqual(page.built("ahead"), []);
      delete main.dataset.standardCovered;
      await page.near(300);
      await page.seen(true);
      await page.settle();
      await page.seen(false);
      await page.far();
      await page.after(16000);
      assert.deepEqual(page.built("front"), []);
    },
    { webOS: true },
  );
});

for (const shape of ["portrait", "landscape", "square", "rank", "service", "tile", "cta"]) {
  test(`parking a measured webOS ${shape} grid retires its mounted cells without rendering empty columns`, async () => {
    await withRows(
      async (page) => {
        await page.render(page.row("tile", 80, { shape }));
        await page.measure();
        await page.near(600);
        await page.settle();
        const count = page.built().length;
        assert.ok(count > 0 && page.cellsRendered.includes(79));
        page.cellsRendered.length = 0;
        await page.far();
        await page.after(300);
        assert.deepEqual(page.built(), []);
        const empty = document.querySelectorAll(".harbor-row-track > [data-row-placeholder]");
        assert.equal(empty.length, 80);
        assert.ok(Array.from(empty).every((slot) => !slot.childElementCount));
        const track = document.querySelector(".harbor-row-track");
        assert.equal(track.dataset.rowShape, shape);
        assert.equal(
          track.style.getPropertyValue("--row-placeholder-space"),
          shape === "square" || shape === "portrait" ? "46px" : "0px",
        );
        assert.equal(page.cellsRendered.length, count);
        await page.near(600);
        await page.settle();
        assert.equal(page.built().length, count);
        assert.ok(!page.cellsRendered.includes(79));
      },
      { webOS: true },
    );
  });
}

test("long LG catalog scrolls retire distant rows and a quick reversal cancels retirement", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("tile"));
      await page.measure();
      await page.near(300);
      await page.seen(true);
      await page.settle();
      const initial = page.built();
      assert.ok(initial.length);
      await page.seen(false);
      await page.far();
      await page.after(500);
      await page.near(1400);
      await page.after(2000);
      assert.deepEqual(page.built(), initial);
      await page.far();
      await page.after(1000);
      await page.after(300);
      assert.deepEqual(page.built(), []);
      await page.near(1300);
      await page.settle();
      assert.deepEqual(page.built(), initial);
    },
    { webOS: true, catalog: true, scrolling: true },
  );
});

test("only the opening TV columns of Continue Watching mount ahead of measurement", async () => {
  for (const webOS of [true, false]) {
    await withRows(
      async (page) => {
        await page.render(page.row("resume", 50, { webOsEagerColumns: 5 }));
        assert.equal(page.built().length, webOS ? 5 : 0);
      },
      { webOS, catalog: true },
    );
  }
});

test("returning to a webOS shelf starts at its previous width and still corrects on resize", async () => {
  await withRows(
    async (page) => {
      const props = { min: 260, shape: "landscape", webOsEagerColumns: 2, scrollKey: "resume" };
      const size = () =>
        document.querySelector(".harbor-row-track").style.getPropertyValue("--row-cell-width");
      await page.render(page.row("first", 10, props));
      await page.measure(1000);
      await page.settle();
      const measured = size();
      assert.notEqual(measured, "260px");
      await page.render(page.row("second", 10, props));
      assert.equal(size(), measured);
      await page.measure(1120);
      await page.settle();
      assert.notEqual(size(), measured);
      await page.render(page.row("third", 10, { ...props, scrollKey: "another" }));
      assert.equal(size(), "260px");
    },
    { webOS: true, catalog: true },
  );
});

test("webOS reserves landscape cells without mounting nested placeholders", async () => {
  await withRows(
    async (page) => {
      await page.render(
        page.row("wide", 30, { min: 260, shape: "landscape", webOsEagerColumns: 2 }),
      );
      const track = document.querySelector(".harbor-row-track");
      const slots = () => track.querySelectorAll("[data-row-placeholder]");
      assert.equal(slots().length, 28);
      assert.ok(Array.from(slots()).every((cell) => !cell.childElementCount));
      assert.equal(track.style.getPropertyValue("--row-placeholder-space"), "0px");
      await page.measure();
      await page.near(300);
      await page.settle();
      assert.deepEqual(page.cellMargins(), []);
      assert.deepEqual(page.built(), names(0, 3, "wide"));
      await page.push(420);
      await page.settle();
      assert.deepEqual(page.built(), names(0, 5, "wide"));
    },
    { webOS: true, catalog: true },
  );
});

test("parking Standard Home keeps only the visible LG rows ready for return", async () => {
  await withRows(
    async (page) => {
      const layer = document.querySelector("#app");
      layer.setAttribute("data-home-page", "");
      await page.render(
        React.createElement(
          page.ScrollRootContext.Provider,
          { value: layer },
          page.row("visible"),
          page.row("below"),
        ),
      );
      await page.measure();
      await page.near(300, 1200);
      await page.seen(true, false);
      await page.settle();
      const visible = page.built("visible");
      assert.ok(visible.length && page.built("below").length);
      layer.setAttribute("data-layer-inactive", "");
      await page.seen(false, false);
      await page.far();
      await page.after(16000);
      assert.deepEqual(page.built(), visible);
      layer.removeAttribute("data-layer-inactive");
      await page.near(300);
      await page.seen(true);
      await page.settle();
      assert.deepEqual(page.built(), visible);
      await page.far();
      await page.seen(false);
      await page.after(16000);
      assert.deepEqual(page.built(), []);
    },
    { webOS: true },
  );
});

test("a featured LG rail can retain its visible columns without eagerly mounting the list", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("resume", 50, { retainWindow: true }));
      await page.measure();
      await page.settle();
      assert.deepEqual(page.built(), []);
      await page.near(300);
      await page.settle();
      const first = page.built();
      assert.ok(first.length && first.length < 50);
      await page.far();
      await page.after(1000);
      await page.after(300);
      assert.deepEqual(page.built(), first);
      await page.render(page.row("resume", 50, { retainWindow: false }));
      await page.far();
      await page.after(1000);
      await page.after(300);
      assert.deepEqual(page.built(), []);
    },
    { webOS: true, catalog: true, scrolling: true },
  );
});

test("vertical wheel input keeps a measured LG row on its cached width", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("first"));
      await page.near(300);
      await page.container(1000);
      await page.settle();
      const track = document.querySelector(".harbor-row-track");
      let reads = 0;
      Object.defineProperty(track, "clientWidth", {
        get() {
          reads++;
          return 1000;
        },
      });
      const wheel = (deltaX, deltaY) =>
        track.dispatchEvent(new window.WheelEvent("wheel", { deltaX, deltaY }));
      wheel(0, 120);
      await page.container(960);
      await page.settle();
      assert.equal(reads, 0);
      wheel(120, 0);
      await page.container(940);
      await page.settle();
      assert.ok(reads > 0);
    },
    { webOS: true, catalog: true },
  );
});

test("a retained rail shares the row measurement and releases its surface out of range", async () => {
  await withRows(
    async (page) => {
      const renderTrack = (width, near) =>
        React.createElement("div", {
          "data-track-width": width,
          "data-track-near": String(near),
        });
      await page.render(page.row("catalog", 20, { renderTrack }));
      await page.container(1000);
      await page.settle();
      const surface = () => document.querySelector("[data-track-width]");
      assert.equal(surface().dataset.trackNear, "false");
      await page.near(400);
      await page.settle();
      assert.equal(surface().dataset.trackNear, "true");
      assert.equal(document.querySelector(".harbor-row-track"), null);
      assert.ok(Number(surface().dataset.trackWidth) > 144);
      const first = surface().dataset.trackWidth;
      await page.container(846);
      await page.settle();
      assert.notEqual(surface().dataset.trackWidth, first);
      await page.far();
      await page.settle();
      assert.equal(surface().dataset.trackNear, "false");
      await page.render(page.row("catalog"));
      assert.equal(surface(), null);
      assert.ok(document.querySelector(".harbor-row-track"));
    },
    { webOS: true, catalog: true },
  );
});

test("returning to a TV tab leaves an untouched row parked and resets a moved row", async () => {
  await withRows(
    async (page) => {
      await page.render(page.row("card", 40, { scrollKey: "home:popular" }));
      await page.measure();
      await page.near(0);
      await page.settle();
      const track = document.querySelector(".harbor-row-track");
      let offset = 0;
      const writes = [];
      Object.defineProperty(track, "scrollLeft", {
        get: () => offset,
        set: (left) => {
          writes.push(left);
          offset = left;
        },
      });
      const reset = async () => {
        window.dispatchEvent(
          new window.CustomEvent("harbor:reset-row-scrolls", {
            detail: { prefix: "home:" },
          }),
        );
        await page.frame();
      };
      await reset();
      assert.deepEqual(writes, []);
      await page.push(400);
      await reset();
      assert.equal(page.offset(), 0);
      assert.deepEqual(writes, [400, 0]);
      await reset();
      assert.deepEqual(writes, [400, 0]);
    },
    { webOS: true },
  );
});
