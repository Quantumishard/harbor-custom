import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import ts from "typescript";
function load(file, deps) {
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const api = {};
  new Function("require", "exports", output)((name) => {
    assert.ok(name in deps, name);
    return deps[name];
  }, api);
  return api;
}
test("chat settings preview saved appearance, reset it, and omit duplicate notification controls and the receipt notice", async () => {
  const dom = new JSDOM("<div id='root'></div>");
  const storage = new Map([
    [
      "harbor.dm.appearance.v1",
      JSON.stringify({ width: 700, height: 800, textSize: 19, spacing: 18 }),
    ],
  ]);
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    localStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const appearance = load("../src/lib/social/dm-appearance.ts", { react: React });
  const t = (text) => text;
  const api = load("../src/components/dm/dm-settings.tsx", {
    react: React,
    "react/jsx-runtime": jsx,
    "lucide-react": { RotateCcw: () => null },
    "@/lib/i18n": { useT: () => t },
    "@/lib/social/dm-appearance": appearance,
    "@/lib/social/dm-store": {
      useDmState: () => ({ readReceipts: true, capabilities: { readReceipts: true } }),
      saveDmReadReceipts: async () => {},
    },
  });
  const root = createRoot(document.getElementById("root"));
  try {
    await React.act(() => root.render(React.createElement(api.DmSettings)));
    assert.match(document.body.textContent, /700 × 800/);
    assert.equal(document.querySelector('input[aria-label="Text size"]').value, "19");
    assert.doesNotMatch(
      document.body.textContent,
      /Message sounds|Message previews|updated messaging server/,
    );
    assert.ok(document.querySelector('label[title*="When off"]'));
    await React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === "Reset appearance")
        .click(),
    );
    assert.match(document.body.textContent, /420 × 560/);
    assert.equal(document.querySelector('input[aria-label="Text size"]').value, "14");
    assert.deepEqual(
      JSON.parse(storage.get("harbor.dm.appearance.v1")),
      appearance.defaultDmAppearance,
    );
  } finally {
    await React.act(() => root.unmount());
    dom.window.close();
  }
});
