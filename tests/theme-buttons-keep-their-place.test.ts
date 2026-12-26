import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cssRules } from "./helpers/css-rules.ts";
import { withDomPage } from "./helpers/module-dom.ts";

const rules = cssRules(readFileSync(new URL("../src/index.css", import.meta.url), "utf8"));

// Rules in index.css win over Tailwind's classes, which stand in a layer.
test("no button style moves the buttons that a page puts in a place", () =>
  withDomPage(async ({ document }) => {
    document.body.innerHTML = '<button class="absolute end-3 top-3">x</button>';
    const button = document.querySelector("button")!;
    for (const style of ["flat", "glossy", "minui", "crunch", "noir"]) {
      document.documentElement.dataset.themeButton = style;
      const moving = rules
        .filter(({ body }) => /(?:^|[;\s])position:/.test(body))
        .flatMap(({ selectors }) => selectors)
        .filter((selector) => selector.includes("theme-button") && button.matches(selector));
      assert.deepEqual(moving, [], style);
    }
  }));
