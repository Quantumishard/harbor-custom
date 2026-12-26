// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
// @ts-expect-error jsdom has no types in this project.
import { JSDOM } from "jsdom";
import { cssRules } from "./helpers/css-rules.ts";
import { blank } from "./helpers/harbor-menu.ts";
import { evaluateModule } from "./helpers/module-dom.ts";
import { pageLevelHasSelectors } from "./helpers/page-level-has.ts";

const FILE = new URL("../src/themes/harbor/menu.css", import.meta.url);
const css: string = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
const index: string = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

const ROOT = 'html[data-theme-card="harbor"]:not([data-big-picture="true"])';
// The hidden menu lies outside the window from its first frame on, when the page does not name the
// theme yet, and also under Big Picture. Only Harbor's menu carries the mark.
const ALWAYS = "html";
const HIDDEN = 'aside[data-harbor-menu="hidden"]';
const all = cssRules(css);

const declarations = (body: string) =>
  body
    .split(";")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((line) => {
      const colon = line.indexOf(":");
      return { name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() };
    });
/** Commas between transitions, not those of cubic-bezier() or calc(). */
const listItems = (value: string) => value.split(/,(?![^(]*\))/).map((item) => item.trim());
const valuesOf = (name: string, pick: (selector: string) => boolean) =>
  all
    .filter((rule) => rule.selectors.some(pick))
    .flatMap((rule) => declarations(rule.body))
    .filter((d) => d.name === name)
    .map((d) => d.value);

type Page = {
  html?: string;
  shell?: string;
  aside?: string;
  inside?: string;
  menu?: "hidden" | "pinned" | "none";
};
type Box = { transform: string; opacity: string; visibility: string; pointerEvents: string };

/**
 * The panel between the shell and the page, with the stylesheet and stand-ins for the utilities.
 * JSDOM has no mouse: `data-under-mouse` stands for `:hover`.
 */
function page({ html = "", shell = "", aside = "", inside = "", menu = "hidden" }: Page) {
  const mark = menu === "none" ? "" : `data-harbor-menu="${menu}"`;
  const card = /data-theme-card/.test(html) ? "" : 'data-theme-card="harbor"';
  const dom = new JSDOM(
    `<!doctype html><html ${card} ${html}><head><style>
      :where(aside) { position: relative; }
      :where(aside[aria-hidden="true"]) { opacity: 0; pointer-events: none; }
      :where([data-tv-skip]) { width: 28px; height: 16px; }
      ${css.replaceAll(":hover", "[data-under-mouse]")}
    </style></head><body><div data-harbor-shell ${shell}><div data-harbor-native-backdrop>
      <aside ${mark} ${aside}>
        <button id="place">Home</button>${inside}<span data-harbor-menu-edge></span>
      </aside><main><button id="card" aria-expanded="true">Card</button></main>
    </div></div></body></html>`,
    { pretendToBeVisual: true },
  );
  const document = dom.window.document;
  const box = (selector: string): Box & { position: string } =>
    dom.window.getComputedStyle(document.querySelector(selector));
  return {
    focus: (selector: string) => document.querySelector(selector).focus(),
    panel: () => box("aside"),
    edge: () => box("[data-harbor-menu-edge]"),
    plate: () => box("[data-harbor-menu-plate]") as unknown as { display: string },
    /** Where the panel's content and the pin start, in pixels from the window's top. */
    tops: () => {
      const style = (selector: string) =>
        dom.window.getComputedStyle(document.querySelector(selector));
      const top = style("aside").getPropertyValue("--harbor-menu-top").trim();
      const px = (value: string) =>
        value
          .replace("var(--harbor-menu-top)", top)
          .match(/\d+(?=px)/g)!
          .reduce((sum, part) => sum + Number(part), 0);
      return {
        panel: px(style("aside").paddingBlockStart),
        pin: px(style("[data-harbor-sidebar-toggle]").insetBlockStart),
      };
    },
    more: () => box("[data-tv-skip]") as unknown as { width: string; height: string },
  };
}

test("the stylesheet is loaded right after Harbor's own", () => {
  assert.match(
    index,
    /@import "\.\/themes\/harbor\/harbor\.css";\r?\n@import "\.\/themes\/harbor\/menu\.css";/,
  );
  assert.ok(all.length > 10);
});

test("every rule is scoped to Harbor's menu outside Big Picture", () => {
  const marks = String.raw`(?:\[[^\]]+\]|:not\(\[[^\]]+\]\))*`;
  const games = String.raw`(?:\[data-games-(?:library|navigation)\] )?`;
  const reaches = new RegExp(`^${marks} ${games}aside\\[data-harbor-menu`);
  const outside = all
    .flatMap((rule) => rule.selectors)
    .filter((s) => !s.startsWith(ROOT) || !reaches.test(s.slice(ROOT.length)));
  assert.deepEqual(outside, [`${ALWAYS} ${HIDDEN}`, `${ALWAYS}[dir="rtl"] ${HIDDEN}`]);
});

test("no rule asks a :has() question outside the menu", () => {
  assert.deepEqual(pageLevelHasSelectors(css), []);
  const early = all
    .flatMap((rule) => rule.selectors)
    .filter((s) => s.includes(":has(") && s.indexOf(":has(") < s.indexOf("aside["));
  assert.deepEqual(early, []);
});

test("only the cheap properties ever move, and nothing is blurred", () => {
  const moved = new Set<string>();
  for (const rule of all) {
    // The Games page moves the panel with `translate`; its own list is kept there.
    const games = rule.selectors.every((s) => s.includes("[data-games-library] "));
    for (const { name, value } of declarations(rule.body)) {
      assert.ok(!/^(?:animation|backdrop-filter|filter)/.test(name), name);
      if (name === "transition-property") for (const p of value.split(",")) moved.add(p.trim());
      if (name !== "transition" || value === "none") continue;
      for (const item of listItems(value)) {
        const property = item.split(" ")[0];
        if (!(games && property === "translate")) moved.add(property);
      }
    }
  }
  assert.ok(moved.has("transform"));
  const allowed = ["transform", "opacity", "visibility", "background-color", "color"];
  assert.deepEqual(
    [...moved].filter((property) => !allowed.includes(property)),
    [],
  );
});

test("at rest the panel is out of sight but its places can still be reached", () => {
  const { transform, visibility, position } = page({}).panel() as Box & { position: string };
  assert.equal(transform, "translateX(-100%)");
  assert.equal(position, "absolute");
  assert.notEqual(visibility, "hidden");
});

const OPENS: [string, Page, ((p: ReturnType<typeof page>) => void)?][] = [
  ["the keyboard's focus in it", {}, (p) => p.focus("#place")],
  ["an open account menu", { inside: '<button aria-expanded="true"></button>' }],
  ["an open status list", { inside: "<div data-harbor-menu-hold></div>" }],
  ["an open right-click menu", { aside: "data-harbor-menu-hold" }],
  ["the menu that shows itself", { aside: "data-harbor-menu-hello" }],
  ["the edit mode", { html: 'data-nav-editing="true"' }],
  ["the Games page's menu button", { shell: "data-games-library data-games-navigation" }],
  ["the mouse on it before any key", { aside: "data-under-mouse" }],
  ["the mouse on it", { html: 'data-input-modality="pointer"', aside: "data-under-mouse" }],
];

for (const [name, given, act] of OPENS) {
  test(`the panel opens for ${name}`, () => {
    assert.equal(page({}).panel().transform, "translateX(-100%)");
    const p = page(given);
    act?.(p);
    assert.equal(p.panel().transform, "none");
  });
}

test("the panel stays shut for everything else", () => {
  const focusAfterClick = page({ html: 'data-input-modality="pointer"' });
  focusAfterClick.focus("#place");
  assert.equal(focusAfterClick.panel().transform, "translateX(-100%)");

  const focusInPage = page({ html: 'data-input-modality="keys"' });
  focusInPage.focus("#card");
  assert.equal(focusInPage.panel().transform, "translateX(-100%)");

  for (const given of [
    { inside: '<button aria-expanded="false"></button>' },
    // The mouse lies where the menu slides in while the arrow keys are used.
    { html: 'data-input-modality="keys"', aside: "data-under-mouse" },
    { shell: "data-games-library" },
    { shell: "data-sidebar-rail" },
  ]) {
    assert.equal(page(given).panel().transform, "translateX(-100%)");
  }
});

test("the mouse opens it too, and there is no other way", () => {
  const opened = all.filter(
    (rule) =>
      rule.selectors.some((s) => s.includes(HIDDEN)) &&
      declarations(rule.body).some((d) => d.name === "transform" && d.value === "none") &&
      rule.selectors.every((s) => /aside\[data-harbor-menu="hidden"\]\S*$/.test(s)),
  );
  assert.equal(opened.length, 2);
  assert.ok(all.indexOf(opened[1]) > all.indexOf(opened[0]) + 1, "minifiers merge neighbours");
  for (const rule of opened) {
    const modern = rule.selectors[0].includes(":has(");
    assert.ok(rule.selectors.every((s) => s.includes(":has(") === modern));
  }
  assert.deepEqual(declarations(opened[0].body), declarations(opened[1].body));
  assert.deepEqual(
    opened.flatMap((rule) => rule.selectors).sort(),
    [
      `${ROOT}:not([data-input-modality="keys"]) ${HIDDEN}:hover`,
      `${ROOT}:not([data-input-modality="pointer"]) ${HIDDEN}:focus-within`,
      `${ROOT} ${HIDDEN}:has([aria-expanded="true"])`,
      `${ROOT} ${HIDDEN}:has([data-harbor-menu-hold])`,
      `${ROOT} ${HIDDEN}[data-harbor-menu-hold]`,
      `${ROOT} ${HIDDEN}[data-harbor-menu-hello]`,
      `${ROOT}[data-nav-editing="true"] ${HIDDEN}`,
      `${ROOT} [data-games-navigation] ${HIDDEN}`,
    ].sort(),
  );
});

test("three times are written once and everything that waits is worked out from them", () => {
  const time = (name: string) => valuesOf(name, () => true);
  assert.deepEqual(time("--harbor-menu-wait-open"), ["60ms"]);
  assert.deepEqual(time("--harbor-menu-wait-close"), ["240ms"]);
  assert.deepEqual(time("--harbor-menu-slide"), ["260ms"]);
  // One wait, of the state the panel is going to; the open rule turns it.
  assert.deepEqual(time("--harbor-menu-wait"), [
    "var(--harbor-menu-wait-close)",
    "var(--harbor-menu-wait-open)",
    "var(--harbor-menu-wait-open)",
  ]);
  const [panel] = valuesOf("transition", (s) => s === `${ALWAYS} ${HIDDEN}`);
  assert.ok(
    listItems(panel).includes(
      "transform var(--harbor-menu-slide) cubic-bezier(0.2, 0.85, 0.25, 1) var(--harbor-menu-wait)",
    ),
    panel,
  );
});

test("the edge zone goes and comes back only after the panel has stopped", () => {
  const isEdge = (s: string) => s.endsWith("[data-harbor-menu-edge]");
  assert.deepEqual(valuesOf("transition", isEdge), [
    "visibility 0s linear calc(var(--harbor-menu-wait) + var(--harbor-menu-slide))",
  ]);
  assert.deepEqual(valuesOf("visibility", isEdge), ["var(--harbor-menu-edge, inherit)"]);
  assert.deepEqual(
    valuesOf("--harbor-menu-edge", () => true),
    ["hidden", "hidden"],
  );
  // Nothing here may give the mouse back to a zone the panel itself has given up.
  assert.deepEqual(valuesOf("pointer-events", isEdge), []);
});

test("the edge zone meets the panel, stays off the window's corner and is narrow", () => {
  const isEdge = (s: string) => s.endsWith("[data-harbor-menu-edge]");
  // One pixel on the panel: a gap between the two would shut the menu under the mouse.
  assert.deepEqual(valuesOf("inset-inline-start", isEdge), ["calc(100% - 1px)"]);
  assert.deepEqual(valuesOf("width", isEdge), ["17px"]);
  assert.deepEqual(valuesOf("inset-block", isEdge), ["64px 0"]);
});

test("a place lights up at once", () => {
  const isPlace = (s: string) =>
    s.endsWith(" :is([data-harbor-nav], [data-harbor-sidebar-footer] [data-focusable])");
  assert.deepEqual(valuesOf("transition", isPlace), ["none"]);
});

test("the shadow on the page and the plate behind a place let clicks through", () => {
  const isShadow = (s: string) => s.endsWith(`${HIDDEN}::after`);
  const isPlate = (s: string) => s.endsWith(" [data-harbor-menu-plate]");
  assert.deepEqual(valuesOf("pointer-events", isShadow), ["none"]);
  assert.deepEqual(valuesOf("pointer-events", isPlate), ["none"]);
});

test("the plate is there only once its place is known", () => {
  const plate = (mark: string) =>
    page({ inside: `<div ${mark}><span data-harbor-menu-plate></span></div>` }).plate().display;
  assert.equal(plate(""), "none");
  assert.equal(plate('data-plate="still"'), "block");
  assert.equal(plate('data-plate="glide"'), "block");
});

test("the account's menu is as wide as its longest line and stays on the panel", () => {
  const isList = (s: string) => s.endsWith(" .harbor-profile-dropdown");
  assert.deepEqual(valuesOf("width", isList), ["max-content"]);
  assert.deepEqual(valuesOf("min-width", isList), ["100%"]);
  assert.deepEqual(valuesOf("inset-inline", isList), ["0 auto"]);
  // It starts 12px from the window's edge, the padding of the row it belongs to.
  const [most] = valuesOf("max-width", isList);
  const [panel] = valuesOf("width", (s) => s === `${ALWAYS} ${HIDDEN}`);
  assert.ok(Number.parseFloat(most) + 12 <= Number.parseFloat(panel), `${most} on ${panel}`);
});

test("the keyboard's place has a ring, also against the app's own rules", () => {
  const rings = valuesOf("outline", (s) =>
    s.includes(':is(:focus-visible, [data-tv-focused="true"])'),
  );
  assert.deepEqual(rings, ["2px solid var(--harbor-menu-active) !important"]);
});

test("the pin is not offered in a window too narrow for it", () => {
  const narrow = all.filter((rule) => rule.media === "(width < 1024px)");
  assert.equal(narrow.length, 1);
  assert.ok(narrow[0].selectors.every((s) => s.endsWith(" [data-harbor-sidebar-toggle]")));
  assert.deepEqual(declarations(narrow[0].body), [{ name: "display", value: "none" }]);
});

test("under the mixed title bar everything in the menu starts below the bar", () => {
  const bar = evaluateModule(
    "src/chrome/hybrid-title-bar.tsx",
    new Proxy(blank, {
      has: () => true,
      get: (_none, name) =>
        name === "./use-hybrid-title-bar" ? { useHybridTitleBar: () => true } : blank,
    }),
  ).HybridTitleBar({}).props.className as string;
  const barHeight = Number(/\bh-(\d+)\b/.exec(bar)?.[1]) * 4;
  assert.ok(barHeight > 0, bar);
  for (const menu of ["hidden", "pinned"] as const) {
    const pin = `<div data-harbor-sidebar-footer><button data-harbor-sidebar-toggle></button></div>`;
    const tops = (aside: string) => page({ menu, aside, inside: pin }).tops();
    assert.deepEqual(tops(""), { panel: 0, pin: 22 }, menu);
    assert.deepEqual(
      tops("data-harbor-menu-under-bar"),
      { panel: barHeight, pin: barHeight + 22 },
      menu,
    );
  }
});

test("while the window's frame is hidden the panel stays unseen, open or not", () => {
  for (const given of [
    { aside: 'aria-hidden="true"' },
    { aside: 'aria-hidden="true"', inside: '<button aria-expanded="true"></button>' },
    { aside: 'aria-hidden="true"', shell: "data-games-library data-games-navigation" },
  ]) {
    const { opacity, pointerEvents } = page(given).panel();
    assert.equal(opacity, "0");
    assert.equal(pointerEvents, "none");
  }
});

test("another theme's menu gets none of it", () => {
  const { transform, position } = page({
    html: 'data-theme-card="default"',
    aside: "data-harbor-sidebar",
    menu: "none",
  }).panel() as Box & { position: string };
  assert.notEqual(transform, "translateX(-100%)");
  assert.equal(position, "relative");
});

// The theme's name reaches the page after the first frame. A menu that stood in the page until
// then would slide out of it at every start.
test("before the page names its theme the hidden menu is already out of sight", () => {
  const { transform, position } = page({ html: 'data-theme-card=""' }).panel() as Box & {
    position: string;
  };
  assert.equal(transform, "translateX(-100%)");
  assert.equal(position, "absolute");
});

// Otherwise the menu stands in the page under Big Picture, and leaving it slides the menu out of
// a page that is already in sight.
test("under Big Picture the hidden menu stays where it is and does not open", () => {
  const p = page({
    html: 'data-big-picture="true"',
    inside: '<button aria-expanded="true"></button>',
  });
  p.focus("#place");
  const { transform, position } = p.panel() as Box & { position: string };
  assert.equal(transform, "translateX(-100%)");
  assert.equal(position, "absolute");
  assert.equal(
    page({ html: 'data-big-picture="true" dir="rtl"' }).panel().transform,
    "translateX(100%)",
  );
});

test("a pinned menu stands in the page and does not move", () => {
  const { transform, position } = page({
    menu: "pinned",
  }).panel() as Box & { position: string };
  assert.equal(position, "relative");
  assert.notEqual(transform, "translateX(-100%)");
});

test("right to left the panel and its shadow are mirrored", () => {
  assert.equal(page({ html: 'dir="rtl"' }).panel().transform, "translateX(100%)");
  const p = page({ html: 'dir="rtl"' });
  p.focus("#place");
  assert.equal(p.panel().transform, "none");
  const shade = valuesOf("background-image", (s) => s.endsWith("::after") && s.includes(HIDDEN));
  assert.equal(shade.length, 2);
  assert.match(shade[0], /to right/);
  assert.match(shade[1], /to left/);
});

type Rgb = [number, number, number];
/** A colour written as #rrggbb or #rrggbbaa, laid over another. */
function over(colour: string, below: Rgb): Rgb {
  const part = (at: number) => Number.parseInt(colour.slice(at, at + 2) || "ff", 16);
  const alpha = part(7) / 255;
  return [1, 3, 5].map((at, i) => part(at) * alpha + below[i] * (1 - alpha)) as Rgb;
}
function contrast(a: Rgb, b: Rgb) {
  const light = (rgb: Rgb) => {
    const [r, g, blue] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [dark, bright] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dark + 0.05);
}
const colourOf = (pick: (selector: string) => boolean) => valuesOf("background-color", pick)[0];

test("the chosen place stands out from the panel and from the place under the mouse", () => {
  const panel = over(
    colourOf((s) => s === `${ALWAYS} ${HIDDEN}`),
    [0, 0, 0],
  );
  const chosen = over(
    colourOf((s) => s.endsWith(" [data-harbor-menu-plate]")),
    panel,
  );
  const underMouse = over(
    colourOf((s) => s.endsWith("[data-focusable]):hover")),
    panel,
  );
  assert.ok(contrast(chosen, panel) >= 1.4, `panel ${contrast(chosen, panel)}`);
  assert.ok(contrast(chosen, underMouse) >= 1.3, `under the mouse ${contrast(chosen, underMouse)}`);
  assert.ok(contrast(underMouse, panel) > 1.05, `mouse ${contrast(underMouse, panel)}`);
});

test("the mark at the window's edge can be told from a black page", () => {
  const mark = over(
    colourOf((s) => s.endsWith("[data-harbor-menu-edge]::before")),
    [0, 0, 0],
  );
  assert.ok(contrast(mark, [0, 0, 0]) >= 3, String(contrast(mark, [0, 0, 0])));
});

test("the arrow that says there are more places is easy to see and to hit", () => {
  const { width, height } = page({ inside: '<button data-tv-skip=""></button>' }).more();
  assert.ok(Number.parseFloat(width) >= 24, width);
  assert.ok(Number.parseFloat(height) >= 24, height);
  assert.deepEqual(
    valuesOf("color", (s) => s.endsWith(" [data-tv-skip]")),
    ["var(--color-ink-muted)"],
  );
});

test("the page colours wait for their switch", () => {
  const coloured = all.filter((rule) =>
    declarations(rule.body).some(
      (d) => d.name === "--harbor-menu-active" && d.value.startsWith("rgb"),
    ),
  );
  assert.ok(coloured.length >= 11);
  assert.deepEqual(
    coloured
      .flatMap((rule) => rule.selectors)
      .filter((s) => !s.includes("[data-harbor-menu-colours] ")),
    [],
  );
});
