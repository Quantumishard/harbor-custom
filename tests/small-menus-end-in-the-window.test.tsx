import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { stopClock } from "./helpers/flaky-service.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const nothing = () => {};
/** A part of a module that the module keeps to itself. */
const part = (file: string, name: string, mocks: Record<string, unknown> = {}) =>
  evaluateModule(
    file,
    quietImports({
      "react-dom": { createPortal: (children: React.ReactNode) => children },
      "@/lib/i18n": { useT: () => (text: string) => text },
      ...mocks,
    }),
    `${readFileSync(file, "utf8")}\nexport { ${name} as Part };`,
  ).Part;
const px = (value: string) => Number.parseFloat(value);
const at = (top: number, height: number, width = 200) =>
  ({ left: 300, right: 300 + width, width, top, bottom: top + height, height }) as DOMRect;

test("the menu of a channel list ends in a low window", () =>
  withDomPage(async ({ document, window, render }) => {
    const Menu = part("src/views/live/source-picker.tsx", "PortalMenu");
    Object.assign(window, { innerWidth: 640, innerHeight: 400 });
    // Neither side has room for its 265 pixels.
    const own = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, "offsetHeight")!;
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", { get: () => 265 });
    const button = { current: Object.assign(document.createElement("button")) };
    button.current.getBoundingClientRect = () => at(190, 32);
    await render(
      <Menu triggerRef={button} onClose={nothing}>
        {null}
      </Menu>,
    );
    const { style, className } = document.querySelector<HTMLElement>("#root .fixed")!;
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", own);
    assert.ok(px(style.top) >= 6 && px(style.top) + 265 <= 394, `it begins at ${style.top}`);
    assert.match(className, /max-h-\[calc\(100vh-12px\)\].*overflow-y-auto/);
  }));

test("the card of an episode in a strip ends in the window, however high it is", (t) =>
  withDomPage(async ({ document, window, act, render }) => {
    stopClock(t, window);
    const Card = part("src/views/detail/episode-strip.tsx", "EpisodeStripCard", {
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "@/lib/view": { useView: () => ({ openEpisodeDetail: nothing }) },
      "./episode-grid-card": { EpisodePreview: () => <div data-preview /> },
    });
    Object.assign(window, { innerWidth: 1067, innerHeight: 667 });
    const own = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, "offsetHeight")!;
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", { get: () => 540 });
    const episode = { id: 1, episodeNumber: 1, seasonNumber: 1, name: "One" };
    await render(
      <Card meta={{ id: "tt1", name: "A show" }} ep={episode} progress={{ ratio: 0 }} />,
    );
    const card = document.querySelector<HTMLElement>("[data-ep]")!;
    card.getBoundingClientRect = () => at(420, 230, 320);
    await act(() => {
      card.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
      t.mock.timers.tick(280);
    });
    const { style, className } = document.querySelector<HTMLElement>("#root .fixed")!;
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", own);
    // The card itself begins 8 pixels above the box that carries it.
    const top = px(style.top) - 8;
    assert.ok(top >= 8 && top + 540 <= 659, `from ${top} to ${top + 540}`);
    assert.match(className, /\[&>\*\]:max-h-\[calc\(100vh-16px\)\].*\[&>\*\]:overflow-y-auto/);
  }));

test("the help for a Plex token may not be higher than the room above its button", () =>
  withDomPage(async ({ document, window, render }) => {
    const Help = part(
      "src/views/settings/streaming-sources-panel/home-servers-tab.tsx",
      "TokenHelpButton",
    );
    Object.assign(window, { innerWidth: 1067, innerHeight: 667 });
    window.HTMLElement.prototype.getBoundingClientRect = () => at(260, 44, 44);
    await render(<Help open setOpen={nothing} />);
    const { style } = document.querySelector<HTMLElement>("[data-plex-token-help]")!;
    const upper = 667 - px(style.bottom) - px(style.maxHeight);
    assert.ok(upper >= 12, `it may begin at ${upper}`);
  }));

test("more options for subtitles scroll where the window ends", () =>
  withDomPage(async ({ document, window, act, render }) => {
    const Menu = part("src/components/player/sub-style-bar/advanced-menu.tsx", "AdvancedMenu", {
      "@/lib/settings": { useSettings: () => ({ settings: {}, update: nothing }) },
    });
    Object.assign(window, { innerWidth: 640, innerHeight: 400 });
    await render(<Menu />);
    const button = document.querySelector("button")!;
    button.getBoundingClientRect = () => at(74, 44, 44);
    await act(() => button.click());
    const { style, className } = document.querySelector<HTMLElement>("#root .w-\\[260px\\]")!;
    assert.ok(px(style.top) + px(style.maxHeight) <= 392, `${style.top}, ${style.maxHeight}`);
    assert.match(className, /overflow-y-auto/);
  }));

for (const [placement, button, room] of [
  ["up", at(330, 56), 330 - 16],
  ["down", at(12, 36), 400 - 48 - 16],
] as const)
  test(`the account's menus opening ${placement} know how much room there is`, () =>
    withDomPage(async ({ document, window, act, render }) => {
      const { StatusPicker } = evaluateModule(
        "src/chrome/sidebar/status-control.tsx",
        quietImports({
          "@/lib/i18n": { useT: () => (text: string) => text },
          "@/lib/social/presence": { PRESENCE_ORDER: [], PRESENCE_META: {} },
        }),
      );
      const ctrl = { ref: { current: null }, menuOpen: true, statusOpen: true, author: {} };
      const Menu = part("src/chrome/account-menu/account-menu.tsx", "AccountMenu", {
        "@/lib/settings": { useSettings: () => ({ settings: {} }) },
        "@/lib/social/dm-store": { useDmUnreadBadgeCount: () => 0 },
        "@/chrome/sidebar/status-control": { StatusDot: nothing, StatusPicker },
        "./use-account-menu": { useAccountMenu: () => ctrl },
        "./account-menu-panel": {
          AccountMenuPanel: ({ positionClass }: { positionClass: string }) => (
            <div data-panel className={positionClass} />
          ),
        },
      });
      Object.assign(window, { innerWidth: 640, innerHeight: 400 });
      window.HTMLElement.prototype.getBoundingClientRect = () => button;
      await render(<Menu trigger="row" placement={placement} />);
      const root = document.querySelector<HTMLElement>("#root > div")!;
      const limit = () => px(root.style.getPropertyValue("--menu-room"));
      assert.equal(limit(), room);
      for (const menu of [
        document.querySelector("[data-panel]")!,
        document.querySelector(".absolute.z-10.rounded-xl")!,
      ]) {
        assert.match(menu.className, /(^| )max-h-\(--menu-room\)( |$)/);
        assert.match(menu.className, /(^| )overflow-y-auto( |$)/);
      }
      Object.assign(window, { innerHeight: 500 });
      await act(() => void window.dispatchEvent(new window.Event("resize")));
      if (placement === "down") assert.equal(limit(), room + 100, "a window made larger");
    }));
