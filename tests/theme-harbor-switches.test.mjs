import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./_localstorage-stub.ts";
import { JSDOM } from "jsdom";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyTheme, DEFAULT_THEME, getThemeById, THEME_PRESETS } from "../src/lib/theme.ts";
import { cssRules } from "./helpers/css-rules.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const rules = cssRules(
  readFileSync(new URL("../src/themes/harbor/harbor.css", import.meta.url), "utf8"),
);
const { tokens } = getThemeById("harbor");

/** Relative luminance and contrast, as WCAG counts them. */
const light = (hex) =>
  [1, 3, 5]
    .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

// Everything the drawn component imports: its layout parts show their children, hooks say nothing.
const parts = new Proxy(
  {},
  {
    has: () => true,
    get: (_all, name) =>
      new Proxy(
        {},
        {
          get: (_module, key) => {
            if (key === "__esModule") return true;
            if (key === "useT") return () => (text) => text;
            if (String(key).startsWith("use")) return () => "";
            return ({ children }) => children ?? (name === "lucide-react" ? h("svg") : null);
          },
        },
      ),
  },
);
const { ToggleRow } = evaluateModule("src/views/settings/shared.tsx", parts);
const { TraktSourceRow } = evaluateModule("src/views/calendar/config/trakt-source-row.tsx", parts);
const row = (value) => renderToStaticMarkup(h(ToggleRow, { label: "Row", value, onChange() {} }));

const knob = (color) => `<span class="rounded-full ${color}"></span>`;
const onItself = (track, color) =>
  `<button role="switch" aria-checked="false" class="rounded-full ${track}">${knob(color)}</button>`;
const inside = (track, color) =>
  `<button role="switch" aria-checked="false"><span class="rounded-full transition-colors ${track}">${knob(color)}</span></button>`;
/** The shapes the switches of the app are drawn in, off. */
const OFF = {
  settings: row(false),
  calendar: renderToStaticMarkup(h(TraktSourceRow, { on: false, label: "Trakt" })),
  profile: onItself("bg-edge", "bg-white"),
  reader: onItself("bg-raised", "bg-canvas"),
  addons: onItself("bg-edge/70 ring-1 ring-inset ring-edge-soft", "bg-ink"),
  "next episode": onItself("w-12 bg-elevated ring-1 ring-edge-soft", "bg-white"),
  surprise: inside("w-9 bg-ink/20", "bg-white"),
  shaders: onItself("border-2 border-transparent bg-edge", "bg-canvas"),
  casting: inside("bg-raised ring-1 ring-inset ring-edge", "bg-white"),
  books: `<button role="switch" aria-checked="false" class="ebook-source-switch"><span class="ebook-source-switch-knob"></span></button>`,
};

// The rows of two menus in the player. A menu opens on a click, so it is drawn in a page.
const menus = {
  "@/lib/i18n": parts["@/lib/i18n"],
  "@/lib/settings": {
    useSettings: () => ({ settings: { playerShaders: { one: { dir: "shaders" } } } }),
  },
  "@/lib/player/anime4k-modes": { ANIME4K_MODES: [] },
  "@/lib/player/overlay-dismiss": {
    watchOutsideMouseDown: () => () => {},
    watchMenuDismiss: () => () => {},
  },
  "@/lib/player/shader-catalog": { SHADER_CATALOG: [{ id: "one", name: "One" }] },
  "@/views/player/hooks/use-anime4k": { smartPictureOn: () => false },
  "../menu-side": { useMenuSide: () => ({ measure() {} }) },
};
const inMenu = new Proxy(menus, { has: () => true, get: (all, name) => all[name] ?? parts[name] });
for (const [name, file, component] of [
  ["auto-skip", "skip-toggle-btn", "AutoSkipMenu"],
  ["shader list", "shader-menu", "ShaderMenu"],
]) {
  const Menu = evaluateModule(`src/components/player/transport/${file}.tsx`, inMenu)[component];
  await withDomPage(async ({ document, render, act }) => {
    await render(h(Menu, { mode: "off", onMode() {} }));
    await act(() => document.querySelector("button").click());
    const row = [...document.querySelectorAll("button")].find((el) =>
      el.querySelector(".rounded-full > .rounded-full"),
    );
    // Set here too, so the look is tested whether or not the row says already that it is a switch.
    row.setAttribute("role", "switch");
    row.setAttribute("aria-checked", "false");
    OFF[name] = row.outerHTML;
  });
}

/** What Harbor's stylesheet says about the switch in this markup, and about its knob. */
function look(markup, { html = 'data-theme-card="harbor"', shell = "" } = {}) {
  const { document } = new JSDOM(
    `<html ${html}><body><div data-harbor-shell ${shell}>${markup}</div></body></html>`,
  ).window;
  const said = (el) =>
    rules
      .filter((rule) => rule.selectors.some((s) => el.matches(s)))
      .map((rule) => rule.body)
      .join(" ");
  const button = document.querySelector("[role='switch']");
  const all = [button, ...button.querySelectorAll("*")].map((el) => [el, said(el)]);
  const drawn = all.filter(([, body]) => body.trim());
  return {
    parts: drawn.length,
    track: drawn[0]?.[1] ?? "",
    knob: drawn[1]?.[1] ?? "",
    knobIsInTrack: drawn.length === 2 && drawn[1][0].parentElement === drawn[0][0],
  };
}
/** The colours a rule draws with, all of them solid. */
function colours(body) {
  const found = [...body.matchAll(/var\((--color-[a-z-]+)\)/g)].map((match) => tokens[match[1]]);
  assert.ok(found.length > 0, body);
  for (const colour of found) assert.match(colour, /^#[0-9a-f]{6}$/i);
  return found;
}

test("the edge and the knob of a switch that is off stand out from every surface", () => {
  for (const [name, markup] of Object.entries(OFF)) {
    const { parts: count, track, knob: dot, knobIsInTrack } = look(markup);
    assert.equal(count, 2, `${name}: one track and one knob`);
    assert.ok(knobIsInTrack, name);
    assert.match(track, /background-color: transparent/, `${name}: off is empty, on is filled`);
    for (const surface of ["canvas", "surface", "elevated", "raised"]) {
      const under = tokens[`--color-${surface}`];
      for (const edge of colours(track))
        assert.ok(contrast(edge, under) >= 3, `${name}: edge on ${surface}`);
      for (const fill of colours(dot))
        assert.ok(contrast(fill, under) >= 3, `${name}: knob on ${surface}`);
    }
  }
});

test("a focus ring on the switch itself is kept", () => {
  assert.match(look(OFF.addons).track, /box-shadow:[^;]*var\(--tw-ring-shadow/);
});

test("a switch that is on, and everything in a row that is no switch, stays as it is", () => {
  assert.equal(look(row(true)).parts, 0);
  const others = {
    "a round button": onItself("w-7 bg-elevated", "bg-accent"),
    "the kids' switch": onItself("w-12 bg-ink/20", "bg-ink/55"),
    "a badge": `<button role="switch" aria-checked="false"><span class="rounded-full bg-raised">New</span></button>`,
  };
  for (const [name, markup] of Object.entries(others)) assert.equal(look(markup).parts, 0, name);
});

test("other themes, Big Picture and kid shells keep their switches", () => {
  for (const at of [
    { html: 'data-theme-card="flat"' },
    { html: "" },
    { html: 'data-theme-card="harbor" data-big-picture="true"' },
    { shell: 'data-kids="on"' },
  ])
    for (const markup of Object.values(OFF)) assert.equal(look(markup, at).parts, 0);
});

test("the knob of an add-on's switch stands out from the filled track", () => {
  const pane = {
    "@/lib/addon-store": { isAddonEnabled: () => true },
    "./addons-utils": {
      addonKey: () => "one",
      idOf: () => "one",
      nameOf: () => "One",
      subtitleFromManifest: () => "",
    },
    "@/components/addon-logo": { AddonLogo: () => null, resolveAddonLogo: () => undefined },
  };
  const { InstalledPane } = evaluateModule(
    "src/views/addons/installed-pane.tsx",
    new Proxy(pane, { has: () => true, get: (all, name) => all[name] ?? parts[name] }),
  );
  const html = renderToStaticMarkup(h(InstalledPane, { installed: [{}], onOpen() {} }));
  const { document } = new JSDOM(html).window;
  Object.assign(globalThis, { document });
  const track = document.querySelector("[role='switch']");
  const filled = (el) =>
    [...el.classList]
      .map((name) => name.replace(/^bg-/, "--color-"))
      .map((name) => document.documentElement.style.getPropertyValue(name))
      .find(Boolean);
  for (const [preset, { tokens: own }] of Object.entries(THEME_PRESETS)) {
    // The two looks whose accent is written as oklch have a middle one, as Nord and Dracula do.
    if (!own["--color-accent"].startsWith("#")) continue;
    applyTheme({ ...DEFAULT_THEME, preset });
    assert.equal(filled(track), own["--color-accent"], preset);
    const seen = contrast(filled(track.firstElementChild), filled(track));
    assert.ok(seen >= (preset === "harbor" ? 3 : 1.9), `${preset}: ${seen.toFixed(2)}`);
  }
});

test("the pencil on a folder stays in sight when the mouse turns its ground into the accent", () => {
  const { SourceFolderCard } = evaluateModule("src/components/source-folder-card.tsx", parts);
  const card = { folder: { title: "One" }, editMode: true, sourceId: "a", onEditFolderImages() {} };
  const { document } = new JSDOM(renderToStaticMarkup(h(SourceFolderCard, card))).window;
  Object.assign(globalThis, { document });
  const pencil = document.querySelector("svg").parentElement;
  const underMouse = (kind) => {
    const name = [...pencil.classList].find((one) => one.startsWith(`hover:${kind}-`));
    return (
      name &&
      document.documentElement.style.getPropertyValue(name.replace(`hover:${kind}-`, "--color-"))
    );
  };
  applyTheme({ ...DEFAULT_THEME, preset: "harbor" });
  assert.equal(underMouse("bg"), tokens["--color-accent"]);
  assert.ok(contrast(underMouse("text") ?? "#ffffff", underMouse("bg")) >= 3);
});
