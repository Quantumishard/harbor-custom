import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HarborMark } from "../src/components/icons/harbor-mark.tsx";
import { findDockTargets, isWordFontReady } from "../src/lib/boot-splash/targets.ts";

type Rect = { x: number; y: number; width: number; height: number };

// A sidebar brand row: the mark at (28, 20) 40x40 and the label at (70, 20) 113x44.
function brand(extra = "") {
  const dom = new JSDOM(`<!doctype html><body>
    <aside id="aside">
      <div id="row">
        <span><svg id="mark" data-boot-dock="mark"><path id="sail"></path></svg></span>
        <span id="word" data-boot-dock="word">Harb<span id="o">o</span>r</span>
      </div>
    </aside>${extra}</body>`);
  const { document } = dom.window;
  Object.assign(dom.window, { innerWidth: 1280, innerHeight: 800 });
  const rects = new Map<Element, Rect>();
  const place = (id: string, rect: Rect) => rects.set(document.getElementById(id)!, rect);
  for (const element of document.querySelectorAll("*")) {
    element.getBoundingClientRect = () => {
      const r = rects.get(element) ?? { x: 0, y: 0, width: 0, height: 0 };
      return { ...r, left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height } as DOMRect;
    };
  }
  place("mark", { x: 28, y: 20, width: 40, height: 40 });
  place("word", { x: 70, y: 20, width: 113, height: 44 });
  // Whatever sits at a point: by default the target itself (or a child of it).
  let cover: Element | null = null;
  const elementFromPoint = (x: number, y: number) => {
    if (cover) return cover;
    for (const [element, r] of rects) {
      if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
        const child = { mark: "sail", word: "o" }[element.id];
        return child ? document.getElementById(child) : element;
      }
    }
    return document.body;
  };
  return {
    document,
    place,
    get: (id: string) => document.getElementById(id)!,
    coverWith: (element: Element | null) => (cover = element),
    find: (wordFontReady = true) => findDockTargets(document, { wordFontReady, elementFromPoint }),
  };
}

test("takes the visible mark and word", () => {
  const page = brand();
  const found = page.find();
  assert.equal(found.reason, "ok");
  assert.ok(found.mark === page.get("mark"), "the mark");
  assert.ok(found.word === page.get("word"), "the word");
});

test("skips zero-size, off-screen, hidden-parent, inert, [hidden] and data-layer-inactive targets", () => {
  const cases: [string, (page: ReturnType<typeof brand>) => void][] = [
    ["zero size", (page) => page.place("mark", { x: 28, y: 20, width: 0, height: 0 })],
    ["off screen", (page) => page.place("mark", { x: 1300, y: 20, width: 40, height: 40 })],
    ["partly off screen", (page) => page.place("mark", { x: -10, y: 20, width: 40, height: 40 })],
    ["hidden parent", (page) => page.get("aside").setAttribute("style", "visibility: hidden")],
    ["transparent parent", (page) => page.get("aside").setAttribute("style", "opacity: 0")],
    ["no display", (page) => page.get("row").setAttribute("style", "display: none")],
    ["inert", (page) => page.get("aside").setAttribute("inert", "")],
    ["[hidden]", (page) => page.get("row").setAttribute("hidden", "")],
    ["inactive layer", (page) => page.get("aside").setAttribute("data-layer-inactive", "")],
    ["detached", (page) => page.get("mark").remove()],
  ];
  for (const [name, hide] of cases) {
    const page = brand();
    hide(page);
    assert.equal(page.find().mark, null, name);
  }
});

test("takes the first usable target of each kind", () => {
  const page = brand('<div id="bar"><svg id="mark2" data-boot-dock="mark"></svg></div>');
  page.get("aside").setAttribute("style", "opacity: 0");
  page.place("mark2", { x: 600, y: 8, width: 28, height: 28 });
  assert.ok(page.find().mark === page.get("mark2"));
});

test("with two usable marks the first in the page is taken", () => {
  // The layout's own logo comes before the hybrid title bar's small one.
  const page = brand('<div id="bar"><svg id="mark2" data-boot-dock="mark"></svg></div>');
  page.place("mark2", { x: 600, y: 8, width: 15, height: 15 });
  assert.ok(page.find().mark === page.get("mark"));
});

test("a dialog over the logo means no target", () => {
  const page = brand('<div id="dialog"></div>');
  page.coverWith(page.get("dialog"));
  const found = page.find();
  assert.equal(found.reason, "none");
  assert.equal(found.mark, null);
  assert.equal(found.word, null);
});

test("word not ready docks the mark only", () => {
  const page = brand();
  const found = page.find(false);
  assert.equal(found.reason, "mark-only");
  assert.ok(found.mark === page.get("mark"));
  assert.equal(found.word, null);
  assert.equal(found.why, "word-font");
});

test("a word left of the mark (a right-to-left sidebar) docks the mark only", () => {
  // The splash lockup is boat first; flying each half to a mirrored row crosses the boat
  // through the letters.
  const page = brand();
  page.place("mark", { x: 1212, y: 20, width: 40, height: 40 });
  page.place("word", { x: 1066, y: 20, width: 143.7, height: 44 });
  const found = page.find();
  assert.equal(found.reason, "mark-only");
  assert.ok(found.mark === page.get("mark"));
  assert.equal(found.word, null);
  assert.equal(found.why, "word-left");
});

test("no usable word docks the mark only", () => {
  const page = brand();
  page.place("word", { x: 70, y: 20, width: 0, height: 0 });
  assert.equal(page.find().reason, "mark-only");
});

test("a page with no word says no-word, also while the word's font is not loaded", () => {
  // A layout without the Fraunces word (the hybrid title bar, most themes) often never loads
  // the font either: the trace should name the missing word, not the font.
  const page = brand();
  page.place("word", { x: 70, y: 20, width: 0, height: 0 });
  for (const wordFontReady of [true, false]) {
    const found = page.find(wordFontReady);
    assert.equal(found.reason, "mark-only");
    assert.equal(found.why, "no-word", `font loaded: ${wordFontReady}`);
  }
});

test("a word without a mark docks nothing", () => {
  const page = brand();
  page.get("mark").removeAttribute("data-boot-dock");
  const found = page.find();
  assert.equal(found.reason, "none");
  assert.equal(found.word, null);
});

test("kids and custom logos have no attribute, so nothing docks", () => {
  const dom = new JSDOM(`<!doctype html><body>
    <span><img src="custom.png" alt=""></span><span>Harb<img src="/kids/wheel.png" alt="o">r</span>
  </body>`);
  const found = findDockTargets(dom.window.document, {
    wordFontReady: true,
    elementFromPoint: () => null,
  });
  assert.equal(found.reason, "none");
  assert.equal(found.mark, null);
});

test("isWordFontReady wants a loaded upright Fraunces face covering weight 500", () => {
  const face = (family: string, status: string, weight: string, style = "normal") => ({
    family,
    status,
    weight,
    style,
  });
  assert.equal(isWordFontReady([face('"Fraunces"', "loaded", "100 900")]), true);
  assert.equal(isWordFontReady([face("Fraunces", "loaded", "500")]), true);
  assert.equal(isWordFontReady([face("Fraunces", "unloaded", "100 900")]), false);
  assert.equal(isWordFontReady([face("Fraunces", "loaded", "600 900")]), false);
  assert.equal(isWordFontReady([face("Fraunces", "loaded", "100 900", "italic")]), false);
  assert.equal(
    isWordFontReady([face("Inter", "loaded", "100 900")]),
    false,
    "offline: no Fraunces",
  );
  assert.equal(isWordFontReady([]), false);
});

test("HarborMark with bootDock carries data-boot-dock=mark", () => {
  assert.match(
    renderToStaticMarkup(createElement(HarborMark, { bootDock: true })),
    /<svg[^>]* data-boot-dock="mark"/,
  );
  assert.doesNotMatch(renderToStaticMarkup(createElement(HarborMark, {})), /data-boot-dock/);
});
