// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { cssRules, cssValue, selectorWeight } from "./helpers/css-rules.ts";
import { withDomPage } from "./helpers/module-dom.ts";

test("selectors weigh what the standard says", () => {
  // The first ten are the examples of W3C's Selectors Level 4, part 17.
  const examples: [string, number][] = [
    ["*", 0],
    ["li", 1],
    ["ul li", 2],
    ["ul ol+li", 3],
    ["h1 + *[rel=up]", 101],
    ["ul ol li.red", 103],
    ["li.red.level", 201],
    ["#x34y", 10_000],
    ["#s12:not(foo)", 10_001],
    [".foo :is(.bar, #baz)", 10_100],
    [":where(#a, .b) p", 1],
    ["a:hover::before", 102],
    ['html[data-a="x, y)"]:not([data-b="true"]) :is(.p, .p *).q', 401],
    [".a:not(:is(.b .c, d))", 300],
  ];
  for (const [selector, weight] of examples) {
    assert.equal(selectorWeight(selector), weight, selector);
  }
});

test("a sheet says what its strongest rule says, and of equals the last one", async () => {
  const rules = cssRules(`
    .card .name { color: red; --size: 1px }
    .name { color: blue; background-color: gray }
    p { color: green }
    .name { background-color: white }
    .other { color: black }
  `);
  await withDomPage(async ({ document }) => {
    document.body.innerHTML = '<div class="card"><p class="name"></p></div>';
    const name = document.querySelector("p")!;
    assert.equal(cssValue(rules, name, "color"), "red");
    assert.equal(cssValue(rules, name, "background-color"), "white");
    assert.equal(cssValue(rules, name, "size"), undefined);
    assert.equal(cssValue(rules, document.querySelector("div")!, "color"), undefined);
  });
});
