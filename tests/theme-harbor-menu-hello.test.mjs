import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./_localstorage-stub.ts";
import { createElement as h, useRef } from "react";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

// JSDOM has no mouse: `data-under-mouse` stands for `:hover`.
const css = readFileSync(
  new URL("../src/themes/harbor/menu.css", import.meta.url),
  "utf8",
).replaceAll(":hover", "[data-under-mouse]");

/** The hidden menu in a page nothing lies over, one second at a time. */
async function withMenu(t, given, run) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  await withDomPage(async ({ document, window, render, act }) => {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    document.documentElement.dataset.themeCard = "harbor";
    globalThis.getComputedStyle = window.getComputedStyle.bind(window);
    // The page's clock is the one the test turns.
    for (const name of ["setTimeout", "clearTimeout", "setInterval", "clearInterval"])
      window[name] = (...args) => globalThis[name](...args);
    Object.defineProperty(document, "visibilityState", { value: "visible", writable: true });
    document.hasFocus = () => true;
    let over = null;
    document.elementFromPoint = (x, y) => over?.(x, y) ?? document.querySelector("main");

    const writes = [];
    const settings = { harborMenuKnown: false, harborMenuPinned: false, ...given.settings };
    const { useMenuHello } = evaluateModule("src/themes/harbor/use-menu-hello.ts", {
      "@/lib/settings": {
        useSettings: () => ({ settings: { ...settings }, update: (patch) => writes.push(patch) }),
      },
    });
    function Page({ on }) {
      const menu = useRef(null);
      useMenuHello(menu, on);
      return h(
        "div",
        { "data-harbor-shell": "" },
        h("aside", { ref: menu, "data-harbor-menu": "hidden" }, h("button", { id: "place" })),
        h("main", null, h("button", { id: "card" })),
      );
    }
    const show = (on) => render(h(Page, { on }));
    await show(given.on ?? true);
    const aside = document.querySelector("aside");
    await run({
      document,
      window,
      aside,
      act,
      show,
      writes,
      open: () => window.getComputedStyle(aside).transform === "none",
      wait: (ms) => act(() => t.mock.timers.tick(ms)),
      cover: (fn) => {
        over = fn;
      },
      send: (type) =>
        act(() => document.body.dispatchEvent(new window.Event(type, { bubbles: true }))),
      // JSDOM knows no pointer events of its own.
      mouse: (type, clientX, pointerType = "mouse") =>
        act(() => {
          const e = new window.MouseEvent(type, { bubbles: true, clientX });
          document.body.dispatchEvent(Object.assign(e, { pointerType }));
        }),
      // Nor does it lay anything out: the menu's place while it is open.
      place: (offsetLeft) =>
        Object.defineProperties(aside, {
          offsetLeft: { value: offsetLeft },
          offsetWidth: { value: 256 },
        }),
    });
  });
}
const KNOWN = [{ harborMenuKnown: true }];

test("the menu shows itself after a quiet second, goes by itself and is known from then on", async (t) => {
  await withMenu(t, {}, async ({ document, open, wait, writes }) => {
    await wait(500);
    assert.equal(open(), false);
    await wait(500);
    assert.equal(open(), true);
    assert.equal(document.activeElement === document.body, true, "no focus is taken");
    assert.deepEqual(writes, [], "nothing is stored while it moves");
    await wait(2400);
    assert.equal(open(), true);
    await wait(100);
    assert.equal(open(), false);
    assert.deepEqual(writes, [], "nor on its way out");
    await wait(600);
    assert.deepEqual(writes, KNOWN);
  });
});

test("who knows the menu, and every page without a hidden one, never sees it", async (t) => {
  for (const given of [{ settings: { harborMenuKnown: true } }, { on: false }]) {
    await withMenu(t, given, async ({ open, wait, writes }) => {
      await wait(20_000);
      assert.equal(open(), false);
      assert.deepEqual(writes, []);
    });
    t.mock.timers.reset();
  }
});

test("who has it pinned knows it, also in a window too narrow for the pin", async (t) => {
  for (const on of [true, false]) {
    await withMenu(t, { on, settings: { harborMenuPinned: true } }, async (page) => {
      await page.wait(5000);
      assert.equal(page.open(), false);
      assert.deepEqual(page.writes, KNOWN);
    });
    t.mock.timers.reset();
  }
});

for (const type of ["keydown", "pointerdown", "wheel", "harbor:user-activity"]) {
  test(`${type} ends it at once, and before that starts the quiet second again`, async (t) => {
    await withMenu(t, {}, async ({ open, wait, send, writes }) => {
      await wait(500);
      await send(type);
      await wait(500);
      assert.equal(open(), false);
      await wait(500);
      assert.equal(open(), true);
      await send(type);
      assert.equal(open(), false);
      await send(type);
      await wait(10_000);
      assert.equal(open(), false);
      assert.deepEqual(writes, KNOWN);
    });
  });
}

test("it does not take the key or the click away from the page", async (t) => {
  await withMenu(t, {}, async ({ document, window, wait, act }) => {
    await wait(1000);
    let seen = 0;
    document.body.addEventListener("keydown", (e) => (seen += e.defaultPrevented ? 0 : 1));
    await act(() =>
      document.body.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true }),
      ),
    );
    assert.equal(seen, 1);
  });
});

test("it waits for a window or a note over the page, wherever that lies", async (t) => {
  const middle = (x, y) => x > 400 && x < 700 && y > 300 && y < 500;
  const corner = (x, y) => x > 900 && y > 700;
  for (const where of [() => true, middle, corner]) {
    await withMenu(t, {}, async ({ document, open, wait, cover }) => {
      const note = document.createElement("div");
      document.body.append(note);
      cover((x, y) => (where(x, y) ? note : null));
      await wait(30_000);
      assert.equal(open(), false);
      cover(null);
      await wait(1000);
      assert.equal(open(), true);
    });
    t.mock.timers.reset();
  }
});

test("it does not slide in under a resting mouse, whose next click it would take", async (t) => {
  const places = { "from the left": [0, 120, 300], "from the right": [768, 900, 500] };
  for (const [name, [left, under, beside]] of Object.entries(places)) {
    await withMenu(t, {}, async ({ open, wait, mouse, place }) => {
      place(left);
      await mouse("pointermove", under);
      await wait(10_000);
      assert.equal(open(), false, name);
      await mouse("pointermove", beside);
      await wait(1000);
      assert.equal(open(), true, name);
    });
    t.mock.timers.reset();
  }
});

test("a mouse that lay there before the page came counts as well, a finger does not", async (t) => {
  await withMenu(t, {}, async ({ open, wait, mouse, place }) => {
    place(0);
    await mouse("pointerover", 120);
    await wait(10_000);
    assert.equal(open(), false);
    await mouse("pointerover", 120, "touch");
    await wait(1000);
    assert.equal(open(), true);
  });
});

test("it waits while the page is too busy to slide", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  await withMenu(t, {}, async ({ open, wait }) => {
    const looks = async (count, ms) => {
      for (let i = 0; i < count; i++) {
        now += ms;
        await wait(250);
      }
    };
    await looks(3, 250);
    await looks(3, 400);
    await looks(3, 250);
    assert.equal(open(), false);
    await looks(1, 250);
    assert.equal(open(), true);
  });
});

test("it waits while the window is away, a right-click menu is up or the menu cannot be seen", async (t) => {
  const away = {
    window: [(d) => (d.visibilityState = "hidden"), (d) => (d.visibilityState = "visible")],
    // Behind another window, minimised or in the tray the app still calls its page visible.
    "window behind others": [(d) => (d.hasFocus = () => false), (d) => (d.hasFocus = () => true)],
    "right-click menu": [
      (d) => d.body.insertAdjacentHTML("beforeend", "<i data-harbor-context-layer></i>"),
      (d) => d.querySelector("i").remove(),
    ],
    "no frame": [
      (d) => d.querySelector("aside").setAttribute("aria-hidden", "true"),
      (d) => d.querySelector("aside").setAttribute("aria-hidden", "false"),
    ],
    "Games page": [
      (d) => (d.querySelector("aside").style.visibility = "hidden"),
      (d) => (d.querySelector("aside").style.visibility = ""),
    ],
    "Big Picture": [
      (d) => (d.documentElement.dataset.bigPicture = "true"),
      (d) => delete d.documentElement.dataset.bigPicture,
    ],
  };
  for (const [name, [start, stop]] of Object.entries(away)) {
    await withMenu(t, {}, async ({ document, aside, open, wait, writes }) => {
      start(document);
      await wait(10_000);
      assert.equal(aside.hasAttribute("data-harbor-menu-hello"), false, name);
      assert.deepEqual(writes, [], name);
      stop(document);
      await wait(1000);
      assert.equal(open(), true, name);
    });
    t.mock.timers.reset();
  }
});

test("who opens the menu before that knows it", async (t) => {
  await withMenu(t, {}, async ({ window, aside, act, show, wait, writes, open }) => {
    const slides = () =>
      act(() => {
        const e = new window.Event("transitionstart", { bubbles: true });
        e.propertyName = "transform";
        aside.dispatchEvent(e);
      });
    // On its way out of the page, as after a change of theme: nobody has opened it.
    await slides();
    await wait(600);
    assert.deepEqual(writes, []);
    aside.dataset.underMouse = "";
    await slides();
    await wait(600);
    assert.deepEqual(writes, KNOWN);
    delete aside.dataset.underMouse;
    await wait(10_000);
    assert.equal(open(), false);
    await show(false);
    assert.deepEqual(writes, KNOWN, "stored once");
  });
});

test("leaving the page while it shows leaves no mark on the menu", async (t) => {
  await withMenu(t, {}, async ({ aside, wait, show, writes }) => {
    await wait(1000);
    assert.equal(aside.hasAttribute("data-harbor-menu-hello"), true);
    await show(false);
    assert.equal(aside.hasAttribute("data-harbor-menu-hello"), false);
    assert.deepEqual(writes, KNOWN);
  });
});

test("leaving the page while it slides out still stores it, once", async (t) => {
  await withMenu(t, {}, async ({ wait, send, show, writes }) => {
    await wait(1000);
    await send("wheel");
    await show(false);
    await wait(1000);
    assert.deepEqual(writes, KNOWN);
  });
});

test("the answer is stored, and a broken one counts as not known", () => {
  assert.equal(DEFAULT.harborMenuKnown, false);
  const load = (blob) => parseStoredSettings(JSON.stringify(blob)).settings.harborMenuKnown;
  assert.equal(load({}), false);
  assert.equal(load({ harborMenuKnown: "yes" }), false);
  assert.equal(load({ harborMenuKnown: 1 }), false);
  assert.equal(load({ harborMenuKnown: true }), true);
});
