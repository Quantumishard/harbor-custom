// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import ts from "typescript";
import { matchesSettingsSearch } from "../src/views/settings/search-match.ts";

function indexedOptions() {
  const source = ts.createSourceFile(
    "nav.tsx",
    readFileSync(new URL("../src/views/settings/nav.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((entry) => entry.name.getText(source) === "SETTINGS_OPTIONS");
  assert.ok(declaration?.initializer && ts.isArrayLiteralExpression(declaration.initializer));
  return declaration.initializer.elements
    .filter(ts.isObjectLiteralExpression)
    .map((entry) =>
      Object.fromEntries(
        entry.properties
          .filter(ts.isPropertyAssignment)
          .map((property) => [
            property.name.getText(source),
            ts.isStringLiteral(property.initializer)
              ? property.initializer.text
              : ts.isArrayLiteralExpression(property.initializer)
                ? property.initializer.elements
                    .filter(ts.isStringLiteral)
                    .map((value) => value.text)
                : undefined,
          ]),
      ),
    );
}

test("poster friends and DM alert controls are searchable by labels and aliases and open the right section", () => {
  const options = indexedOptions();
  for (const fixture of [
    {
      label: "Friends’ ratings on posters",
      section: "library",
      tab: "cards",
      anchor: "Hover preview",
      queries: [
        "friends' ratings on posters",
        "friends ratings",
        "pfps on posters",
        "friend profile pictures",
        "تقييمات الأصدقاء على الملصقات",
      ],
    },
    {
      label: "Message preview toast",
      section: "dmNotifications",
      tab: undefined,
      anchor: "Direct message alerts",
      queries: ["Message preview toast", "DM preview toast", "message popup", "معاينة الرسائل"],
    },
    {
      label: "Message sound alert",
      section: "dmNotifications",
      tab: undefined,
      anchor: "Direct message alerts",
      queries: ["Message sound alert", "DM sound", "chat notification sound", "صوت الرسائل"],
    },
  ]) {
    const found = options.filter((option) => option.label === fixture.label);
    assert.equal(found.length, 1, fixture.label);
    const option = found[0];
    assert.equal(option.section, fixture.section);
    assert.equal(option.tab, fixture.tab);
    assert.equal(option.anchorTitle, fixture.anchor);
    for (const query of fixture.queries) {
      assert.equal(
        matchesSettingsSearch(
          query,
          [option.label as string, option.anchorTitle as string],
          (value) => value,
          option.keywords as string[],
        ),
        true,
        query,
      );
    }
  }
  const dmPanel = readFileSync(
    new URL("../src/views/settings/dm-notifications-panel.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(dmPanel.includes('title={t("Direct message alerts")}'));
  const cards = readFileSync(
    new URL("../src/views/settings/library-panel/cards-tab.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(cards.includes('<Section title={t("Hover preview")}>'));
});

test("the launch animation switch is found by its words and opens where the launch logo row does", async () => {
  const options = indexedOptions();
  const found = options.filter((option) => option.label === "artwork.launchAnimation");
  assert.equal(found.length, 1);
  // Both rows sit in StartupArtworkSettings, under the same Section.
  const launchLogo = options.find((option) => option.label === "artwork.launch");
  assert.ok(launchLogo);
  for (const key of ["section", "tab", "anchorTitle"]) {
    assert.equal(found[0][key], launchLogo[key], key);
  }
  const english = (await import("../src/lib/i18n/locales/en/custom-artwork.ts")).default as Record<
    string,
    string
  >;
  for (const query of ["launch animation", "boot animation", "startup animation", "sail in"]) {
    assert.equal(
      matchesSettingsSearch(
        query,
        [found[0].label as string, found[0].anchorTitle as string],
        (value) => english[value] ?? value,
        found[0].keywords as string[],
      ),
      true,
      query,
    );
  }
});

test("settings search matches translated labels without losing source-language matches", () => {
  const translations = new Map([
    ["Languages", "اللغات"],
    ["Account", "Conta"],
  ]);
  const translate = (value: string) => translations.get(value) ?? value;

  assert.equal(matchesSettingsSearch("اللغات", ["Languages"], translate), true);
  assert.equal(matchesSettingsSearch("conta", ["Account"], translate), true);
  assert.equal(matchesSettingsSearch("languages", ["Languages"], translate), true);
  assert.equal(matchesSettingsSearch("player", ["Languages"], translate), false);
});

test("settings search indexes open settings under Global", () => {
  const nav = readFileSync(new URL("../src/views/settings/nav.tsx", import.meta.url), "utf8");
  const entries = [
    ...nav.matchAll(
      /\{\s*label: "Open settings",\s*section: "hotkeys",\s*tab: "keys",\s*anchorTitle: "Global",\s*keywords: \[([^\]]+)\],?\s*\}/g,
    ),
  ];
  assert.equal(entries.length, 1, "exactly one Open settings search entry");
  assert.equal(entries[0][1], '"settings shortcut", "settings hotkey", "ctrl s", "preferences"');

  const focusAt = nav.indexOf('label: "Focus search"');
  const settingsAt = nav.indexOf('label: "Open settings"');
  const scaleAt = nav.indexOf('label: "Increase interface scale"');
  assert.equal(focusAt < settingsAt && settingsAt < scaleAt, true);
});

test("the player tooltip shortcuts switch is searchable and opens Shortcuts > Player", () => {
  const option = indexedOptions().find((o) => o.label === "Show player shortcuts in tooltips");
  assert.ok(option, "no search entry");
  assert.equal(option.section, "hotkeys");
  assert.equal(option.tab, "keys");
  assert.equal(option.anchorTitle, "Player");
  for (const query of ["tooltip", "shortcut hints", "hide shortcuts", "key hints"]) {
    assert.equal(
      matchesSettingsSearch(
        query,
        [option.label as string, option.anchorTitle as string],
        (value) => value,
        option.keywords as string[],
      ),
      true,
      query,
    );
  }
});
