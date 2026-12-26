import assert from "node:assert/strict";
import test from "node:test";
import type { ReactNode } from "react";
import "./_localstorage-stub.ts";
import * as theme from "../src/lib/theme.ts";
import * as shape from "../src/themes/harbor/row-shape.ts";
import * as paired from "../src/views/settings/paired-navigation.ts";
import * as search from "../src/views/settings/search-match.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const children = (props: { children: ReactNode }) => props.children;
const i18n = { useT: () => (key: string) => key };

test("only Harbor posters omit the overlay controls and previews", async () => {
  const settings = {
    theme: { preset: "harbor" },
    rowCardStyle: "tv",
    cardAwardDisplay: "tabs",
    top10Ribbon: true,
    tvCardOptions: { cardAwardDisplay: "tabs" },
  };
  const patches: unknown[] = [];
  const imports = quietImports({
    "@/lib/settings": {
      useSettings: () => ({ settings, update: (p: unknown) => patches.push(p) }),
    },
    "@/lib/profiles": { useActiveProfileIsKid: () => false },
    "@/lib/i18n": i18n,
    "./row-shape": shape,
    "../shared": {
      Section: children,
      settingsAnchor: () => "",
      ToggleRow: ({ label, value, onChange }) => (
        <button data-key={label} onClick={() => onChange(!value)} />
      ),
      Segmented: ({ options, onChange }) =>
        options.map(({ value }) => (
          <button key={value} data-option={value} onClick={() => onChange(value)} />
        )),
    },
    "../card-overlay-preview": { CardOverlayPreview: () => <i /> },
    "../card-badges-panel": {
      CardScoresPreview: () => <i />,
      CardBadgesPanel: () => <b />,
      WatchlistControl: () => <em />,
    },
  });
  imports["../kit"] = {
    SettingsWorkbench: evaluateModule("src/views/settings/kit.tsx", imports).SettingsWorkbench,
    SettingRow: children,
    Nested: children,
  };
  imports["@/themes/harbor/use-harbor-rows"] = evaluateModule(
    "src/themes/harbor/use-harbor-rows.ts",
    imports,
  );
  const { CardsTab } = evaluateModule("src/views/settings/library-panel/cards-tab.tsx", imports);
  await withDomPage(async ({ document, render, act }) => {
    const controls = () =>
      document.querySelectorAll('i, b, [data-option="tabs"], [data-key="Top 10 ribbon"]').length;
    await render(<CardsTab />);
    assert.equal(controls(), 5);
    await act(() => document.querySelector<HTMLButtonElement>('[data-option="poster"]')!.click());
    assert.equal(controls(), 0);
    assert.equal(document.querySelector(".hset-workbench-preview"), null);
    assert.ok(document.querySelector("em"));
    await act(() => document.querySelector<HTMLButtonElement>('[data-key="Awards"]')!.click());
    assert.deepEqual(patches, [{ cardAwardDisplay: "none" }]);
    settings.theme.preset = "cool-grey";
    await render(<CardsTab />);
    assert.equal(controls(), 5);
    assert.ok(document.querySelector('[data-option="above"]'));
  });
});

test("settings search skips the overlay rows when opening Harbor posters", async () => {
  let harbor = true;
  const { useNavSearch } = evaluateModule(
    "src/views/settings/nav.tsx",
    quietImports({
      "@/lib/i18n": i18n,
      "@/lib/features/install": { useInstallFeatures: () => ({}) },
      "@/themes/harbor/use-harbor-rows": { useHarborRows: () => harbor },
      "./paired-navigation": paired,
      "./search-match": search,
    }),
  );
  function Results({ query }: { query: string }) {
    const { optionMatches } = useNavSearch(query);
    return optionMatches.some((o: { label: string }) => o.label.toLowerCase() === query) ? (
      <output />
    ) : null;
  }
  await withDomPage(async ({ document, render }) => {
    const rows = ["top 10 ribbon", "ribbon corner", "award tab position", "max scores per card"];
    for (const query of rows) {
      harbor = true;
      await render(<Results query={query} />);
      assert.ok(!document.querySelector("output"), query);
      harbor = false;
      await render(<Results query={query} />);
      assert.ok(document.querySelector("output"), query);
    }
  });
});

test("typography shows the applied pair and keeps the saved pair when clearing a custom font", async () => {
  const settings = { theme: { ...theme.DEFAULT_THEME, preset: "harbor" } };
  let tab: (id: string) => void;
  const imports = quietImports({
    "@/lib/theme": theme,
    "@/lib/settings": {
      useSettings: () => ({ settings, update: (patch: object) => Object.assign(settings, patch) }),
    },
    "@/lib/i18n": i18n,
    "@/lib/custom-themes": { getCustomThemes: () => [], subscribeCustomThemes: () => () => {} },
    "./shared": { Section: children },
    "./sub-tabs": { useSubTabs: (_tabs, _active, change) => (tab = change) },
    "./theme-panel/theme-editor-store": { subscribeThemeEditorRequest: () => () => {} },
    "./theme-panel/library-open-store": {
      useThemeLibraryOpen: () => false,
      requestThemeLibraryClose: () => {},
      consumeThemeLibraryRequest: () => null,
      subscribeThemeLibraryRequest: () => () => {},
    },
    "../icons": { Check: () => <i /> },
  });
  imports["./theme-panel/font-grid"] = evaluateModule(
    "src/views/settings/theme-panel/font-grid.tsx",
    imports,
  );
  const { ThemePanel } = evaluateModule("src/views/settings/theme-panel.tsx", imports);
  await withDomPage(async ({ document, render, act }) => {
    await render(<ThemePanel />);
    await act(() => tab("type"));
    const selected = () => document.querySelector("i")?.closest("button");
    assert.equal(document.querySelectorAll("button").length, 1);
    assert.ok(selected()?.textContent?.includes(theme.FONT_PAIRS["inter-tight"].name));
    settings.theme.customFontId = "upload";
    await render(<ThemePanel />);
    assert.equal(selected(), undefined);
    await act(() => document.querySelector("button")!.click());
    assert.equal(settings.theme.customFontId, null);
    settings.theme.preset = "cool-grey";
    await render(<ThemePanel />);
    assert.equal(document.querySelectorAll("button").length, Object.keys(theme.FONT_PAIRS).length);
    assert.ok(
      selected()?.textContent?.includes(theme.FONT_PAIRS[theme.DEFAULT_THEME.fontPair].name),
    );
  });
});
