import { readFileSync } from "node:fs";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot, type Root } from "react-dom/client";

/**
 * Evaluates one source module with the imports a test lists (React is given). Any other import
 * fails loudly, so a new dependency of the module shows up here instead of as `undefined`.
 */
export function evaluateModule(
  file: string,
  mocks: Record<string, unknown>,
  source: string = readFileSync(file, "utf8"),
): Record<string, any> {
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports: Record<string, any> = {};
  new Function("require", "exports", code)((name: string) => {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return jsx;
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected import ${name} in ${file}`);
  }, exports);
  return exports;
}

const nothing = () => null;
const quiet = new Proxy({}, { get: () => nothing, has: () => true });

/** Imports for a page of which only a part matters: what is not listed draws and does nothing. */
export const quietImports = (known: Record<string, unknown>): Record<string, unknown> =>
  new Proxy(known, { get: (all, name: string) => all[name] ?? quiet, has: () => true });

export type DomPage = {
  document: Document;
  window: Window & typeof globalThis;
  render: (element: React.ReactElement) => Promise<void>;
  act: (run: () => void | Promise<void>) => Promise<void>;
};

/** A JSDOM page with React mounted in it, removed again after `run`. */
export async function withDomPage(run: (page: DomPage) => Promise<void>): Promise<void> {
  const dom = new JSDOM("<div id='root'></div>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const keys = [
    "window",
    "document",
    "HTMLElement",
    "Element",
    "Node",
    "Event",
    "KeyboardEvent",
    "MouseEvent",
    "IS_REACT_ACT_ENVIRONMENT",
  ] as const;
  const g = globalThis as Record<string, unknown>;
  const previous = Object.fromEntries(keys.map((k) => [k, g[k]]));
  Object.assign(g, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    KeyboardEvent: dom.window.KeyboardEvent,
    MouseEvent: dom.window.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  let root: Root | null = null;
  const act = async (fn: () => void | Promise<void>) => {
    await React.act(async () => {
      await fn();
    });
  };
  try {
    await run({
      document: dom.window.document,
      window: dom.window as unknown as Window & typeof globalThis,
      act,
      render: async (element) => {
        root ??= createRoot(dom.window.document.getElementById("root")!);
        await act(() => root!.render(element));
      },
    });
  } finally {
    if (root) await act(() => (root as Root).unmount());
    dom.window.close();
    Object.assign(g, previous);
  }
}
