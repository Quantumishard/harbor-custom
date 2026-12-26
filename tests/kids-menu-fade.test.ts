import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cssRules } from "./helpers/css-rules.ts";

test("on the Kids page the menu fades out in its own colour, not in the page's", () => {
  const menu = new Map(
    cssRules(readFileSync("src/index.css", "utf8"))
      .filter((rule) => rule.selectors.includes('[data-kids="on"] [data-harbor-sidebar]'))
      .flatMap((rule) => rule.body.split(";"))
      .map((line) => line.split(":").map((part) => part.trim()) as [string, string]),
  );
  // The fades at both ends of the menu's list are drawn with the canvas colour (src/chrome/sidebar.tsx).
  assert.ok(menu.get("background-color"));
  assert.equal(menu.get("--color-canvas"), menu.get("background-color"));
});
