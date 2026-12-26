import test from "node:test";
import assert from "node:assert/strict";
import postcss from "postcss";
import { withoutRepeatedPhrases } from "../scripts/lean-english.mjs";
import { collectKeyframes, withoutKeyframes } from "../scripts/shared-keyframes.mjs";
import { deferGameRules, stylesheetPicker } from "../scripts/older-browser-styles.mjs";

const spin = "@keyframes spin { to { rotate: 1turn } }";

test("English leaves out a phrase that says what its key already says", () => {
  assert.deepEqual(
    withoutRepeatedPhrases({
      Play: "Play",
      "nav.home": "Home",
      "{n} films#one": "{n} film",
      Search: "Search",
      "nav.search": "Search",
    }),
    { "nav.home": "Home", "{n} films#one": "{n} film", Search: "Search", "nav.search": "Search" },
    "a text two keys share stays, since looking a key up by its text takes the first",
  );
});

test("a page's animations move to the first stylesheet, wherever they are written", () => {
  const nested =
    "@media (prefers-reduced-motion: reduce) {\n  @keyframes fade {\n    to {\n      opacity: 0 } } }";
  const shared = collectKeyframes([spin + ".a { color: red }", nested]);
  assert.deepEqual([...shared.keys()], ["spin", "fade"]);
  assert.equal(withoutKeyframes(spin + ".a { color: red }", shared).trim(), ".a { color: red }");
  assert.equal(withoutKeyframes(nested, shared), "", "nor does its empty media query stay");
  assert.equal(withoutKeyframes(".a { color: red }", shared), null);
});

test("a name two pages use for different animations stays with each page", () => {
  const other = "@keyframes spin { to { opacity: 0 } }";
  const shared = collectKeyframes([spin, other, spin]);
  assert.equal(shared.size, 0);
  assert.equal(withoutKeyframes(other, shared), null);
});

test("both TV stylesheets start without Games and name the complete one", () => {
  const html = stylesheetPicker(
    { startup: "a/start-x.css", full: "a/x.css" },
    { startup: "a/older-x.css", full: "a/older-full-x.css" },
  );
  assert.match(html, /m\?'<link [^>]*start-x\.css" data-games-styles="a\/x\.css">'/);
  assert.match(html, /:'<link [^>]*older-x\.css" data-games-styles="a\/older-full-x\.css">'/);
  const root = postcss.parse(".games-feed span { color: red } .card { color: blue }");
  deferGameRules(root);
  assert.equal(root.toString().trim(), ".card { color: blue }");
});
