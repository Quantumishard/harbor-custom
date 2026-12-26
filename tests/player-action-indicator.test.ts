import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { hookHarness } from "./helpers/hook-harness.ts";

function loadIndicator() {
  const compiled = ts.transpileModule(
    readFileSync("src/components/player/action-indicator.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const icon = (name: string) => () => React.createElement("svg", { "data-icon": name });
  const mocks: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "lucide-react": new Proxy({}, { get: (_t, name) => icon(String(name)) }),
    "@/components/ThreeLiquidGlassSurface": {
      ThreeLiquidGlassSurface: ({ className, children }: any) =>
        React.createElement("div", { className }, children),
    },
    "./volume-indicator": { JAKARTA: "sans-serif" },
  };
  const exports = {} as typeof import("../src/components/player/action-indicator");
  new Function("require", "exports", compiled)((name: string) => {
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports);
  return exports.ActionIndicator;
}

test("the action card names the action and the state it reached", () => {
  const ActionIndicator = loadIndicator();
  const html = renderToStaticMarkup(
    React.createElement(ActionIndicator, {
      state: { visible: true, feedback: { icon: "rewind", title: "Seek", value: "−10s" } },
      position: "top",
    }),
  );
  assert.match(html, /data-icon="Rewind"/);
  assert.match(html, />Seek</);
  assert.match(html, />−10s</);
  assert.match(html, /opacity-100/);
});

test("a hidden card stays mounted but invisible so it can fade", () => {
  const ActionIndicator = loadIndicator();
  const html = renderToStaticMarkup(
    React.createElement(ActionIndicator, {
      state: { visible: false, feedback: { icon: "pause", title: "Playback", value: "Paused" } },
      position: "center",
    }),
  );
  assert.match(html, /opacity-0/);
});

test("a flash shows the card and the timer hides it again", () => {
  const timers: Array<() => void> = [];
  const window = {
    setTimeout: (fn: () => void) => timers.push(fn),
    clearTimeout() {},
  };
  const h = hookHarness("src/views/player/hooks/use-player-osd.ts", "usePlayerOsd", {}, { window });
  let osd = h.render();
  assert.equal(osd.state.visible, false);
  osd.flash({ icon: "play", title: "Playback", value: "Resumed" });
  osd = h.render();
  assert.equal(osd.state.visible, true);
  assert.equal(osd.state.feedback?.value, "Resumed");
  timers.at(-1)?.();
  osd = h.render();
  assert.equal(osd.state.visible, false, "the card fades after its time");
  assert.equal(osd.state.feedback?.value, "Resumed", "the text stays while it fades");
  osd.flash({ icon: "stats", title: "Stats", value: "On" });
  osd.hide();
  assert.equal(h.render().state.visible, false, "a volume card can take the slot at once");
});
