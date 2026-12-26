import assert from "node:assert/strict";
import test from "node:test";
import "./_localstorage-stub.ts";
import { load } from "cheerio";
import { createElement as h, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TvModalClose } from "../src/components/tv-modal-close.tsx";
import { blank } from "./helpers/harbor-menu.ts";
import { sidebarPage } from "./helpers/harbor-sidebar.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const draw = (page) => load(renderToStaticMarkup(h(sidebarPage(page).Sidebar)), null, false);
const views = ($, selector) =>
  $(selector)
    .toArray()
    .map(
      (el) =>
        $(el).attr("data-harbor-nav") ?? $(el).find("[data-harbor-nav]").attr("data-harbor-nav"),
    );
const SCROLLER = "[data-harbor-menu-plate]";
const order = (...ids) => ({ navCustomization: { order: ids, hidden: [], renamed: {} } });

test("hidden: every place keeps its name for the keyboard and the screen reader", () => {
  const $ = draw({});
  assert.equal($("aside").attr("data-harbor-menu"), "hidden");
  assert.equal($("aside").attr("data-collapsed"), "false");
  const places = $("[data-harbor-nav]").toArray();
  assert.ok(places.length >= 15, String(places.length));
  for (const place of places) {
    const label = $(place).find("[data-harbor-sidebar-label]");
    assert.equal(label.text(), $(place).attr("aria-label"));
    assert.ok(label.text().length > 0);
    assert.equal(label.closest("[aria-hidden='true']").length, 0, label.text());
  }
});

test("hidden: the edge zone is the last thing in the menu and no stop for the focus", () => {
  const $ = draw({});
  const edge = $("aside > :last-child");
  assert.equal(edge.is("[data-harbor-menu-edge]"), true);
  assert.equal(edge.prop("tagName"), "SPAN");
  assert.equal(edge.attr("aria-hidden"), "true");
  assert.equal(edge.is("[tabindex], [role], [data-focusable]"), false);
  assert.equal(edge.find("*").length, 0);
});

test("a gap opens each kind of place, and the two old groups are marked", () => {
  const $ = draw({});
  assert.deepEqual(views($, "[data-harbor-menu-gap]"), ["movies", "manga", "calendar"]);
  assert.equal($("[data-harbor-menu-between]").length, 1);
  assert.equal($("[data-harbor-menu-between]").is(".h-5"), true);
  assert.deepEqual(views(draw({ without: ["movies"] }), "[data-harbor-menu-gap]"), [
    "shows",
    "manga",
    "calendar",
  ]);
});

test("a user's own order gets no gaps", () => {
  const $ = draw({ settings: order("movies", "home") });
  assert.equal($("[data-harbor-menu-gap]").length, 0);
  assert.equal($("[data-harbor-menu-between]").length, 1);
});

test("the plate is drawn once, first in the scroller, and says nothing", () => {
  const $ = draw({});
  assert.equal($(SCROLLER).length, 1);
  assert.equal($(SCROLLER).attr("aria-hidden"), "true");
  assert.equal($(SCROLLER).index(), 0);
  assert.equal($(SCROLLER).parent().find("[data-harbor-nav='home']").length, 1);
});

test("Settings sits between Big Picture and the account while it is the last place", () => {
  const footer = "[data-harbor-sidebar-footer]";
  const $ = draw({});
  assert.deepEqual(views($, `${footer} [data-harbor-nav]`), ["settings"]);
  assert.equal($("[data-harbor-nav='settings']").length, 1);
  const buttons = $(`${footer} button`)
    .toArray()
    .map((el) => $(el).attr("data-harbor-nav") ?? $(el).attr("aria-label"));
  assert.deepEqual(buttons, ["Big Picture", "settings", "Keep menu open"]);
  // Moved somewhere else by the user: it stays there.
  const moved = draw({ settings: order("home", "settings", "library") });
  assert.deepEqual(views(moved, `${footer} [data-harbor-nav]`), []);
  assert.equal(moved("[data-harbor-nav='settings']").length, 1);
  // An own order that still ends with Settings keeps it at the bottom.
  const ends = draw({ settings: order("discover", "home") });
  assert.deepEqual(views(ends, `${footer} [data-harbor-nav]`), ["settings"]);
});

test("a press on any place of the menu opens its page, Settings at the bottom as well", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    window.ResizeObserver = globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
    const page = sidebarPage({});
    await render(h(page.Sidebar));
    const places = [...document.querySelectorAll("[data-harbor-nav]")];
    assert.ok(places.some((place) => place.closest("[data-harbor-sidebar-footer]")));
    // The first place is the open page, so it goes last.
    for (const place of places.reverse()) {
      await act(() => place.click());
      assert.equal(page.at(), place.dataset.harborNav);
    }
  });
});

test("the button of every other theme still says what it will do, and pressed is collapsed", () => {
  const button = (sidebarCollapsed) => {
    const $ = draw({ preset: "harbor-classic", settings: { sidebarCollapsed } });
    return $("[data-harbor-sidebar-toggle]");
  };
  assert.notEqual(button(true).attr("aria-label"), button(false).attr("aria-label"));
  assert.equal(button(true).attr("aria-pressed"), "true");
  assert.equal(button(false).attr("aria-pressed"), "false");
});

test("pinned: the same menu beside the page, without an edge zone", () => {
  const $ = draw({ settings: { harborMenuPinned: true } });
  assert.equal($("aside").attr("data-harbor-menu"), "pinned");
  assert.equal($("[data-harbor-menu-edge]").length, 0);
  const pin = (at) => at("[data-harbor-sidebar-toggle]");
  const hidden = pin(draw({}));
  assert.equal(pin($).attr("aria-pressed"), "true");
  assert.equal(hidden.attr("aria-pressed"), "false");
  for (const name of ["aria-label", "title"])
    assert.equal(pin($).attr(name), hidden.attr(name), "the state is said by pressed alone");
  assert.deepEqual(views($, "[data-harbor-menu-gap]"), ["movies", "manga", "calendar"]);
  // Pinned in a window too narrow for it: hidden again.
  const narrow = draw({ settings: { harborMenuPinned: true }, wide: false });
  assert.equal(narrow("aside").attr("data-harbor-menu"), "hidden");
  assert.equal(narrow("[data-harbor-menu-edge]").length, 1);
});

test("under the mixed title bar the menu keeps its head and says that the bar is there", async () => {
  await withDomPage(async ({ window }) => {
    window.__TAURI_INTERNALS__ = {};
    const look = (page) => {
      const $ = draw({ fullscreen: false, ...page });
      const head = $("[data-harbor-sidebar-brand]");
      return {
        mark: head.find("[data-harbor-sidebar-mark]").length === 1,
        word: head.find("[data-harbor-sidebar-label]").text(),
        tall: head.is(".h-20"),
        underBar: $("aside").attr("data-harbor-menu-under-bar") !== undefined,
      };
    };
    const mixed = { hybridTitleBar: true, useNativeTitleBar: false };
    const whole = { mark: true, word: "Harbor", tall: true };
    for (const harborMenuPinned of [false, true]) {
      const settings = { ...mixed, harborMenuPinned };
      assert.deepEqual(look({ settings }), { ...whole, underBar: true });
      // In full screen the title bar goes.
      assert.deepEqual(look({ settings, fullscreen: true }), { ...whole, underBar: false });
    }
    assert.deepEqual(look({ settings: { ...mixed, hybridTitleBar: false } }), {
      ...whole,
      underBar: false,
    });
    assert.deepEqual(look({ settings: { ...mixed, useNativeTitleBar: true } }), {
      ...whole,
      underBar: false,
    });
    // Everybody else keeps the short, empty head.
    for (const other of [{ preset: "cool-grey" }, { kid: true }])
      assert.deepEqual(look({ ...other, settings: mixed }), {
        mark: false,
        word: "",
        tall: false,
        underBar: false,
      });
  });
});

test("a right-click menu of the navigation holds the panel, any other or a closing one does not", () => {
  const held = (contextMenu, page = {}) =>
    draw({ ...page, contextMenu })("aside").attr("data-harbor-menu-hold") !== undefined;
  assert.equal(held({ target: { kind: "nav" }, phase: "open" }), true);
  assert.equal(held({ target: { kind: "nav" }, phase: "closing" }), false);
  assert.equal(held({ target: { kind: "meta" }, phase: "open" }), false);
  assert.equal(held(null), false);
  assert.equal(held({ target: { kind: "nav" }, phase: "open" }, { preset: "cool-grey" }), false);
});

test("no other theme and no kid profile carries a mark of Harbor's menu", () => {
  for (const page of [{ preset: "cool-grey" }, { preset: "elegantfin" }, { kid: true }]) {
    for (const sidebarCollapsed of [false, true]) {
      const html = renderToStaticMarkup(
        h(sidebarPage({ ...page, settings: { sidebarCollapsed } }).Sidebar),
      );
      assert.equal(html.includes("data-harbor-menu"), false, JSON.stringify(page));
      const footer = load(html, null, false)("[data-harbor-sidebar-footer] [data-harbor-nav]");
      assert.equal(footer.length, 0);
    }
  }
});

// The layout JSDOM does not do: each place 44 px high, one below the other.
function layOut(window) {
  const places = () => [...window.document.querySelectorAll("[data-harbor-nav]")];
  Object.defineProperties(window.HTMLElement.prototype, {
    offsetTop: {
      configurable: true,
      get() {
        return Math.max(0, places().indexOf(this)) * 44;
      },
    },
    offsetParent: {
      configurable: true,
      get() {
        return this.closest("aside div:has(> [data-harbor-menu-plate])");
      },
    },
  });
}

test("the plate follows the active place, and no place is drawn twice for it", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    layOut(window);
    const watching = [];
    window.ResizeObserver = globalThis.ResizeObserver = class {
      constructor(fn) {
        this.fn = fn;
      }
      observe() {
        watching.push(this.fn);
      }
      disconnect() {}
    };
    const page = sidebarPage({});
    await render(h(page.Sidebar));
    const scroller = document.querySelector("[data-harbor-menu-plate]").parentElement;
    const at = () => [scroller.dataset.plate, scroller.style.getPropertyValue("--harbor-menu-y")];
    assert.deepEqual(at(), ["still", "0px"], "no glide on the first paint");

    const before = { ...page.drawn };
    await act(() => page.go("movies"));
    assert.deepEqual(at(), ["glide", "132px"]);
    const extra = Object.keys(before).map((id) => [id, page.drawn[id] - before[id]]);
    assert.deepEqual(
      extra.filter(([, times]) => times !== 1),
      [],
    );

    // Settings has its place in the footer: the list has no plate.
    await act(() => page.go("settings"));
    assert.equal(scroller.dataset.plate, undefined);
    await act(() => page.go("home"));
    assert.deepEqual(at(), ["still", "0px"]);

    // A lower window makes the places lower: the plate jumps along, it does not glide.
    await act(() => page.go("movies"));
    Object.defineProperty(window.HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get() {
        return 114;
      },
    });
    await act(() => watching.forEach((resized) => resized([])));
    assert.deepEqual(at(), ["still", "114px"]);
  });
});

test("the chosen place is in view after a change of page, and only then", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    layOut(window);
    window.ResizeObserver = globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
    // A window of 200 px over the list; 48 px at both ends lie under the fades and arrows.
    Object.defineProperties(window.HTMLElement.prototype, {
      offsetHeight: { configurable: true, get: () => 44 },
      clientHeight: { configurable: true, get: () => 200 },
    });
    const seen = async (page) => {
      await render(h(page.Sidebar));
      return document.querySelector("[data-harbor-menu-plate]")?.parentElement;
    };
    const page = sidebarPage({});
    const scroller = await seen(page);
    assert.equal(scroller.scrollTop, 0);
    await act(() => page.go("movies"));
    assert.equal(scroller.scrollTop, 132 + 44 + 48 - 200, "just far enough down");
    await act(() => page.go("shows"));
    await act(() => page.go("movies"));
    assert.equal(scroller.scrollTop, 176 + 44 + 48 - 200, "a place in view moves nothing");
    // Scrolled away by hand: it stays there until the page changes.
    scroller.scrollTop = 300;
    await render(h(page.Sidebar, { again: true }));
    assert.equal(scroller.scrollTop, 300);
    await act(() => page.go("shows"));
    assert.equal(scroller.scrollTop, 176 - 48, "just far enough up");
    await act(() => page.go("settings"));
    assert.equal(scroller.scrollTop, 176 - 48, "a place outside the list moves nothing");
    await act(() => page.go("home"));
    assert.equal(scroller.scrollTop, 0);
  });
});

test("moving places about in the edit mode, and every other theme, scrolls nothing", async () => {
  await withDomPage(async ({ document, window, render, act }) => {
    layOut(window);
    window.ResizeObserver = globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
    Object.defineProperties(window.HTMLElement.prototype, {
      offsetHeight: { configurable: true, get: () => 44 },
      clientHeight: { configurable: true, get: () => 200 },
    });
    const page = sidebarPage({ view: "movies" });
    await render(h(page.Sidebar));
    const scroller = document.querySelector("[data-harbor-menu-plate]").parentElement;
    scroller.scrollTop = 300;
    page.settings.navCustomization = { order: ["movies", "home"], hidden: [], renamed: {} };
    await render(h(page.Sidebar, { again: true }));
    assert.equal(document.querySelector("aside [data-harbor-nav]").dataset.harborNav, "movies");
    assert.equal(scroller.scrollTop, 300);

    const classic = sidebarPage({ preset: "harbor-classic" });
    await render(h(classic.Sidebar));
    const list = document.querySelector("[data-harbor-nav='home']").parentElement.parentElement;
    await act(() => classic.go("downloads"));
    assert.equal(list.scrollTop, 0);
  });
});

// The button of the account menu says itself that it is open (aria-expanded), the status dot not.
const accountMenu = (open, harborMenu) => {
  const closed = [];
  const { AccountMenu } = evaluateModule("src/chrome/account-menu/account-menu.tsx", {
    ...Object.fromEntries(
      [
        "@/components/dm/dm-unread-badge",
        "@/views/account/harbor-account-dialog",
        "@/components/parental-pin-modal",
        "@/lib/nuvio/nuvio-client",
        "@/lib/profile-password",
        "./account-menu-panel",
        "./account-menu-parts",
        "@/lib/profiles",
        "@/lib/social/dm-store",
      ].map((name) => [name, blank]),
    ),
    "@/components/tv-modal-close": { TvModalClose },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/settings": { useSettings: () => ({ settings: {} }) },
    "./use-account-menu": {
      useAccountMenu: () => ({
        ref: useRef(null),
        author: {},
        activeProfile: { name: "Ada" },
        status: "online",
        authReturnFocus: {},
        setMenuOpen: (now) => closed.push(["menu", now]),
        setStatusOpen: (now) => closed.push(["status", now]),
        ...open,
      }),
    },
    "@/chrome/sidebar/status-control": {
      StatusDot: () => null,
      StatusPicker: () => h("button", { id: "status" }, "list"),
    },
  });
  return { closed, menu: h(AccountMenu, { trigger: "row", harborMenu }) };
};

test("Back finds the way to close what the account opened in Harbor's menu", async () => {
  const closer = (open, harborMenu) =>
    renderToStaticMarkup(accountMenu(open, harborMenu).menu).includes("data-tv-modal-close");
  assert.equal(closer({ statusOpen: true }, true), true);
  assert.equal(closer({ menuOpen: true }, true), true);
  assert.equal(closer({}, true), false);
  assert.equal(closer({ statusOpen: true }, false), false);
  assert.equal(closer({ menuOpen: true }, false), false);

  await withDomPage(async ({ document, render, act }) => {
    const { menu, closed } = accountMenu({ statusOpen: true }, true);
    await render(menu);
    const opener = document.querySelector("[aria-haspopup='menu']");
    // The list goes and takes the focus with it: the account keeps it, or the menu would shut too.
    document.getElementById("status").focus();
    await act(() => document.querySelector("[data-tv-modal-close]").click());
    assert.deepEqual(closed, [
      ["menu", false],
      ["status", false],
    ]);
    assert.equal(document.activeElement === opener, true);
    // A mouse user's focus is elsewhere and stays there.
    opener.blur();
    await act(() => document.querySelector("[data-tv-modal-close]").click());
    assert.equal(document.activeElement === document.body, true);
  });
});

test("the open status list holds Harbor's menu, and leaves no mark in another one", () => {
  const mark = (open, harborMenu) => {
    const html = renderToStaticMarkup(accountMenu(open, harborMenu).menu);
    assert.equal(html.includes("list"), !!open.statusOpen);
    return html.includes("data-harbor-menu-hold");
  };
  assert.equal(mark({ statusOpen: true }, true), true);
  assert.equal(mark({ statusOpen: false }, true), false);
  assert.equal(mark({ statusOpen: true }, false), false);
});
