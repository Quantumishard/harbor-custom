import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import * as icons from "lucide-react";
import * as harborMark from "../src/components/icons/harbor-mark.tsx";
import { DEFAULT } from "../src/lib/settings/defaults.ts";

// Each chrome layout decides which of its logos the launch animation may dock into.
// These tests render the real layouts with stubbed hooks and read the dock markers they render.

const Nothing = () => null;
const noop = () => {};
const KID = { age: 7, curfewMinutes: null, parentPinHash: null };
const LOGO = "data:image/png;base64,AA==";

type Options = {
  android?: boolean;
  kid?: boolean;
  customLogo?: boolean;
  collapsed?: boolean;
};

function dependencies(options: Options): Record<string, unknown> {
  const settings = { ...DEFAULT, sidebarCollapsed: options.collapsed ?? false };
  const preset = {
    id: "test",
    logo: options.customLogo ? { mark: LOGO, wordmark: LOGO } : undefined,
  };
  return {
    react: React,
    "react/jsx-runtime": jsx,
    "react-dom": ReactDOM,
    "lucide-react": icons,
    "@/components/icons/harbor-mark": harborMark,
    "@/components/icons/search-icon": { Search: Nothing },
    "@/components/notification-center/notification-center": { NotificationCenter: Nothing },
    "@/components/parental-pin-modal": { ParentalPinModal: Nothing },
    "@/components/ui-icon": { UiIcon: Nothing },
    "@/components/together-modal": { TogetherPopover: Nothing, TogetherModalShell: Nothing },
    "@/components/downloads-popover": { DownloadsButton: Nothing },
    "@/components/bookmarks-popover": { BookmarksButton: Nothing },
    "@/components/ThreeLiquidGlassSurface": { ThreeLiquidGlassSurface: Nothing },
    "@/chrome/account-menu/account-menu": { AccountMenu: Nothing },
    "@/chrome/back-chrome": { BackChrome: Nothing },
    "@/chrome/nav-edit": {
      NavHiddenTray: Nothing,
      NavEditableItem: Nothing,
      NavEditClose: Nothing,
      useNavDrag: () => ({}),
    },
    "@/chrome/nav-edit-mode": { useNavEditMode: () => false },
    "@/chrome/nav-items": {
      useAvailableNavItems: () => [],
      applyNavCustomization: (items: unknown[]) => items,
    },
    "@/chrome/nav-overflow": { OverflowNav: Nothing },
    "@/chrome/recording-pill": { RecordingPill: Nothing },
    "@/chrome/sleep-timer-button": { SleepTimerButton: Nothing },
    "@/chrome/topbar": { TogetherButton: Nothing },
    "@/chrome/use-big-picture-entry": {
      useBigPictureEntry: () => ({ offer: false, label: "", open: noop }),
    },
    "@/chrome/sidebar/profile-chip": { ProfileChip: Nothing },
    "@/chrome/sidebar/use-sidebar-room": {
      useSidebarRoom: () => ({ room: options.collapsed ? "strip" : "open", harborMenu: false }),
    },
    "./use-hybrid-title-bar": { useHybridTitleBar: () => false },
    "@/themes/harbor/menu-kinds": {},
    "@/themes/harbor/use-menu-hello": { useMenuHello: () => null },
    "@/themes/harbor/use-menu-plate": { useMenuPlate: () => {} },
    "@/chrome/sidebar/collapse-toggle": { CollapseToggle: Nothing },
    "@/chrome/sidebar/big-picture-entry": { SidebarBigPictureEntry: Nothing },
    "@/chrome/nav-overflow-entry": {},
    "@/lib/app-reload": { reloadAppWindow: noop },
    "@/lib/build-info": { APP_VERSION: "test" },
    "@/lib/config/endpoints": { HARBOR_BUGS_BASE: "https://example.invalid" },
    "@/lib/platform": { isAndroid: () => options.android ?? false },
    "@/lib/context-menu": {
      useContextMenu: () => ({ open: noop, state: null }),
      useContextMenuActions: () => ({ open: noop }),
    },
    "@/lib/fullscreen-state": { toggleWindowFullscreen: noop },
    "@/lib/harbor-logo": {
      useHarborLogo: () =>
        options.customLogo ? { mark: LOGO, wordmark: LOGO } : { mark: null, wordmark: null },
    },
    "@/lib/hotkeys": {
      effectiveBinding: () => null,
      findHotkeyMatch: () => null,
      formatBindingForDisplay: () => "",
      isBindingSet: () => false,
      shouldHandleGlobalKeyboardEvent: () => false,
    },
    "@/lib/i18n": {
      useT: () => (key: string) => key,
      isRtl: () => false,
      useUiLanguage: () => "en",
    },
    "@/lib/parental": { useParental: () => ({ locked: false, unlock: () => true }) },
    "@/lib/profiles": { useActiveKid: () => (options.kid ? KID : null) },
    "@/lib/search-context": { useSearchActions: () => ({ setOpen: noop }) },
    "@/lib/settings": { useSettings: () => ({ settings, update: noop }) },
    "@/lib/theme": { getThemeById: () => preset, activeLayout: () => "sidebar" },
    "@/lib/theme-preview": {
      usePreviewNavCustomization: (value: unknown) => value,
      useThemePreview: () => null,
    },
    "@/lib/together/provider": {
      useTogether: () => ({
        snapshot: { state: "idle", participants: [] },
        modalOwner: null,
        openModal: noop,
        closeModal: noop,
        clientId: "test",
      }),
    },
    "@/lib/together/use-self-identity": { useSelfIdentity: () => ({ avatar: null, color: null }) },
    "@/lib/updater/use-update": { checkForUpdate: noop },
    "@/lib/use-reduced-motion": { useReducedMotion: () => false },
    "@/lib/use-window-fullscreen": { useWindowFullscreen: () => false },
    "@/lib/view": {
      useView: () => ({
        view: "home",
        topKind: "home",
        setView: noop,
        goBack: noop,
        exitPlayback: noop,
        canGoBack: false,
        chromeHidden: false,
      }),
    },
    "@/lib/window": {
      close: noop,
      minimize: noop,
      toggleMaximize: noop,
      useMaximized: () => false,
      openUrl: noop,
    },
    // Relative imports of the sidebar, the top bar and Midnight's top nav.
    "./kids-sidebar-doodles": { KidsSidebarDoodles: Nothing },
    "./context-page-navigation": {
      useSidebarNavigation: () => ({ entries: [], customization: { order: [] } }),
    },
    "./window-control-button": { WindowControlButton: Nothing, WindowControlGlyph: Nothing },
    "../runtime": { useRuntime: () => ({ lite: false, navShrink: false }) },
    "../nav-scroll": { isPageScroller: () => false, pageScrollTop: () => 0 },
    "./MidnightAccountMenu": { MidnightAccountMenu: Nothing },
    "./MidnightOverflowNav": { MidnightOverflowNav: Nothing },
  };
}

function load(file: string, deps: Record<string, unknown>) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} as Record<string, any> };
  new Function("require", "module", "exports", output)(
    (id: string) => {
      if (id in deps) return deps[id];
      throw new Error(`Unexpected dependency of ${file}: ${id}`);
    },
    module,
    module.exports,
  );
  return module.exports;
}

function dockKinds(file: string, component: string, options: Options = {}) {
  const Component = load(file, dependencies(options))[component];
  const html = renderToStaticMarkup(React.createElement(Component));
  return [...html.matchAll(/data-boot-dock="(\w+)"/g)].map((match) => match[1]);
}

test("the Tauri dock keeps its mark and hides window buttons on Android", () => {
  const previous = globalThis.window;
  Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
  try {
    for (const android of [false, true]) {
      const deps = dependencies({ android });
      const { TopDock } = load("src/chrome/topdock.tsx", deps);
      const html = renderToStaticMarkup(React.createElement(TopDock));
      assert.ok(html.includes('data-boot-dock="mark"'));
      assert.equal(html.includes("chrome.minimize"), !android);
    }
  } finally {
    globalThis.window = previous;
  }
});

const SIDEBAR = "src/chrome/sidebar.tsx";
const HYBRID = "src/chrome/hybrid-menu-bar.tsx";

test("the grown-up sidebar offers its mark and its Fraunces label as dock targets", () => {
  assert.deepEqual(dockKinds(SIDEBAR, "Sidebar"), ["mark", "word"]);
});

test("the sidebar label is still the type the splash's word outlines were drawn from", () => {
  // index.html carries the word as outlines (#hb-word-glyphs), drawn by scripts/boot-wordmark.py
  // from this label. If its type changes, draw them again, or the landing shows two words.
  const Sidebar = load(SIDEBAR, dependencies({})).Sidebar;
  const page = new JSDOM(renderToStaticMarkup(React.createElement(Sidebar))).window.document;
  const label = page.querySelector<HTMLElement>('[data-boot-dock="word"]');
  assert.ok(label);
  for (const name of ["text-[44px]", "font-medium", "leading-none", "tracking-tight"]) {
    assert.ok(label.classList.contains(name), name);
  }
  assert.match(label.style.fontFamily, /^"?Fraunces"?,/);
  assert.equal(label.textContent, "Harbor");
  const o = [...label.querySelectorAll<HTMLElement>("span")].find(
    (span) => span.textContent === "o",
  );
  assert.equal(o?.style.transform, "rotate(7deg)");
  assert.equal(o?.style.transformOrigin, "50% 65%");
});

test("the sidebar's brand row keeps the sizes the splash lockup was scaled from", () => {
  // index.html lays the lockup out as this row at 2.4 times (tests/boot-splash-index-html): a
  // 40 px mark, 2 px apart from the label, which sits 2 px lower.
  const Sidebar = load(SIDEBAR, dependencies({})).Sidebar;
  const page = new JSDOM(renderToStaticMarkup(React.createElement(Sidebar))).window.document;
  const mark = page.querySelector('[data-boot-dock="mark"]');
  assert.ok(mark);
  for (const name of ["lg:h-10", "lg:w-10"]) assert.ok(mark.classList.contains(name), name);
  const row = page.querySelector("[data-harbor-sidebar-brand]");
  assert.ok(row?.classList.contains("gap-0.5"), "2 px between mark and label");
  const label = page.querySelector<HTMLElement>('[data-boot-dock="word"]');
  assert.equal(label?.style.transform, "translateY(2px)");
  // The splash draws the same mark: its template in index.html has HarborMark's viewBox.
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const template = new JSDOM(html).window.document.getElementById("hb-mark-template");
  assert.equal(template?.getAttribute("viewBox"), mark.getAttribute("viewBox"));
});

test("a collapsed sidebar offers its mark only (the label is not shown)", () => {
  assert.deepEqual(dockKinds(SIDEBAR, "Sidebar", { collapsed: true }), ["mark"]);
});

test("a kid's sidebar offers no dock target, so the splash fades as today", () => {
  assert.deepEqual(dockKinds(SIDEBAR, "Sidebar", { kid: true }), []);
});

test("a custom logo in the sidebar is never a dock target", () => {
  assert.deepEqual(dockKinds(SIDEBAR, "Sidebar", { customLogo: true }), []);
});

test("the hybrid title bar offers its mark as a dock target", () => {
  assert.deepEqual(dockKinds(HYBRID, "HybridMenuBar"), ["mark"]);
});

test("a kid's hybrid title bar offers no dock target, so the splash fades as today", () => {
  assert.deepEqual(dockKinds(HYBRID, "HybridMenuBar", { kid: true }), []);
});

// Layouts that print "Harbor" in their own type: the mark docks, the word never does.
const MARK_ONLY: [string, string][] = [
  ["src/chrome/topdock.tsx", "TopDock"],
  ["src/chrome/royal-topbar.tsx", "RoyalTopbar"],
  ["src/chrome/cinematic-overlay.tsx", "CinematicOverlay"],
  ["src/chrome/stremio-rail.tsx", "StremioRail"],
  ["src/chrome/minui-dock/floating-top.tsx", "FloatingTop"],
  ["src/themes/midnight/components/MidnightTopNav.tsx", "MidnightTopNav"],
  ["src/chrome/nord-sidebar.tsx", "NordSidebar"],
  ["src/chrome/dracula-sidebar.tsx", "DraculaSidebar"],
  ["src/chrome/forest-sidebar.tsx", "ForestSidebar"],
  ["src/chrome/siderail.tsx", "SideRail"],
];

for (const [file, component] of MARK_ONLY) {
  test(`${component} offers its Harbor mark as a dock target`, () => {
    assert.deepEqual(dockKinds(file, component), ["mark"]);
  });
}

// These six show a theme's own logo in place of the Harbor mark when the theme brings one.
for (const [file, component] of MARK_ONLY.slice(0, 6)) {
  test(`${component} never docks into a theme's own logo`, () => {
    assert.deepEqual(dockKinds(file, component, { customLogo: true }), []);
  });
}
