// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { evaluateModule } from "./helpers/module-dom.ts";

// The installed Android app: the desktop's pages in the phone shell, or in the desktop one on a
// landscape tablet. A real window has one of these from its start, so the modules load after it.
const dom = new JSDOM("<!doctype html><div id='app'></div>", { url: "http://localhost/" });
const TABLET = "(min-width: 960px) and (min-height: 560px)";
let size = { width: 412, height: 915 };
const listening = new Set<() => void>();
Object.assign(dom.window, {
  __TAURI_INTERNALS__: {},
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: "android" },
  matchMedia: (media: string) => ({
    media,
    get matches() {
      assert.equal(media, TABLET);
      return size.width >= 960 && size.height >= 560;
    },
    addEventListener: (_: string, tell: () => void) => void listening.add(tell),
    removeEventListener: (_: string, tell: () => void) => void listening.delete(tell),
  }),
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  localStorage: dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9)", maxTouchPoints: 5 },
});

const platform = await import("../src/lib/platform.ts");
const theme = await import("../src/lib/theme.ts");
const rowShape = await import("../src/themes/harbor/row-shape.ts");
const menuState = await import("../src/themes/harbor/menu-state.ts");
const phoneShell = await import("../src/hooks/use-phone-shell.ts");

const PHONE = { width: 412, height: 915 };
const PHONE_LYING = { width: 915, height: 412 };
const TABLET_STANDING = { width: 800, height: 1280 };
const TABLET_LYING = { width: 1280, height: 800 };
const root = dom.window.document.documentElement;
const harbor = { ...theme.DEFAULT_THEME, preset: "harbor" as const };
const settings = { theme: harbor, rowCardStyle: "poster", harborMenuPinned: true };

const { useHarborRows } = evaluateModule("src/themes/harbor/use-harbor-rows.ts", {
  "@/lib/settings": { useSettings: () => ({ settings }) },
  "@/lib/profiles": { useActiveProfileIsKid: () => false },
  "@/hooks/use-phone-shell": phoneShell,
  "./row-shape": rowShape,
});
const { useSidebarRoom } = evaluateModule("src/chrome/sidebar/use-sidebar-room.ts", {
  "@/lib/settings": { useSettings: () => ({ settings, update() {} }) },
  "@/lib/profiles": { useActiveKid: () => null },
  "@/lib/theme-preview": { useThemePreview: () => null },
  "@/lib/use-media-query": { useMediaQuery: () => true },
  "@/hooks/use-phone-shell": phoneShell,
  "@/themes/harbor/menu-state": menuState,
});

async function onScreen(
  run: (page: {
    turn: (to: typeof size) => Promise<void>;
    seen: () => { shell: boolean; rows: boolean; menu: boolean; rules: string | undefined };
    draws: () => number;
  }) => Promise<void>,
) {
  const now = { shell: false, rows: false, menu: false };
  let draws = 0;
  // Each of its own: one that forgets to listen must not be drawn anew by another one.
  const part = (name: keyof typeof now, ask: () => boolean) => {
    const Part = () => {
      draws++;
      now[name] = ask();
      return null;
    };
    return createElement(Part, { key: name });
  };
  const page = [
    part("shell", () => phoneShell.usePhoneShell()),
    part("rows", () => useHarborRows()),
    part("menu", () => useSidebarRoom().harborMenu),
  ];
  const app = createRoot(dom.window.document.querySelector("#app")!);
  await act(async () => app.render(page));
  try {
    await run({
      // As App does it: the shell changes, and tells the theme.
      turn: (to) =>
        act(async () => {
          size = to;
          listening.forEach((tell) => tell());
          theme.syncThemeLayout();
        }),
      seen: () => ({ ...now, rules: root.dataset.themeCard }),
      draws: () => draws,
    });
  } finally {
    await act(async () => app.unmount());
  }
  assert.equal(listening.size, 0, "nobody listens any more");
}

const PHONE_LOOK = { shell: true, rows: false, menu: false, rules: "flat" };
const DESKTOP_LOOK = { shell: false, rows: true, menu: true, rules: "harbor" };

test("the phone app takes Harbor's colours, but not its cards, its menu or its rules", async () => {
  for (const phone of [PHONE, PHONE_LYING, TABLET_STANDING]) {
    size = phone;
    theme.applyTheme(harbor);
    await onScreen(async ({ seen }) => assert.deepEqual(seen(), PHONE_LOOK));
    const canvas = theme.THEME_PRESETS.harbor.tokens["--color-canvas"];
    assert.equal(root.style.getPropertyValue("--color-canvas"), canvas);
  }
});

test("a landscape tablet draws the desktop's shell and has all of Harbor", async () => {
  size = TABLET_LYING;
  theme.applyTheme(harbor);
  await onScreen(async ({ seen }) => assert.deepEqual(seen(), DESKTOP_LOOK));
});

test("a tablet that is turned changes its cards, menu and rules together with the shell", async () => {
  size = TABLET_STANDING;
  theme.applyTheme(harbor);
  await onScreen(async ({ turn, seen, draws }) => {
    assert.deepEqual(seen(), PHONE_LOOK);
    await turn(TABLET_LYING);
    assert.deepEqual(seen(), DESKTOP_LOOK);
    const before = draws();
    await turn({ width: 1300, height: 820 });
    assert.equal(draws(), before, "the same shell draws nothing again");
    await turn(TABLET_STANDING);
    assert.deepEqual(seen(), PHONE_LOOK);
  });
});

test("turning a tablet leaves the card style of every other theme alone", () => {
  for (const preset of ["nord", "stremio", "crunch"] as const) {
    size = TABLET_LYING;
    theme.applyTheme({ ...harbor, preset });
    const card = root.dataset.themeCard;
    assert.equal(card, theme.THEME_PRESETS[preset].cardStyle ?? "flat");
    size = TABLET_STANDING;
    theme.syncThemeLayout();
    assert.equal(root.dataset.themeCard, card);
  }
});

// Every window of its own: what it was opened as is remembered.
test("who draws phone pages: phones, the remote and the preview, but no desktop and no wide tablet", () => {
  const at = (url: string, of: { width: number; height: number }, userAgent = "") => {
    dom.reconfigure({ url: `http://localhost${url}` });
    size = of;
    const before = {
      navigator: globalThis.navigator,
      tauri: (dom.window as any).__TAURI_INTERNALS__,
    };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent, maxTouchPoints: 0 },
    });
    delete (dom.window as any).__TAURI_INTERNALS__;
    try {
      return evaluateModule("src/lib/platform.ts", {
        "@tauri-apps/plugin-os": { platform: () => "windows" },
      }).drawsPhonePages();
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: before.navigator,
      });
      (dom.window as any).__TAURI_INTERNALS__ = before.tauri;
      dom.reconfigure({ url: "http://localhost/" });
    }
  };
  const android = "Mozilla/5.0 (Linux; Android 15)";
  assert.equal(at("/", { width: 1920, height: 1080 }), false);
  assert.equal(at("/", { width: 700, height: 900 }), false, "a narrow desktop window");
  assert.equal(at("/", PHONE, android), true);
  assert.equal(at("/", TABLET_LYING, android), false);
  assert.equal(at("/remote", TABLET_LYING, android), true);
  assert.equal(at("/?mobile-preview=1", PHONE), true);
  assert.equal(at("/?mobile-preview=1", TABLET_LYING), false);
});

test("the platform of this file is a phone", () => {
  assert.equal(platform.isAndroid(), true);
  assert.equal(platform.isAndroidTv(), false);
});
