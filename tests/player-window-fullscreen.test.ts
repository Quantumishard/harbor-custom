// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";

import { loadSource } from "./helpers/load-source.ts";

test("macOS reports AppKit state and respects placement preferences on a refused exit", async () => {
  const previous = globalThis.window;
  Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
  try {
    let maxed = false;
    const exits: unknown[] = [];
    const deps = {
      "@tauri-apps/api/window": {
        getCurrentWindow: () => ({
          isFullscreen: async () => false,
          onResized: async () => () => {},
        }),
      },
      "@tauri-apps/api/core": {
        invoke: async (command: string, args: unknown) => {
          if (command === "window_fullscreen_query") return true;
          if (command === "window_fullscreen_exit") {
            exits.push(args);
            throw new Error("refused");
          }
        },
      },
      "@/lib/settings/load": { loadStoredSettings: () => ({ fullscreenRestorePosition: false }) },
      "@/lib/platform": { isMacDesktop: () => true, isAndroid: () => false },
      "@/lib/player/small-window": {
        isHarborSmall: () => false,
        subscribeSmallWindow: () => () => {},
        giveWindowBack: async () => {},
      },
      "@tauri-apps/plugin-opener": {},
      "@/lib/social/external-system-opener": {},
      react: {
        useState: () => [false, (value: boolean) => (maxed = value)],
        useEffect: (run: () => void) => run(),
      },
    };
    const api = loadSource("src/lib/window.ts", {
      ...deps,
      "@/lib/fullscreen-state": loadSource("src/lib/fullscreen-state.ts", deps),
    }) as typeof import("../src/lib/window.ts");
    api.useMaximized();
    assert.equal(await api.setWindowFullscreen(false), false);
    assert.equal(await api.readWindowFullscreen(), true);
    assert.equal(maxed, true);
    await api.toggleMaximize();
    assert.deepEqual(exits, [{ restorePosition: false }, { restorePosition: false }]);
  } finally {
    globalThis.window = previous;
  }
});

test("maximize on a fullscreen window exits fullscreen instead of toggling OS maximize", async () => {
  const previous = globalThis.window;
  Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
  try {
    let fullscreen = true;
    let toggles = 0;
    const exits: unknown[] = [];
    const deps = {
      "@tauri-apps/api/window": {
        getCurrentWindow: () => ({
          isFullscreen: async () => fullscreen,
          isMaximized: async () => false,
          toggleMaximize: async () => {
            toggles += 1;
          },
          onResized: async () => () => {},
        }),
      },
      "@tauri-apps/api/core": {
        invoke: async (command: string, args: unknown) => {
          if (command === "window_fullscreen_exit") exits.push(args);
        },
      },
      "@/lib/settings/load": {
        loadStoredSettings: () => ({
          fullscreenRestorePosition: true,
          fullscreenMode: "fullscreen",
        }),
      },
      "@/lib/platform": { isMacDesktop: () => false, isAndroid: () => false },
      "@/lib/player/small-window": {
        isHarborSmall: () => false,
        subscribeSmallWindow: () => () => {},
        giveWindowBack: async () => {},
      },
      "@tauri-apps/plugin-opener": {},
      "@/lib/social/external-system-opener": {},
      react: {
        useState: (value: boolean) => [value, () => {}],
        useEffect: (run: () => void) => run(),
      },
    };
    const api = loadSource("src/lib/window.ts", {
      ...deps,
      "@/lib/fullscreen-state": loadSource("src/lib/fullscreen-state.ts", deps),
    }) as typeof import("../src/lib/window.ts");
    await new Promise((resolve) => setTimeout(resolve, 0));
    await api.toggleMaximize();
    assert.equal(toggles, 0, "must not toggle OS maximize while fullscreen");
    assert.deepEqual(exits, [{ restorePosition: true }]);
    fullscreen = false;
    await api.toggleMaximize();
    assert.equal(toggles, 1);
    assert.equal(exits.length, 1);
  } finally {
    globalThis.window = previous;
  }
});

const windowControlsSource = readFileSync(
  new URL("../src/components/player/transport/window-control-buttons.tsx", import.meta.url),
  "utf8",
);

test("the player window control uses shared fullscreen unless maximize mode is selected", () => {
  assert.match(
    windowControlsSource,
    /import \{ toggleWindowFullscreen \} from "@\/lib\/fullscreen-state";/,
  );
  assert.match(
    windowControlsSource,
    /import \{ useWindowFullscreen \} from "@\/lib\/use-window-fullscreen";/,
  );
  assert.match(
    windowControlsSource,
    /import \{ close, minimize, toggleMaximize, useMaximized \} from "@\/lib\/window";/,
  );
  assert.match(windowControlsSource, /const fullscreen = useWindowFullscreen\(\);/);
  assert.match(windowControlsSource, /const maximized = useMaximized\(\);/);
  assert.match(
    windowControlsSource,
    /const maximizeInstead = settings\.fullscreenMode === "maximized";/,
  );
  assert.match(
    windowControlsSource,
    /onClick=\{maximizeInstead \? toggleMaximize : \(\) => void toggleWindowFullscreen\(\)\}/,
  );
  assert.match(windowControlsSource, /maximizeInstead[\s\S]*t\("chrome\.restore"\)/);
  assert.match(windowControlsSource, /fullscreen[\s\S]*t\("Exit fullscreen"\)/);
  assert.match(windowControlsSource, /fullscreen[\s\S]*t\("Fullscreen"\)/);
});
