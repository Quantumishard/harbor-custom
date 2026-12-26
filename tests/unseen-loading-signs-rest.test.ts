import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { cssRules, cssValue } from "./helpers/css-rules.ts";

const games = cssRules(
  ["games-loading", "games-editorial"]
    .map((name) => readFileSync(`src/views/games/${name}.css`, "utf8"))
    .join("\n"),
);
const music = cssRules(readFileSync("src/views/music/music-home.css", "utf8"));

/** What the sheets say about the element with the id "it": does its animation run or rest? */
function runs(rules: ReturnType<typeof cssRules>, html: string): string {
  const it = new JSDOM(html).window.document.getElementById("it")!;
  return cssValue(rules, it, "animation-play-state") ?? "running";
}

test("the loading boxes of a Games section rest until the section is shown", () => {
  const box = (section: string) =>
    runs(games, `<section ${section}><span id="it" class="games-skeleton"></span></section>`);
  assert.equal(box(`data-game-reveal="true"`), "paused");
  assert.equal(box(`data-game-reveal="true" data-revealed="true"`), "running");
  assert.equal(box(""), "running");
});

test("the wheel of the sound button on Music rests while another sign is shown", () => {
  const wheel = (button: string, sign: string) =>
    runs(
      music,
      `<button class="music-hero-sound" ${button}><span class="music-hero-sound-glyph" ${sign}><svg id="it" class="animate-spin"></svg></span></button>`,
    );
  assert.equal(wheel("data-show", "data-on"), "running");
  assert.equal(wheel("data-show", ""), "paused");
  assert.equal(wheel("", "data-on"), "paused");
});
