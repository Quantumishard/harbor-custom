import * as phoneShell from "../../src/hooks/use-phone-shell.ts";
import * as menuState from "../../src/themes/harbor/menu-state.ts";
import * as theme from "../../src/lib/theme.ts";
import { evaluateModule } from "./module-dom.ts";

export type MenuPage = {
  preset?: string;
  kid?: boolean;
  /** At least 1024 px wide. */
  wide?: boolean;
  /** The Theme Studio shows a draft. */
  studio?: boolean;
  settings?: Record<string, unknown>;
};

export const themeOf = (preset: string): theme.ThemeSettings => ({
  ...theme.DEFAULT_THEME,
  preset: preset as theme.ThemeSettings["preset"],
});

/** The settings, profile and window a menu component reads, and what it writes to the settings. */
export function menuPage(page: MenuPage = {}) {
  const writes: Record<string, unknown>[] = [];
  const settings: Record<string, unknown> = {
    sidebarCollapsed: false,
    harborMenuPinned: false,
    navCustomization: { order: [], hidden: [], renamed: {} },
    ...page.settings,
    theme: themeOf(page.preset ?? "harbor"),
  };
  const kid = page.kid ? { age: 7 } : null;
  const mocks: Record<string, unknown> = {
    "@/lib/settings": {
      useSettings: () => ({
        settings,
        update: (patch: Record<string, unknown>) => {
          writes.push(patch);
        },
      }),
    },
    "@/lib/profiles": { useActiveKid: () => kid },
    "@/lib/i18n": { useT: () => (key: string) => key },
    "@/lib/use-media-query": {
      useMediaQuery: (query: string) => {
        if (query !== "(min-width: 1024px)") throw new Error(`Unexpected query ${query}`);
        return page.wide ?? true;
      },
    },
    "@/hooks/use-phone-shell": phoneShell,
    "@/lib/theme": theme,
    "@/lib/theme-preview": {
      useThemePreview: () => (page.studio ? { layout: "sidebar", bokeh: false } : null),
    },
    "@/themes/harbor/menu-state": menuState,
  };
  mocks["@/chrome/sidebar/use-sidebar-room"] = evaluateModule(
    "src/chrome/sidebar/use-sidebar-room.ts",
    mocks,
  );
  return { writes, settings, mocks };
}

/** Stands in for modules whose components and hooks a test does not look at. */
export const blank = new Proxy(
  {},
  { get: (_target, key) => (key === "__esModule" ? true : () => null) },
) as Record<string, unknown>;
