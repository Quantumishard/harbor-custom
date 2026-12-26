import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";

test("in a child's profile the suggestions on Games fade out beside their cards too", () => {
  const css = (file: string) => readFileSync(file, "utf8").replace(/@import[^;]+;/g, "");
  const kidsRule = /\[data-kids="on"\] \.harbor-row-track \{[^}]+\}/.exec(css("src/index.css"))![0];
  const { window } = new JSDOM(
    `<style>${kidsRule}</style><style>${css("src/views/games/game-explore-polish.css")}</style>
     <main><section class="games-recommendations"><div class="harbor-row-track"></div></section></main>`,
  );
  const { document } = window;
  const room = () => {
    const style = window.getComputedStyle(document.querySelector(".harbor-row-track")!);
    return ["padding-inline", "margin-inline", "scroll-padding-inline"].map((name) =>
      style.getPropertyValue(name).replace(/^0px$/, "0"),
    );
  };
  assert.deepEqual(room(), ["0", "0", "0"], "elsewhere the row keeps no room");
  document.querySelector("main")!.dataset.kids = "on";
  assert.deepEqual(room(), ["24px", "-24px", "24px"]);
});
