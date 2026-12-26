import assert from "node:assert/strict";
import test from "node:test";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";

const VIEW = 800;

// useScrollMemory on a page that is built anew: `blocks` are the children of the scroller from top to
// bottom, each a list of sections. Time, sizes and the browser's own scroll limit are played here.
function openPage(saved, blocks, options) {
  const source = readSource("src/lib/view.tsx");
  const start = source.indexOf("function entranceShift(");
  const end = source.indexOf("\n}", source.indexOf("export function useScrollMemory", start));
  assert.ok(start >= 0 && end > start);
  const timers = new Map();
  const onPage = new Map();
  const onWindow = new Map();
  const early = new Set();
  const observed = new Set();
  let snapshot = saved;
  let nextId = 0;
  let now = 5000;
  let top = 0;
  let writes = 0;
  let limited = false;
  let parked = false;
  let resized;
  let close;
  let save;
  const listen = (map) => ({
    addEventListener: (type, run, capture) => {
      map.set(type, [...(map.get(type) ?? []), run]);
      if (capture === true) early.add(run);
    },
    removeEventListener: (type, run) => {
      const left = (map.get(type) ?? []).filter((other) => other !== run);
      if (left.length) map.set(type, left);
      else map.delete(type);
    },
  });
  const heightOf = (block) => block.sections.reduce((sum, section) => sum + section.height, 0);
  const pageHeight = () => blocks.reduce((sum, block) => sum + heightOf(block), 0);
  const sections = () => blocks.flatMap((block) => block.sections);
  const place = (section) =>
    sections()
      .slice(0, sections().indexOf(section))
      .reduce((sum, other) => sum + other.height, 0);
  const anchorOf = (section) => ({
    dataset: { scrollAnchor: section.key },
    getClientRects: () => [{}],
    getAnimations: () => (section.shift ? [{}] : []),
    getBoundingClientRect: () => ({
      top: place(section) + (section.shift ?? 0) - top,
      height: section.height,
    }),
    section,
  });
  const child = (index) =>
    blocks[index] && {
      block: blocks[index],
      matches: () => false,
      get nextElementSibling() {
        return child(index + 1);
      },
    };
  const scroller = {
    style: { overflowAnchor: "" },
    get firstElementChild() {
      return child(0);
    },
    get scrollTop() {
      return top;
    },
    set scrollTop(value) {
      writes++;
      top = Math.max(0, Math.min(value, pageHeight() - VIEW));
    },
    get clientHeight() {
      return parked ? 0 : VIEW;
    },
    get scrollHeight() {
      return Math.max(VIEW, pageHeight());
    },
    closest: () => (parked ? {} : null),
    getBoundingClientRect: () => ({ top: 0 }),
    querySelectorAll: () =>
      sections()
        .filter((section) => section.key)
        .map(anchorOf),
    querySelector: (selector) => {
      const found = sections().find(
        (section) => section.key && selector.includes(`"${section.key}"`),
      );
      return found ? anchorOf(found) : null;
    },
    ...listen(onPage),
  };
  const { useScrollMemory } = loadModule(
    source.slice(start, end + 2),
    {},
    {
      useRef: (current) => ({ current }),
      useScenePort: () => {},
      useViewActions: () => ({
        rememberScroll: (_key, value) => (snapshot = value),
        recallScroll: () => snapshot,
        registerScrollSave: (run) => {
          save = run;
          return () => {};
        },
      }),
      useSettings: () => ({ settings: { smoothScroll: false } }),
      useSmoothWheel: () => {},
      useEffect: () => {},
      useLayoutEffect: (effect) => (close = effect()),
      noteScrollActivity: () => {},
      performance: { now: () => now },
      getComputedStyle: (anchor) => ({ transform: anchor.section.shift }),
      DOMMatrix: class {
        constructor(shift) {
          this.m42 = shift;
        }
      },
      isTvBuild: () => false,
      ResizeObserver: class {
        constructor(run) {
          resized = run;
        }
        observe(target) {
          observed.add(target.block ?? "scroller");
        }
        unobserve(target) {
          observed.delete(target.block ?? "scroller");
        }
        disconnect() {
          observed.clear();
        }
      },
      CSS: { escape: (value) => value },
      window: {
        setTimeout: (run, delay) => (timers.set(++nextId, { run, at: now + delay }), nextId),
        ...listen(onWindow),
      },
      clearTimeout: (id) => timers.delete(id),
    },
  );
  useScrollMemory("page", { current: scroller }, true, false, options);
  const fire = (map, type, event) => (map.get(type) ?? []).forEach((run) => run(event));
  return {
    scroller,
    observed,
    timers,
    writes: () => writes,
    snapshot: () => snapshot,
    // The menu entry of a page forgets where it stood.
    forget: () => (snapshot = null),
    save: () => save(),
    // Another page lies over this one, or no longer does.
    park: (under) => {
      parked = under;
      resized();
    },
    close: () => close(),
    listeners: () => onPage.size + onWindow.size,
    input: (type, event) =>
      fire(type === "keydown" ? onWindow : onPage, type, { timeStamp: now, ...event }),
    // The arrow keys belong to the app's own navigation, which ends them on their way down.
    arrowKey: () =>
      (onWindow.get("keydown") ?? [])
        .filter((run) => early.has(run))
        .forEach((run) => run({ timeStamp: now })),
    // Somebody scrolls: a person, a focused card, or code.
    scrollTo: (value) => {
      top = value;
      fire(onPage, "scroll");
    },
    // The page changes, and the observer hears of it only if it watches the block that changed. When
    // the browser moves a page that got too short, it says so one picture later, or at once if
    // somebody asked for a size in between.
    change: (block, run, asked = false) => {
      run(block);
      if (limited) fire(onPage, "scroll");
      const max = Math.max(0, pageHeight() - VIEW);
      limited = top > max;
      top = Math.min(top, max);
      if (limited && asked) {
        limited = false;
        fire(onPage, "scroll");
      }
      if (observed.has(block)) resized();
    },
    wait: (ms) => {
      const until = now + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at);
        if (!next.length) break;
        const [id, timer] = next[0];
        timers.delete(id);
        now = timer.at;
        timer.run();
      }
      now = until;
    },
  };
}

const block = (...sections) => ({ sections });
const grow = (key, height) => (target) => {
  const section = target.sections.find((entry) => entry.key === key);
  if (section) section.height = height;
  else target.sections.push({ key, height });
};

test("a page whose rows are not its first child goes back to its place when they arrive", () => {
  const rows = block({ height: 330 });
  const page = openPage({ anchor: "row:action", delta: 70, fallback: 1100 }, [
    block({ height: 702 }),
    rows,
  ]);
  assert.equal(page.scroller.scrollTop, 0, "too short so far");
  page.change(rows, (target) => {
    target.sections.push({ key: "row:top", height: 380 }, { key: "row:action", height: 5000 });
  });
  assert.equal(page.scroller.scrollTop, 702 + 330 + 380 + 70);
});

test("a section above that grows later does not push the row away", () => {
  const content = block(
    { height: 700 },
    { key: "row:a", height: 340 },
    { key: "row:b", height: 5000 },
  );
  const page = openPage({ anchor: "row:b", delta: 30, fallback: 1070 }, [content]);
  assert.equal(page.scroller.scrollTop, 1070);
  assert.equal(page.scroller.style.overflowAnchor, "none");
  page.change(content, () => (content.sections[0].height = 972));
  assert.equal(page.scroller.scrollTop, 1342);
  page.wait(1200);
  page.change(content, () => (content.sections[0].height = 900));
  assert.equal(page.scroller.scrollTop, 1270, "a slow PC takes a second between two changes");
});

test("a row that is still missing leaves the page at the saved pixels until it comes", () => {
  const content = block({ key: "row:other", height: 4000 });
  const page = openPage({ anchor: "row:b", delta: 30, fallback: 1070 }, [content]);
  assert.equal(page.scroller.scrollTop, 1070);
  page.wait(5000);
  page.change(content, () => {
    content.sections.unshift({ height: 1500 }, { key: "row:b", height: 380 });
  });
  assert.equal(page.scroller.scrollTop, 1530);
});

test("a page without marked sections waits for a slow list too", () => {
  const list = block({ height: 1000 });
  const page = openPage({ delta: 0, fallback: 3000 }, [list]);
  assert.equal(page.scroller.scrollTop, 200, "as far as the loading boxes reach");
  for (const height of [2400, 5000]) {
    page.wait(5000);
    page.change(list, () => (list.sections[0].height = height));
  }
  assert.equal(page.scroller.scrollTop, 3000);
  page.wait(1600);
  assert.equal(page.timers.size, 0);
});

test("the place is found without the way a section slides in", () => {
  const hero = { key: "hero", height: 838, shift: 16 };
  const page = openPage({ anchor: "hero", delta: 788, fallback: 788 }, [
    block(hero, { height: 5000 }),
  ]);
  assert.equal(page.scroller.scrollTop, 788);
});

test("nothing keeps running once the page has come to rest", () => {
  const first = block({ height: 700 });
  const rows = block({ key: "row:a", height: 5000 });
  const page = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [first, rows]);
  page.wait(1600);
  assert.equal(page.timers.size, 0);
  assert.equal(page.scroller.style.overflowAnchor, "");
  assert.equal(page.observed.has(rows), false);
  const writes = page.writes();
  page.change(first, () => (first.sections[0].height = 900));
  assert.equal(page.writes(), writes);
  page.scrollTo(1500);
  page.wait(400);
  assert.equal(page.snapshot().fallback, 1500);
  page.close();
  assert.equal(page.listeners() + page.timers.size, 0);
});

test("a page that never fills stops waiting after half a minute", () => {
  const rows = block({ height: 100 });
  const page = openPage({ anchor: "row:a", delta: 0, fallback: 3000 }, [
    block({ height: 900 }),
    rows,
  ]);
  page.wait(30_000);
  assert.equal(page.timers.size, 0);
  assert.equal(page.scroller.style.overflowAnchor, "");
  page.change(rows, grow("row:a", 9000));
  assert.equal(page.scroller.scrollTop, 0);
});

test("an arrow key lets go of the place", () => {
  const rows = block({ height: 900 });
  const page = openPage({ anchor: "row:a", delta: 0, fallback: 3000 }, [
    block({ height: 702 }),
    rows,
  ]);
  page.arrowKey();
  page.scrollTo(300);
  page.change(rows, grow("row:a", 9000));
  assert.equal(page.scroller.scrollTop, 300);
});

test("a person who scrolls is never pulled back", () => {
  for (const type of ["wheel", "pointerdown", "touchstart", "keydown"]) {
    const rows = block({ height: 900 });
    const early = openPage({ anchor: "row:a", delta: 0, fallback: 3000 }, [
      block({ height: 702 }),
      rows,
    ]);
    early.input(type);
    early.scrollTo(300);
    early.change(rows, grow("row:a", 9000));
    assert.equal(early.scroller.scrollTop, 300, `${type} while the page still fills`);
    early.wait(400);
    assert.equal(early.snapshot().fallback, 300, "the new place is remembered");

    const above = { height: 700 };
    const content = block(above, { key: "row:a", height: 5000 });
    const late = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [content]);
    late.input(type);
    late.scrollTo(1400);
    late.change(content, () => (above.height = 900));
    assert.equal(late.scroller.scrollTop, 1400, `${type} while the place is held`);
  }
});

test("a scroll that no input announced lets go of the place too", () => {
  const above = { height: 700 };
  const content = block(above, { key: "row:a", height: 5000 });
  const page = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [content]);
  page.scrollTo(0);
  page.change(content, () => (above.height = 900));
  assert.equal(page.scroller.scrollTop, 0);
  page.wait(400);
  assert.equal(page.snapshot().fallback, 0);

  const down = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [
    block({ height: 700 }, { key: "row:a", height: 5000 }),
  ]);
  down.scrollTo(1300);
  down.wait(400);
  assert.equal(down.snapshot().fallback, 1300);
});

test("a rounded position is not somebody's scroll, and a title page keeps its place anyway", () => {
  for (const [to, options] of [
    [801, undefined],
    [400, { followLayout: true }],
  ]) {
    const above = { height: 700 };
    const content = block(above, { key: "row:a", height: 5000 });
    const page = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [content], options);
    page.scrollTo(to);
    page.change(content, () => (above.height = 900));
    assert.equal(page.scroller.scrollTop, 1000);
  }
});

test("a page whose place was forgotten is let go of", () => {
  const content = block({ height: 700 }, { key: "row:a", height: 5000 });
  const page = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [content]);
  page.forget();
  page.change(content, () => (content.sections[0].height = 900));
  assert.equal(page.scroller.style.overflowAnchor, "");
  assert.equal(page.timers.size, 0);
});

test("a page that was only covered keeps its place on Back and starts at its top on a click", () => {
  const page = openPage(null, [block({ height: 6000 })]);
  page.scrollTo(900);
  page.save();
  page.park(true);
  page.park(false);
  assert.equal(page.scroller.scrollTop, 900);
  page.save();
  page.park(true);
  page.forget();
  page.park(false);
  assert.equal(page.scroller.scrollTop, 0);
});

test("a page that gets shorter for a moment keeps its place", () => {
  for (const asked of [false, true]) {
    const row = { key: "row:a", height: 5000 };
    const content = block({ height: 700 }, row);
    const page = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [content]);
    page.change(content, () => (row.height = 300), asked);
    assert.equal(page.scroller.scrollTop, 200, "the browser's own limit");
    page.change(content, () => (row.height = 5000));
    assert.equal(page.scroller.scrollTop, 800);
  }
});

test("a page whose rows are gone for longer keeps its place too", () => {
  const content = block({ height: 700 }, { key: "row:a", height: 5000 });
  const page = openPage({ anchor: "row:a", delta: 100, fallback: 800 }, [content]);
  page.change(content, () => content.sections.pop());
  page.wait(4000);
  page.change(content, grow("row:a", 5000));
  assert.equal(page.scroller.scrollTop, 800);
});

test("the end of a page that is a little shorter than before is its end, not its top", () => {
  const above = { height: 700 };
  const content = block(above, { key: "row:a", height: 1000 });
  const page = openPage({ anchor: "row:a", delta: 300, fallback: 1000 }, [content]);
  assert.equal(page.scroller.scrollTop, 900);
  page.change(content, () => (above.height = 760));
  assert.equal(page.scroller.scrollTop, 960);
  page.wait(1600);
  assert.equal(page.timers.size, 0);
  assert.equal(page.scroller.style.overflowAnchor, "");
});

test("the key that went back does not count as an input on the page it opens", () => {
  const rows = block({ height: 900 });
  const page = openPage({ anchor: "row:a", delta: 0, fallback: 1602 }, [
    block({ height: 702 }),
    rows,
  ]);
  page.input("keydown", { timeStamp: 4990 });
  page.input("keydown", { repeat: true });
  page.change(rows, grow("row:a", 9000));
  assert.equal(page.scroller.scrollTop, 1602);
});

test("leaving before the page has come to rest keeps the old place", () => {
  const saved = { anchor: "row:a", delta: 0, fallback: 3000 };
  const page = openPage(saved, [block({ height: 1000 })]);
  page.save();
  page.close();
  assert.equal(page.snapshot(), saved);
});

test("Home goes to the top when Home is pressed, not when it is built", () => {
  const source = readSource("src/lib/view.tsx");
  const start = source.indexOf("export function useHomeReset(");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  let tick = 4;
  let seen;
  const { useHomeReset } = loadModule(
    source.slice(start, end + 2),
    {},
    {
      HomeResetContext: {},
      useContext: () => tick,
      useRef: (value) => (seen ??= { current: value }),
      useEffect: (effect) => effect(),
    },
  );
  const calls = [];
  const ref = { current: { scrollTo: (to) => calls.push(to.top) } };
  useHomeReset(ref);
  assert.deepEqual(calls, []);
  tick = 5;
  useHomeReset(ref);
  useHomeReset(ref);
  assert.deepEqual(calls, [0]);
});
