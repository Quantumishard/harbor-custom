import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as hotkeys from "../src/lib/hotkeys.ts";
import * as seekStep from "../src/lib/seek-step.ts";

type Action = { id: string; onSelect: () => void };

/** Render the real Settings > Shortcuts panel with stand-in UI kit parts that keep each row's buttons. */
function renderPanel(settings: Record<string, unknown>) {
  const compiled = ts.transpileModule(
    readFileSync("src/views/settings/hotkeys-panel.tsx", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const updates: Record<string, unknown>[] = [];
  let actions: Action[] = [];
  const translations = new Map<string, unknown>();
  const confirms: Array<() => void> = [];
  const passthrough = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children);
  const mocks: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "./sub-tabs": { useSubTabs: () => {} },
    "./icons": new Proxy({}, { get: () => () => null }),
    "@/lib/hotkeys": hotkeys,
    "@/lib/keyboard-navigation/geometry": { isBackKey: () => false },
    "@/lib/seek-step": seekStep,
    "@/lib/settings": {
      useSettings: () => ({
        settings: {
          hotkeys: {},
          playerHotkeyTooltipsEnabled: true,
          playerHotkeyTooltipHidden: [],
          ...settings,
        },
        update: (patch: Record<string, unknown>) => updates.push(patch),
      }),
    },
    "@/lib/i18n": {
      useT: () => (key: string, vars?: Record<string, string | number>) => {
        translations.set(key, vars);
        return key;
      },
    },
    "./shared": { Section: passthrough, ToggleRow: () => null },
    "./kit": {
      ModalButton: ({ ghost, onClick }: { ghost?: boolean; onClick: () => void }) => {
        if (!ghost) confirms.push(onClick);
        return null;
      },
      ROW_DESC: "",
      SettingsModal: (props: { sub?: string; actions?: React.ReactElement }) => {
        return props.actions ?? null;
      },
      SettingRow: ({ label, children }: { label: React.ReactNode; children?: React.ReactNode }) =>
        React.createElement("section", { "data-row": "" }, label, children),
    },
    "./ui": { SSection: passthrough },
    "./page-actions": {
      usePageActions: (next: Action[]) => {
        actions = next;
      },
    },
  };
  const exports = {} as { HotkeysPanel: () => React.ReactElement };
  new Function("require", "exports", compiled)((name: string) => {
    assert.ok(name in mocks, `unexpected import ${name}`);
    return mocks[name];
  }, exports);
  const html = renderToStaticMarkup(React.createElement(exports.HotkeysPanel));
  return { html, updates, actions, translations, confirm: () => confirms.at(-1)?.() };
}

function rowOf(html: string, id: hotkeys.HotkeyId): string {
  const label = hotkeys.HOTKEY_MAP[id].label;
  const rows = html.split('<section data-row="">');
  const row = rows.find((r) => r.includes(`<span class="min-w-0">${label}</span>`));
  assert.ok(row, `no row for ${label}`);
  return row;
}

test("the remove button shows only on rows that have a key", () => {
  const { html } = renderPanel({});
  assert.doesNotMatch(rowOf(html, "playerHalfSpeed"), /aria-label="Remove"/, "no default key");
  assert.match(rowOf(html, "playerPlayPause"), /aria-label="Remove"/);
  const claimed = renderPanel({ hotkeys: { playerVolumeUp: "ArrowRight" } }).html;
  assert.doesNotMatch(
    rowOf(claimed, "playerSeekForward10"),
    /aria-label="Remove"/,
    "a default taken by another action",
  );

  // A row whose binding is "off" should render no remove button.
  const off = renderPanel({ hotkeys: { playerPlayPause: hotkeys.HOTKEY_OFF } });
  assert.doesNotMatch(rowOf(off.html, "playerPlayPause"), /aria-label="Remove"/);
});

test("Reset all also brings back the hidden tooltip shortcuts and counts them", () => {
  const panel = renderPanel({
    hotkeys: { playerFullscreen: "ctrl+shift+f" },
    playerHotkeyTooltipHidden: ["playerFullscreen", "playerMute"],
  });
  assert.ok(
    panel.actions.some((a) => a.id === "hotkeys-reset-all"),
    "hidden tooltips offer Reset all",
  );
  assert.deepEqual(panel.translations.get("Reset all ({n})"), { n: 2 });
  assert.deepEqual(panel.translations.get("settings.hotkeys.resetCounts"), {
    bindings: 1,
    hints: 2,
  });
  assert.ok(panel.translations.has("settings.hotkeys.resetEffects"));
  panel.confirm();
  assert.deepEqual(panel.updates, [{ hotkeys: {}, playerHotkeyTooltipHidden: [] }]);
  const hiddenOnly = renderPanel({ playerHotkeyTooltipHidden: ["playerScreenshot"] });
  assert.deepEqual(hiddenOnly.translations.get("settings.hotkeys.resetCounts"), {
    bindings: 0,
    hints: 1,
  });
  hiddenOnly.confirm();
  assert.deepEqual(hiddenOnly.updates, [{ hotkeys: {}, playerHotkeyTooltipHidden: [] }]);
  assert.ok(hiddenOnly.actions.some((a) => a.id === "hotkeys-reset-all"));
});
