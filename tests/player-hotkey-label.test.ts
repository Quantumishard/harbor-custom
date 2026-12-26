import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as hotkeys from "../src/lib/hotkeys.ts";

function loadLabel(overrides: Record<string, string>, settings: Record<string, unknown> = {}) {
  const compiled = ts.transpileModule(
    readFileSync("src/components/player/transport/hotkey-label.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const mocks: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "@/lib/hotkeys": hotkeys,
    "@/lib/platform": { isMobilePhoneLayout: () => false },
    "@/lib/settings": {
      useSettings: () => ({
        settings: {
          hotkeys: overrides,
          playerHotkeyTooltipsEnabled: true,
          playerHotkeyTooltipHidden: [],
          ...settings,
        },
      }),
    },
  };
  const exports = {} as typeof import("../src/components/player/transport/hotkey-label");
  new Function("require", "exports", compiled)((name: string) => {
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports);
  return exports.withHotkey;
}

function loadChips(settings: Record<string, unknown>) {
  const compiled = ts.transpileModule(
    readFileSync("src/components/player/transport/hotkey-label.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const mocks: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "@/lib/hotkeys": hotkeys,
    "@/lib/platform": { isMobilePhoneLayout: () => false },
    "@/lib/settings": {
      useSettings: () => ({
        settings: {
          hotkeys: {},
          playerHotkeyTooltipsEnabled: true,
          playerHotkeyTooltipHidden: [],
          ...settings,
        },
      }),
    },
  };
  const exports = {} as typeof import("../src/components/player/transport/hotkey-label");
  new Function("require", "exports", compiled)((name: string) => mocks[name], exports);
  const chips = (tone: "menu" | "tip", ids: hotkeys.HotkeyId[]) =>
    [
      ...renderToStaticMarkup(React.createElement(exports.KeyChips, { ids, tone })).matchAll(
        /<kbd[^>]*>([^<]*)<\/kbd>/g,
      ),
    ].map((m) => m[1]);
  return chips;
}

const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

test("a tooltip shows the action's default key", () => {
  const withHotkey = loadLabel({});
  const html = renderToStaticMarkup(
    React.createElement(React.Fragment, null, withHotkey("Screenshot", "playerScreenshot")),
  );
  assert.match(text(html), /\|Screenshot\|P\|/);
});

test("a rebound shortcut shows the user's keys, one chip per key", () => {
  const withHotkey = loadLabel({ playerFullscreen: "ctrl+shift+f" });
  const html = renderToStaticMarkup(
    React.createElement(React.Fragment, null, withHotkey("Fullscreen", "playerFullscreen")),
  );
  const chips = [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)].map((m) => m[1]);
  assert.deepEqual(chips, ["Ctrl", "Shift", "F"]);
});

test("an action without a key shows the plain label", () => {
  const withHotkey = loadLabel({});
  const html = renderToStaticMarkup(
    React.createElement(React.Fragment, null, withHotkey("Half speed", "playerHalfSpeed")),
  );
  assert.equal(html, "Half speed");
});

test("a tooltip hides the shortcut when that hotkey is hidden", () => {
  const withHotkey = loadLabel({}, { playerHotkeyTooltipHidden: ["playerScreenshot"] });
  const html = renderToStaticMarkup(
    React.createElement(React.Fragment, null, withHotkey("Screenshot", "playerScreenshot")),
  );
  assert.equal(text(html), "Screenshot");
  assert.doesNotMatch(html, /<kbd/);
});

test("a tooltip hides shortcuts when player tooltips are disabled", () => {
  const withHotkey = loadLabel({}, { playerHotkeyTooltipsEnabled: false });
  const html = renderToStaticMarkup(
    React.createElement(React.Fragment, null, withHotkey("Screenshot", "playerScreenshot")),
  );
  assert.equal(text(html), "Screenshot");
  assert.doesNotMatch(html, /<kbd/);
});

test("tooltip chips follow the master switch and the per-shortcut toggle; menu chips do not", () => {
  assert.deepEqual(loadChips({})("tip", ["playerSpeedDown", "playerSpeedUp"]), ["[", "]"]);
  const off = loadChips({ playerHotkeyTooltipsEnabled: false });
  assert.deepEqual(off("tip", ["playerSpeedDown", "playerSpeedUp"]), []);
  assert.deepEqual(off("menu", ["playerSpeedDown", "playerSpeedUp"]), ["[", "]"]);
  const hidden = loadChips({ playerHotkeyTooltipHidden: ["playerSeekForward10"] });
  assert.deepEqual(hidden("tip", ["playerSeekForward10"]), []);
  assert.notDeepEqual(hidden("menu", ["playerSeekForward10"]), []);
});
