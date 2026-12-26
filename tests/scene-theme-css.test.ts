import test from "node:test";
import assert from "node:assert/strict";
import { paletteRules, sceneRadius } from "../src/lib/scene/theme-css";

test("fixed theme gradients animate independently of the WebGL card tree", () => {
  const check = (...rules: unknown[]) => paletteRules(rules as unknown as CSSRuleList);
  const style = (names: string[]) => ({
    length: names.length,
    item: (index: number) => names[index],
  });
  const layer = {
    selectorText: "body::after, #root::before",
    style: {
      ...style(["position", "pointer-events", "background-image", "animation-name", "opacity"]),
      position: "fixed",
      pointerEvents: "none",
      animationName: "theme-glow",
    },
  };
  const motion = {
    type: 7,
    name: "theme-glow",
    cssRules: [{ style: style(["transform", "opacity"]) }],
  };
  assert.ok(check(layer, { type: 4, cssRules: [motion] }));
  assert.equal(check({ ...motion, name: "fade-in" }), false);
  assert.equal(check({ ...motion, cssRules: [{ style: style(["width"]) }] }), false);
  assert.equal(check({ ...layer, selectorText: "body::after, button::before" }), false);
  for (const change of [
    { pointerEvents: "auto" },
    { position: "static" },
    { animationName: "spin" },
    style(["filter"]),
  ]) {
    assert.equal(check({ ...layer, style: { ...layer.style, ...change } }), false);
  }
});

test("responsive effects inherit only fixed, click-through layers in the same cascade", () => {
  const rule = (selectorText: string, values: Record<string, string>) => ({
    selectorText,
    style: {
      ...values,
      length: Object.keys(values).length,
      item: (i: number) => Object.keys(values)[i].replace("pointerEvents", "pointer-events"),
    },
  });
  const check = (...rules: unknown[]) => paletteRules(rules as unknown as CSSRuleList);
  const media = (...cssRules: unknown[]) => ({ type: 4, cssRules });
  const layer = rule("body::after, #root::before", { position: "fixed", pointerEvents: "none" });
  const dim = rule("body::after", { opacity: "0.5" });
  const still = rule("#root::before", { animation: "none" });
  assert.ok(check(layer, media(dim, media(still))));
  assert.ok(check(media(dim, layer)));
  assert.ok(check(dim, layer));
  assert.ok(!check(media(layer), dim));
  assert.ok(!check(media(layer), media(still)));
  assert.ok(!check(layer, media(rule("body::before", { opacity: "0.2" }))));
  assert.ok(!check(layer, media(rule("body::after", { pointerEvents: "auto" }))));
  assert.ok(!check(layer, media(rule("body::after", { position: "static" }))));
  assert.ok(!check(layer, media(rule("body::after", { filter: "blur(1px)" }))));
  assert.ok(
    !check(
      rule('[data-theme-mode="dark"] body::after', {
        position: "fixed",
        pointerEvents: "none",
      }),
      dim,
    ),
  );
});

test("Harbor theme attributes scope a palette without changing the translated layout", () => {
  const accepts = (selectorText: string) =>
    paletteRules([
      { selectorText, style: { length: 1, item: () => "--color-accent" } },
    ] as unknown as CSSRuleList);
  for (const scope of [
    'html[data-theme-mode="dark"]',
    ':root[data-theme-mode="light"] body',
    '[data-theme-layout="midnight"] [data-bp-root]',
    'html[data-theme-card="flat"][data-theme-bokeh="off"] #root',
    '[data-theme-button="glass"], :root',
    'html[data-theme-primary="black"] [data-bp-root]',
  ])
    assert.ok(accepts(scope), scope);
  for (const scope of [
    'html[data-theme-mode="dark"] button',
    'html[data-theme-mode="light"] [data-bp-root] .card',
    '[data-theme-mode="dark"]:hover',
    'button[data-theme-layout="midnight"]',
    '[data-theme-other="light"]',
    'html[data-theme-mode="dark"] + body',
  ])
    assert.equal(accepts(scope), false, scope);
});

test("inherited theme palettes work on scene surfaces, structural overrides need DOM layout", () => {
  function rule(selectorText: string, ...names: string[]) {
    return { selectorText, style: { length: names.length, item: (index: number) => names[index] } };
  }
  const allowed = rule(":root, body", "--color-canvas", "--color-ink");
  const check = (...rules: unknown[]) => paletteRules(rules as unknown as CSSRuleList);
  assert.equal(check(allowed, rule("[data-bp-root]", "--bp-panel-2")), true);
  assert.ok(check(allowed, rule("html", "--palette-coral", "--theme-hero-text")));
  assert.equal(check(allowed, rule("button", "--color-ink")), false);
  assert.equal(check({ ...allowed, cssRules: [rule("button", "display")] }), false);
  assert.equal(check(allowed, rule("html", "--bp-row-gap")), false);
  assert.equal(check(allowed, rule("body", "--color-ink", "display")), false);
  assert.equal(check(allowed, { media: "screen" }), false);
});

test("the scene accepts responsive theme palettes, type and corner tokens without accepting layout rules", () => {
  const style = (key: string) => ({
    selectorText: ":root",
    style: { length: 1, item: () => key, getPropertyValue: () => "1em" },
  });
  const check = (...rules: unknown[]) => paletteRules(rules as unknown as CSSRuleList);
  const palette = [
    style("--font-display"),
    style("--font-sans"),
    style("--bp-r-xs"),
    style("--bp-primary"),
    style("--bp-on-primary"),
    style("--bp-button-radius"),
    style("--theme-primary"),
    style("--theme-on-primary"),
    style("--theme-radius-scale"),
    style("--theme-edge"),
    style("--poster-radius"),
    style("--bp-track-gap"),
    style("--bp-row-gap"),
  ];
  assert.ok(check(...palette));
  assert.ok(check({ type: 4, cssRules: [{ type: 12, cssRules: palette }] }));
  assert.equal(check({ type: 4, cssRules: [style("position")] }), false);
  assert.equal(check({ type: 7, cssRules: palette }), false);
  assert.equal(sceneRadius("0px", 18, 16), 0);
  assert.equal(sceneRadius(".75em", 20, 16), 15);
  assert.equal(sceneRadius("1.25rem", 20, 16), 20);
  assert.equal(sceneRadius(" 10px ", 20, 16), 10);
  assert.equal(sceneRadius("-1px", 20, 16), undefined);
  assert.equal(sceneRadius("30%", 20, 16), undefined);
});

test("responsive scene gaps and corners require supported CSS lengths with no unresolved variables", (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "CSS");
  t.after(() => {
    if (before) Object.defineProperty(globalThis, "CSS", before);
    else Reflect.deleteProperty(globalThis, "CSS");
  });
  Object.defineProperty(globalThis, "CSS", {
    configurable: true,
    value: {
      supports: (name: string, value: string) =>
        name === "column-gap" && !value.includes("invalid"),
    },
  });
  for (const key of ["--bp-track-gap", "--bp-r-xs", "--poster-radius"]) {
    const check = (value: string) =>
      paletteRules([
        {
          selectorText: ":root",
          style: { length: 1, item: () => key, getPropertyValue: () => value },
        },
      ] as unknown as CSSRuleList);
    assert.ok(check("clamp(10px, 1.9vw, 24px)"));
    assert.ok(check("calc(1rem + 2px)"));
    assert.ok(check("1.5vmin"));
    assert.equal(check("calc(40% - 10px)"), false);
    assert.equal(check("max(2px, var(--unknown))"), false);
    assert.equal(check("calc(invalid)"), false);
  }
});
