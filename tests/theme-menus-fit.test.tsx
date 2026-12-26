import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const nothing = () => null;
const blank = new Proxy({}, { get: () => nothing }) as Record<string, unknown>;
const i18n = { useT: () => (text: string) => text };
const portal = { createPortal: (children: React.ReactNode) => children };

const WINDOW = { width: 1067, height: 667 };
const WIDTH = 256;
/** Where Harbor's own theme builder puts the button in its side rail. */
const IN_THE_RAIL = { left: 110, right: 148, top: 603, bottom: 641, width: 38, height: 38 };
const HIDDEN = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
const ACCOUNT = "[data-harbor-account]";
const STATUS = "[data-harbor-status]";

type Page = {
  open: (selector: string) => Promise<void>;
  openWithoutElement: () => Promise<void>;
  press: (target: Element) => Promise<void>;
  hideButtons: () => Promise<void>;
  menu: (selector: string) => HTMLElement | null;
};

/** The bridge of a theme with its own chrome. What it opens is `high` pixels high. */
async function withThemeChrome(high: number, run: (page: Page) => Promise<void>) {
  await withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, {
      CustomEvent: window.CustomEvent,
      MutationObserver: window.MutationObserver,
      HTMLImageElement: window.HTMLImageElement,
      requestAnimationFrame: window.requestAnimationFrame.bind(window),
      cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    });
    Object.assign(window, { innerWidth: WINDOW.width, innerHeight: WINDOW.height });
    window.setInterval = (() => 0) as unknown as typeof window.setInterval;
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", { get: () => high });
    const chrome = document.createElement("nav");
    chrome.innerHTML = "<button data-harbor-account></button><button data-harbor-status></button>";
    for (const button of chrome.children)
      button.getBoundingClientRect = () => IN_THE_RAIL as DOMRect;
    document.body.append(chrome);

    const opening = evaluateModule("src/lib/social/account-menu-open.ts", {});
    const anchored = evaluateModule("src/components/anchored-menu.tsx", {
      "react-dom": portal,
      "@/components/tv-modal-close": blank,
      "@/lib/back-intercept": { pushBackHandler: () => () => {} },
    });
    const { AccountMenuFloating } = evaluateModule(
      "src/chrome/account-menu/account-menu-floating.tsx",
      {
        "react-dom": portal,
        "@/components/anchored-menu": anchored,
        "@/components/parental-pin-modal": blank,
        "@/lib/profile-password": blank,
        "@/lib/social/account-menu-open": opening,
        "@/lib/view": { useView: () => ({ setView: nothing }) },
        "@/views/account/harbor-account-dialog": blank,
        "./account-menu-panel": { AccountMenuPanel: () => <div data-account-menu /> },
        "./use-account-menu": {
          useAccountMenu: () => {
            const [menuOpen, setMenuOpen] = React.useState(false);
            const ref = React.useRef(null);
            const authReturnFocus = React.useRef(null);
            return { menuOpen, setMenuOpen, ref, authReturnFocus };
          },
        },
      },
    );
    const { ThemeChromeBridge } = evaluateModule("src/components/theme-chrome-bridge.tsx", {
      "react-dom": portal,
      "@/chrome/account-menu/account-menu-floating": { AccountMenuFloating },
      "@/chrome/sidebar/status-control": { StatusPicker: () => <div data-status-picker /> },
      "@/chrome/use-big-picture-entry": { useBigPictureEntry: () => ({ offer: true }) },
      "@/components/anchored-menu": anchored,
      "@/components/notification-center/notification-center": blank,
      "@/lib/auth": { useAuth: () => ({ user: null }) },
      "@/lib/i18n": i18n,
      "@/lib/nuvio/nuvio-client": { isNuvioProviderActive: () => false },
      "@/lib/profiles": { useActiveKid: nothing, useProfiles: () => ({ activeProfile: null }) },
      "@/lib/settings": { useSettings: () => ({ settings: { theme: { preset: "user:one" } } }) },
      "@/lib/social/account-menu-open": opening,
      "@/lib/social/notification-open": blank,
      "@/lib/social/presence": {
        currentStatus: () => "online",
        subscribeStatus: () => nothing,
      },
      "@/lib/social/unread-bridge": { getUnreadCount: () => 0, subscribeUnread: () => nothing },
      "@/lib/platform": { isTvBuild: () => false },
      "@/lib/custom-themes": { subscribeCustomThemes: () => nothing },
      "@/lib/theme": { activeLayout: () => "custom" },
      "@/lib/theme-markup-calls": blank,
      "@/lib/theme-preview": { useThemePreview: nothing },
    });
    await render(<ThemeChromeBridge />);
    const shown = { [ACCOUNT]: "[data-account-menu]", [STATUS]: "[data-status-picker]" };
    await run({
      open: (selector) => act(() => document.querySelector<HTMLElement>(selector)!.click()),
      openWithoutElement: () => act(() => opening.openAccountMenu()),
      press: (target) =>
        act(() => {
          for (const type of ["pointerdown", "mousedown"])
            target.dispatchEvent(new window.MouseEvent(type, { bubbles: true }));
        }),
      hideButtons: () =>
        act(() => {
          for (const button of chrome.children)
            button.getBoundingClientRect = () => HIDDEN as DOMRect;
          window.dispatchEvent(new window.Event("resize"));
        }),
      menu: (selector) => document.querySelector<HTMLElement>(shown[selector]!),
    });
  });
}

/** The four edges of an open menu, `high` pixels high, in the window. */
function edges(menu: HTMLElement, high: number) {
  const { style } = menu.closest<HTMLElement>("[style]")!;
  const px = (value: string) => Number.parseFloat(value);
  const height = Math.min(high, px(style.maxHeight) || high);
  const top = style.top ? px(style.top) : WINDOW.height - px(style.bottom) - height;
  const left = style.left ? px(style.left) : WINDOW.width - px(style.insetInlineEnd) - WIDTH;
  return { top, bottom: top + height, left, right: left + WIDTH };
}

for (const [name, button] of [
  ["the account menu", ACCOUNT],
  ["the status picker", STATUS],
] as const) {
  // As a guest, with the profiles unfolded, and with more people than fit.
  for (const high of [181, 288, 700])
    test(`${name}, ${high} pixels high, stays in the window when a side rail opens it`, () =>
      withThemeChrome(high, async ({ open, menu }) => {
        await open(button);
        const { top, bottom, left, right } = edges(menu(button)!, high);
        assert.ok(top >= 0, `top ${top}`);
        assert.ok(bottom <= IN_THE_RAIL.top, `bottom ${bottom}, over its button`);
        assert.ok(left >= 0, `left ${left}`);
        assert.ok(right <= WINDOW.width, `right ${right}`);
      }));

  test(`${name} closes on a press beside it, not on one in it`, () =>
    withThemeChrome(181, async ({ open, press, menu }) => {
      await open(button);
      await press(menu(button)!);
      assert.ok(menu(button));
      await press(document.body);
      assert.ok(!menu(button));
    }));

  test(`${name} stays where it opened when the theme hides its button`, () =>
    withThemeChrome(181, async ({ open, hideButtons, menu }) => {
      await open(button);
      const before = edges(menu(button)!, 181);
      await hideButtons();
      assert.deepEqual(edges(menu(button)!, 181), before);
    }));
}

for (const [dir, side] of [
  ["ltr", "right"],
  ["rtl", "left"],
] as const)
  test(`without an element the account menu opens at the upper ${side} (${dir})`, () =>
    withThemeChrome(181, async ({ openWithoutElement, menu }) => {
      document.documentElement.dir = dir;
      await openWithoutElement();
      const { top, left, right } = edges(menu(ACCOUNT)!, 181);
      assert.ok(top > 60 && top < 100, `top ${top}`);
      const away = side === "right" ? WINDOW.width - right : left;
      assert.ok(away >= 0 && away < 24, `${away} from the ${side}`);
    }));
