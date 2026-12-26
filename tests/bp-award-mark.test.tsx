import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { AWARD_CATALOG } from "../src/lib/awards-catalog";
import { BpAwardMark } from "../src/views/big-picture/bp-award-mark";

test("the awards row shares the laurel and every default mark is packaged", () => {
  const awards = Object.values(AWARD_CATALOG);
  const row = JSDOM.fragment(
    renderToStaticMarkup(
      <>
        {awards.map(({ type }) => (
          <BpAwardMark key={type} type={type} size="100px" />
        ))}
      </>,
    ),
  );
  const icons = row.querySelectorAll("img");
  assert.equal(icons.length, awards.length);
  for (const icon of icons) {
    const path = icon.getAttribute("src");
    assert.ok(path && existsSync(new URL(`../public${path}`, import.meta.url)), path ?? "missing");
  }
  assert.equal(row.querySelectorAll(".award-laurel").length, awards.length);
  assert.ok(row.querySelectorAll("*").length < awards.length * 10);
});
