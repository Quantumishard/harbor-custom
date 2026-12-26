import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const STORE = "src/views/settings/theme-panel/custom-themes-section/community-store";
const MENUS = [
  { file: `${STORE}/notifications/notification-bell.tsx`, name: "measurePanel", gap: 8 },
  { file: `${STORE}/store-browse.tsx`, name: "measureMenu", gap: 6 },
];

for (const { file, name, gap } of MENUS)
  test(`${name}: a menu hangs from the edge next to its button, however short it is`, () =>
    withDomPage(async ({ document, window }) => {
      const measure = evaluateModule(
        file,
        quietImports({}),
        `${readFileSync(file, "utf8")}\nexport { ${name} as measure };`,
      ).measure;
      Object.assign(window, { innerHeight: 600, innerWidth: 1000 });
      Object.assign(globalThis, { getComputedStyle: window.getComputedStyle.bind(window) });
      const button = document.createElement("button");
      const at = (top: number) => {
        button.getBoundingClientRect = () =>
          ({ top, bottom: top + 40, left: 800, right: 840 }) as DOMRect;
        return measure(button);
      };

      const up = at(520);
      assert.equal(up.bottom, 600 - 520 + gap);
      assert.equal(up.top, undefined, "its real height decides where it begins");
      assert.ok(up.maxHeight <= 520 - gap, "it stays in the window");

      const down = at(20);
      assert.equal(down.top, 60 + gap);
      assert.equal(down.bottom, undefined);

      // A button that has left the window does not take its menu along.
      assert.ok(at(900).bottom >= 12);
      assert.ok(at(-300).top >= 12);

      // In a very low window it keeps a height one can read, and moves over the button for it.
      Object.assign(window, { innerHeight: 200 });
      const low = at(80);
      assert.ok(low.maxHeight >= 120 && low.top + low.maxHeight <= 200);
    }));
