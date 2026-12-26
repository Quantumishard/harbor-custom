import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

for (const event of [
  "harbor:addons-changed",
  "harbor:active-profile-changed",
  "harbor:nuvio-addons-changed",
  "harbor:account-provider-changed",
])
  test(`the open Catalogs page lists again after ${event}`, async () => {
    await withDomPage(async (page) => {
      const answers: Array<(names: string[]) => void> = [];
      const browse = evaluateModule(
        "src/lib/catalog-browse.ts",
        quietImports({
          "./addon-store": evaluateModule("src/lib/addon-store.ts", quietImports({})),
          "./streams/plugins": { subscribeExtensionCatalogues: () => () => {} },
        }),
      );
      const { Catalogs } = evaluateModule(
        "src/views/catalogs.tsx",
        quietImports({
          "@/lib/i18n": { useT: () => (text: string) => text },
          "@/lib/auth": { useAuth: () => ({ authKey: null }) },
          "@/lib/view": { useView: () => ({}), useScrollMemory() {} },
          "@/lib/settings": { useSettings: () => ({ settings: { hideContent: {} } }) },
          "@/lib/session-state": {
            useSessionState: (_: string, start: unknown) => [start, () => {}],
          },
          "@/lib/catalog-browse": {
            subscribeBrowseCatalogs: browse.subscribeBrowseCatalogs,
            listBrowseCatalogs: () =>
              new Promise((resolve) => {
                answers.push((names) => resolve(names.map((key) => ({ key, name: key }))));
              }),
          },
          "./catalogs/catalog-browser": {
            CatalogBrowser: ({ catalogs }: { catalogs: Array<{ key: string }> }) => (
              <output>{catalogs.map((c) => c.key).join(" ")}</output>
            ),
          },
          "./catalogs/use-catalog-list": {
            useCatalogList: () => ({
              types: [],
              addons: [],
              filtered: [],
              pinnedCats: [],
              pinnedSet: new Set(),
              hiddenSet: new Set(),
              groups: [],
            }),
          },
        }),
      );
      const shown = () => page.document.querySelector("output")?.textContent;
      const say = () =>
        page.act(() => void page.window.dispatchEvent(new page.window.Event(event)));

      await page.render(<Catalogs />);
      await page.act(() => answers[0](["old"]));
      assert.equal(shown(), "old");
      await say();
      await say();
      assert.equal(answers.length, 3);
      await page.act(() => answers[2](["new"]));
      await page.act(() => answers[1](["late"]));
      assert.equal(shown(), "new", "an older answer does not replace a newer one");

      await page.render(<p />);
      await say();
      assert.equal(answers.length, 3, "a page that is gone does not ask");
    });
  });
