import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Dir } from "../src/lib/keyboard-navigation.ts";
import { stopClock, turns } from "./helpers/flaky-service.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const settings = {
  posterScale: 1,
  rowTitleScale: 1,
  rowCardStyle: "poster",
  posterBackdropExpansion: false,
  posterDockMagnification: false,
};

const OWN = [
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "getComputedStyle",
  "HTMLInputElement",
  "HTMLSelectElement",
  "HTMLTextAreaElement",
];

type Page = {
  draw: (
    cards: number,
    onEndReached?: () => void | Promise<unknown>,
    placeholder?: boolean,
  ) => Promise<void>;
  stand: (id: string) => void;
  go: (dir: Dir, by?: "keys" | "gamepad") => string | undefined;
  /** Whether the row draws the cards from now on, or holds their place with a box. */
  drawing: (on: boolean) => void;
  settle: () => Promise<void>;
};

/** A row of cards 100 px wide, with a button on its line at the right edge of the window. */
async function rowPage(t: TestContext, rtl: boolean, look: (page: Page) => Promise<void>) {
  const g = globalThis as Record<string, any>;
  const before = Object.fromEntries(OWN.map((name) => [name, g[name]]));
  t.after(() => Object.assign(g, before));
  await withDomPage(async ({ act, document, render, window }) => {
    stopClock(t, window);
    let within: ((entry: object) => void)[] = [];
    let drawn = true;
    Object.assign(globalThis, {
      requestAnimationFrame: (run: () => void) => {
        queueMicrotask(run);
        return 1;
      },
      cancelAnimationFrame: () => {},
      getComputedStyle: window.getComputedStyle.bind(window),
      HTMLInputElement: window.HTMLInputElement,
      HTMLSelectElement: window.HTMLSelectElement,
      HTMLTextAreaElement: window.HTMLTextAreaElement,
    });
    document.documentElement.dir = rtl ? "rtl" : "ltr";
    document.hasFocus = () => true;
    const shape = window.HTMLElement.prototype;
    shape.scrollIntoView = () => {};
    shape.getBoundingClientRect = function (this: HTMLElement) {
      const place = this.id === "edge" ? 1500 : 200 + 120 * Number(this.id || 0);
      const left = rtl ? 1500 - place : place;
      const width = this.id ? 100 : 1600;
      return { left, top: 100, width, height: 150, right: left + width, bottom: 250 } as DOMRect;
    };
    shape.getClientRects = function (this: HTMLElement) {
      return [this.getBoundingClientRect()] as unknown as DOMRectList;
    };
    Object.defineProperty(shape, "clientWidth", { get: () => 1000 });
    const { dispatchTvNav, useKeyboardNavigation } =
      await import("../src/lib/keyboard-navigation.ts");
    const { Row } = evaluateModule("src/components/row.tsx", {
      "@/components/row-card-expansion": {},
      "@/components/ThreeLiquidGlassSurface": {},
      "@/lib/i18n": {
        useT: () => (text: string) => text,
        useUiLanguage: () => "en",
        isRtl: () => rtl,
      },
      "@/lib/poster-backdrop-expansion": {},
      "@/lib/poster-dock": { resetPosterDock: () => {} },
      "@/lib/platform": { isMobilePhoneLayout: () => false, isTvBuild: () => false },
      "@/lib/scroll-activity": { isScrollActive: () => false },
      "@/lib/settings": { useSettings: () => ({ settings }) },
      "@/lib/view": {
        useViewActions: () => ({ rememberRowScroll: () => {}, recallRowScroll: () => null }),
      },
      "@/lib/visibility": {
        observeResize: (_: Element, tell: (rect: object) => void) => {
          tell({ width: 1000, height: 240 });
          return () => {};
        },
        observeWithin: (el: Element, _margin: string, tell: (entry: object) => void) => {
          const near = () => tell({ isIntersecting: !el.closest(".harbor-row-track") || drawn });
          within.push(near);
          near();
          return () => (within = within.filter((other) => other !== near));
        },
      },
      "lucide-react": { ChevronLeft: () => null, ChevronRight: () => null },
      "@/lib/theme": {},
      "./nav-arrow": { NavChevron: () => null },
      "./shelf-heading": { ShelfHeading: () => null },
    });
    function Shell({ cards, onEndReached, placeholder }: any) {
      useKeyboardNavigation({ wrap: false });
      return (
        <main>
          <Row scrollKey="row" onEndReached={onEndReached}>
            {Array.from({ length: cards }, (_, i) => (
              <button key={i} id={String(i)} />
            ))}
            {placeholder && <i key="placeholder" />}
          </Row>
          <aside data-harbor-menu="">
            <button id="edge" />
          </aside>
        </main>
      );
    }
    await look({
      draw: async (cards, onEndReached, placeholder) => {
        await render(<Shell cards={cards} onEndReached={onEndReached} placeholder={placeholder} />);
        await act(turns);
      },
      stand: (id) => document.getElementById(id)!.focus(),
      go: (dir, by = "keys") => {
        if (by === "gamepad") dispatchTvNav(dir);
        else
          document.activeElement!.dispatchEvent(
            new window.KeyboardEvent("keydown", {
              key: dir === "left" ? "ArrowLeft" : "ArrowRight",
              bubbles: true,
              cancelable: true,
            }),
          );
        return document.activeElement?.id;
      },
      drawing: (on) => {
        drawn = on;
        if (on) for (const near of within) near();
      },
      settle: () => act(turns),
    });
  });
}

test("at the end of a row that is really at its end the way out is as it was", (t) =>
  rowPage(t, false, async ({ draw, stand, go }) => {
    await draw(3);
    stand("2");
    assert.equal(go("right"), "edge");
  }));

for (const by of ["keys", "gamepad"] as const)
  for (const rtl of [false, true]) {
    const [on, back] = rtl ? (["left", "right"] as const) : (["right", "left"] as const);
    test(`the last card is kept while more are on their way (${by}, ${on})`, (t) =>
      rowPage(t, rtl, async ({ draw, stand, go, settle }) => {
        let arrive = () => {};
        const more = () => new Promise<void>((done) => (arrive = done));
        await draw(3, more);
        stand("2");
        assert.equal(go(on, by), "2");
        assert.equal(go(back, by), "1", "the way back is free");
        assert.equal(go(on, by), "2");
        await draw(4, more);
        arrive();
        await settle();
        assert.equal(go(on, by), "3", "and on it goes when they are there");
      }));
  }

test("a box at the end of the row does not end the wait, nor does a second question", (t) =>
  rowPage(t, false, async ({ draw, stand, go }) => {
    const answers = [new Promise(() => {}), Promise.resolve()];
    await draw(3, () => answers.shift(), true);
    await draw(4, () => answers.shift(), true);
    assert.equal(answers.length, 0, "it has asked twice");
    stand("3");
    assert.equal(go("right"), "3");
  }));

test("a row whose titles never come lets go", (t) =>
  rowPage(t, false, async ({ draw, stand, go, settle }) => {
    const silent = new Promise(() => {});
    await draw(3, () => silent);
    stand("2");
    assert.equal(go("right"), "2");
    t.mock.timers.tick(9_999);
    assert.equal(go("right"), "2");
    t.mock.timers.tick(1);
    assert.equal(go("right"), "edge");
    await settle();
    await draw(3, () => silent);
    stand("2");
    assert.equal(go("right"), "edge", "asking for the same titles again holds nobody");
  }));

for (const [how, answer] of [
  ["fail", () => Promise.reject(new Error("down"))],
  ["are none", () => Promise.resolve()],
] as const)
  test(`a row whose next titles ${how} is at its end`, (t) =>
    rowPage(t, false, async ({ draw, stand, go }) => {
      await draw(3, answer);
      stand("2");
      assert.equal(go("right"), "edge");
    }));

test("a card that is there but not drawn yet is waited for, on both sides", (t) =>
  rowPage(t, false, async ({ draw, drawing, stand, go, settle }) => {
    await draw(3);
    drawing(false);
    await draw(5);
    stand("2");
    assert.equal(go("right"), "2");
    assert.equal(go("left"), "1");
    assert.equal(go("right"), "2");
    drawing(true);
    await settle();
    assert.equal(go("right"), "3");
  }));
