// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import "./_localstorage-stub.ts";
import * as icons from "lucide-react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT } from "../src/lib/settings/defaults.ts";
import { parseStoredSettings } from "../src/lib/settings/load.ts";
import { menuKindStarts } from "../src/themes/harbor/menu-kinds.ts";
import { harborMenuActive, sidebarRoom } from "../src/themes/harbor/menu-state.ts";
import { blank, menuPage, themeOf, type MenuPage } from "./helpers/harbor-menu.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

test("Harbor's menu is on for the Harbor theme only, never for a kid", () => {
  assert.equal(harborMenuActive({ theme: themeOf("harbor"), kid: false }), true);
  assert.equal(harborMenuActive({ theme: themeOf("harbor"), kid: true }), false);
  for (const preset of ["custom", "cool-grey", "elegantfin", "nord", "stremio", "gone-preset"])
    assert.equal(harborMenuActive({ theme: themeOf(preset), kid: false }), false, preset);
});

test("Harbor's menu takes no room until it is pinned, the others keep their strip", () => {
  const at = { harborMenu: true, pinned: true, wide: true, sidebarCollapsed: true };
  assert.equal(sidebarRoom(at), "open");
  assert.equal(sidebarRoom({ ...at, wide: false }), "none", "too narrow to stay open");
  assert.equal(sidebarRoom({ ...at, pinned: false, sidebarCollapsed: false }), "none");
  assert.equal(sidebarRoom({ ...at, harborMenu: false }), "strip");
  assert.equal(
    sidebarRoom({ ...at, harborMenu: false, wide: false, sidebarCollapsed: false }),
    "open",
  );
});

test("the pin is off until the user sets it, and only a real yes counts", () => {
  assert.equal(DEFAULT.harborMenuPinned, false);
  const load = (blob: Record<string, unknown>) =>
    parseStoredSettings(JSON.stringify(blob)).settings.harborMenuPinned;
  assert.equal(load({ sidebarCollapsed: false }), false);
  assert.equal(load({ harborMenuPinned: "yes" }), false);
  assert.equal(load({ harborMenuPinned: true }), true);
});

function room(page: MenuPage) {
  const { mocks } = menuPage(page);
  const { useSidebarRoom } = mocks["@/chrome/sidebar/use-sidebar-room"] as Record<string, any>;
  let seen: { room: string; harborMenu: boolean } | null = null;
  renderToStaticMarkup(
    h(() => {
      seen = useSidebarRoom();
      return null;
    }),
  );
  return `${seen!.harborMenu ? "harbor" : "classic"} ${seen!.room}`;
}

test("one answer for everybody who asks how much room the side menu takes", () => {
  const pinned = { harborMenuPinned: true };
  const collapsed = { sidebarCollapsed: true };
  assert.equal(room({}), "harbor none");
  assert.equal(room({ settings: collapsed }), "harbor none");
  assert.equal(room({ settings: pinned }), "harbor open");
  assert.equal(room({ settings: pinned, wide: false }), "harbor none");
  assert.equal(room({ kid: true, settings: pinned }), "classic open");
  assert.equal(room({ kid: true, settings: collapsed }), "classic strip");
  assert.equal(room({ preset: "elegantfin", settings: pinned }), "classic open");
  assert.equal(room({ preset: "nord", settings: { ...pinned, ...collapsed } }), "classic strip");
  // The Theme Studio shows a draft whose card style decides the CSS; the setting does not know it.
  assert.equal(room({ studio: true }), "classic open");
});

async function press(page: MenuPage, collapsed: boolean) {
  const { mocks, writes } = menuPage(page);
  const { CollapseToggle } = evaluateModule("src/chrome/sidebar/collapse-toggle.tsx", {
    ...mocks,
    "lucide-react": icons,
  });
  await withDomPage(async ({ document, render, act }) => {
    await render(h(CollapseToggle, { collapsed }));
    await act(() => document.querySelector<HTMLElement>("[data-harbor-sidebar-toggle]")!.click());
  });
  return writes;
}

test("the button pins Harbor's menu and collapses the others, never both", async () => {
  assert.deepEqual(await press({}, true), [{ harborMenuPinned: true }]);
  assert.deepEqual(await press({ settings: { harborMenuPinned: true } }, false), [
    { harborMenuPinned: false },
  ]);
  for (const page of [{ preset: "cool-grey" }, { preset: "nord" }, { kid: true }]) {
    assert.deepEqual(await press(page, false), [{ sidebarCollapsed: true }]);
    assert.deepEqual(await press({ ...page, settings: { sidebarCollapsed: true } }, true), [
      { sidebarCollapsed: false },
    ]);
  }
});

function leading(page: MenuPage, topKind = "home") {
  const { mocks } = menuPage(page);
  const topbar = evaluateModule(
    "src/chrome/topbar.tsx",
    new Proxy(
      {
        ...mocks,
        "@/lib/view": {
          useView: () => ({ view: topKind, topKind, canGoBack: true, setView() {} }),
        },
        "@/lib/iptv/playlists-store": { usePlaylists: () => [] },
        "@/lib/search-context": { useSearchActions: () => ({ setOpen() {} }) },
        "@/lib/together/provider": {
          useTogether: () => ({ snapshot: { state: "idle", participants: [] } }),
        },
        "@/lib/together/use-self-identity": { useSelfIdentity: () => ({}) },
      } as Record<string, unknown>,
      { has: () => true, get: (known, name) => known[name as string] ?? blank },
    ),
  );
  const html = renderToStaticMarkup(h(topbar.Topbar));
  const classes = /data-harbor-topbar-leading="true" class="([^"]*)"/.exec(html);
  assert.ok(classes, "the top bar's leading block");
  return classes[1].split(" ").filter((name) => name.includes("ps-"));
}

test("the top bar keeps no room for a menu that takes none", () => {
  assert.deepEqual(leading({}), ["ps-3"]);
  assert.deepEqual(leading({ settings: { harborMenuPinned: true }, wide: false }), ["ps-3"]);
  const open = ["ps-[84px]", "lg:ps-[260px]"];
  assert.deepEqual(leading({ settings: { harborMenuPinned: true } }), open);
  for (const page of [{ preset: "cool-grey" }, { preset: "elegantfin" }, { kid: true }]) {
    assert.deepEqual(leading(page), open);
    assert.deepEqual(leading({ ...page, settings: { sidebarCollapsed: true } }), ["ps-[84px]"]);
  }
  assert.deepEqual(leading({ preset: "stremio" }), ["ps-[80px]"]);
});

test("on the Games page the top bar follows the Games column, not Harbor's menu", () => {
  const open = ["ps-[84px]", "lg:ps-[260px]"];
  assert.deepEqual(leading({}, "games"), open);
  const strip = { sidebarCollapsed: true, harborMenuPinned: true };
  assert.deepEqual(leading({ settings: strip }, "games"), ["ps-[84px]"]);
});

test("a kind of place opens with its first shown place, unless the user ordered them", () => {
  const starts = (ids: string[], ownOrder = false) => [...menuKindStarts(ids, ownOrder)];
  const ids = ["home", "discover", "movies", "anime", "manga", "library"];
  assert.deepEqual(starts(ids), ["movies", "manga", "library"]);
  assert.deepEqual(starts(ids.filter((id) => id !== "movies")), ["anime", "manga", "library"]);
  assert.deepEqual(starts(ids, true), []);
  // Never above the first place, and a place nobody knows opens nothing.
  assert.deepEqual(starts(["movies", "shows", "music"]), ["music"]);
  assert.deepEqual(starts(["home", "something-new", "catalogs", "movies"]), ["movies"]);
  assert.deepEqual(starts([]), []);
});
