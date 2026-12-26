import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import * as React from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { chosen } from "../src/lib/chosen.ts";
import { pass, stopPage } from "./helpers/flaky-service.ts";

const pageErrors: unknown[] = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on("jsdomError", (error) => pageErrors.push(error));
const dom = new JSDOM('<main id="root"></main>', {
  url: "https://fixture.invalid",
  pretendToBeVisual: true,
  virtualConsole,
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  Element: dom.window.Element,
  Node: dom.window.Node,
  HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  HTMLSelectElement: dom.window.HTMLSelectElement,
  HTMLDialogElement: dom.window.HTMLDialogElement,
  HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
  Event: dom.window.Event,
  KeyboardEvent: dom.window.KeyboardEvent,
  CustomEvent: dom.window.CustomEvent,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  IS_REACT_ACT_ENVIRONMENT: true,
});
document.hasFocus = () => true;

// jsdom has no layout: an element's place is what its `data-at="left top width height"` says.
const shape = dom.window.HTMLElement.prototype;
shape.scrollIntoView = () => {};
const scrolledTo: { id: string; top?: number }[] = [];
shape.scrollTo = function (this: HTMLElement, to?: ScrollToOptions | number) {
  scrolledTo.push({ id: this.id, top: typeof to === "object" ? to.top : to });
};
dom.window.scrollTo = () => {};
shape.getBoundingClientRect = function (this: HTMLElement) {
  const [left, top, width, height] = (this.dataset.at ?? "0 0 1600 1000").split(" ").map(Number);
  return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
};
shape.getClientRects = function (this: HTMLElement) {
  return [this.getBoundingClientRect()] as unknown as DOMRectList;
};

// The browsers of older TVs throw at these, so no key press may need them.
for (const name of ["closest", "matches", "querySelector", "querySelectorAll"] as const) {
  const real = dom.window.Element.prototype[name] as (selector: string) => unknown;
  dom.window.Element.prototype[name] = function (this: Element, selector: string) {
    if (/:(has|is|where)\(|:focus-visible/.test(selector))
      throw new SyntaxError(`An older TV does not know "${selector}"`);
    return real.call(this, selector);
  } as never;
}

// Load after the DOM globals exist; both touch them on import.
const { createRoot } = await import("react-dom/client");
const { dispatchTvNav, focusTvPageDefault, turnTvPage, useKeyboardNavigation } =
  await import("../src/lib/keyboard-navigation.ts");

stopPage(dom.window);

let root: Root | null = null;

let pagesLeft = 0;

async function show(page: React.ReactNode) {
  pagesLeft = 0;
  function Shell() {
    useKeyboardNavigation({
      wrap: false,
      onBack: () => {
        pagesLeft++;
        return true;
      },
    });
    return page;
  }
  root = createRoot(document.getElementById("root")!);
  await act(async () => root!.render(<Shell />));
}

function press(key: string) {
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new dom.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
  return document.activeElement?.id;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  assert.deepEqual(pageErrors.splice(0).map(String), []);
});

/** Splits a style sheet into its rules, each with the cascade layer it stands in. */
function rulesOf(css: string, layer = ""): { layer: string; selector: string; body: string }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: { layer: string; selector: string; body: string }[] = [];
  for (let at = 0; ;) {
    const open = text.indexOf("{", at);
    if (open < 0) return rules;
    let depth = 1;
    let end = open + 1;
    for (; depth > 0 && end < text.length; end++) {
      if (text[end] === "{") depth++;
      if (text[end] === "}") depth--;
    }
    const selector = text.slice(at, open).trim();
    const body = text.slice(open + 1, end - 1);
    if (selector.startsWith("@layer")) rules.push(...rulesOf(body, selector.slice(6).trim()));
    else rules.push({ layer, selector, body });
    at = end;
  }
}

test("the focus ring never takes a button out of its place", async () => {
  await show(<button id="only" data-at="0 0 100 40" />);
  assert.equal(press("ArrowDown"), "only");

  const css = document.querySelector("style[data-tv-focus-styles]")?.textContent ?? "";
  const placing = rulesOf(css).filter((rule) => /(^|[\s;])(position|z-index)\s*:/.test(rule.body));
  // A rule outside the layers beats Tailwind's `absolute` and `fixed`, whatever its selector.
  assert.deepEqual(
    placing.filter((rule) => rule.layer !== "base").map((rule) => rule.selector),
    [],
  );
  for (const marker of [
    "data-tv-focused",
    "data-tv-search-nav-focused",
    "data-tv-search-editing-focused",
    "data-search-editing",
  ]) {
    assert.ok(
      placing.some((rule) => rule.selector.includes(`[${marker}="true"]`)),
      `${marker} still lifts what has no place of its own`,
    );
  }
});

function Tabs({ own, tools = false }: { own: boolean; tools?: boolean }) {
  return (
    <>
      <button id="above" data-at="0 0 100 40" />
      <div
        role="tablist"
        onKeyDown={(event) => {
          if (own && event.key === "ArrowRight") document.getElementById("tab-2")!.focus();
        }}
      >
        <button role="tab" id="tab-1" data-at="0 100 100 40" />
        <button role="tab" id="tab-2" tabIndex={own ? -1 : 0} data-at="200 100 100 40" />
      </div>
      <button id="beside" data-at="100 100 40 40" />
      {tools && <button id="tools" data-at="400 100 100 40" />}
      <button id="below" data-at="0 200 100 40" />
    </>
  );
}

test("up and down leave a row of tabs", async () => {
  await show(<Tabs own />);
  document.getElementById("tab-1")!.focus();
  assert.equal(press("ArrowDown"), "below");
  document.getElementById("tab-1")!.focus();
  assert.equal(press("ArrowUp"), "above");
});

test("left and right stay with the tabs only where the row moves between them itself", async () => {
  await show(<Tabs own />);
  document.getElementById("tab-1")!.focus();
  assert.equal(press("ArrowRight"), "tab-2");
  await act(async () => root!.unmount());

  await show(<Tabs own={false} />);
  document.getElementById("tab-1")!.focus();
  assert.equal(press("ArrowRight"), "beside");
  assert.equal(press("ArrowRight"), "tab-2");
});

test("the last tab lets the keys go on to what stands beside the row", async () => {
  await show(<Tabs own tools />);
  document.getElementById("tab-2")!.focus();
  assert.equal(press("ArrowRight"), "tools");
});

/** Three tabs, one of them in a box of its own, with something above and below them. */
const ChoiceRow = ({ on, tab, above = true }: { on: string; tab: boolean; above?: boolean }) => {
  const told = (id: string) =>
    tab ? { role: "tab" as const, "aria-selected": id === on } : chosen(id === on);
  return (
    <>
      {above && <button id="above" data-at="0 0 100 40" />}
      <div>
        <button id="discover" {...told("discover")} data-at="0 100 100 40" />
        <div>
          <button id="browse" {...told("browse")} data-at="200 100 100 40" />
        </div>
        <button id="installed" {...told("installed")} data-at="400 100 100 40" />
      </div>
      <div>
        <button id="newest" {...chosen(false)} data-at="0 200 100 40" />
        <button id="best" {...chosen(true)} data-at="200 200 100 40" />
      </div>
      <button id="below" data-at="0 300 100 40" />
    </>
  );
};

for (const tab of [true, false]) {
  test(`the keys come to a row of choices at the chosen one (${tab ? "tab" : "button"})`, async () => {
    await show(<ChoiceRow on="installed" tab={tab} />);
    document.getElementById("above")!.focus();
    assert.equal(press("ArrowDown"), "installed");
    assert.equal(press("ArrowLeft"), "browse");
    assert.equal(press("ArrowDown"), "best");
    assert.equal(press("ArrowDown"), "below");
    assert.equal(press("ArrowUp"), "best");
    assert.equal(press("ArrowUp"), "installed");
  });
}

test("a page that begins with a row of choices begins at the chosen one", async () => {
  await show(<ChoiceRow on="browse" tab={false} above={false} />);
  assert.equal(press("ArrowDown"), "browse");
});

test("inside a row in two lines the keys go down to the second one", async () => {
  await show(
    <div>
      <button id="one" {...chosen(true)} data-at="0 0 100 40" />
      <button id="two" {...chosen(false)} data-at="200 0 100 40" />
      <button id="three" {...chosen(false)} data-at="200 100 100 40" />
    </div>,
  );
  document.getElementById("two")!.focus();
  assert.equal(press("ArrowDown"), "three");
});

test("without a chosen one the keys come to the nearest", async () => {
  await show(<ChoiceRow on="" tab={false} />);
  document.getElementById("above")!.focus();
  assert.equal(press("ArrowDown"), "discover");
});

for (const role of ["tabpanel", "region", "group"]) {
  test(`the keys go into a ${role} that can be scrolled, not only onto it`, async () => {
    await show(
      <>
        <button id="above" data-at="0 0 100 40" />
        <div id="box" role={role} tabIndex={0} data-at="0 100 1600 800">
          <button id="first" data-at="0 100 100 40" />
          <div id="card" role="button" tabIndex={0} data-at="0 200 100 40">
            <button id="inside" data-at="0 200 20 20" />
          </div>
        </div>
      </>,
    );
    assert.equal(press("ArrowDown"), "above");
    assert.equal(press("ArrowDown"), "first");
    assert.equal(press("ArrowDown"), "card", "a card is one stop, with what lies in it");
    assert.equal(press("ArrowDown"), "card");
  });
}

test("a box with nothing to press in it is a stop of its own, so that it can be read", async () => {
  await show(
    <>
      <button id="above" data-at="0 0 100 40" />
      <div id="box" role="region" tabIndex={0} data-at="0 100 1600 800" />
    </>,
  );
  assert.equal(press("ArrowDown"), "above");
  assert.equal(press("ArrowDown"), "box");
});

test("a button that floats over the page comes after everything on the page", async () => {
  const page = (rest: React.ReactNode) => (
    <>
      <button id="card-1" data-at="0 100 100 200" />
      <div style={{ position: "fixed" }}>
        <button id="to-top" data-at="900 700 36 36" />
      </div>
      {rest}
    </>
  );
  await show(page(<button id="card-2" data-at="0 800 100 200" />));
  assert.equal(press("ArrowDown"), "card-1");
  assert.equal(press("ArrowDown"), "card-2");
  assert.equal(press("ArrowUp"), "card-1");
  await act(async () => root!.unmount());

  await show(page(null));
  assert.equal(press("ArrowDown"), "card-1");
  assert.equal(press("ArrowDown"), "to-top", "at the end of the page it is reached");
  assert.equal(press("ArrowUp"), "card-1");
});

test("the page scrolls on before the keys go to a floating button", async () => {
  await show(
    <>
      <button id="card-1" data-at="0 100 100 200" />
      <button id="to-top" style={{ position: "fixed" }} data-at="900 700 36 36" />
    </>,
  );
  const main = document.getElementById("root")!;
  const scrolled: number[] = [];
  Object.defineProperties(main, {
    scrollHeight: { value: 5000, configurable: true },
    clientHeight: { value: 1000, configurable: true },
    scrollBy: {
      value: (to: ScrollToOptions) => scrolled.push(to.top ?? 0),
      configurable: true,
    },
  });
  try {
    assert.equal(press("ArrowDown"), "card-1");
    assert.equal(press("ArrowDown"), "card-1");
    assert.equal(scrolled.length, 1);
  } finally {
    for (const key of ["scrollHeight", "clientHeight", "scrollBy"])
      Reflect.deleteProperty(main, key);
  }
});

function Layers({ open, rows = true }: { open: "list" | "title"; rows?: boolean }) {
  const layer = (top: boolean) =>
    top ? { className: "harbor-layer-active" } : { className: "hidden", "data-layer-inactive": "" };
  return (
    <>
      <div {...layer(open === "list")}>
        <button id="list-first" data-at="0 0 100 40" />
        {rows && <button id="list-second" data-at="0 100 100 40" />}
      </div>
      <div {...layer(open === "title")}>
        <button id="title-first" data-at="0 0 100 40" />
        <button id="title-second" data-at="0 100 100 40" />
      </div>
    </>
  );
}

test("coming back to a page leads to the button one left it from", async () => {
  let go: (props: React.ComponentProps<typeof Layers>) => void = () => {};
  function Shell() {
    const [props, set] = React.useState<React.ComponentProps<typeof Layers>>({ open: "list" });
    go = set;
    return <Layers {...props} />;
  }
  await show(<Shell />);
  const turnTo = async (props: React.ComponentProps<typeof Layers>, resume: boolean) => {
    await act(async () => go(props));
    (document.activeElement as HTMLElement).blur();
    turnTvPage(props.open === "list" ? 1 : 2, resume);
    focusTvPageDefault();
    return document.activeElement?.id;
  };

  turnTvPage(1, false);
  press("ArrowDown");
  assert.equal(press("ArrowDown"), "list-second");
  assert.equal(await turnTo({ open: "title" }, false), "title-first");
  assert.equal(press("ArrowDown"), "title-second");
  assert.equal(await turnTo({ open: "list" }, true), "list-second");
  assert.equal(
    await turnTo({ open: "title" }, false),
    "title-first",
    "a page opened anew starts at its top",
  );
  assert.equal(
    await turnTo({ open: "list", rows: false }, true),
    "list-first",
    "the button is gone",
  );
});

test("a page that opens stays where it is while its first place is wholly in sight", async () => {
  const brought: (string | undefined)[] = [];
  const before = shape.scrollIntoView;
  shape.scrollIntoView = (to) => void brought.push(typeof to === "object" ? to.block : "start");
  try {
    for (const [at, marked, moves] of [
      ["300 660 200 50", true, []],
      ["300 660 200 50", undefined, []],
      ["300 980 200 50", true, ["center"]],
      ["300 -20 200 50", undefined, ["center"]],
      ["300 1400 200 50", undefined, ["center"]],
    ] as const) {
      await show(
        <div className="harbor-layer-active">
          <button id="play" data-at={at} data-tv-initial-focus={marked} />
        </div>,
      );
      (document.activeElement as HTMLElement).blur();
      turnTvPage(1, false);
      brought.length = 0;
      focusTvPageDefault();
      assert.equal(document.activeElement?.id, "play");
      assert.deepEqual(brought, moves, at);
      await act(async () => root?.unmount());
      root = null;
    }
  } finally {
    shape.scrollIntoView = before;
  }
});

test("a page drawn anew gives back the same tile, or one that is on screen", async () => {
  // The page has been scrolled: its top is above the window. It is thrown away as a whole.
  const page = (key: string, tiles: string[]) => (
    <div className="harbor-layer-active" key={key}>
      <div>
        <button id={`${key}-top`} data-at="0 -900 100 40" />
        {tiles.map((name, i) => (
          <button key={name} id={`${key}-${name}`} data-at={`${i * 300} 500 200 100`}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
  let go: (next: React.ReactNode) => void;
  function Shell() {
    const [now, set] = React.useState<React.ReactNode>(page("a", ["Comedy", "Thriller"]));
    go = set;
    return now;
  }
  await show(<Shell />);
  const back = async (key: string, tiles: string[], wait = false) => {
    await act(async () => go(page(key, tiles)));
    turnTvPage(1, true);
    focusTvPageDefault({ wait });
    return document.activeElement?.id;
  };
  turnTvPage(1, false);
  document.getElementById("a-Comedy")!.focus();
  assert.equal(press("ArrowRight"), "a-Thriller");
  assert.equal(await back("b", ["Drama", "Comedy", "Thriller"]), "b-Thriller");
  assert.equal(await back("c", [], true), "", "its row is not there yet");
  assert.equal(await back("d", ["Drama", "Thriller"], true), "d-Thriller");
  assert.equal(await back("e", ["Drama", "Comedy", "War"]), "e-Comedy");
});

test("a short row between two wide ones is not skipped", async () => {
  await show(
    <>
      <button id="above" data-at="300 100 1000 100" />
      <button id="off" data-at="310 230 50 40" />
      <button id="on" data-at="370 230 50 40" />
      <button id="below" data-at="350 320 950 40" />
      <button id="end" data-at="350 400 950 40" />
    </>,
  );
  assert.equal(press("ArrowDown"), "above");
  assert.equal(press("ArrowDown"), "on");
  assert.equal(press("ArrowLeft"), "off");
  assert.equal(press("ArrowDown"), "below");
  assert.equal(press("ArrowDown"), "end");
  assert.equal(press("ArrowUp"), "below");
  assert.equal(press("ArrowUp"), "on");
  assert.equal(press("ArrowUp"), "above");
});

test("a choice at the end of its line is not skipped on the way to a wide one", async () => {
  await show(
    <>
      <button id="profile" data-at="0 100 130 140" />
      <button id="shared" data-at="800 300 80 40" />
      <button id="allow" data-at="0 400 900 80" />
    </>,
  );
  assert.equal(press("ArrowDown"), "profile");
  assert.equal(press("ArrowDown"), "shared");
  assert.equal(press("ArrowDown"), "allow");
});

test("choices that go on in a second line are not left from the first", async () => {
  await show(
    <>
      <div>
        <button id="all" data-at="30 100 90 40" />
        <button id="history" data-at="130 100 90 40" />
        <button id="stats" data-at="230 100 90 40" />
        <button id="favorites" data-at="30 150 100 40" />
      </div>
      <button id="sort" data-at="230 220 90 40" />
    </>,
  );
  document.getElementById("stats")!.focus();
  assert.equal(press("ArrowDown"), "favorites");
  assert.equal(press("ArrowDown"), "sort");
});

test("a button of another group, off to the side, does not catch the key on its way down", async () => {
  await show(
    <>
      <div>
        <button id="all" data-at="30 100 90 40" />
      </div>
      <div>
        <button id="share" data-at="600 200 90 40" />
      </div>
      <button id="first" data-at="30 300 90 40" />
    </>,
  );
  document.getElementById("all")!.focus();
  assert.equal(press("ArrowDown"), "first");
});

test("from a card the keys go to the next row of cards, not to the small button above it", async () => {
  await show(
    <>
      <button id="card" data-at="1300 100 200 300" />
      <button id="view-all" data-at="1400 450 90 30" />
      <button id="next" data-at="1300 500 200 300" />
    </>,
  );
  assert.equal(press("ArrowDown"), "card");
  assert.equal(press("ArrowDown"), "next");
});

for (const type of ["radio", "checkbox", "number", "color"]) {
  test(`the arrows leave a field of the type ${type} and do not change it`, async () => {
    await show(
      <>
        <button id="above" data-at="0 0 200 40" />
        <button id="before" data-at="0 100 40 40" />
        <input id="field" type={type} name="field" data-at="100 100 40 40" />
        <button id="after" data-at="200 100 40 40" />
        <button id="below" data-at="0 200 200 40" />
      </>,
    );
    const field = document.getElementById("field")!;
    for (const [key, to] of [
      ["ArrowDown", "below"],
      ["ArrowUp", "above"],
      ["ArrowLeft", "before"],
      ["ArrowRight", "after"],
    ]) {
      field.focus();
      const event = new dom.window.KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      });
      act(() => void field.dispatchEvent(event));
      assert.equal(document.activeElement?.id, to);
      assert.equal(event.defaultPrevented, true, "the browser would change the value");
    }
  });
}

test("Enter picks a choice, as it presses a button", async () => {
  await show(
    <>
      <input id="one" type="radio" name="choice" data-at="0 0 20 20" />
      <input id="two" type="checkbox" data-at="0 100 20 20" />
    </>,
  );
  for (const id of ["one", "two"]) {
    const field = document.getElementById(id) as HTMLInputElement;
    field.focus();
    press("Enter");
    assert.equal(field.checked, true);
  }
});

test("Down stays on the last line instead of going to and fro on it", async () => {
  await show(
    <>
      <button id="family" data-at="100 100 43 22" />
      <button id="sci-fi" data-at="160 100 38 22" />
    </>,
  );
  assert.equal(press("ArrowDown"), "family");
  assert.equal(press("ArrowDown"), "family");
});

test("up and down reach every line of the big picture before they leave it", async () => {
  await show(
    <>
      <div data-tv-hero-zone="">
        <button id="year" data-at="100 100 60 30" />
        <button id="play" data-at="100 200 100 50" />
      </div>
      <button id="card" data-at="100 400 200 300" />
    </>,
  );
  document.getElementById("play")!.focus();
  assert.equal(press("ArrowUp"), "year");
  assert.equal(press("ArrowDown"), "play");
  assert.equal(press("ArrowDown"), "card");
});

test("the big picture is on screen again when the keys come back to it", async () => {
  await show(
    <>
      <div data-tv-hero-zone="">
        <button id="play" data-at="100 -300 100 50" />
      </div>
      <button id="card" data-at="100 400 200 300" />
    </>,
  );
  const main = document.getElementById("root")!;
  Object.defineProperty(main, "clientHeight", { value: 1000, configurable: true });
  main.scrollTop = 500;
  scrolledTo.length = 0;
  document.getElementById("card")!.focus();
  try {
    assert.equal(press("ArrowUp"), "play");
    assert.deepEqual(scrolledTo, [{ id: "root", top: 0 }]);
  } finally {
    main.scrollTop = 0;
    Reflect.deleteProperty(main, "clientHeight");
  }
});

for (const name of ["MediaRail", "RailChevron"]) {
  test(`the unseen arrow at the end of a rail is no stop (${name})`, async () => {
    const card = <button id="card" data-at="1000 100 200 300" />;
    if (name === "MediaRail") {
      const { MediaRail } = await import("../src/views/detail/media-gallery/media-rail.tsx");
      await show(<MediaRail>{card}</MediaRail>);
    } else {
      const { RailChevron } = await import("../src/components/nav-arrow.tsx");
      await show(
        <>
          {card}
          <RailChevron side="right" visible onClick={() => {}} />
        </>,
      );
    }
    const arrow = document.querySelector<HTMLElement>('button[aria-label="Scroll right"]')!;
    arrow.id = "arrow";
    arrow.dataset.at = "1220 100 64 300";
    document.getElementById("card")!.focus();
    assert.equal(press("ArrowRight"), "card");
  });
}

/** One line of the ranking of people: a picture, a name, posters, and a line to open under them. */
function Ranked({ id, top }: { id: string; top: number }) {
  return (
    <>
      <button id={`${id}-picture`} data-at={`300 ${top} 70 100`} />
      <button id={`${id}-name`} data-at={`400 ${top + 14} 700 20`} />
      <button id={`${id}-poster`} data-at={`1120 ${top + 25} 44 66`} />
      <button id={`${id}-why`} data-at={`270 ${top + 112} 1230 40`} />
    </>
  );
}

test("left and right go along a line of things that differ in height", async () => {
  await show(<Ranked id="a" top={100} />);
  document.getElementById("a-picture")!.focus();
  assert.equal(press("ArrowRight"), "a-name");
  assert.equal(press("ArrowRight"), "a-poster");
  assert.equal(press("ArrowLeft"), "a-name");
  assert.equal(press("ArrowLeft"), "a-picture");
});

test("down and up do not jump over a wide line that lies in the way", async () => {
  await show(
    <>
      <Ranked id="a" top={100} />
      <Ranked id="b" top={300} />
    </>,
  );
  document.getElementById("a-picture")!.focus();
  assert.equal(press("ArrowDown"), "a-why");
  document.getElementById("b-picture")!.focus();
  assert.equal(press("ArrowUp"), "a-why");
});

test("what is only hidden on a narrow window is a stop on a wide one", async () => {
  await show(
    <>
      <style>{".hidden { display: none } .wide-flex { display: flex }"}</style>
      <button id="name" data-at="100 100 200 40" />
      <div className="hidden wide-flex">
        <button id="poster" data-at="400 100 50 40" />
      </div>
      <div className="hidden">
        <button id="unseen" data-at="500 100 0 0" />
      </div>
    </>,
  );
  document.getElementById("name")!.focus();
  assert.equal(press("ArrowRight"), "poster");
  assert.equal(press("ArrowRight"), "poster");
});

test("when the button in use goes away, the keys carry on beside it", async () => {
  function Page() {
    const [shown, setShown] = React.useState(true);
    return (
      <div className="harbor-layer-active">
        <button id="top" data-at="0 -900 100 40" />
        {shown && <button id="dismiss" data-at="400 450 100 40" onClick={() => setShown(false)} />}
        <button id="next" data-at="600 450 100 40" />
      </div>
    );
  }
  turnTvPage(1, false);
  await show(<Page />);
  document.getElementById("next")!.focus();
  assert.equal(press("ArrowLeft"), "dismiss");
  await act(async () => document.getElementById("dismiss")!.click());
  assert.ok(document.activeElement === document.body);
  assert.equal(press("ArrowDown"), "next");
});

test("Down leads from the search window's field to what it offers, and Up back to typing", async () => {
  await show(
    <div data-search-overlay role="dialog">
      <input type="search" id="field" data-tv-text-auto="" data-at="0 0 900 60" />
      <button id="genre" data-at="0 100 100 40" />
    </div>,
  );
  const field = document.getElementById("field")!;
  field.focus();
  assert.equal(press("ArrowRight"), "field", "the caret keeps left and right");
  // While Japanese or Chinese is being typed the arrows choose among the suggestions.
  act(() => {
    field.dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "Process",
        code: "ArrowDown",
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.equal(document.activeElement?.id, "field");
  assert.equal(press("ArrowDown"), "genre");
  assert.equal(field.hasAttribute("data-search-editing"), false);
  assert.equal(press("ArrowUp"), "field");
  for (const letter of ["w", "a", "s", "d"]) {
    const typed = new dom.window.KeyboardEvent("keydown", {
      key: letter,
      code: `Key${letter.toUpperCase()}`,
      bubbles: true,
      cancelable: true,
    });
    act(() => void field.dispatchEvent(typed));
    assert.equal(typed.defaultPrevented, false, "letters go into the field at once");
    assert.equal(document.activeElement?.id, "field", letter);
  }
});

test("in a window over the page the keys pass its backdrop and scroll what is in it", async () => {
  await show(
    <div style={{ position: "fixed" }} role="dialog" aria-modal="true">
      <button id="backdrop" data-at="-20 -20 2000 2000" />
      <div id="text" style={{ overflowY: "auto" }}>
        <button id="done" data-at="300 300 100 40" />
      </div>
    </div>,
  );
  const moved: string[] = [];
  const main = document.getElementById("root")!;
  const text = document.getElementById("text")!;
  for (const box of [main, text]) {
    Object.defineProperties(box, {
      scrollHeight: { value: 5000, configurable: true },
      clientHeight: { value: 1000, configurable: true },
      scrollBy: { value: () => moved.push(box.id), configurable: true },
    });
  }
  try {
    document.getElementById("done")!.focus();
    assert.equal(press("ArrowUp"), "done");
    assert.equal(press("ArrowDown"), "done");
    assert.deepEqual(moved, ["text"]);
  } finally {
    for (const key of ["scrollHeight", "clientHeight", "scrollBy"])
      Reflect.deleteProperty(main, key);
  }
});

for (const [what, below, steps] of [
  [
    "a row still being drawn",
    <div className="harbor-skel" data-at="100 900 800 200" />,
    [340, 164],
  ],
  ["a list that says it is busy", <div aria-busy data-at="100 900 800 200" />, [340, 164]],
  [
    "a row that is drawn when it comes near",
    <div className="harbor-lazy-cull" aria-hidden data-at="100 1900 800 340" />,
    [340, 164],
  ],
  [
    "a row that nothing calls yet",
    <div className="harbor-lazy-cull" aria-hidden data-at="100 9000 800 340" />,
    [340, 340, 340],
  ],
  ["only text", <p data-at="100 900 800 2000" />, [340, 340, 340]],
  ["a row above", <div className="harbor-skel" data-at="100 100 800 200" />, [340, 340, 340]],
] as const) {
  test(`down scrolls the page with ${what} below, or keeps the keys in sight`, async () => {
    await show(
      <>
        <button id="poster" data-at="100 600 150 220" />
        {below}
      </>,
    );
    const main = document.getElementById("root")!;
    const poster = document.getElementById("poster")!;
    const moved: number[] = [];
    let at = 600;
    Object.defineProperties(main, {
      scrollHeight: { value: 9000, configurable: true },
      clientHeight: { value: 1000, configurable: true },
      scrollBy: {
        value: ({ top }: { top: number }) => {
          moved.push(top);
          at -= top;
          poster.dataset.at = `100 ${at} 150 220`;
        },
        configurable: true,
      },
    });
    try {
      poster.focus();
      for (let i = 0; i < 3; i++) assert.equal(press("ArrowDown"), "poster");
      assert.deepEqual(moved, steps);
    } finally {
      for (const key of ["scrollHeight", "clientHeight", "scrollBy"])
        Reflect.deleteProperty(main, key);
    }
  });
}

/** A window as most of them are made: it listens for Escape itself and tells nobody. */
function Window({ steps = 1, deaf = false }: { steps?: number; deaf?: boolean }) {
  const [left, setLeft] = React.useState(steps);
  React.useEffect(() => {
    if (deaf) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setLeft((n) => n - 1);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deaf]);
  if (left <= 0) return null;
  return (
    <div style={{ position: "fixed" }} role="dialog" aria-modal="true" id="window">
      {left}
    </div>
  );
}
const settle = () => act(() => pass(450));

for (const way of ["key", "remote"]) {
  test(`Back closes the window over a page and leaves the page alone (${way})`, async () => {
    const back = () => (way === "key" ? press("Escape") : act(() => dispatchTvNav("back")));
    await show(<Window steps={2} />);
    back();
    assert.equal(document.getElementById("window")?.textContent, "1", "one step in the window");
    await settle();
    back();
    assert.equal(document.querySelectorAll("#window").length, 0);
    assert.equal(pagesLeft, 0);
    await settle();
    back();
    assert.equal(pagesLeft, 1);
  });
}

test("two quick presses of Back take two steps in a window", async () => {
  await show(<Window steps={2} />);
  press("Escape");
  press("Escape");
  assert.equal(document.querySelectorAll("#window").length, 0);
  assert.equal(pagesLeft, 0);
});

test("a window that does not answer Back cannot lock anybody in", async () => {
  await show(<Window deaf />);
  press("Escape");
  press("Escape");
  assert.equal(pagesLeft, 0, "a second press in a hurry waits for the window to close");
  await settle();
  press("Escape");
  assert.equal(pagesLeft, 1);
});

/** Changes by itself, as a clock or a progress bar does, and does not listen for Escape. */
function Ticking() {
  const clock = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    let n = 0;
    let id = 0;
    const tick = () => {
      clock.current!.textContent = `${++n} / 15 s`;
      id = window.setTimeout(tick, 100);
    };
    tick();
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div style={{ position: "fixed" }} role="dialog" aria-modal="true" id="window">
      <p ref={clock} />
    </div>
  );
}

test("nor can one that changes by itself", async () => {
  await show(<Ticking />);
  for (let i = 0; i < 5; i++) {
    press("Escape");
    await settle();
  }
  assert.equal(pagesLeft, 0, "it gets a few presses to answer");
  press("Escape");
  assert.equal(pagesLeft, 1);
});

/** One walks into it and back again, as often as one likes. */
function Browser() {
  const [inside, setInside] = React.useState(false);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setInside(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div style={{ position: "fixed" }} role="dialog" aria-modal="true" id="window">
      <button id="in" data-at="100 100 40 40" onClick={() => setInside(true)} />
      {inside && <p id="inside" />}
    </div>
  );
}

test("a window that answers every Back is never taken for a deaf one", async () => {
  await show(<Browser />);
  for (let i = 0; i < 7; i++) {
    await act(async () => document.getElementById("in")!.click());
    press("Escape");
    assert.equal(document.querySelectorAll("#inside").length, 0);
    await settle();
  }
  assert.equal(pagesLeft, 0);
});

const { AnchoredMenu } = await import("../src/components/anchored-menu.tsx");
const { TvMenuKeys } = await import("../src/components/tv-modal-close.tsx");
const shell = await import("../src/components/modal-shell.tsx");

/** A button that opens a small menu; "own" is a menu that is not built on AnchoredMenu. */
function MenuPage({ own = false }: { own?: boolean }) {
  const anchor = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const close = () => setOpen(false);
  const items = (
    <>
      <button id="first" data-at="100 160 200 40" />
      <button id="second" data-at="100 200 200 40" />
    </>
  );
  return (
    <>
      <button id="opener" ref={anchor} data-at="100 100 40 40" onClick={() => setOpen(true)} />
      <button id="behind" data-at="100 180 200 40" />
      {own ? (
        open && (
          <div style={{ position: "fixed" }} role="menu" data-tv-focus-scope>
            {items}
            <TvMenuKeys onClose={close} />
          </div>
        )
      ) : (
        <AnchoredMenu anchorRef={anchor} open={open} onClose={close}>
          {items}
        </AnchoredMenu>
      )}
    </>
  );
}

for (const own of [false, true]) {
  test(`the arrows go into a small menu and Back closes it (${own ? "own" : "anchored"})`, async () => {
    await show(<MenuPage own={own} />);
    document.getElementById("behind")!.focus();
    assert.equal(press("ArrowUp"), "opener");
    await act(async () => document.getElementById("opener")!.click());
    await settle();
    assert.equal(document.activeElement?.id, "first");
    assert.equal(press("ArrowDown"), "second");
    assert.equal(press("ArrowDown"), "second", "the page behind the menu is out of reach");
    press("Escape");
    await settle();
    assert.equal(document.querySelectorAll("#first").length, 0);
    assert.equal(document.activeElement?.id, "opener");
    assert.equal(pagesLeft, 0);
  });
}

test("a menu opened with the mouse leaves the keys where they are", async () => {
  await show(<MenuPage />);
  act(() => {
    window.dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true }));
    document.getElementById("opener")!.focus();
    document.getElementById("opener")!.click();
  });
  await settle();
  assert.equal(document.querySelectorAll("#first:focus, #second:focus").length, 0);
});

/** A window that closes by its hidden button, and a second one that may come up over it. */
function TwoWindows({ first = "plain" }: { first?: "plain" | "field" }) {
  const [open, setOpen] = React.useState(0);
  const [menu, setMenu] = React.useState(false);
  shell.useEscape(() => setOpen(1), open === 2);
  return (
    <>
      <button id="opener" data-at="100 100 40 40" onClick={() => setOpen(1)} />
      {open > 0 && (
        <div
          id="lower"
          style={{ position: "fixed" }}
          role="dialog"
          aria-modal="true"
          data-tv-focus-scope
        >
          <TvMenuKeys onClose={() => setOpen(0)} />
          {first === "field" && <input id="field" autoFocus data-at="100 200 200 40" />}
          <button id="more" data-at="100 260 200 40" onClick={() => setOpen(2)} />
          <button id="menu" data-at="100 300 200 40" onClick={() => setMenu(true)} />
        </div>
      )}
      {menu && (
        <div style={{ position: "fixed" }} role="menu" data-tv-focus-scope>
          <TvMenuKeys onClose={() => setMenu(false)} />
          <button id="choice" data-at="100 340 200 40" />
        </div>
      )}
      {open > 1 && (
        <div id="upper" style={{ position: "fixed" }} role="dialog" aria-modal="true">
          <button id="yes" data-at="100 300 200 40" />
        </div>
      )}
    </>
  );
}

test("the window on top has the keys, and Back closes it and not the one below", async () => {
  await show(<TwoWindows />);
  document.getElementById("opener")!.focus();
  press("ArrowDown");
  await act(async () => document.getElementById("opener")!.click());
  await settle();
  assert.equal(document.activeElement?.id, "more");
  await act(async () => document.getElementById("more")!.click());
  assert.equal(press("ArrowDown"), "yes");
  press("Escape");
  await settle();
  assert.equal(document.querySelectorAll("#upper").length, 0);
  assert.equal(document.querySelectorAll("#lower").length, 1);
  assert.equal(document.activeElement?.id, "more");
  press("Escape");
  await settle();
  assert.equal(document.querySelectorAll("#lower").length, 0);
  assert.equal(document.activeElement?.id, "opener");
  assert.equal(pagesLeft, 0);
});

test("the Enter that opens a window does not press what is in it while it is held", async () => {
  await show(<TwoWindows />);
  document.getElementById("opener")!.focus();
  press("ArrowDown");
  await act(async () => document.getElementById("opener")!.click());
  await settle();
  const enter = (type: string, repeat = false) => {
    const event = new dom.window.KeyboardEvent(type, {
      key: "Enter",
      repeat,
      bubbles: true,
      cancelable: true,
    });
    act(() => void document.getElementById("more")!.dispatchEvent(event));
    return event.defaultPrevented;
  };
  assert.equal(enter("keydown", true), true);
  assert.equal(enter("keydown", true), true);
  enter("keyup");
  assert.equal(enter("keydown"), false);
  assert.equal(enter("keydown", true), false);
});

test("Back closes the small menu of a window and leaves the window open", async () => {
  await show(<TwoWindows />);
  document.getElementById("opener")!.focus();
  press("ArrowDown");
  await act(async () => document.getElementById("opener")!.click());
  await settle();
  assert.equal(press("ArrowDown"), "menu");
  await act(async () => document.getElementById("menu")!.click());
  await settle();
  assert.equal(document.activeElement?.id, "choice");
  press("Escape");
  await settle();
  assert.equal(document.querySelectorAll("#choice").length, 0);
  assert.equal(document.querySelectorAll("#lower").length, 1);
  assert.equal(document.activeElement?.id, "menu");
});

test("a window that puts the keys into a field itself gives them back to its button too", async () => {
  await show(<TwoWindows first="field" />);
  document.getElementById("opener")!.focus();
  press("ArrowUp");
  await act(async () => document.getElementById("opener")!.click());
  await settle();
  assert.equal(document.activeElement?.id, "field");
  press("Escape");
  await settle();
  assert.equal(document.querySelectorAll("#lower").length, 0);
  assert.equal(document.activeElement?.id, "opener");
});

test("a window that opens after a wait gives the keys back to its button", async () => {
  function Page() {
    const [shown, setShown] = React.useState(false);
    return (
      <>
        <button id="above" data-at="100 20 80 40" />
        <button id="opens" data-at="100 100 80 40" onClick={() => setShown(true)} />
        {shown && (
          <div
            style={{ position: "fixed" }}
            role="dialog"
            aria-modal="true"
            aria-label="Note"
            data-tv-focus-scope
          >
            <TvMenuKeys onClose={() => setShown(false)} />
            <button id="fine" data-at="100 300 80 40" />
          </div>
        )}
      </>
    );
  }
  await show(<Page />);
  document.getElementById("above")!.focus();
  assert.equal(press("ArrowDown"), "opens");
  // While it waits a button is switched off, and a browser takes the keys away from it.
  document.getElementById("opens")!.blur();
  await act(async () => document.getElementById("opens")!.click());
  await settle();
  assert.equal(document.activeElement?.id, "fine");
  press("Escape");
  await settle();
  assert.equal(document.activeElement?.id, "opens");
});

/** The side menu: a list that scrolls, and buttons that always stand below it. */
const SideMenu = () => (
  <aside data-harbor-sidebar>
    <div style={{ overflowY: "auto" }} data-at="0 80 80 320">
      <button id="n1" data-at="16 100 40 56" />
      <button id="n2" data-at="16 340 40 56" />
      <button id="n3" data-at="16 420 40 56" />
      <button id="n4" data-at="16 500 40 56" />
    </div>
    <button id="expand" data-at="18 440 36 36" />
    <button id="account" data-at="8 480 56 68" />
  </aside>
);

test("the buttons below a scrolled menu follow its last line, wherever that line hides", async () => {
  await show(<SideMenu />);
  document.getElementById("account")!.focus();
  assert.equal(press("ArrowUp"), "expand");
  assert.equal(press("ArrowDown"), "account", "not a line that is hidden below the edge");
  press("ArrowUp");
  assert.equal(press("ArrowUp"), "n4", "the last line, not the last one in sight");
  assert.equal(press("ArrowDown"), "expand", "also while the menu is still scrolling");
});

/** A menu on the left, and a page with a box at its side, as Discover and Live TV have one. */
function BesideTheMenu({ box = 100 }: { box?: number }) {
  return (
    <>
      <aside>
        <button id="home" data-harbor-nav="home" data-at="16 100 40 56" />
        <button id="movies" data-harbor-nav="movies" data-at="16 160 40 56" />
      </aside>
      <div data-tv-top-chrome="">
        <button id="top" data-at="1500 20 40 40" />
      </div>
      <aside data-at={`80 ${box - 20} 240 80`}>
        <button id="a1" data-at={`100 ${box} 80 40`} />
        <button id="a2" data-at={`200 ${box} 80 40`} />
      </aside>
      <button id="p1" data-at={`400 ${box} 200 40`} />
      <button id="p2" data-at="400 600 200 40" />
      <button id="p3" data-at="80 800 40 40" />
    </>
  );
}

test("up from the menu leads to the bar above, not to a box of the page that is far away", async () => {
  await show(<BesideTheMenu box={-5096} />);
  document.getElementById("movies")!.focus();
  assert.equal(press("ArrowUp"), "home");
  assert.equal(press("ArrowUp"), "top");
});

test("left and right go through a box at the side, and on into the menu", async () => {
  await show(<BesideTheMenu />);
  document.getElementById("p1")!.focus();
  assert.equal(press("ArrowLeft"), "a2");
  assert.equal(press("ArrowLeft"), "a1");
  assert.equal(press("ArrowLeft"), "home");
  assert.equal(press("ArrowRight"), "a1");
  assert.equal(press("ArrowRight"), "a2");
  assert.equal(press("ArrowRight"), "p1");
});

/** A long list beside a short one, as languages and subtitles or channels and groups. */
const TwoLists = () => (
  <>
    <aside data-at="80 80 240 600">
      <button id="g1" data-at="100 100 200 40" />
      <button id="g2" data-at="100 150 200 40" />
      <button id="g3" data-at="100 600 200 40" />
    </aside>
    <button id="c1" data-at="400 100 200 40" />
    <button id="c2" data-at="400 400 200 40" />
  </>
);

test("a box at the side is reached and left where nothing stands on the same line", async () => {
  await show(<TwoLists />);
  document.getElementById("c2")!.focus();
  assert.equal(press("ArrowLeft"), "g3");
  assert.equal(press("ArrowRight"), "c2");
});

test("a box is beside a line only where it stands, not anywhere up the page", async () => {
  await show(<BesideTheMenu box={-5096} />);
  document.getElementById("p2")!.focus();
  assert.equal(press("ArrowLeft"), "movies");
  document.getElementById("p3")!.focus();
  assert.equal(press("ArrowRight"), "p3");
  await act(async () => root?.unmount());
  await show(<BesideTheMenu box={-900} />);
  document.getElementById("a2")!.focus();
  assert.equal(press("ArrowRight"), "p1");
  document.querySelector<HTMLButtonElement>("#p1")!.disabled = true;
  document.getElementById("a2")!.focus();
  assert.equal(press("ArrowRight"), "a2");
});

test("up and down go from a box at the side to what lies above and below it", async () => {
  await show(<BesideTheMenu box={300} />);
  document.getElementById("a2")!.focus();
  assert.equal(press("ArrowDown"), "p2");
});

test("the keys go back to the button a window was opened from", async () => {
  function Page() {
    const [shown, setShown] = React.useState(false);
    React.useEffect(() => {
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShown(false);
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, []);
    return (
      <>
        <button id="opens" data-at="1500 20 40 40" onClick={() => setShown(true)} />
        {shown && (
          <div style={{ position: "fixed" }} role="dialog" aria-label="Together">
            <button id="within" data-at="1300 100 200 40" />
          </div>
        )}
      </>
    );
  }
  await show(<Page />);
  document.getElementById("opens")!.focus();
  await act(async () => document.getElementById("opens")!.click());
  assert.equal(press("ArrowDown"), "within");
  press("Escape");
  await settle();
  assert.equal(document.activeElement?.id, "opens");
});

test("a line that folds out is reached, and what it hides only once it is open", async () => {
  await show(
    <>
      <button id="above" data-at="100 100 200 40" />
      <details>
        <summary id="how" data-at="100 160 200 40" />
        <button id="folded" data-at="100 220 200 40" />
      </details>
      <button id="below" data-at="100 280 200 40" />
    </>,
  );
  document.getElementById("above")!.focus();
  assert.equal(press("ArrowDown"), "how");
  assert.equal(press("ArrowDown"), "below");
  act(() => document.querySelector("details")!.setAttribute("open", ""));
  assert.equal(press("ArrowUp"), "folded");
});

/** A button that the mouse uncovers, and that index.css shows while the focus is on it. */
const Waiting = ({ id, at }: { id: string; at: string }) => (
  <button
    id={id}
    data-at={at}
    className="opacity-0 group-hover:opacity-100"
    style={{ opacity: 0 }}
  />
);

test("a button that waits for the mouse beside its line is reached with the keys", async () => {
  await show(
    <div className="group">
      <button id="song" data-at="100 100 400 40" />
      <Waiting id="queue" at="600 100 40 40" />
      <button id="more" data-at="700 100 40 40" />
    </div>,
  );
  document.getElementById("song")!.focus();
  assert.equal(press("ArrowRight"), "queue");
  assert.equal(press("ArrowRight"), "more");
  assert.equal(press("ArrowLeft"), "queue");
});

test("a button that waits for the mouse on top of a card is no second stop for every card", async () => {
  await show(
    <>
      {[100, 400].map((left) => (
        <div className="group" key={left}>
          <button id={`card-${left}`} data-at={`${left} 100 200 300`} />
          <Waiting id={`remove-${left}`} at={`${left + 150} 110 30 30`} />
        </div>
      ))}
    </>,
  );
  document.getElementById("card-100")!.focus();
  assert.equal(press("ArrowRight"), "card-400");
  assert.equal(press("ArrowUp"), "card-400");
});

test("a button inside a card does its own work on Enter and leaves the card shut", async () => {
  const done: string[] = [];
  await show(
    <div
      role="button"
      tabIndex={0}
      id="card"
      onClick={() => done.push("card")}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && done.push("card")}
    >
      <button
        id="install"
        onClick={(e) => {
          e.stopPropagation();
          done.push("install");
        }}
      />
    </div>,
  );
  document.getElementById("install")!.focus();
  press("Enter");
  press(" ");
  assert.deepEqual(done, ["install", "install"]);
  document.getElementById("card")!.focus();
  press("Enter");
  assert.deepEqual(done, ["install", "install", "card"]);
});

test("the keys start on what is just fading in, but not on what is not to be seen", async () => {
  const own = { getAnimations: () => [{ playState: "running" }] };
  await show(
    <>
      <button id="unseen" style={{ opacity: 0 }} data-at="100 100 80 40" />
      <button
        id="fades"
        style={{ opacity: 0 }}
        data-at="200 100 80 40"
        ref={(button) => {
          if (button) Object.assign(button, own);
        }}
      />
      <button id="there" data-at="300 100 80 40" />
    </>,
  );
  assert.equal(press("ArrowDown"), "fades");
});

for (const line of [430, 760])
  test(`the keys leave the hero for a card that floats beside it, at ${line} px`, async () => {
    await show(
      <main data-at="0 0 1600 1000">
        <section data-tv-hero-zone="" data-at="80 100 1400 400">
          <button id="play" data-at="100 430 120 48" />
          <button id="save" data-at="240 430 120 48" />
        </section>
        <aside data-at="1200 400 360 400">
          <button id="no" data-at={`1300 ${line} 100 44`} />
          <button id="yes" data-at={`1420 ${line} 100 44`} />
        </aside>
      </main>,
    );
    document.getElementById("play")!.focus();
    const seen = ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft"].map((key) =>
      press(key),
    );
    assert.deepEqual(seen, ["save", "no", "yes", "no", "save"]);
  });
