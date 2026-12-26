import assert from "node:assert/strict";
import test from "node:test";
import {
  bpSettingsCategories,
  bpSettingsControls,
} from "../src/views/big-picture/bp-settings-catalog";
import { DEFAULT as DEFAULT_SETTINGS } from "../src/lib/settings/defaults";
import { getThemeById } from "../src/lib/theme";
import type { Settings } from "../src/lib/settings/types";

const t = (key: string) => key;
const using = (preset: string) =>
  ({ ...DEFAULT_SETTINGS, theme: { ...DEFAULT_SETTINGS.theme, preset } }) as Settings;

function themes(preset: string) {
  const [control] = bpSettingsControls("theme", using(preset), t, 0, true);
  assert.equal(control.kind, "options");
  return control.kind === "options" ? control : assert.fail();
}

test("Big Picture offers real themes and marks the one in use", () => {
  const control = themes("nord");
  assert.equal(control.value, "nord");
  assert.ok(control.options.every((option) => getThemeById(option.value)));
  const row = bpSettingsCategories(using("nord"), t, 0, []).find((entry) => entry.id === "theme");
  assert.equal(row?.summary, "Nord");
});

test("a theme only Standard offers stays available while it is in use", () => {
  assert.ok(themes("custom").options.some((option) => option.value === "custom"));
  assert.ok(!themes("nord").options.some((option) => option.value === "custom"));
});

test("ElegantFin leaves the Big Picture page clear so the title's backdrop shows", () => {
  const css = String(getThemeById("elegantfin")?.css ?? "");
  const rules = [...css.matchAll(/([^{}]*main\.absolute\.inset-0)\s*\{[^}]*background-color/g)];
  assert.ok(rules.length > 0);
  for (const [, selector] of rules) assert.match(selector, /html:not\(\[data-big-picture\]\) main/);
});
