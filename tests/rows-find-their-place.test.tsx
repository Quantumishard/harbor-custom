import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import * as back from "../src/lib/back-intercept";
import * as pickerReturn from "../src/lib/picker-return";
import * as dockedNavigation from "../src/lib/player/docked-navigation";

// The real navigation and the real row. The rest of the app is played: what is not listed does nothing.
function load(file: string, known: Record<string, unknown>): any {
  const nothing = () => undefined;
  const quiet = new Proxy({}, { get: () => nothing });
  const exports = {};
  new Function(
    "require",
    "exports",
    ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
  )(
    (name: string) =>
      ({ react: React, "react/jsx-runtime": jsx, ...known })[name] ?? known[name] ?? quiet,
    exports,
  );
  return exports;
}

const WIDTH = 1000;
const CARD = 170;

/**
 * Harbor with Home, one person's page and one film's. `alive`: a page that is covered stays drawn
 * for a while. Without it, it is built anew when one comes back.
 */
async function withApp(
  { alive, rtl = false, marked = true }: { alive: boolean; rtl?: boolean; marked?: boolean },
  run: (app: {
    go: (step: (view: any) => void) => Promise<void>;
    row: (name: string) => HTMLElement;
    at: (name: string) => number;
    move: (name: string, to: number) => Promise<void>;
    /** Whether a page that is covered from now on stays drawn. */
    keep: (drawn: boolean) => void;
    /** The rows get more titles. */
    more: () => Promise<void>;
    /** Rows that are built from now on begin with their first titles again. */
    fewer: () => void;
    /** Every wait that is still running ends. */
    wait: () => Promise<void>;
    /** Rows that are built from now on are not laid out, like those far below the window. */
    farBelow: (far: boolean) => void;
    writes: () => number;
    view: () => any;
    window: JSDOM["window"];
  }) => Promise<void>,
) {
  const dom = new JSDOM("<div id='app'></div>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const names = [
    "window",
    "document",
    "CustomEvent",
    "Event",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "IS_REACT_ACT_ENVIRONMENT",
    "ResizeObserver",
  ];
  const all = globalThis as any;
  const before = Object.fromEntries(names.map((name) => [name, all[name]]));
  Object.assign(all, {
    window: dom.window,
    document: dom.window.document,
    CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event,
    requestAnimationFrame: (step: (now: number) => void) => setImmediate(() => step(clock)),
    cancelAnimationFrame: clearImmediate,
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  // Time stands still until a test lets it pass.
  let clock = 1000;
  const now = performance.now;
  performance.now = () => clock;
  const later = new Map<number, () => void>();
  let timers = 0;
  Object.assign(dom.window, {
    setTimeout: (step: () => void) => (later.set(++timers, step), timers),
    clearTimeout: (id: number) => void later.delete(id),
  });
  // A track is as wide as its cards. A covered page has no size: its rows say 0 and cannot be moved,
  // and they stand where they stood when it is seen again.
  const lefts = new WeakMap<Element, number>();
  let writes = 0;
  let measured = true;
  const covered = (el: Element) => el.closest("[data-covered]") != null;
  Object.defineProperties(dom.window.HTMLElement.prototype, {
    checkVisibility: {
      configurable: true,
      value(this: HTMLElement) {
        return !covered(this);
      },
    },
    clientWidth: {
      configurable: true,
      get(this: HTMLElement) {
        return covered(this) ? 0 : WIDTH;
      },
    },
    scrollWidth: {
      configurable: true,
      get(this: HTMLElement) {
        return covered(this) ? 0 : Math.max(WIDTH, this.childElementCount * CARD);
      },
    },
    scrollLeft: {
      configurable: true,
      get(this: HTMLElement) {
        return covered(this) ? 0 : (lefts.get(this) ?? 0);
      },
      set(this: HTMLElement, to: number) {
        writes++;
        if (covered(this)) return;
        const most = this.scrollWidth - this.clientWidth;
        const next = rtl ? Math.min(0, Math.max(to, -most)) : Math.max(0, Math.min(to, most));
        if (next === (lefts.get(this) ?? 0)) return;
        lefts.set(this, next);
        setImmediate(() => this.dispatchEvent(new dom.window.Event("scroll")));
      },
    },
  });
  const navigation = load("src/lib/view.tsx", {
    "./picker-return": pickerReturn,
    "./player/docked-navigation": dockedNavigation,
    "./back-intercept": back,
    "./settings": { useSettings: () => ({ settings: {} }) },
    "./together/provider": { useTogether: () => ({ snapshot: { state: "idle" } }) },
    "@/lib/big-picture": { useBigPictureActive: () => false },
    "@/lib/social/open-profile": {
      registerProfileDestination: () => () => {},
      subscribeOpenProfile: () => () => {},
    },
    "@/lib/social/open-group": { subscribeOpenGroup: () => () => {} },
  });
  const { Row } = load("src/components/row.tsx", {
    "@/lib/i18n": {
      useT: () => (text: string) => text,
      useUiLanguage: () => "en",
      isRtl: () => rtl,
    },
    "@/lib/settings": { useSettings: () => ({ settings: { posterScale: 1, rowTitleScale: 1 } }) },
    "@/lib/view": navigation,
    "@/lib/visibility": {
      observeResize: (_: Element, tell: (rect: object) => void) => {
        if (measured) tell({ width: WIDTH, height: 240 });
        return () => {};
      },
      observeWithin: (_: Element, __: string, tell: (entry: object) => void) => {
        tell({ isIntersecting: true });
        return () => {};
      },
    },
    "@/lib/poster-dock": { resetPosterDock: () => {}, updatePosterDock: () => {} },
    "@/components/row-card-expansion": {
      RowCardExpansionProvider: ({ children }: any) => children,
    },
    "lucide-react": { ChevronLeft: () => null, ChevronRight: () => null },
    "./nav-arrow": { NavChevron: () => null },
  });
  const { ArrowedScrollRow } = load("src/components/arrowed-scroll-row.tsx", {
    "@/lib/horizontal-scroll": {
      horizontalScrollState: (el: HTMLElement) => ({
        rtl,
        max: el.scrollWidth - el.clientWidth,
        position: Math.abs(el.scrollLeft),
      }),
    },
    "@/lib/i18n": {
      useT: () => (text: string) => text,
      useUiLanguage: () => "en",
      isRtl: () => rtl,
    },
    "@/lib/view": navigation,
    "./nav-arrow": { NavArrow: () => null },
  });
  const arrowed = (name: string) => (
    <section key={name} data-row={name}>
      <ArrowedScrollRow scrollKey={name}>
        {Array.from({ length: titles }, (_, i) => (
          <button key={i}>{i}</button>
        ))}
      </ArrowedScrollRow>
    </section>
  );
  const cards = (name: string) => (
    <section key={name} data-row={name}>
      <Row alwaysActive scrollKey={name}>
        {Array.from({ length: titles }, (_, i) => (
          <button key={i}>{i}</button>
        ))}
      </Row>
    </section>
  );
  const rows = (page: string) => ["one", "two"].map((name) => cards(`${page}:${name}`));
  const layer = (top: boolean, page: React.ReactNode) => (
    <div data-covered={top ? undefined : ""} data-layer-inactive={top || !marked ? undefined : ""}>
      {page}
    </div>
  );
  let view: any;
  let titles = 20;
  let redraw = () => {};
  function App() {
    const [, tick] = React.useState(0);
    redraw = () => tick((n) => n + 1);
    view = navigation.useView();
    const { topKind, personId, meta, profileHandle } = view;
    const drawn = (kind: string, open: boolean) => open && (alive || topKind === kind);
    return (
      <>
        {layer(topKind === "home", drawn("home", true) && <div>{rows("home")}</div>)}
        {layer(
          topKind === "person",
          drawn("person", personId !== null) && (
            <div key={personId}>
              {rows(`person:${personId}`)}
              {arrowed(`person:${personId}:arrows`)}
            </div>
          ),
        )}
        {layer(
          topKind === "profile",
          drawn("profile", profileHandle !== null) && (
            <div key={profileHandle}>{rows(`profile:${profileHandle}`)}</div>
          ),
        )}
        {layer(
          topKind === "meta",
          drawn("meta", meta !== null) && (
            <div key={meta?.id}>
              {rows(`meta:${meta?.id}`)}
              {cards("collection-9")}
            </div>
          ),
        )}
      </>
    );
  }
  const root = createRoot(dom.window.document.querySelector("#app")!);
  // The page is drawn at once, and the frames the rows asked for come after it.
  const settled = async (step: () => void) => {
    await React.act(step);
    await React.act(async () => {
      for (let i = 0; i < 6; i++) await new Promise((done) => setImmediate(done));
    });
  };
  const row = (name: string) => {
    const track = dom.window.document.querySelector<HTMLElement>(
      `[data-row="${name}"] :is(.harbor-row-track, .overflow-x-auto)`,
    );
    assert.ok(track, `${name} is not on the page`);
    return track;
  };
  try {
    await settled(() =>
      root.render(
        <React.StrictMode>
          <navigation.ViewProvider>
            <App />
          </navigation.ViewProvider>
        </React.StrictMode>,
      ),
    );
    await run({
      go: (step) => settled(() => step(view)),
      row,
      at: (name) => Math.abs(row(name).scrollLeft),
      move: (name, to) =>
        settled(() => {
          row(name).dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
          row(name).scrollLeft = rtl ? -to : to;
        }),
      keep: (drawn) => void (alive = drawn),
      more: () =>
        settled(() => {
          titles += 20;
          redraw();
        }),
      fewer: () => void (titles = 20),
      wait: () =>
        settled(() => {
          clock += 10_000;
          const steps = [...later.values()];
          later.clear();
          for (const step of steps) step();
        }),
      farBelow: (far) => void (measured = !far),
      writes: () => writes,
      view: () => view,
      window: dom.window,
    });
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
    performance.now = now;
    Object.assign(all, before);
  }
}

const person = (view: any) => view.openPerson(5);
const film = (view: any) => view.openMeta({ id: "tt1", type: "movie", name: "Film" });
const goBack = (view: any) => view.goBack();
const goForward = (view: any) => view.goForward();
const dockedPlayer = (view: any) =>
  view.openPlayer({
    url: "http://a/b",
    meta: { id: "x", type: "movie" },
    pipDocked: true,
  });

for (const alive of [true, false]) {
  const how = alive ? "that is still drawn" : "that is built anew";

  test(`Back and Forward find the rows of a page ${how}`, () =>
    withApp({ alive }, async ({ go, at, move }) => {
      await move("home:one", 340);
      await go(person);
      await move("person:5:one", 900);
      await go(film);
      await go(goBack);
      assert.equal(at("person:5:one"), 900);
      assert.equal(at("person:5:two"), 0);
      await go(goBack);
      assert.equal(at("home:one"), 340);
      await go(goForward);
      assert.equal(at("person:5:one"), 900);
    }));

  test(`a click on a page ${how} sends its rows to the start`, () =>
    withApp({ alive }, async ({ go, at, move }) => {
      await move("home:one", 340);
      await go(person);
      await move("person:5:one", 900);
      await move("person:5:two", 500);
      await go(film);
      await go(person);
      assert.equal(at("person:5:one"), 0);
      assert.equal(at("person:5:two"), 0);
      for (let i = 0; i < 3; i++) await go(goBack);
      assert.equal(at("home:one"), 340);
    }));

  test(`the rows of a page that is open twice have a place for each time, ${how}`, () =>
    withApp({ alive }, async ({ go, at, move }) => {
      await go(person);
      await move("person:5:one", 900);
      await go(film);
      await go(person);
      // The first time it stood at its start, the second time it is moved.
      await move("person:5:two", 300);
      const twice = async (way: (view: any) => void) => {
        await go(way);
        await go(way);
      };
      await twice(goBack);
      assert.equal(at("person:5:one"), 900);
      assert.equal(at("person:5:two"), 0);
      await move("person:5:one", 950);
      await twice(goForward);
      assert.equal(at("person:5:one"), 0);
      assert.equal(at("person:5:two"), 300);
      await twice(goBack);
      assert.equal(at("person:5:one"), 950);
      assert.equal(at("person:5:two"), 0);
    }));

  test(`a page one closes gives the rows of the one below back, ${how}`, () =>
    withApp({ alive }, async ({ go, at, move }) => {
      await go(person);
      await move("person:5:one", 900);
      await go(film);
      await go(person);
      await move("person:5:one", 200);
      await go((view) => view.openPerson(null));
      await go((view) => view.openMeta(null));
      assert.equal(at("person:5:one"), 900);
    }));

  test(`a player beside the page changes nothing for its rows, ${how}`, () =>
    withApp({ alive }, async ({ go, at, move }) => {
      await go(person);
      await move("person:5:one", 900);
      await go(dockedPlayer);
      assert.equal(at("person:5:one"), 900);
      await go(film);
      await go(person);
      assert.equal(at("person:5:one"), 0);
      await go(goBack);
      await go(goBack);
      assert.equal(at("person:5:one"), 900);
    }));
}

test("a card pressed right after the row was moved does not cost the row its place", () =>
  withApp({ alive: true }, async ({ go, move, view, wait }) => {
    await go(person);
    await move("person:5:one", 900);
    await go(film);
    // Longer than a row waits before it tells its place, and by now it is covered.
    await wait();
    assert.equal(view().recallRowScroll("person:5:one"), 900);
  }));

test("a row that was not laid out before one went on keeps its place", () =>
  withApp({ alive: false }, async ({ go, at, move, farBelow }) => {
    await go(person);
    await move("person:5:one", 900);
    await go(film);
    farBelow(true);
    await go(goBack);
    await go(film);
    farBelow(false);
    await go(goBack);
    assert.equal(at("person:5:one"), 900);
  }));

test("a row that two titles share has a place on each of them", () =>
  withApp({ alive: true }, async ({ go, at, move }) => {
    await go(film);
    await move("collection-9", 900);
    await go((view) => view.openMeta({ id: "tt2", type: "movie", name: "The next one" }));
    await move("collection-9", 300);
    await go(goBack);
    assert.equal(at("collection-9"), 900);
    await go(goForward);
    assert.equal(at("collection-9"), 300);
  }));

test("a row that is covered while it moves is not taken for one at its start", () =>
  withApp({ alive: true }, async ({ go, at, move, row }) => {
    await go(person);
    await move("person:5:one", 900);
    // The browser tells of the last step when the film already covers the row.
    await go((view) => {
      row("person:5:one").scrollLeft = 910;
      film(view);
    });
    await go(person);
    assert.equal(at("person:5:one"), 0);
  }));

test("a row that was put back stays there when more titles come", () =>
  withApp({ alive: false }, async ({ go, at, keep, move, more }) => {
    await go(person);
    await move("person:5:one", 900);
    await go(film);
    // A row nobody has moved yet.
    await go(person);
    keep(true);
    await go(goBack);
    await go(goBack);
    await more();
    assert.equal(at("person:5:one"), 900);
  }));

test("a row that is gone neither tells a place nor looks for one", () =>
  withApp({ alive: false }, async ({ go, move, writes, window }) => {
    await go(person);
    await move("person:5:one", 900);
    await go(film);
    const told = new Map<string, number>();
    window.dispatchEvent(new window.CustomEvent("harbor:keep-row-places", { detail: told }));
    assert.deepEqual([...told.keys()], ["meta:tt1:one", "meta:tt1:two", "collection-9"]);
    const before = writes();
    await go((view) => view.setView("library"));
    assert.equal(writes(), before);
  }));

test("a page that is only not drawn, without the mark of a covered one, does the same", () =>
  withApp({ alive: true, marked: false }, async ({ go, at, move }) => {
    await move("home:one", 340);
    // The menu lets go of every place, also of those on the page it covers.
    await go((view) => view.setView("library"));
    await go((view) => view.openService(null));
    assert.equal(at("home:one"), 0);
  }));

test("a row that is still on its way stops when its page is opened again", () =>
  withApp({ alive: true }, async ({ go, at, move, row, wait, window }) => {
    await go(person);
    await move("person:5:one", 900);
    const wheel = Object.assign(new window.Event("wheel"), { deltaX: 40, deltaY: 0 });
    row("person:5:one").dispatchEvent(wheel);
    await wait();
    await go(film);
    await go(person);
    await wait();
    assert.equal(at("person:5:one"), 0);
    assert.equal(row("person:5:one").style.scrollSnapType, "");
  }));

test("a page that is opened forgets its own rows and no others", () =>
  withApp({ alive: false }, async ({ go, at, move, view }) => {
    const { rememberRowScroll, recallRowScroll } = view();
    await go((now) => now.openPerson(55));
    await move("person:55:one", 900);
    await go(person);
    assert.equal(recallRowScroll("person:55:one"), 900);
    // A book takes the place of the one before it.
    await go((now) => now.openEBook("1"));
    rememberRowScroll("ebook:2:more", 300);
    await go((now) => now.openEBook("2"));
    assert.equal(recallRowScroll("ebook:2:more"), null);
    for (let i = 0; i < 2; i++) await go(goBack);
    assert.equal(at("person:55:one"), 900);
  }));

test("a row that came to a page later is not moved the first time", () =>
  withApp({ alive: true }, async ({ go, view }) => {
    await go(person);
    await go(film);
    await go(person);
    view().rememberRowScroll("person:5:late", 300);
    await go(goBack);
    await go(goBack);
    assert.equal(view().recallRowScroll("person:5:late"), null);
  }));

test("a page left by the menu leaves no places behind", () =>
  withApp({ alive: false }, async ({ go, move, view }) => {
    await move("home:one", 340);
    await go((view) => view.setView("library"));
    assert.equal(view().recallRowScroll("home:one"), null);
  }));

test("the menu sends the rows of a page to their start", () =>
  withApp({ alive: true }, async ({ go, at, move }) => {
    await move("home:one", 340);
    await go((view) => view.setView("home"));
    assert.equal(at("home:one"), 0);
    await move("home:one", 340);
    await go(person);
    await go((view) => view.setView("home"));
    assert.equal(at("home:one"), 0);
  }));

test("also when a frame passes before the page is drawn", () =>
  withApp({ alive: true }, async ({ go, at, move }) => {
    await move("home:one", 340);
    await go(film);
    await go(async (view) => {
      view.setView("home");
      await new Promise((done) => setImmediate(done));
    });
    assert.equal(at("home:one"), 0);
  }));

test("a row that is put back takes no focus, and one that stands right is not touched", () =>
  withApp({ alive: true }, async ({ go, at, move, row, writes, window }) => {
    await go(person);
    await move("person:5:one", 900);
    await go(film);
    const card = row("meta:tt1:one").querySelector("button")!;
    card.focus();
    const before = writes();
    await go(goBack);
    assert.equal(at("person:5:one"), 900);
    assert.equal(writes(), before);
    await go(film);
    await go(person);
    row("person:5:two").querySelector("button")!.focus();
    const focused = window.document.activeElement;
    await go(goBack);
    await go(goBack);
    assert.equal(at("person:5:one"), 900);
    assert.ok(window.document.activeElement === focused);
  }));

test("one's own profile, pressed while one is on it, leaves its rows alone", () =>
  withApp({ alive: true }, async ({ go, at, move }) => {
    await go((view) => view.openProfile("somebody"));
    await move("profile:somebody:one", 900);
    await go((view) => view.openProfile("somebody", { isMyProfile: true }));
    assert.equal(at("profile:somebody:one"), 900);
  }));

test("rows find their place from right to left as well", () =>
  withApp({ alive: true, rtl: true }, async ({ go, at, move }) => {
    await go(person);
    await move("person:5:one", 900);
    await go(film);
    await go(person);
    assert.equal(at("person:5:one"), 0);
    await go(goBack);
    await go(goBack);
    assert.equal(at("person:5:one"), 900);
  }));

for (const [alive, rtl] of [
  [true, false],
  [true, true],
  [false, false],
])
  test(`a row with arrows finds its place the same way (${alive ? "drawn" : "built anew"}${rtl ? ", right to left" : ""})`, () =>
    withApp({ alive, rtl }, async ({ go, at, move }) => {
      const arrows = "person:5:arrows";
      await go(person);
      await move(arrows, 900);
      await go(film);
      await go(person);
      assert.equal(at(arrows), 0);
      await move(arrows, 300);
      await go(goBack);
      await go(goBack);
      assert.equal(at(arrows), 900);
      await go(goForward);
      await go(goForward);
      assert.equal(at(arrows), 300);
    }));

test("a row with arrows on a covered page keeps its place", () =>
  withApp({ alive: true }, async ({ go, at, move, row, window }) => {
    const arrows = "person:5:arrows";
    await go(person);
    await move(arrows, 900);
    await go(film);
    // It says 0 now, and is told to move.
    await go(() => row(arrows).dispatchEvent(new window.Event("scroll")));
    await go(goBack);
    await go(film);
    await go(goBack);
    assert.equal(at(arrows), 900);
  }));

test("a row that waits for more titles to reach its place is left with that place", () =>
  withApp({ alive: false }, async ({ go, at, fewer, more, move, wait }) => {
    await go(person);
    await more();
    await move("person:5:one", 4000);
    fewer();
    await go(film);
    await go(goBack);
    assert.equal(at("person:5:one"), 2400);
    await wait();
    await go(film);
    await go(goBack);
    await more();
    assert.equal(at("person:5:one"), 4000);
  }));

test("a row that waits for more titles stays at its start when its page is opened again", () =>
  withApp({ alive: false }, async ({ go, at, fewer, keep, more, move }) => {
    await go(person);
    await more();
    await move("person:5:one", 4000);
    fewer();
    await go(film);
    await go(goBack);
    keep(true);
    await go(film);
    await go(person);
    await more();
    assert.equal(at("person:5:one"), 0);
    await go(goBack);
    await go(goBack);
    assert.equal(at("person:5:one"), 4000);
  }));
