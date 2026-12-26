// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

// The shell's own focus engine with Harbor's hidden menu beside a page. JSDOM has no layout, so
// every element gets the box it has in a 1600 x 1000 window: the menu lies left of the window until
// the focus is in it, then it covers the first card of a row.
const dom = new JSDOM(
  `<div id="shell">
    <aside data-harbor-sidebar>
      <button id="pin" data-harbor-sidebar-toggle></button>
      <button id="home" data-harbor-nav="home" data-active></button>
      <button id="scroll" data-tv-skip=""></button>
      <button id="movies" data-harbor-nav="movies"></button>
      <button id="addons" data-harbor-nav="addons"></button>
      <button id="bigpicture" data-focusable="true"></button>
      <button id="settings" data-harbor-nav="settings"></button>
      <button id="account" aria-expanded="false"></button>
      <span id="edge" data-harbor-menu-edge aria-hidden="true"></span>
    </aside>
    <main>
      <section id="hero" data-tv-hero-zone><button id="play"></button></section>
      <div id="row"><button id="card1"></button><button id="card2"></button></div>
    </main>
  </div>`,
  { url: "http://localhost/", pretendToBeVisual: true },
);
const w = dom.window;
Object.assign(globalThis, {
  window: w,
  document: w.document,
  HTMLElement: w.HTMLElement,
  HTMLInputElement: w.HTMLInputElement,
  HTMLTextAreaElement: w.HTMLTextAreaElement,
  HTMLSelectElement: w.HTMLSelectElement,
  HTMLDialogElement: w.HTMLDialogElement,
  Element: w.Element,
  Node: w.Node,
  Event: w.Event,
  KeyboardEvent: w.KeyboardEvent,
  MouseEvent: w.MouseEvent,
  localStorage: w.localStorage,
  getComputedStyle: w.getComputedStyle.bind(w),
  requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
});

type Box = [number, number, number, number];
const WINDOW = 1600;
const MENU: Record<string, Box> = {
  pin: [206, 22, 36, 36],
  home: [12, 84, 232, 43],
  scroll: [114, 820, 28, 16],
  movies: [12, 430, 232, 43],
  addons: [12, 765, 232, 43],
  bigpicture: [12, 844, 232, 43],
  settings: [12, 887, 232, 43],
  account: [12, 930, 232, 56],
  edge: [255, 64, 17, 936],
};
const PAGE: Record<string, Box> = {
  play: [84, 420, 90, 40],
  card1: [48, 600, 170, 315],
  card2: [238, 600, 170, 315],
  small: [12, 700, 232, 200],
};
const aside = w.document.querySelector("aside") as HTMLElement;
const row = w.document.getElementById("row") as HTMLElement;
const el = (id: string) => w.document.getElementById(id) as HTMLElement;

type Menu = "hidden" | "pinned" | "none";
let menu: Menu = "hidden";
let rtl = false;
function boxOf(id: string): Box | undefined {
  const inMenu = MENU[id];
  const inPage = PAGE[id];
  if (!inMenu && !inPage) return undefined;
  const [x, ...rest] = inMenu ?? inPage;
  // Hidden, the menu stands beside the window while the focus is elsewhere; otherwise the page
  // begins where the menu ends.
  const away = inMenu && menu === "hidden" && !aside.contains(w.document.activeElement) ? -256 : 0;
  const room = inPage && menu !== "hidden" ? 240 : 0;
  const start = x + away + room;
  return [rtl ? WINDOW - start - rest[1] : start, ...rest] as Box;
}
const rect = (node: HTMLElement) => {
  const [left, top, width, height] = boxOf(node.id) ?? [0, 0, 0, 0];
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
};
w.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
  return rect(this) as DOMRect;
};
w.HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
  return (boxOf(this.id) ? [rect(this)] : []) as unknown as DOMRectList;
};
w.HTMLElement.prototype.scrollIntoView = () => {};
w.scrollTo = () => {};
Object.defineProperty(w, "innerWidth", { value: WINDOW, configurable: true });
Object.defineProperty(w, "innerHeight", { value: 1000, configurable: true });

// The engine reads the page when it loads, so it comes after it.
const { dispatchTvNav, moveFocus, useKeyboardNavigation } =
  await import("../src/lib/keyboard-navigation.ts");

function stand(on: string, given: { menu?: Menu; rtl?: boolean; cards?: boolean } = {}) {
  menu = given.menu ?? "hidden";
  rtl = given.rtl ?? false;
  if (menu === "none") aside.removeAttribute("data-harbor-menu");
  else aside.setAttribute("data-harbor-menu", menu);
  w.document.documentElement.dir = rtl ? "rtl" : "ltr";
  row.hidden = given.cards === false;
  el(on).focus();
}
const active = () => (w.document.activeElement as HTMLElement | null)?.id ?? "";
function press(...dirs: Parameters<typeof moveFocus>[0][]) {
  for (const dir of dirs) moveFocus(dir);
  return active();
}

for (const [reading, inward, outward] of [
  ["left to right", "right", "left"],
  ["right to left", "left", "right"],
] as const) {
  const at = { rtl: reading === "right to left" };

  test(`${reading}: the first card leads to the place nearest in height`, () => {
    stand("card1", at);
    assert.equal(press(outward), "addons");
  });

  test(`${reading}: the open menu leads to the first card, although it covers it`, () => {
    stand("addons", at);
    assert.equal(press(inward), "card1");
  });

  test(`${reading}: into the menu and out again the row goes on where it was`, () => {
    stand("card1", at);
    const seen = [outward, inward, inward].map((dir) => press(dir));
    assert.deepEqual(seen, ["addons", "card1", "card2"]);
  });

  test(`${reading}: one press too many into the hidden menu stays on its place`, () => {
    stand("card1", at);
    assert.deepEqual(
      [outward, outward, outward, inward].map((dir) => press(dir)),
      ["addons", "addons", "addons", "card1"],
    );
  });

  test(`${reading}: away from the page every other menu does what it did`, () => {
    for (const kind of ["pinned", "none"] as const) {
      stand("addons", { ...at, menu: kind });
      assert.equal(press(outward), "play", kind);
    }
  });

  test(`${reading}: without a card in reach the menu leads to the hero`, () => {
    stand("addons", { ...at, cards: false });
    assert.equal(press(inward), "play");
  });
}

test("Down walks the places and then the foot of the menu, and stops at nothing else", () => {
  stand("home");
  const seen = ["down", "down", "down", "down", "down"].map(() => press("down"));
  assert.deepEqual(seen, ["movies", "addons", "bigpicture", "settings", "account"]);
});

test("Up from the first place reaches the pin", () => {
  stand("home");
  assert.equal(press("up"), "pin");
});

test("pinned and in another theme the cards beside the menu are reached as before", () => {
  for (const kind of ["pinned", "none"] as const) {
    stand("addons", { menu: kind });
    assert.equal(press("right"), "card1", kind);
    assert.equal(press("left"), "addons", kind);
  }
});

test("another theme's menu that lies over the page keeps today's rule", () => {
  stand("addons", { menu: "none" });
  const beside = PAGE.card1;
  // The first card's middle is not 8 px further in than the place's, so it does not count.
  PAGE.card1 = [48 - 240, 600, 170, 315];
  try {
    assert.equal(press("right"), "card2");
  } finally {
    PAGE.card1 = beside;
  }
});

// Back. Only the stylesheet knows whether the menu is open, so the page gets the real one here.
// JSDOM has no mouse and keeps `:has(:focus-visible)` as it first was: `data-under-mouse` stands
// for `:hover` and `data-on` for the focus.
const sheet = w.document.createElement("style");
sheet.textContent = readFileSync(new URL("../src/themes/harbor/menu.css", import.meta.url), "utf8")
  .replaceAll(":hover", "[data-under-mouse]")
  .replaceAll(":focus-visible", "[data-on]");
const html = w.document.documentElement;
for (const [move, on] of [
  ["focusin", true],
  ["focusout", false],
] as const)
  w.addEventListener(move, (e) => (e.target as Element).toggleAttribute("data-on", on), true);

/** What Back did to the page itself: how often it left, and how often it went to the menu. */
async function withBack(
  run: (page: { left: () => number; toMenu: () => number }) => void,
  given: { canLeave?: boolean } = {},
) {
  let left = 0;
  let toMenu = 0;
  function Shell() {
    useKeyboardNavigation({
      wrap: false,
      onBack: () => {
        if (given.canLeave === false) return false;
        left += 1;
        return true;
      },
      onBackToNav: () => {
        toMenu += 1;
        el("home").focus();
      },
    });
    return null;
  }
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(w.document.createElement("div"));
  w.document.head.append(sheet);
  html.dataset.themeCard = "harbor";
  html.dataset.inputModality = "keys";
  await act(() => root.render(createElement(Shell)));
  try {
    run({ left: () => left, toMenu: () => toMenu });
  } finally {
    await act(() => root.unmount());
    sheet.remove();
    delete html.dataset.themeCard;
    delete html.dataset.inputModality;
    delete html.dataset.navEditing;
    delete aside.dataset.underMouse;
    aside.removeAttribute("data-tv-focus-scope");
    for (const extra of aside.querySelectorAll("[data-extra]")) extra.remove();
  }
}
const shut = () => w.getComputedStyle(aside).transform !== "none";
const key = (name: string) => () =>
  (w.document.activeElement ?? w).dispatchEvent(
    new w.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
  );
const BACKS: [string, () => void][] = [
  ...["Escape", "Esc", "BrowserBack", "GoBack", "Back"].map(
    (name) => [name, key(name)] as [string, () => void],
  ),
  ["the remote", () => dispatchTvNav("back")],
];

for (const [name, back] of BACKS) {
  test(`Back (${name}) shuts the open menu, and only the next one leaves the page`, async () => {
    await withBack((page) => {
      stand("card1");
      assert.equal(press("left"), "addons");
      assert.equal(shut(), false);
      back();
      assert.deepEqual([shut(), active(), page.left()], [true, "card1", 0]);
      back();
      assert.deepEqual([shut(), active(), page.left()], [true, "card1", 1]);
    });
  });
}

test("Back leads right to left to the same card", async () => {
  await withBack((page) => {
    stand("card1", { rtl: true });
    assert.equal(press("right"), "addons");
    key("Escape")();
    assert.deepEqual([shut(), active(), page.left()], [true, "card1", 0]);
  });
});

test("Back shuts the menu under a mouse that rests on it", async () => {
  await withBack((page) => {
    stand("card1");
    el("card1").blur();
    html.dataset.inputModality = "pointer";
    w.dispatchEvent(new w.MouseEvent("pointerdown"));
    aside.dataset.underMouse = "";
    assert.equal(shut(), false);
    key("Escape")();
    assert.deepEqual([shut(), page.left()], [true, 0]);
    key("Escape")();
    assert.equal(page.left(), 1);
  });
});

test("Back leaves the page where it is when the mouse opened the menu", async () => {
  await withBack((page) => {
    stand("addons");
    w.dispatchEvent(new w.MouseEvent("pointerdown"));
    el("addons").focus();
    aside.dataset.underMouse = "";
    key("Escape")();
    assert.deepEqual([shut(), active(), page.left()], [true, "", 0]);
  });
});

test("on Home Back opens the menu and shuts it in turn", async () => {
  await withBack(
    (page) => {
      stand("card1");
      const seen = [0, 1, 2].map(() => {
        key("Escape")();
        return shut();
      });
      assert.deepEqual(seen, [false, true, false]);
      assert.equal(page.toMenu(), 2);
    },
    { canLeave: false },
  );
});

test("without a page to go to Back still shuts the menu", async () => {
  await withBack((page) => {
    stand("addons", { cards: false });
    el("play").hidden = true;
    try {
      key("Escape")();
      assert.deepEqual([shut(), page.left()], [true, 0]);
    } finally {
      el("play").hidden = false;
    }
  });
});

test("what lies over the menu goes first", async () => {
  await withBack((page) => {
    stand("account");
    let closed = 0;
    const list = w.document.createElement("div");
    list.dataset.extra = "";
    list.dataset.harborMenuHold = "";
    const closer = w.document.createElement("button");
    closer.dataset.tvModalClose = "";
    closer.addEventListener("click", () => {
      closed += 1;
      list.remove();
    });
    list.append(closer);
    aside.append(list);
    key("Escape")();
    assert.deepEqual([closed, shut(), active(), page.left()], [1, false, "account", 0]);
    key("Escape")();
    assert.deepEqual([closed, shut(), page.left()], [1, true, 0]);
  });
});

test("a small menu that closes itself goes before the menu it was opened from", async () => {
  await withBack((page) => {
    stand("account");
    const small = w.document.createElement("div");
    small.id = "small";
    small.setAttribute("role", "menu");
    small.style.position = "fixed";
    w.document.body.append(small);
    const close = (e: Event) => {
      if ((e as KeyboardEvent).key === "Escape") small.remove();
    };
    w.addEventListener("keydown", close);
    try {
      key("Escape")();
      assert.deepEqual([small.isConnected, shut(), page.left()], [false, false, 0]);
      key("Escape")();
      assert.deepEqual([shut(), page.left()], [true, 0]);
    } finally {
      w.removeEventListener("keydown", close);
      small.remove();
    }
  });
});

test("the Games page shuts the menu it opened by itself", async () => {
  await withBack((page) => {
    const shell = el("shell");
    shell.dataset.gamesNavigation = "";
    try {
      stand("home");
      key("Escape")();
      assert.equal(page.left(), 1);
    } finally {
      delete shell.dataset.gamesNavigation;
    }
  });
});

test("pinned and in another theme Back leaves the page at once", async () => {
  await withBack((page) => {
    for (const [i, kind] of (["pinned", "none"] as const).entries()) {
      stand("addons", { menu: kind });
      key("Escape")();
      assert.deepEqual([page.left(), active()], [i + 1, "addons"], kind);
    }
  });
});

test("a menu that is out of sight with the window's frame does not take the press", async () => {
  await withBack((page) => {
    stand("home");
    aside.setAttribute("aria-hidden", "true");
    try {
      key("Escape")();
      assert.equal(page.left(), 1);
    } finally {
      aside.removeAttribute("aria-hidden");
    }
  });
});

test("a menu that shows itself takes no press from the page", async () => {
  await withBack((page) => {
    stand("home");
    aside.setAttribute("data-harbor-menu-hello", "");
    try {
      key("Escape")();
      assert.equal(page.left(), 1);
    } finally {
      aside.removeAttribute("data-harbor-menu-hello");
    }
  });
});
