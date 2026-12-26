import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  BOOT_HINTS_KEY,
  readBootHints,
  rememberHomeColors,
  updateBootHints,
} from "../src/lib/boot-splash/hints.ts";
import {
  LAUNCH_ANIMATION_KEY,
  readLaunchAnimation,
  subscribeLaunchAnimation,
  writeLaunchAnimation,
} from "../src/lib/boot-splash/preference.ts";

// The stub's window events are no-ops; give this file real ones so subscriptions can be heard.
const events = new EventTarget();
const scope = globalThis as unknown as EventTarget;
scope.addEventListener = events.addEventListener.bind(events);
scope.removeEventListener = events.removeEventListener.bind(events);
scope.dispatchEvent = events.dispatchEvent.bind(events);

function withThrowingStorage(run: () => void) {
  const { getItem, setItem, removeItem } = localStorage;
  const fail = () => {
    throw new Error("QuotaExceededError");
  };
  Object.assign(localStorage, { getItem: fail, setItem: fail, removeItem: fail });
  try {
    run();
  } finally {
    Object.assign(localStorage, { getItem, setItem, removeItem });
  }
}

test("hints merge and survive a reload", () => {
  localStorage.clear();
  updateBootHints({ canvas: "#fdefe0", ink: "#3b2a20" });
  updateBootHints({ uiScale: 1.25, bigPicture: false });
  assert.deepEqual(readBootHints(), {
    canvas: "#fdefe0",
    ink: "#3b2a20",
    uiScale: 1.25,
    bigPicture: false,
  });
  updateBootHints({ ink: "#2a1d16" });
  assert.equal(readBootHints().ink, "#2a1d16");
  assert.equal(readBootHints().canvas, "#fdefe0");
});

test("an unchanged hint is not written again", () => {
  localStorage.clear();
  updateBootHints({ uiScale: 1.1 });
  let writes = 0;
  const setItem = localStorage.setItem;
  localStorage.setItem = (key: string, value: string) => {
    writes += 1;
    setItem(key, value);
  };
  try {
    updateBootHints({ uiScale: 1.1 });
    assert.equal(writes, 0);
    updateBootHints({ uiScale: 1.2 });
    assert.equal(writes, 1);
  } finally {
    localStorage.setItem = setItem;
  }
});

test("bad stored JSON reads as empty", () => {
  localStorage.setItem(BOOT_HINTS_KEY, "{");
  assert.deepEqual(readBootHints(), {});
  localStorage.setItem(BOOT_HINTS_KEY, "[1,2]");
  assert.deepEqual(readBootHints(), {});
  localStorage.setItem(BOOT_HINTS_KEY, "null");
  assert.deepEqual(readBootHints(), {});
});

test("fields of the wrong type are left out", () => {
  localStorage.setItem(
    BOOT_HINTS_KEY,
    JSON.stringify({
      canvas: 12,
      ink: "#fff",
      uiScale: "big",
      bigPicture: "yes",
      extra: 1,
    }),
  );
  assert.deepEqual(readBootHints(), { ink: "#fff" });
  // JSON has no Infinity, but a number too large for a double parses as one.
  localStorage.setItem(BOOT_HINTS_KEY, '{"uiScale":1e999,"ink":"#fff"}');
  assert.deepEqual(readBootHints(), { ink: "#fff" });
});

test("a throwing localStorage never breaks boot", () => {
  localStorage.clear();
  withThrowingStorage(() => {
    assert.doesNotThrow(() => updateBootHints({ ink: "#000" }));
    assert.deepEqual(readBootHints(), {});
    assert.doesNotThrow(() => writeLaunchAnimation(false));
    assert.equal(readLaunchAnimation(), true);
  });
});

test("the switch is on by default and off is stored as off", () => {
  localStorage.clear();
  assert.equal(readLaunchAnimation(), true);
  writeLaunchAnimation(false);
  assert.equal(localStorage.getItem(LAUNCH_ANIMATION_KEY), "off");
  assert.equal(readLaunchAnimation(), false);
  writeLaunchAnimation(true);
  assert.equal(localStorage.getItem(LAUNCH_ANIMATION_KEY), null);
  assert.equal(readLaunchAnimation(), true);
});

test("a subscriber hears each change once, and another window's change too", () => {
  localStorage.clear();
  let calls = 0;
  const stop = subscribeLaunchAnimation(() => {
    calls += 1;
  });
  writeLaunchAnimation(false);
  assert.equal(calls, 1);
  writeLaunchAnimation(false);
  assert.equal(calls, 1, "writing the same value again is not a change");
  writeLaunchAnimation(true);
  assert.equal(calls, 2);
  dispatchEvent(Object.assign(new Event("storage"), { key: LAUNCH_ANIMATION_KEY }));
  assert.equal(calls, 3);
  dispatchEvent(Object.assign(new Event("storage"), { key: "harbor.other" }));
  assert.equal(calls, 3);
  stop();
  writeLaunchAnimation(false);
  assert.equal(calls, 3);
  dispatchEvent(Object.assign(new Event("storage"), { key: LAUNCH_ANIMATION_KEY }));
  assert.equal(calls, 3, "another window's change is no longer heard either");
});

test("a hint the storage refuses leaves no old hint to be trusted", () => {
  localStorage.clear();
  updateBootHints({ uiScale: 1, bigPicture: false });
  // Big Picture at start is turned on while the storage is full: reads work, writes fail.
  const setItem = localStorage.setItem;
  localStorage.setItem = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  try {
    updateBootHints({ bigPicture: true });
  } finally {
    localStorage.setItem = setItem;
  }
  assert.equal(localStorage.getItem(BOOT_HINTS_KEY), null, "the next start keeps today's splash");
});

test("turning the launch animation off frees cached data when the storage is full", () => {
  localStorage.clear();
  // A cache the app can fetch again, filling the store.
  localStorage.setItem("harbor.omdb.v3", "x".repeat(1000));
  const setItem = localStorage.setItem;
  localStorage.setItem = function (key: string, value: string) {
    if (localStorage.getItem("harbor.omdb.v3") !== null) {
      throw new DOMException("full", "QuotaExceededError");
    }
    setItem.call(localStorage, key, value);
  };
  let heard = 0;
  const stop = subscribeLaunchAnimation(() => (heard += 1));
  try {
    writeLaunchAnimation(false);
  } finally {
    localStorage.setItem = setItem;
    stop();
  }
  assert.equal(readLaunchAnimation(), false, "the switch stays off");
  assert.equal(localStorage.getItem("harbor.omdb.v3"), null);
  assert.equal(heard, 1);
});

test("with nothing left to free, the switch stays on and no subscriber is told", () => {
  localStorage.clear();
  const setItem = localStorage.setItem;
  localStorage.setItem = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  let heard = 0;
  const stop = subscribeLaunchAnimation(() => (heard += 1));
  try {
    writeLaunchAnimation(false);
  } finally {
    localStorage.setItem = setItem;
    stop();
  }
  assert.equal(readLaunchAnimation(), true);
  assert.equal(heard, 0);
});

function page(markup: string) {
  const { window } = new JSDOM(`<!doctype html><html><head></head><body>${markup}</body></html>`);
  const root = window.document.documentElement;
  // As applyTheme leaves them: the saved theme's tokens on the page's root.
  root.style.setProperty("--color-canvas", "#0a0a0a");
  root.style.setProperty("--color-ink", "#f5f5f5");
  return window.document;
}

test("the next start's colors are the ones Home is painted in", () => {
  localStorage.clear();
  updateBootHints({ uiScale: 1.25 });
  rememberHomeColors(page('<div data-harbor-shell=""></div>'));
  assert.deepEqual(readBootHints(), { uiScale: 1.25, canvas: "#0a0a0a", ink: "#f5f5f5" });
});

test("Kids mode and custom CSS repaint Home, and the next start follows them", () => {
  localStorage.clear();
  const kids = page('<div data-harbor-shell="" data-kids="on"></div>');
  kids.head.insertAdjacentHTML(
    "beforeend",
    '<style>[data-kids="on"] { --color-canvas: #b6dee4; --color-ink: oklch(0.4 0.07 205); }</style>',
  );
  rememberHomeColors(kids);
  assert.deepEqual(readBootHints(), { canvas: "#b6dee4", ink: "oklch(0.4 0.07 205)" });
  const custom = page('<div data-harbor-shell=""></div>');
  custom.head.insertAdjacentHTML(
    "beforeend",
    "<style>:root { --color-canvas: #123456 !important; }</style>",
  );
  rememberHomeColors(custom);
  assert.deepEqual(readBootHints(), { canvas: "#123456", ink: "#f5f5f5" });
});

test("colors that come back with spaces around them are saved without", () => {
  // A custom property can come back with the spaces its declaration had around the value.
  localStorage.clear();
  const doc = page('<div data-harbor-shell=""></div>');
  const view = doc.defaultView!;
  const computed = view.getComputedStyle.bind(view);
  view.getComputedStyle = ((el: Element) => {
    const style = computed(el);
    return { getPropertyValue: (name: string) => ` ${style.getPropertyValue(name)} ` };
  }) as typeof view.getComputedStyle;
  rememberHomeColors(doc);
  assert.deepEqual(readBootHints(), { canvas: "#0a0a0a", ink: "#f5f5f5" });
});

test("a page with no colors to read keeps the hints it has", () => {
  localStorage.clear();
  updateBootHints({ canvas: "#fdefe0", ink: "#7d5c4e" });
  const { window } = new JSDOM("<!doctype html><div data-harbor-shell></div>");
  rememberHomeColors(window.document);
  assert.deepEqual(readBootHints(), { canvas: "#fdefe0", ink: "#7d5c4e" });
});

test("half a pair of colors is not saved", () => {
  // A new canvas under the old ink could leave the logo unreadable.
  localStorage.clear();
  updateBootHints({ canvas: "#fdefe0", ink: "#7d5c4e" });
  const { window } = new JSDOM(
    '<!doctype html><div data-harbor-shell style="--color-canvas: #123456"></div>',
  );
  rememberHomeColors(window.document);
  assert.deepEqual(readBootHints(), { canvas: "#fdefe0", ink: "#7d5c4e" });
});

test("with no page to read, the hints stay and nothing throws", () => {
  // The settings load where there is no document as well.
  localStorage.clear();
  updateBootHints({ canvas: "#fdefe0", ink: "#7d5c4e" });
  assert.equal(typeof document, "undefined");
  assert.doesNotThrow(() => rememberHomeColors());
  assert.deepEqual(readBootHints(), { canvas: "#fdefe0", ink: "#7d5c4e" });
});

test("the keys backup.ts keeps on the device are these two", () => {
  // backup.ts writes them as literals: its test harnesses only allow the imports they list.
  assert.equal(BOOT_HINTS_KEY, "harbor.boot-hints.v1");
  assert.equal(LAUNCH_ANIMATION_KEY, "harbor.launch-animation.v1");
});

test("a window without Home in it saves no colors (the HDR overlay, the modal overlay)", () => {
  // Those windows load the settings too, but paint only the theme's own colors: no Kids mode and
  // no custom CSS.
  localStorage.clear();
  updateBootHints({ canvas: "#b6dee4", ink: "oklch(0.4 0.07 205)" });
  rememberHomeColors(page("<div></div>"));
  assert.deepEqual(readBootHints(), { canvas: "#b6dee4", ink: "oklch(0.4 0.07 205)" });
});
