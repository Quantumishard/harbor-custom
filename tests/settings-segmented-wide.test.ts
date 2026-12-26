import assert from "node:assert/strict";
import test from "node:test";
import { segmentedWide } from "@/views/settings/segmented-wide";

// Four choices of made-up words with this many signs in all, spread as evenly as they go.
function four(sign: string, signs: number): string[] {
  return [0, 1, 2, 3].map((i) => sign.repeat(Math.floor((signs + i) / 4)));
}

test("no choices need no room", () => {
  assert.equal(segmentedWide([]), false);
});

// Beside its label a control has 320px. In a browser, four choices of 11 Latin letters and
// digits came to 253px, and Spanish words of 19 letters for the same row to 322px.
test("four choices in Latin letters fit beside the label up to 16 letters", () => {
  assert.equal(segmentedWide(four("a", 16)), false);
  assert.equal(segmentedWide(four("a", 17)), true);
});

// A sign of these scripts is about half again as wide as a Latin letter.
for (const [script, sign] of [
  ["kana", "あ"],
  ["Han", "半"],
  ["Hangul", "뉴"],
  ["full-width forms", "Ａ"],
] as const) {
  test(`four choices in ${script} fit beside the label up to 11 signs`, () => {
    assert.equal(segmentedWide(four(sign, 11)), false);
    assert.equal(segmentedWide(four(sign, 12)), true);
  });
}

test("more choices leave less room for their words", () => {
  const words = ["aaaa", "aaaa", "aaaa"];
  assert.equal(segmentedWide(words), false);
  assert.equal(segmentedWide([...words, "a", "a", "a"]), true);
});
