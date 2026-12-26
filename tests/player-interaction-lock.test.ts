// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";

const at = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(at(path), "utf8");

const hotkeys = read("src/lib/hotkeys.ts");
const lockHook = read("src/views/player/hooks/use-player-interaction-lock.ts");
const player = read("src/views/player.tsx");
const mediaSession = read("src/lib/media-session.ts");
const html5Bridge = read("src/lib/player/html5/bridge.ts");
const keyboardShortcuts = read("src/views/player/hooks/use-keyboard-shortcuts.ts");
const defaults = read("src/lib/settings/defaults.ts");
const playerLayout = read("src/views/settings/player-layout-panel/index.tsx");

test("player lock is configurable and has a deliberate default shortcut", () => {
  assert.match(hotkeys, /id: "playerScreenLock"/);
  assert.match(hotkeys, /defaultBinding: "ctrl\+l"/);
  assert.match(lockHook, /effectiveBinding\("playerScreenLock"/);
  assert.match(defaults, /playerScreenLockEnabled: false/);
  assert.match(playerLayout, /value=\{settings\.playerScreenLockEnabled\}/);
});

test("locked playback captures pointer and keyboard input while preserving unlock access", () => {
  assert.match(lockHook, /data-player-unlock-control/);
  assert.match(lockHook, /capture: true/);
  assert.match(lockHook, /stopImmediatePropagation\(\)/);
  assert.match(lockHook, /window\.addEventListener\("pointerdown"/);
  assert.match(lockHook, /window\.addEventListener\("keydown"/);
  assert.match(lockHook, /LOCK_CONTROL_IDLE_MS/);
  assert.match(lockHook, /onLockedActivity/);
  assert.match(lockHook, /event\.key === "Enter" \|\| event\.key === " "/);
  assert.doesNotMatch(lockHook, /keyboardActivatesUnlock/);
  assert.match(keyboardShortcuts, /if \(isPlayerInteractionLocked\(\)\)/);
});

test("the lock button's hover title follows the tooltip settings; its aria-label keeps the key", async () => {
  const React = await import("react");
  const jsxRuntime = await import("react/jsx-runtime");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const ts = (await import("typescript")).default;
  const hotkeyLib = await import("../src/lib/hotkeys.ts");
  const compiled = ts.transpileModule(read("src/components/player/player-interaction-lock.tsx"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const render = (settings: Record<string, unknown>, props: Record<string, unknown> = {}) => {
    const mocks: Record<string, unknown> = {
      react: React,
      "react/jsx-runtime": jsxRuntime,
      "lucide-react": { Lock: () => null, Unlock: () => null },
      "@/lib/hotkeys": hotkeyLib,
      "@/lib/i18n": {
        useT: () => (key: string, vars?: Record<string, string>) =>
          key.replace(/\{(\w+)\}/g, (_m, name) => vars?.[name] ?? ""),
      },
      "@/lib/settings": {
        useSettings: () => ({
          settings: {
            playerHotkeyTooltipsEnabled: true,
            playerHotkeyTooltipHidden: [],
            ...settings,
          },
        }),
      },
    };
    const exports: { PlayerInteractionLockControls?: (props: object) => unknown } = {};
    new Function("require", "exports", compiled)((name: string) => mocks[name], exports);
    return renderToStaticMarkup(
      React.createElement(exports.PlayerInteractionLockControls as never, {
        enabled: true,
        locked: false,
        visible: true,
        binding: "ctrl+l",
        onLock: () => {},
        onUnlock: () => {},
        ...props,
      }),
    );
  };
  assert.match(render({}), /title="Lock controls · Ctrl \+ L"/);
  for (const settings of [
    { playerHotkeyTooltipsEnabled: false },
    { playerHotkeyTooltipHidden: ["playerScreenLock"] },
  ]) {
    const html = render(settings);
    assert.match(html, /title="Lock controls"/, JSON.stringify(settings));
    assert.match(html, /aria-label="Lock player controls \(Ctrl \+ L\)"/);
  }

  // The visible unlock shortcut hint follows tooltip visibility too.
  assert.match(render({}, { locked: true }), /<kbd[^>]*>Ctrl \+ L<\/kbd>/);
  for (const settings of [
    { playerHotkeyTooltipsEnabled: false },
    { playerHotkeyTooltipHidden: ["playerScreenLock"] },
  ]) {
    const html = render(settings, { locked: true });
    assert.doesNotMatch(html, /<kbd/, JSON.stringify(settings));
    assert.match(html, /Unlock controls/);
  }
});

test("screen lock covers TV navigation, media keys and HTML5 media session", () => {
  assert.match(player, /settings\.playerTvNavigation && !screenLocked/);
  assert.match(mediaSession, /isPlayerInteractionLocked\(\)/);
  assert.match(html5Bridge, /if \(isPlayerInteractionLocked\(\)\) return/);
});
