import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { cssRules } from "./helpers/css-rules.ts";

test("a field of the TV view that draws its own frame gets no second one inside it", () => {
  const selectors = cssRules(readFileSync("src/index.css", "utf8"))
    .filter((rule) => /outline:\s*2px solid var\(--color-accent\) !important/.test(rule.body))
    .flatMap((rule) => rule.selectors)
    .filter((selector) => selector.includes("textarea"))
    .map((selector) => selector.replace(":focus-visible", ""));
  assert.ok(selectors.length > 0);
  const { document } = new JSDOM(
    '<html data-input-modality="keys"><input id="own" data-tv-text-auto><input id="plain"><button id="button">',
  ).window;
  const framed = (id: string) =>
    selectors.some((selector) => document.getElementById(id)!.matches(selector));
  assert.equal(framed("own"), false);
  assert.equal(framed("plain"), true);
  assert.equal(framed("button"), true);
});
