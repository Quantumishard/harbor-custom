import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { BP_TOKENS } from "../src/views/big-picture/bp-tokens.ts";
import { cssLength, cssRules, cssValue } from "./helpers/css-rules.ts";

const rules = cssRules(BP_TOKENS);

// Screens as the TV view sees them, and how far the chosen poster of a row reaches below the hero
// there, measured in the page. 1280x720 is a 1080p laptop at 150 percent or a 4K panel at 300.
const SCREENS: [width: number, height: number, posterEnds: number][] = [
  [1067, 667, 317],
  [1280, 720, 317.1],
  [1366, 768, 319.6],
  [1440, 900, 349],
  [1536, 864, 365],
  [1600, 900, 380.4],
  [1707, 960, 401.5],
  [1920, 1080, 409.5],
  [2560, 1440, 422.9],
  [3840, 2160, 428],
];

function heroOf(page: "home" | "page", root = "") {
  const { document } = new JSDOM(
    `<div data-bp-root ${root}><div data-bp-${page}-hero><div data-bp-hero-box><img data-bp-hero-logo>`,
  ).window;
  const box = document.querySelector("[data-bp-hero-box]")!;
  return { box, root: document.querySelector("[data-bp-root]")!, logo: box.firstElementChild! };
}

for (const page of ["home", "page"] as const) {
  const where = page === "home" ? "Home" : "Movies and Shows";

  test(`in the TV view the first row of ${where} ends above the key hints`, () => {
    const { box, root } = heroOf(page);
    for (const [width, height, posterEnds] of SCREENS) {
      const size = [width, height] as const;
      const heroEnds =
        cssLength(rules, root, "--bp-page-top", size) + cssLength(rules, box, "height", size);
      const hints = height - cssLength(rules, root, "--bp-hint-h", size);
      const free = hints - (heroEnds + posterEnds);
      assert.ok(
        free >= 5,
        `${width}x${height}: ${free.toFixed(1)}px between a poster and the hints`,
      );
    }
  });

  test(`the hero of ${where} keeps the room its words need, also in the smallest window`, () => {
    const { box, logo } = heroOf(page);
    const below = 140; // the facts, two lines of overview and the space around them
    for (const [width, height] of [...SCREENS, [960, 600]]) {
      const room = cssLength(rules, box, "height", [width, height]);
      const drawn = cssLength(rules, logo, "max-height", [width, height]);
      assert.ok(drawn >= 60, `${width}x${height}: a logo of ${drawn}px`);
      assert.ok(drawn + below <= room, `${width}x${height}: ${drawn + below}px in ${room}px`);
    }
  });
}

test("a television keeps the hero of its own", () => {
  const { box, logo } = heroOf("home", "data-bp-tv");
  assert.equal(cssValue(rules, box, "height"), undefined);
  // Its logo has the size of the television's own rule, not the one that follows the hero.
  assert.equal(cssValue(rules, logo, "max-height"), "clamp(104px, 16.2vh, 188px)");
});
