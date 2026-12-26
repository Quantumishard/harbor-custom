import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";

const require = createRequire(import.meta.url);

/** The real row of people, with what a right click hands to the menu. */
async function row(tst, people) {
  const dom = new JSDOM("<!doctype html><div id='app'></div>");
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const menus = [];
  const mocks = {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": { User: () => null, UserRound: () => null },
    "@/components/nav-arrow": { NavArrow: () => null },
    "@/components/paced-image": { PacedImage: (props) => React.createElement("img", props) },
    "@/lib/i18n": { isRtl: () => false, useT: () => (key) => key, useUiLanguage: () => "en" },
    "@/lib/horizontal-scroll": { horizontalScrollState: () => ({ position: 0, max: 0 }) },
    "@/lib/view": { useView: () => ({ openPerson: () => {} }) },
    "@/lib/context-menu": { useContextMenu: () => ({ open: (_, menu) => menus.push(menu) }) },
  };
  const file = "../src/components/search/people-row.tsx";
  const { outputText } = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name) => {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected dependency: ${name}`);
      return mocks[name];
    },
    module,
    module.exports,
  );
  const app = document.querySelector("#app");
  const root = createRoot(app);
  tst.after(() => React.act(async () => root.unmount()));
  await React.act(async () =>
    root.render(React.createElement(module.exports.PeopleRow, { people, onClose: () => {} })),
  );
  return { app, menus };
}

test("a face in the row loads the small photo, and its menu offers the large one", async (tst) => {
  const { app, menus } = await row(tst, [
    { id: 1, name: "Zendaya", profile: "/z.jpg", knownFor: "Dune", popularity: 1 },
  ]);
  const photo = app.querySelector("img");
  assert.equal(photo.getAttribute("src"), "https://image.tmdb.org/t/p/w185/z.jpg");

  await React.act(async () => {
    photo.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  assert.equal(menus.length, 1);
  assert.equal(menus[0].image.src, "https://image.tmdb.org/t/p/h632/z.jpg");
  assert.equal(menus[0].image.publicUrl, "https://image.tmdb.org/t/p/h632/z.jpg");
});
