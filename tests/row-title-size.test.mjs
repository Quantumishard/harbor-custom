import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { ShelfHeading } from "../src/components/shelf-heading.tsx";

// The row heading takes its base size from the theme (a CSS variable, 17 px without one) and
// keeps the size settings Row already multiplies, rounded to whole pixels as before.
async function renderRow(props, settingsPatch = {}) {
  const dom = new JSDOM("<div id='app'></div>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    getComputedStyle: globalThis.getComputedStyle,
  };
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  });
  dom.window.getComputedStyle = () => ({ gridAutoColumns: undefined });
  globalThis.getComputedStyle = dom.window.getComputedStyle;
  const settings = {
    posterScale: 1,
    rowTitleScale: 1,
    rowCardStyle: "poster",
    posterBackdropExpansion: false,
    posterDockMagnification: false,
    ...settingsPatch,
  };
  const mocks = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/poster-dock": { resetPosterDock: () => {}, updatePosterDock: () => {} },
    "@/lib/visibility": { observeResize: () => () => {}, observeWithin: () => () => {} },
    "@/lib/platform": { isMobilePhoneLayout: () => false, isTvBuild: () => false },
    "@/lib/scroll-activity": { isScrollActive: () => false },
    "./shelf-heading": { ShelfHeading },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/i18n": { useT: () => (s) => s, useUiLanguage: () => "en", isRtl: () => false },
    "@/lib/view": {
      useViewActions: () => ({ rememberRowScroll: () => {}, recallRowScroll: () => null }),
    },
    "lucide-react": { ChevronLeft: () => null, ChevronRight: () => null },
    "./nav-arrow": { NavChevron: () => null },
  };
  const code = ts.transpileModule(
    readFileSync(new URL("../src/components/row.tsx", import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", code)((name) => mocks[name] ?? {}, exports);
  const root = createRoot(document.querySelector("#app"));
  try {
    await React.act(() =>
      root.render(
        React.createElement(exports.Row, { title: "Airing Now", ...props }, [
          React.createElement("button", { key: "a" }, "a"),
        ]),
      ),
    );
    // React writes the inline style through the DOM's style object; read back what it kept.
    const style = document.querySelector("h3").style;
    return {
      size: style.getPropertyValue("font-size"),
      px: style.getPropertyValue("--row-title-px"),
      scale: style.getPropertyValue("--row-title-scale"),
    };
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}

// A theme may set --row-title-size; every other theme gets today's whole pixels.
const SIZE = "var(--row-title-size, var(--row-title-px))";

test("the row heading falls back to today's rounded pixel size", async () => {
  assert.deepEqual(await renderRow({}), { size: SIZE, px: "17px", scale: "1" });
});

test("the row heading keeps the row title scale and the caller's title scale", async () => {
  assert.deepEqual(await renderRow({}, { rowTitleScale: 1.2 }), {
    size: SIZE,
    px: "20px",
    scale: "1.2",
  });
  // Kid rows: Math.round(17 × 1.28) is 22, as before.
  assert.deepEqual(await renderRow({ titleScale: 1.28 }), {
    size: SIZE,
    px: "22px",
    scale: "1.28",
  });
  assert.deepEqual(await renderRow({ titleScale: 2 }, { rowTitleScale: 1.5 }), {
    size: SIZE,
    px: "51px",
    scale: "3",
  });
});
