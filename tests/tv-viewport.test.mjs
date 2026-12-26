import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const viewport = (html) => /<meta\s+name="viewport"\s+content="([^"]*)"/.exec(html)?.[1];

test("no TV page lets Android zoom into a text field, since a remote cannot zoom back out", () => {
  const swap = /\.replace\(\s*"(width=device-width[^"]*)",\s*"(width=1920[^"]*)",?\s*\)/.exec(
    read("vite.config.ts"),
  );
  assert.ok(swap, "the Android TV build sets its own canvas in vite.config.ts");
  const built = viewport(read("index.html").replace(swap[1], swap[2]));
  assert.match(built, /width=1920/);
  assert.match(built, /user-scalable=no/);
  assert.match(viewport(read("index-tv.html")), /user-scalable=no/);
});
