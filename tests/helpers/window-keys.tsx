import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { useState, type ReactNode } from "react";
import ts from "typescript";
import { pass, stopPage, turns } from "./flaky-service.ts";
import { act, renderElement } from "./picker-dom.tsx";

// Modules that Node cannot load by itself. No window needs what is in them to be opened or closed.
const EMPTY: [end: string, source: string][] = [
  ["/gifenc.js", "export const GIFEncoder = null, quantize = null, applyPalette = null;"],
  [
    "/settings/set-icon.tsx",
    "export const SetIcon = () => null; export const setIconComponent = () => SetIcon;",
  ],
];
// Node only strips types, so it cannot load a class that names its fields in the constructor.
const FIELDS = /constructor\(\s*(?:public|private|readonly) /;
registerHooks({
  resolve(specifier, context, next) {
    // Vite gives the text of a style, which only goes into other windows, and the place of an icon.
    if (/\.(css\?inline|ico|md\?raw)$/.test(specifier))
      return { url: "data:text/javascript,export default ''", shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    const empty = EMPTY.find(([end]) => url.endsWith(end));
    if (empty) return { format: "module", shortCircuit: true, source: empty[1] };
    const written = /\/src\/.*\.ts$/.test(url) ? readFileSync(fileURLToPath(url), "utf8") : "";
    if (!FIELDS.test(written)) {
      const loaded = next(url, context);
      const source = Buffer.from((loaded.source ?? "") as string).toString();
      // Vite lists the files of a folder there. Here it has none.
      if (!source.includes("import.meta.glob")) return loaded;
      return { ...loaded, source: source.replaceAll("import.meta.glob", "(() => ({}))") };
    }
    const { outputText } = ts.transpileModule(written, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", shortCircuit: true, source: outputText };
  },
});

// Parts of these windows draw on a canvas while they are loaded, and jsdom has none.
const { HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement } = window;
class Sees {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, {
  HTMLInputElement,
  HTMLSelectElement,
  HTMLTextAreaElement,
  IntersectionObserver: Sees,
  ResizeObserver: Sees,
});
window.HTMLCanvasElement.prototype.getContext = (() => ({ fillRect() {} })) as never;

const { useKeyboardNavigation } = await import("../../src/lib/keyboard-navigation.ts");

// jsdom has no layout: everything gets a place of its own, in the order of the page.
const own = Element.prototype;
own.getBoundingClientRect = function (this: Element) {
  const top = [...document.querySelectorAll("*")].indexOf(this) * 40;
  return { left: 10, top, width: 90, height: 30, right: 100, bottom: top + 30 } as DOMRect;
};
own.getClientRects = function (this: Element) {
  return [this.getBoundingClientRect()] as unknown as DOMRectList;
};
own.scrollIntoView = () => {};
own.scrollTo = (() => {}) as never;
document.hasFocus = () => true;
document.head.innerHTML = `<style>.hidden:not([class*="sm:"]), .invisible { display: none }</style>`;

stopPage(window);
export const settle = (ms = 40) => act(() => pass(ms));

/** A longer time, `step` seconds at once. Each is drawn, since that may start the next timer. */
export async function later(seconds: number, step = 1) {
  for (let at = 0; at < seconds; at += step)
    await act(async () => {
      mock.timers.tick(step * 1_000);
      await turns();
    });
}

/** What the keys are on: its name, its text, what stands in the empty field, or what it is. */
export function named(): string {
  const at = document.activeElement;
  if (!at || at === document.body) return "";
  return (
    at.getAttribute("aria-label") ||
    at.textContent ||
    at.getAttribute("placeholder") ||
    at.tagName.toLowerCase()
  );
}

/** Windows sends a key that is held down again and again. */
export async function press(key: string, { again = 0 } = {}) {
  const at = document.activeElement ?? document.body;
  const init = { key, code: key, bubbles: true, cancelable: true };
  const event = new KeyboardEvent("keydown", init);
  await act(async () => {
    at.dispatchEvent(event);
    if (key === "Enter" && !event.defaultPrevented) (at as HTMLElement).click();
    for (let time = 0; time < again; time += 1)
      at.dispatchEvent(new KeyboardEvent("keydown", { ...init, repeat: true }));
    at.dispatchEvent(new KeyboardEvent("keyup", { key, code: key, bubbles: true }));
  });
  await settle();
}

/** How often Back has left the page, instead of closing what lies on it. */
export let left = 0;

function Page({ children }: { children: ReactNode }) {
  useKeyboardNavigation({
    wrap: false,
    onBack: () => {
      left++;
      return true;
    },
  });
  return children;
}

/** A page with a button that opens the window, as `draw` makes it. */
export async function openWindow(draw: (close: () => void) => ReactNode) {
  left = 0;
  let closed = 0;
  function Opens() {
    const [open, setOpen] = useState(false);
    const close = () => {
      closed++;
      setOpen(false);
    };
    return (
      <>
        <button id="opener" onClick={() => setOpen(true)}>
          Open
        </button>
        <button>On the page</button>
        {open && draw(close)}
      </>
    );
  }
  const view = await renderElement(
    <Page>
      <Opens />
    </Page>,
  );
  const opener = document.getElementById("opener")!;
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
  opener.focus();
  await press("Enter");
  return { unmount: view.unmount, opener, times: () => closed };
}

/** Presses the button that has this name, or this text. */
export async function click(name: string | RegExp) {
  const button = [...document.querySelectorAll("button")].find((b) => {
    const label = b.getAttribute("aria-label") || b.textContent || "";
    return typeof name === "string" ? label === name : name.test(label);
  });
  assert.ok(button, `no button ${name}`);
  await act(() => button.click());
  await settle();
}

export const onTop = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')].at(-1);

/**
 * What every window owes the keys: it says what it is, they start on `first` and stay inside, and
 * one Back closes it, not the page below, and gives them back to the button that opened it.
 */
export async function keepsTheKeys(draw: (close: () => void) => ReactNode, first: string | RegExp) {
  const view = await openWindow(draw);
  try {
    const box = onTop();
    assert.ok(box, "it says that it is a window");
    assert.ok(box.getAttribute("aria-label"), "it has a name");
    const inside = () => box.contains(document.activeElement);
    assert.ok(inside(), `the keys are on "${named()}" of the page`);
    if (typeof first === "string") assert.equal(named(), first);
    else assert.match(named(), first);
    for (const key of ["ArrowDown", "ArrowUp"]) {
      for (let i = 0; i < 12; i++) {
        await press(key);
        assert.ok(inside(), `${key} leaves the window for "${named()}"`);
      }
    }
    await press("Escape");
    assert.equal(view.times(), 1);
    assert.equal(onTop() === undefined, true);
    assert.equal(left, 0);
    assert.equal(document.activeElement === view.opener, true, `the keys are on "${named()}"`);
  } finally {
    await view.unmount();
  }
}
