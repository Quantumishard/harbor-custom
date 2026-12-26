// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import { JSDOM } from "jsdom";
import "./_localstorage-stub.ts";
import { parseThemeJson } from "../src/lib/custom-themes.ts";
import {
  applyTheme,
  DEFAULT_CUSTOM_COLORS,
  DEFAULT_THEME,
  FONT_PAIRS,
  getThemeById,
  getTrayThemes,
  isKnownPreset,
  resolveTokens,
  THEME_PRESETS,
} from "../src/lib/theme.ts";

// What stays true whether or not harbor is the default theme.

const HARBOR_TOKENS = {
  "--color-canvas": "#060607",
  "--color-surface": "#0d0d0f",
  "--color-elevated": "#141416",
  "--color-raised": "#1c1c1f",
  "--color-ink": "#f3f3f5",
  "--color-ink-muted": "#b4b4ba",
  "--color-ink-subtle": "#7c7c84",
  "--color-edge": "#ffffff22",
  "--color-edge-soft": "#ffffff10",
  "--color-accent": "#ececf0",
  "--color-accent-soft": "#ececf026",
  "--color-danger": "#ff6b6b",
};

function useDom() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  Object.assign(globalThis, { document: dom.window.document });
  return (name: string) => document.documentElement.style.getPropertyValue(name);
}

test("inter-tight is a font pair with a local heading face", () => {
  const pair = FONT_PAIRS["inter-tight"];
  assert.equal(pair.id, "inter-tight");
  assert.equal(pair.name, "Inter Tight + Inter");
  assert.equal(pair.display, '"Inter Tight", "Inter", system-ui, sans-serif');
  assert.equal(pair.sans, '"Inter", system-ui, sans-serif');
});

test("harbor follows the default among the built-in presets and carries VOID's colours", () => {
  assert.deepEqual(Object.keys(THEME_PRESETS).slice(0, 2), ["cool-grey", "harbor"]);
  const p = THEME_PRESETS.harbor;
  assert.equal(p.id, "harbor");
  assert.equal(p.name, "Harbor Void");
  assert.deepEqual(p.swatch, ["#060607", "#141416", "#ececf0"]);
  assert.deepEqual(p.tokens, HARBOR_TOKENS);
  assert.equal(p.layout, "sidebar");
  assert.equal(p.cardStyle, "harbor");
  assert.equal(p.buttonStyle, "flat");
  assert.equal(p.fontPair, "inter-tight");
  assert.equal(p.bokeh, false);
  assert.equal(p.credit?.name, "giinyu");
  assert.equal(p.css, undefined);
  assert.equal(p.js, undefined);
  assert.equal(p.html, undefined);
});

test("harbor is a known preset and follows the default in the tray list", () => {
  assert.equal(getThemeById("harbor"), THEME_PRESETS.harbor);
  assert.equal(isKnownPreset("harbor"), true);
  assert.equal(getTrayThemes()[1].id, "harbor");
  assert.equal(getTrayThemes()[1].name, "Harbor Void");
});

test("an imported theme cannot take the id harbor", () => {
  const file = (fields: Record<string, unknown>) =>
    JSON.stringify({
      name: "harbor",
      swatch: ["#060607", "#141416", "#ececf0"],
      tokens: HARBOR_TOKENS,
      ...fields,
    });
  for (const text of [file({}), file({ id: "harbor" }), file({ name: "Harbor", id: "harbor" })]) {
    const parsed = parseThemeJson(text);
    assert.ok(parsed.ok);
    if (!parsed.ok) continue;
    assert.ok(parsed.theme.id.startsWith("user:"), parsed.theme.id);
    assert.notEqual(parsed.theme.id, "harbor");
  }
});

test("text on the accent is dark for harbor and resets for other themes", () => {
  const read = useDom();
  const onAccent = () => read("--color-on-accent");
  applyTheme({ ...DEFAULT_THEME, preset: "harbor" });
  assert.equal(onAccent(), "#0a0a0b");
  applyTheme({ ...DEFAULT_THEME, preset: "nord" });
  assert.equal(onAccent(), "#ffffff");
  applyTheme({ ...DEFAULT_THEME, preset: "harbor" });
  applyTheme({ ...DEFAULT_THEME, preset: "custom", customColors: DEFAULT_CUSTOM_COLORS });
  assert.equal(onAccent(), "#ffffff");
  // A lost theme and custom without colours show the default's colours, so they take its
  // text colour too.
  const fallback = THEME_PRESETS[DEFAULT_THEME.preset as keyof typeof THEME_PRESETS];
  applyTheme(DEFAULT_THEME);
  const expected = onAccent();
  for (const lost of [
    { ...DEFAULT_THEME, preset: "user:gone" as const },
    { ...DEFAULT_THEME, preset: "custom" as const, customColors: null },
  ]) {
    applyTheme({ ...DEFAULT_THEME, preset: "nord" });
    applyTheme(lost);
    assert.deepEqual(resolveTokens(lost), fallback.tokens);
    assert.equal(onAccent(), expected);
  }
});

// White on white: switches had no knob and buttons no words.
test("an accent that is nearly white takes dark text, every other keeps white", () => {
  const read = useDom();
  const onAccent = () => read("--color-on-accent");
  applyTheme({ ...DEFAULT_THEME, preset: "noir" });
  assert.equal(onAccent(), "#0a0a0b");
  const own = (accent: string) => {
    applyTheme({
      ...DEFAULT_THEME,
      preset: "custom",
      customColors: { ...DEFAULT_CUSTOM_COLORS, accent },
    });
    return onAccent();
  };
  assert.equal(own("#fdfdf5"), "#0a0a0b");
  for (const accent of ["#88c0d0", "#ffb7d5", "#ffd60a", "#7b5bf5", "#000000"]) {
    assert.equal(own(accent), "#ffffff", accent);
  }
});

test("harbor uses its own headings and other themes keep the profile's font pair", () => {
  const read = useDom();
  applyTheme({ ...DEFAULT_THEME, preset: "harbor", fontPair: "sentient-switzer" });
  assert.equal(read("--font-display"), FONT_PAIRS["inter-tight"].display);
  assert.equal(read("--font-sans"), FONT_PAIRS["inter-tight"].sans);
  for (const preset of ["cool-grey", "nord"] as const) {
    applyTheme({ ...DEFAULT_THEME, preset, fontPair: "sentient-switzer" });
    assert.equal(read("--font-display"), FONT_PAIRS["sentient-switzer"].display);
  }
});
