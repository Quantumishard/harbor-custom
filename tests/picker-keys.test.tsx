import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import * as React from "react";
import { act } from "react";
import type { Root } from "react-dom/client";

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
dom.window.scrollTo = () => {};
shape.getBoundingClientRect = function (this: HTMLElement) {
  const [left, top, width, height] = (this.dataset.at ?? "0 0 1600 1000").split(" ").map(Number);
  return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
};
shape.getClientRects = function (this: HTMLElement) {
  return [this.getBoundingClientRect()] as unknown as DOMRectList;
};

// Load after the DOM globals exist; both touch them on import.
const { createRoot } = await import("react-dom/client");
const { takeUpTvFocus, turnTvPage, useKeyboardNavigation } =
  await import("../src/lib/keyboard-navigation.ts");
const { oncePerPress, usePickerKeys } = await import("../src/views/play-picker/picker-keys.ts");

let root: Root | null = null;
let played: string[] = [];
let left = 0;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  played = [];
  left = 0;
  turnTvPage(1, false);
  assert.deepEqual(pageErrors, []);
});

const settle = (ms = 80) => act(async () => new Promise((done) => setTimeout(done, ms)));
const focused = () => (document.activeElement as HTMLElement).id;

function List({ rows, settled }: { rows: number; settled: boolean }) {
  usePickerKeys(rows > 0, settled);
  return (
    <main className="harbor-layer-active" onKeyDownCapture={oncePerPress}>
      <button id="back" data-at="40 20 100 40">
        Back
      </button>
      {Array.from({ length: rows }, (_, i) => (
        <button
          key={i}
          id={`row-${i}`}
          data-at={`900 ${200 + i * 120} 60 60`}
          data-tv-initial-focus={i === 1 ? "" : undefined}
          onClick={() => played.push(`row-${i}`)}
        >
          Play
        </button>
      ))}
    </main>
  );
}

function Shell(props: { rows: number; settled: boolean }) {
  useKeyboardNavigation({ wrap: false, onBack: () => !!++left });
  return <List {...props} />;
}

async function draw(rows: number, settled: boolean) {
  if (!root) root = createRoot(document.getElementById("root")!);
  await act(async () => root!.render(<Shell rows={rows} settled={settled} />));
  await settle();
}

function press(key: string, repeat = false) {
  const at = document.activeElement ?? document.body;
  const event = new dom.window.KeyboardEvent("keydown", {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
    repeat,
  });
  at.dispatchEvent(event);
  // What a browser does with Enter on a button, and jsdom does not.
  if (key === "Enter" && !event.defaultPrevented && at !== document.body)
    (at as HTMLElement).click();
}
const useKeys = () =>
  window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
const useMouse = () => window.dispatchEvent(new dom.window.Event("pointerdown"));

test("a list opened with keys has them on the source Harbor would take, once it is there", async () => {
  await draw(0, false);
  useKeys();
  await draw(0, false);
  assert.equal(focused(), "", "not on Back while the sources are looked for");
  await draw(4, true);
  assert.equal(focused(), "row-1");
});

test("Backspace goes back as Escape does, but not out of a text field", async () => {
  await draw(4, true);
  await act(async () => press("Backspace"));
  assert.equal(left, 1);
  await act(async () => press("Backspace", true));
  assert.equal(left, 1, "a held key leaves once");
  const field = document.body.appendChild(document.createElement("input"));
  field.focus();
  await act(async () => press("Backspace"));
  field.remove();
  assert.equal(left, 1);
});

test("a list whose last add-on is silent gets the keys after a moment", async () => {
  await draw(0, false);
  useKeys();
  await draw(4, false);
  assert.equal(focused(), "", "a better source may come right away");
  await settle(2100);
  await settle();
  assert.equal(focused(), "row-1");
});

test("a list opened with the mouse has no focus until an arrow is pressed", async () => {
  await draw(0, false);
  useMouse();
  await draw(4, true);
  assert.equal(focused(), "");
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "row-1");
});

test("the list does not take the focus from where the keys have gone meanwhile", async () => {
  await draw(0, false);
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "back");
  await draw(4, true);
  assert.equal(focused(), "back");
});

test("nor from where Tab has gone", async () => {
  await draw(0, false);
  useKeys();
  document.getElementById("back")!.focus();
  await draw(4, true);
  assert.equal(focused(), "back");
});

test("after a source that failed the keys are on its line again, though all are named alike", async () => {
  await draw(0, false);
  useKeys();
  await draw(6, true);
  await act(async () => press("ArrowDown"));
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "row-3");
  await draw(0, true);
  assert.equal(focused(), "");
  await draw(6, true);
  assert.equal(focused(), "row-3");
});

test("Enter that is held down plays once", async () => {
  await draw(0, false);
  useKeys();
  await draw(4, true);
  await act(async () => press("Enter"));
  await act(async () => press("Enter", true));
  await act(async () => press("Enter", true));
  assert.deepEqual(played, ["row-1"]);
});

/** Two sources as the everyday look draws them, under a chip that stands far from their buttons. */
function Lines() {
  useKeyboardNavigation({ wrap: false });
  return (
    <main className="harbor-layer-active">
      <button id="chip" data-at="300 100 100 30">
        Codec
      </button>
      {[0, 1].map((i) => (
        <div key={i} data-tv-nav-line="" data-at={`100 ${200 + i * 160} 1000 150`}>
          <button id={`copy-${i}`} data-at={`900 ${255 + i * 160} 40 40`}>
            Copy link
          </button>
          <button id={`play-${i}`} data-tv-line-main="" data-at={`960 ${245 + i * 160} 60 60`}>
            Play
          </button>
        </div>
      ))}
    </main>
  );
}

test("from the filters down the keys land on what plays the source, not on its link", async () => {
  root = createRoot(document.getElementById("root")!);
  await act(async () => root!.render(<Lines />));
  document.getElementById("chip")!.focus();
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "play-0");
  await act(async () => press("ArrowUp"));
  assert.equal(focused(), "chip");
  await act(async () => press("ArrowDown"));
  await act(async () => press("ArrowLeft"));
  assert.equal(focused(), "copy-0");
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "copy-1", "along the links one stays on the links");
});

/** A source of the small look: the whole line is the button, and its link lies in it. */
function Nested() {
  useKeyboardNavigation({ wrap: false });
  return (
    <main className="harbor-layer-active">
      {[0, 1].map((i) => (
        <button
          key={i}
          id={`line-${i}`}
          data-tv-holds-stops=""
          data-at={`100 ${200 + i * 160} 1000 150`}
        >
          <span id={`in-${i}`} role="button" tabIndex={0} data-at={`900 ${210 + i * 160} 30 30`} />
        </button>
      ))}
    </main>
  );
}

test("a link inside a line that is a button itself is reached sideways, and only so", async () => {
  root = createRoot(document.getElementById("root")!);
  await act(async () => root!.render(<Nested />));
  document.getElementById("line-1")!.focus();
  await act(async () => press("ArrowUp"));
  assert.equal(focused(), "line-0");
  await act(async () => press("ArrowRight"));
  assert.equal(focused(), "in-0");
  await act(async () => press("ArrowLeft"));
  assert.equal(focused(), "line-0");
  await act(async () => press("ArrowRight"));
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "in-1", "from link to link, not to the line it lies in");
});

/** The small look: a wide line, a button in the middle under it, and tiles that start at the edge. */
function Card({ gone = false }) {
  useKeyboardNavigation({ wrap: false });
  return (
    <main className="harbor-layer-active" data-tv-way-back="">
      <button id="counts" data-at="100 100 240 20" />
      {!gone && <button id="play" data-at="500 300 140 60" />}
      <button id="tile-0" data-at="100 500 240 60" />
      <button id="tile-1" data-at="360 500 240 60" />
    </main>
  );
}

test("one step up and one down again ends where it began", async () => {
  root = createRoot(document.getElementById("root")!);
  await act(async () => root!.render(<Card />));
  document.getElementById("play")!.focus();
  await act(async () => press("ArrowUp"));
  assert.equal(focused(), "counts");
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "play");
  await act(async () => press("ArrowUp"));
  await act(async () => root!.render(<Card gone />));
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "tile-0", "what is gone is not gone back to");
});

/** A window that takes the place of the list for a while, as "Choose subtitles" does. */
function Between({ asked = false }) {
  useKeyboardNavigation({ wrap: false });
  return (
    <main className="harbor-layer-active">
      {asked ? (
        <div data-tv-focus-scope="">
          <button id="ask-0" data-at="100 100 200 40" />
          <button id="ask-1" data-at="100 200 200 40" />
        </div>
      ) : (
        [0, 1, 2].map((i) => (
          <button
            key={i}
            id={`src-${i}`}
            aria-label="Play"
            data-at={`100 ${100 + i * 200} 900 150`}
          />
        ))
      )}
    </main>
  );
}

test("after a window in between the keys are on the source they left", async () => {
  root = createRoot(document.getElementById("root")!);
  await act(async () => root!.render(<Between />));
  document.getElementById("src-1")!.focus();
  await act(async () => press("ArrowDown"));
  assert.equal(focused(), "src-2");
  await act(async () => root!.render(<Between asked />));
  document.getElementById("ask-1")!.focus();
  await act(async () => press("ArrowUp"));
  assert.equal(focused(), "ask-0");
  await act(async () => root!.render(<Between />));
  await act(async () => takeUpTvFocus());
  assert.equal(focused(), "src-2");
});

test("the source is shown after the page has put its old scroll position back", async () => {
  const seen: string[] = [];
  /** Position memory puts a page back once it is laid out: at the end of its first frame. */
  function Reopened() {
    useKeyboardNavigation({ wrap: false });
    React.useEffect(() => {
      requestAnimationFrame(() => setTimeout(() => seen.push("put back"), 0));
    }, []);
    usePickerKeys(true, true);
    return (
      <main className="harbor-layer-active">
        <button id="best" data-tv-initial-focus="" data-at="100 1200 900 150" />
      </main>
    );
  }
  press("ArrowDown");
  shape.scrollIntoView = () => void seen.push("shown");
  try {
    root = createRoot(document.getElementById("root")!);
    await act(async () => root!.render(<Reopened />));
    await settle(120);
  } finally {
    shape.scrollIntoView = () => {};
  }
  assert.equal(focused(), "best");
  assert.deepEqual(seen, ["put back", "shown"]);
});
