import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";

// With the dock effect on, the track of a row reaches 56 pixels over what stands above and below it, so
// that its cards can grow. The track has no layer of its own, so the heading above and the "Retry" below
// lie over it in any layer above 0. Otherwise their buttons take no click there.
test("what stands above and below a row on Games lies over the room the row keeps for its cards", () => {
  const css = readFileSync("src/views/games/games.css", "utf8").replace(/@import[^;]+;/g, "");
  const { window } = new JSDOM(
    `<style>${css}</style><div class="games-view"><div class="games-section-heading"></div><div class="games-inline-status"></div></div>`,
  );
  for (const part of [".games-section-heading", ".games-inline-status"]) {
    const style = window.getComputedStyle(window.document.querySelector(part)!);
    assert.equal(style.position, "relative", part);
    assert.ok(Number(style.zIndex) > 0, `${part}: ${style.zIndex}`);
  }
});
