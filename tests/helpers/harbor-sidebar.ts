import * as icons from "lucide-react";
import { useSyncExternalStore } from "react";
import * as policy from "../../src/chrome/navigation-policy.ts";
import * as kinds from "../../src/themes/harbor/menu-kinds.ts";
import { blank, menuPage, type MenuPage } from "./harbor-menu.ts";
import { evaluateModule } from "./module-dom.ts";

export type SidebarPage = MenuPage & {
  view?: string;
  chromeHidden?: boolean;
  editing?: boolean;
  /** Places this installation does not offer, on top of Plugins (needs a plugin) and Sports. */
  without?: string[];
  contextMenu?: { target: { kind: string }; phase: "open" | "closing" } | null;
  /** The real app in full screen or not; needs a page with a window. */
  fullscreen?: boolean;
  /** Another source text for `Sidebar`, to compare it with. */
  source?: string;
};

/** Harbor's real `Sidebar` with its real places, buttons and editing, on mocked stores. */
export function sidebarPage(page: SidebarPage = {}) {
  const base = menuPage(page);
  const { mocks, settings } = base;
  const listeners = new Set<() => void>();
  let view = page.view ?? "home";
  const drawn: Record<string, number> = {};
  const useView = () => ({
    view: useSyncExternalStore(
      (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      () => view,
      () => view,
    ),
    setView: (next: string) => {
      view = next;
      for (const fn of listeners) fn();
    },
    chromeHidden: page.chromeHidden ?? false,
  });

  Object.assign(mocks, {
    "lucide-react": icons,
    "@/lib/view": { useView },
    "@/lib/features/install": {
      useInstallFeatures: () => ({
        plugins: true,
        games: true,
        music: true,
        ebook: true,
        manga: true,
      }),
    },
    "@/lib/sports/enabled": { useSportsEnabled: () => false },
    "@/lib/streams/plugins/available": { usePluginCataloguesAvailable: () => false },
    "./navigation-policy": policy,
  });
  const anyOther = new Proxy(mocks, {
    has: () => true,
    get: (known, name) => known[name as string] ?? blank,
  });
  const navItems = evaluateModule("src/chrome/nav-items.tsx", anyOther);
  mocks["./nav-items"] = navItems;
  const editMode = { useNavEditMode: () => page.editing ?? false, setNavEditMode() {} };
  mocks["./nav-edit-mode"] = editMode;
  Object.assign(mocks, {
    "@/chrome/nav-items": navItems,
    "@/chrome/nav-edit-mode": editMode,
    "@/chrome/nav-edit": evaluateModule("src/chrome/nav-edit.tsx", anyOther),
    "@/lib/context-menu": {
      useContextMenu: () => ({ state: page.contextMenu ?? null, open() {} }),
      useContextMenuActions: () => ({ open() {} }),
    },
    "@/lib/harbor-logo": { useHarborLogo: () => ({ mark: null, wordmark: null }) },
    "@/lib/parental": { useParental: () => ({ locked: false, unlock() {} }) },
    "@/chrome/sidebar/collapse-toggle": evaluateModule(
      "src/chrome/sidebar/collapse-toggle.tsx",
      mocks,
    ),
    "@/views/big-picture/bp-logic": { shouldOfferBigPicture: () => !page.kid },
    "@/themes/harbor/menu-kinds": kinds,
    "@/themes/harbor/use-menu-hello": evaluateModule("src/themes/harbor/use-menu-hello.ts", mocks),
    "@/themes/harbor/use-menu-plate": evaluateModule("src/themes/harbor/use-menu-plate.ts", {}),
    "./context-page-navigation": {
      useSidebarNavigation: () => {
        const customization = settings.navCustomization as policy.NavigationCustomization;
        const items = navItems
          .useAvailableNavItems()
          .filter((item: { id: string }) => !page.without?.includes(item.id))
          .map((item: { id: string }) => ({
            ...item,
            render: () => {
              drawn[item.id] = (drawn[item.id] ?? 0) + 1;
              return null;
            },
          }));
        const entries = policy.resolveSidebarNavigation(items, customization, {
          kid: !!page.kid,
          showPlaylistsTab: true,
          hideContent: {},
          locked: false,
          hiddenTabs: {},
        });
        return { entries, items, customization };
      },
    },
  });
  if (page.fullscreen !== undefined)
    mocks["./use-hybrid-title-bar"] = evaluateModule("src/chrome/use-hybrid-title-bar.ts", {
      ...mocks,
      "@/lib/use-window-fullscreen": { useWindowFullscreen: () => page.fullscreen },
    });
  mocks["@/chrome/sidebar/big-picture-entry"] = evaluateModule(
    "src/chrome/sidebar/big-picture-entry.tsx",
    anyOther,
  );
  const { Sidebar } = evaluateModule("src/chrome/sidebar.tsx", anyOther, page.source);
  return {
    ...base,
    Sidebar,
    /** The page that is open. */
    at: () => view,
    /** How often each place was drawn. */
    drawn,
    go: (next: string) => {
      view = next;
      for (const fn of listeners) fn();
    },
  };
}
