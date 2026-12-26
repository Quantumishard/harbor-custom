import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

// Listener errors are swallowed by jsdom; collect them so a broken handler fails the test.
const pageErrors: unknown[] = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on("jsdomError", (error) => pageErrors.push(error));
const dom = new JSDOM('<div id="root"></div>', {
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
  IS_REACT_ACT_ENVIRONMENT: true,
});

// Load after the DOM globals exist; the navigation module touches them on import.
const { isVisible, settleFocusAfterPress, turnTvPage, useKeyboardNavigation } =
  await import("../src/lib/keyboard-navigation.ts");
const { registerChatHistoryDismiss, dismissChatHistory } =
  await import("../src/lib/together/chat-history-dismiss.ts");

function pressEscape(repeat: boolean) {
  const event = new dom.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
    repeat,
  });
  act(() => {
    document.body.dispatchEvent(event);
  });
  return event;
}

test("holding Escape in TV navigation closes chat history without leaving playback", async () => {
  let historyCloses = 0;
  let playerExits = 0;

  // Same Back order as the player's TV navigation onBack.
  function PlayerProbe() {
    useKeyboardNavigation({
      wrap: true,
      onBack: () => {
        if (dismissChatHistory()) return true;
        playerExits++;
        return true;
      },
    });
    return null;
  }

  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<PlayerProbe />));

  try {
    registerChatHistoryDismiss(() => historyCloses++);

    const first = pressEscape(false);
    assert.equal(first.defaultPrevented, true, "Back must be swallowed");
    assert.equal(historyCloses, 1, "first press closes chat history");

    for (let i = 0; i < 5; i++) {
      const held = pressEscape(true);
      assert.equal(held.defaultPrevented, true, "repeated Back must still be swallowed");
    }
    assert.equal(playerExits, 0, "held Escape must not leave playback");

    pressEscape(false);
    assert.equal(playerExits, 1, "a fresh Escape press still leaves playback");
    assert.deepEqual(pageErrors, []);
  } finally {
    await act(async () => root.unmount());
  }
});

test("Back goes to the navigation when nothing uses it, but never behind a window that is open", async () => {
  let toNav = 0;
  function Page({ open }: { open: boolean }) {
    useKeyboardNavigation({ onBack: () => false, onBackToNav: () => toNav++ });
    return open ? <div role="dialog" aria-modal="true" /> : null;
  }
  const root = createRoot(document.getElementById("root")!);
  // Without a layout every element counts as hidden.
  const shape = dom.window.HTMLElement.prototype;
  const box = { width: 9, height: 9 } as DOMRect;
  shape.getBoundingClientRect = () => box;
  shape.getClientRects = () => [box] as unknown as DOMRectList;
  try {
    await act(async () => root.render(<Page open={false} />));
    pressEscape(false);
    assert.equal(toNav, 1);
    await act(async () => root.render(<Page open />));
    pressEscape(false);
    assert.equal(toNav, 1);
    assert.deepEqual(pageErrors, []);
  } finally {
    Reflect.deleteProperty(shape, "getBoundingClientRect");
    Reflect.deleteProperty(shape, "getClientRects");
    await act(async () => root.unmount());
  }
});

test("remote Select can reveal the transport without activating it or stealing text input", async () => {
  let calls = 0;
  let activations = 0;
  function Transport() {
    useKeyboardNavigation({
      arrows: false,
      revealControls: (input) => {
        if (input !== "select") return null;
        calls++;
        return document.querySelector("button");
      },
    });
    return (
      <main data-harbor-player>
        <button onClick={() => activations++}>Play</button>
      </main>
    );
  }
  const root = createRoot(document.getElementById("root")!);
  const field = document.body.appendChild(document.createElement("input"));
  await act(async () => root.render(<Transport />));
  function press(key: string) {
    const event = new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true });
    act(() => {
      document.activeElement!.dispatchEvent(event);
    });
    return event.defaultPrevented;
  }
  try {
    assert.equal(document.activeElement, document.body);
    assert.equal(press(" "), false, "an unfocused Space press reaches the player shortcut");
    assert.equal(press("Enter"), true);
    assert.equal(document.activeElement, document.querySelector("button"));
    assert.equal(activations, 0);
    field.focus();
    press("Enter");
    assert.equal(calls, 1);
    assert.deepEqual(pageErrors, []);
  } finally {
    field.remove();
    await act(async () => root.unmount());
  }
});

test("Android's Back, which is no key press, gives a page that dropped the highlight a new one", async () => {
  const rect = { x: 9, y: 9, left: 9, top: 9, right: 99, bottom: 49, width: 90, height: 40 };
  const proto = dom.window.HTMLElement.prototype;
  const { getBoundingClientRect, getClientRects } = proto;
  Object.assign(proto, {
    getBoundingClientRect: () => rect,
    getClientRects: () => [rect],
    scrollIntoView: () => {},
  });
  let leave = () => {};
  function Page() {
    const [setup, setSetup] = React.useState(true);
    leave = () => setSetup(false);
    useKeyboardNavigation({});
    return <main>{setup ? <button key="a">Back</button> : <button key="b">Set up</button>}</main>;
  }
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<Page />));
  try {
    pressEscape(false);
    document.querySelector("button")!.focus();
    await act(async () => {
      settleFocusAfterPress();
      leave();
    });
    assert.equal(document.activeElement, document.body);
    await act(async () => new Promise<void>((done) => setTimeout(done, 800)));
    assert.equal(document.activeElement?.textContent, "Set up");
    assert.deepEqual(pageErrors, []);
  } finally {
    Object.assign(proto, { getBoundingClientRect, getClientRects });
    await act(async () => root.unmount());
  }
});

test("a control shown only on wide screens can be reached while it is on screen", () => {
  const proto = dom.window.HTMLElement.prototype;
  const { getBoundingClientRect, getClientRects } = proto;
  const bar = document.body.appendChild(document.createElement("div"));
  bar.className = "hidden min-[900px]:flex";
  const button = bar.appendChild(document.createElement("button"));
  const show = (size: number) => {
    const rect = { left: 0, top: 0, right: size, bottom: size, width: size, height: size };
    Object.assign(proto, {
      getBoundingClientRect: () => rect,
      getClientRects: () => (size ? [rect] : []),
    });
  };
  try {
    show(40);
    assert.equal(isVisible(button), true);
    show(0);
    assert.equal(isVisible(button), false);
  } finally {
    Object.assign(proto, { getBoundingClientRect, getClientRects });
    bar.remove();
  }
});

test("a page picked from a menu that slides away gets the highlight, not the menu's button", async () => {
  const rect = { x: 9, y: 9, left: 9, top: 9, right: 99, bottom: 49, width: 90, height: 40 };
  const proto = dom.window.HTMLElement.prototype;
  const { getBoundingClientRect, getClientRects } = proto;
  Object.assign(proto, {
    getBoundingClientRect: () => rect,
    getClientRects: () => [rect],
    scrollIntoView: () => {},
  });
  const wait = (ms: number) => act(async () => new Promise<void>((done) => setTimeout(done, ms)));
  let show: (open: boolean) => void = () => {};
  function Shell() {
    const [open, setOpen] = React.useState(false);
    show = setOpen;
    useKeyboardNavigation({});
    return (
      <main>
        <button onClick={() => setOpen(true)}>Menu</button>
        <aside
          data-harbor-sidebar
          style={{ position: "fixed" }}
          inert={!open}
          data-back-layer={open ? "" : undefined}
        >
          <button onClick={() => setOpen(false)}>Calendar</button>
        </aside>
      </main>
    );
  }
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<Shell />));
  const [menu, item] = document.querySelectorAll("button");
  const held = () => document.activeElement?.textContent;
  const press = async (button: HTMLElement) => {
    button.focus();
    await act(async () => button.click());
    // Browsers drop the highlight from what becomes inert; jsdom does not.
    if (button.closest("[inert]")) button.blur();
  };
  try {
    pressEscape(false);
    turnTvPage(1, false);
    await press(menu!);
    await wait(100);
    assert.equal(held(), "Calendar", "an opened menu gets the highlight");
    await press(item!);
    await wait(300);
    assert.ok(document.activeElement === document.body, "the page is still on its way");
    // A page slower than the check finds the highlight free as well.
    await wait(500);
    assert.equal(held(), "Menu");
    turnTvPage(2, false);
    assert.ok(document.activeElement === document.body);
    assert.deepEqual(pageErrors, []);
  } finally {
    show(false);
    Object.assign(proto, { getBoundingClientRect, getClientRects });
    await act(async () => root.unmount());
  }
});
