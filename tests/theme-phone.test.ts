import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { paintOnlyCss, themeCodeForPhone } from "../src/lib/theme-phone.ts";
import { legibleAccent } from "../src/lib/theme.ts";

const dom = new JSDOM("");
Object.assign(globalThis, { document: dom.window.document, window: dom.window });
// jsdom only parses stylesheets in a document that has a window; browsers do it in any.
dom.window.document.implementation.createHTMLDocument = () => new JSDOM("").window.document;

test("a desktop theme keeps its paint and loses its layout on the phone", () => {
  const css = paintOnlyCss(`
    :root { --glow: 4px; padding-left: 90px; }
    .harbor-hero-stage { height: 92vh; border-radius: 20px; color: red; display: flex; }
    @media (min-width: 1px) { main { margin-left: 200px; background-color: black; } }
    @keyframes spin { to { transform: rotate(1turn); } }
  `);
  for (const kept of ["--glow", "border-radius", "color: red", "background-color", "@keyframes"])
    assert.ok(css.includes(kept), `${kept} is kept`);
  for (const gone of ["padding", "height", "display", "margin"])
    assert.ok(!css.includes(gone), `${gone} is dropped`);
});

test("a rule left with nothing to paint disappears", () => {
  assert.equal(paintOnlyCss("nav { position: fixed; inset: 0 }").trim(), "");
  assert.equal(paintOnlyCss("  "), "");
});

test("page backdrops and rules written for the phone keep their layout", () => {
  const css = paintOnlyCss(`
    body::before { content: ""; position: fixed; }
    .card::before { content: ""; position: absolute; }
    html[data-harbor-phone-layout] .card { padding: 4px; }
  `);
  assert.match(css, /body::before\s*\{[^}]*position: fixed/);
  assert.ok(!css.includes("absolute"));
  assert.ok(css.includes("padding: 4px"));
});

test("scripts and markup need to say they are meant for the phone", () => {
  assert.deepEqual(themeCodeForPhone({ css: "", js: "buildDock()", html: "<nav></nav>" }), {
    css: "",
    js: "",
    html: "",
  });
  const js = 'if (document.documentElement.hasAttribute("data-harbor-phone-layout")) greet();';
  assert.equal(themeCodeForPhone({ css: "", js, html: "" }).js, js);
});

test("a dark accent is lightened only as far as reading it needs", () => {
  const tokens = { "--color-canvas": "#000000", "--color-ink": "#ffffff" };
  assert.equal(legibleAccent({ ...tokens, "--color-accent": "#ff640a" }), undefined);
  assert.match(legibleAccent({ ...tokens, "--color-accent": "#58029f" }) ?? "", /^rgb\(/);
  assert.equal(legibleAccent({ ...tokens, "--color-accent": "oklch(0.7 0.1 60)" }), undefined);
});
