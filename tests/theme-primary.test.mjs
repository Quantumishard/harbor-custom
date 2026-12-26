import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import postcss from "postcss";
import { convertColors } from "../scripts/older-browser-styles.mjs";
import { applyTheme, DEFAULT_THEME, getTrayThemes } from "../src/lib/theme.ts";
import { contrastRatio } from "../src/lib/tray-menu-state.ts";

function rgb(color) {
  const value = convertColors(color);
  const hex = value.startsWith("#") ? value.slice(1) : null;
  const [r, g, b] = hex
    ? (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)).map((c) => parseInt(c, 16))
    : value.match(/[\d.]+/g).map(Number);
  return { r, g, b };
}

test("TV and compact hero primary colors meet 4.5:1 for every bundled palette", (t) => {
  const before = globalThis.document;
  t.after(() => {
    globalThis.document = before;
  });
  const { document } = new JSDOM().window;
  globalThis.document = document;
  const root = document.documentElement;
  const css = postcss.parse(readFileSync(new URL("../src/index.css", import.meta.url), "utf8"));
  const rules = [];
  css.walkRules(/data-theme-primary/, (rule) => rules.push(rule));
  const check = (bg, fg, id) => {
    const ratio = contrastRatio(rgb(bg), rgb(fg));
    assert.ok(ratio >= 4.5, id + " contrast " + ratio);
  };
  for (const { id } of [...getTrayThemes(), { id: DEFAULT_THEME.preset }]) {
    applyTheme({ ...DEFAULT_THEME, preset: id });
    const vars = {};
    for (const rule of rules) {
      if (root.matches(rule.selector)) rule.walkDecls((d) => (vars[d.prop] = d.value));
    }
    const token = (key) => root.style.getPropertyValue(key);
    check(token("--color-canvas"), token("--color-ink"), id + " focused");
    // Harbor's two own looks keep a white button.
    if (id === "harbor" || id === "cool-grey") {
      assert.equal(vars["--theme-primary"], undefined);
      check("#fff", "#161616", id);
      check(token("--color-raised"), token("--color-ink"), id);
    } else {
      assert.equal(vars["--theme-primary"], "var(--color-accent)");
      check(token("--color-accent"), vars["--theme-on-primary"], id);
    }
  }
});
