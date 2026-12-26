import { readFileSync } from "node:fs";
import { evaluateModule } from "./module-dom";

type Snapshot = { anchor?: string; delta: number; fallback: number };

const parts = new Map<string, () => null>();
const anyPart = new Proxy({} as Record<string, unknown>, {
  get: (_, name: string) => {
    if (name === "__esModule") return undefined;
    if (!parts.has(name)) parts.set(name, () => null);
    return parts.get(name);
  },
});

/** The imports a test gives by hand. Everything else a page imports is a component that draws nothing. */
export function withEmptyParts(given: Record<string, Record<string, unknown>>) {
  return new Proxy(given, {
    has: () => true,
    get: (_, name: string) => (name in given ? { __proto__: anyPart, ...given[name] } : anyPart),
  });
}

/**
 * The real useScrollMemory with the memory of one app window. JSDOM has no sizes, so everything on
 * the page that is shown is a window of 800 px over a content of 5000 px.
 */
export function scrollMemory(window: Window & typeof globalThis) {
  const shown = (el: Element) => el.isConnected && !el.closest(".hidden");
  Object.defineProperties(window.HTMLElement.prototype, {
    clientHeight: {
      configurable: true,
      get(this: Element) {
        return shown(this) ? 800 : 0;
      },
    },
    scrollTo: {
      configurable: true,
      value(this: Element, { top }: ScrollToOptions) {
        this.scrollTop = top ?? 0;
      },
    },
    scrollHeight: {
      configurable: true,
      get(this: Element) {
        return shown(this) ? 5000 : 0;
      },
    },
  });
  const places = new Map<string, Snapshot>();
  const savers = new Set<() => void>();
  const view = {
    rememberScroll: (key: string, place: Snapshot) => void places.set(key, place),
    recallScroll: (key: string) => places.get(key) ?? null,
    registerScrollSave: (save: () => void) => {
      savers.add(save);
      return () => void savers.delete(save);
    },
  };
  const source = readFileSync("src/lib/view.tsx", "utf8");
  const start = source.indexOf("function anchorOffsetIn(");
  const end = source.indexOf("\n}", source.indexOf("export function useScrollMemory", start));
  const { useScrollMemory } = evaluateModule(
    "src/lib/view.tsx",
    {
      app: {
        useViewActions: () => view,
        isTvBuild: () => false,
        useScenePort: () => {},
        notePagePosition: () => {},
        pagePosition: () => "moved",
        useSettings: () => ({ settings: { smoothScroll: false } }),
        useSmoothWheel: () => {},
        noteScrollActivity: () => {},
        entranceShift: () => 0,
        ResizeObserver: class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      },
    },
    `import { useEffect, useLayoutEffect, useRef } from "react";
     import { useViewActions, isTvBuild, useScenePort, notePagePosition, pagePosition, useSettings, useSmoothWheel, noteScrollActivity, entranceShift, ResizeObserver } from "app";
     ${source.slice(start, end + 2)}`,
  );
  return {
    view,
    useScrollMemory: useScrollMemory as (...args: unknown[]) => void,
    /** Somebody scrolls there and stays: the app writes the place down. */
    scrollTo: (el: Element, top: number) => {
      el.scrollTop = top;
      savers.forEach((save) => save());
    },
  };
}
