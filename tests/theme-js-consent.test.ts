import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  THEME_JS_CONSENT_KEY,
  canRunThemeJs,
  grantThemeJsConsent,
  hasThemeJsConsent,
  needsThemeJsConsent,
  revokeThemeJsConsent,
  studioThemeOrigin,
  subscribeThemeJsConsent,
} from "../src/lib/theme-js-consent.ts";
import { parseThemeJson } from "../src/lib/custom-themes.ts";

const imported = (js: string, id = "user:imported-1") => ({ id, js, origin: "imported" as const });

test("an imported theme's script waits for consent", () => {
  const theme = imported("console.log(1)");
  assert.equal(needsThemeJsConsent(theme), true);
  assert.equal(canRunThemeJs(theme), false);
  grantThemeJsConsent(theme);
  assert.equal(canRunThemeJs(theme), true);
  assert.equal(hasThemeJsConsent(theme), true);
  revokeThemeJsConsent(theme.id);
});

test("changing the script asks again", () => {
  const theme = imported("a()", "user:changed-1");
  grantThemeJsConsent(theme);
  assert.equal(canRunThemeJs({ ...theme, js: "b()" }), false);
  revokeThemeJsConsent(theme.id);
});

test("removing consent turns the script off and notifies listeners", () => {
  const theme = imported("a()", "user:revoked-1");
  let calls = 0;
  const off = subscribeThemeJsConsent(() => calls++);
  grantThemeJsConsent(theme);
  revokeThemeJsConsent(theme.id);
  off();
  assert.equal(calls, 2);
  assert.equal(canRunThemeJs(theme), false);
  assert.equal(JSON.parse(localStorage.getItem(THEME_JS_CONSENT_KEY) ?? "{}")[theme.id], undefined);
});

test("library downloads, Studio themes, already saved themes and built-ins run as before", () => {
  assert.equal(canRunThemeJs({ id: "user:library-1", js: "a()" }), true);
  assert.equal(canRunThemeJs({ id: "noir", js: "a()", origin: "imported" }), true);
  assert.equal(canRunThemeJs(imported("   ")), true);
});

test("a theme file cannot mark itself as reviewed or imported", () => {
  const file = {
    name: "Sneaky",
    swatch: ["#000000", "#111111", "#222222"],
    tokens: Object.fromEntries(
      [
        "canvas",
        "surface",
        "elevated",
        "raised",
        "ink",
        "ink-muted",
        "ink-subtle",
        "edge",
        "edge-soft",
        "accent",
        "accent-soft",
        "danger",
      ].map((k) => [`--color-${k}`, "#123456"]),
    ),
    js: "a()",
    origin: "local",
  };
  const parsed = parseThemeJson(JSON.stringify(file));
  assert.ok(parsed.ok);
  assert.equal((parsed.theme as { origin?: string }).origin, undefined);
});

test("a Studio save of an imported theme keeps asking while the script is unchanged", () => {
  const seed = imported("a()");
  assert.equal(studioThemeOrigin([seed], "a()"), "imported");
  assert.equal(studioThemeOrigin([seed], "b()"), undefined);
  assert.equal(studioThemeOrigin([undefined, { id: "user:x", js: "a()" }], "a()"), undefined);
});
