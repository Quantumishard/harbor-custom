import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom.ts";

const imports = (known: Record<string, unknown> = {}) =>
  quietImports({ "@/lib/i18n": { useT: () => (text: string) => text }, ...known });
const inside = (file: string, name: string) =>
  evaluateModule(file, imports(), `${readFileSync(file, "utf8")}\nexport { ${name} as Part };`)
    .Part;

/** The buttons the Tab key stops at, by their label or their words. */
const stops = ({ document }: DomPage) =>
  [...document.querySelectorAll<HTMLElement>("button")]
    .filter((button) => button.tabIndex >= 0 && !button.closest("[inert]"))
    .map((button) => button.getAttribute("aria-label") ?? button.textContent);

/** A line of 1000 pixels in a place for 400, moved to `left`. */
const measured = (page: DomPage, left: number) => {
  Object.defineProperties(page.window.HTMLElement.prototype, {
    scrollWidth: { configurable: true, get: () => 1000 },
    clientWidth: { configurable: true, get: () => 400 },
    scrollLeft: { configurable: true, get: () => left, set: () => {} },
  });
  Object.assign(globalThis, {
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
};

for (const [where, left, arrows] of [
  ["start", 0, ["Scroll awards right"]],
  ["middle", 300, ["Scroll awards left", "Scroll awards right"]],
  ["end", 600, ["Scroll awards left"]],
] as const)
  test(`the awards of a person at their ${where}: only an arrow one sees takes the Tab key`, () =>
    withDomPage(async (page) => {
      measured(page, left);
      const { AwardLaurelStrip } = evaluateModule(
        "src/views/person/award-laurel-strip.tsx",
        imports(),
      );
      await page.render(<AwardLaurelStrip chips={[]} onOpen={() => {}} />);
      assert.deepEqual(stops(page), arrows);
    }));

test("the arrows over the filters of a service are there for the mouse alone", () =>
  withDomPage(async (page) => {
    // They come in sight under the mouse only, and the Tab key reaches every filter without them.
    const Arrow = inside("src/views/service.tsx", "ScrollArrow");
    for (const visible of [true, false]) {
      await page.render(<Arrow side="left" visible={visible} onClick={() => {}} />);
      assert.deepEqual(stops(page), []);
    }
  }));

test("the closed detail of an error keeps its button to itself", () =>
  withDomPage(async (page) => {
    Object.assign(globalThis, { __APP_VERSION__: "" });
    const Detail = inside("src/components/error-view.tsx", "TechnicalDetail");
    await page.render(<Detail content="a line" />);
    assert.deepEqual(stops(page), ["Technical detail"]);
    await page.act(() => page.document.querySelector("button")!.click());
    assert.deepEqual(stops(page), ["Technical detail", "Copy to clipboard"]);
  }));
