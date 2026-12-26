import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { BOOT_HINTS_KEY as HINTS } from "../src/lib/boot-splash/hints.ts";
import { LAUNCH_ANIMATION_KEY as SWITCH } from "../src/lib/boot-splash/preference.ts";
import { MARK_GAP, MARK_W } from "../src/lib/boot-splash/timeline.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const ART = "harbor.custom-artwork.v1";
const POSTER = "data:image/png;base64,iVBORw0KGgo=";
// What the app saves on its first start when Big Picture does not open at start.
const SEEN = JSON.stringify({ bigPicture: false });

// Parses index.html, then runs its classic inline scripts in document order, as the WebView does
// before any module loads. The switch is saved as on unless a test says otherwise, so only the
// tests about its default depend on that default.
function boot({
  url = "http://localhost/",
  storage = {},
  launch = "on",
  label = "main",
  webos = false,
  reduceMotion = false,
  supports = () => true,
  blockStorage = false,
} = {}) {
  const dom = new JSDOM(html, { url, runScripts: "outside-only" });
  const { window } = dom;
  if (webos) window.document.documentElement.setAttribute("data-harbor-webos", "");
  if (launch !== null) window.localStorage.setItem(SWITCH, launch);
  for (const [key, value] of Object.entries(storage)) window.localStorage.setItem(key, value);
  if (blockStorage) {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new window.DOMException("blocked", "SecurityError");
      },
    });
  }
  window.matchMedia = (query) => ({
    media: query,
    matches: reduceMotion && query === "(prefers-reduced-motion: reduce)",
  });
  window.CSS = { supports: (property, value) => property === "color" && supports(value) };
  if (label !== null) window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label } } };
  for (const script of window.document.querySelectorAll("script:not([src])")) {
    window.eval(script.textContent);
  }
  const splash = window.document.getElementById("harbor-boot");
  return {
    window,
    splash,
    mode: splash.getAttribute("data-boot-mode"),
    kind: splash.getAttribute("data-boot-window"),
    canvas: splash.style.getPropertyValue("--hb-canvas"),
    ink: splash.style.getPropertyValue("--hb-ink"),
  };
}

test("webOS keeps its own introduction with desktop launch hints", () => {
  assert.equal(boot({ webos: true, storage: { [HINTS]: SEEN } }).mode, "classic");
});

test("sails in the main window once the app has saved its hints", () => {
  assert.equal(boot({ storage: { [HINTS]: SEEN } }).mode, "sail");
  assert.equal(
    boot({ storage: { [HINTS]: SEEN }, label: null }).mode,
    "sail",
    "a plain browser has no window label",
  );
});

test("the launch animation is on until it is switched off", () => {
  assert.equal(boot({ launch: null, storage: { [HINTS]: SEEN } }).mode, "sail");
});

test("a start before the app saved its hints keeps today's splash", () => {
  // Big Picture may open at start and play its own intro; only the app knows, so the first
  // start after the update, or after a storage reset, keeps today's splash.
  assert.equal(boot().mode, "classic");
  assert.equal(
    boot({ storage: { [HINTS]: JSON.stringify({ canvas: "#fdefe0" }) } }).mode,
    "classic",
  );
  assert.equal(boot({ reduceMotion: true }).mode, "classic");
});

test("classic when switched off", () => {
  const off = boot({
    launch: "off",
    storage: { [HINTS]: JSON.stringify({ bigPicture: false, canvas: "#fdefe0" }) },
  });
  assert.equal(off.mode, "classic");
  assert.equal(off.canvas, "", "today's colors");
});

test("classic with custom launch art", () => {
  const launch = { id: "art-1", name: "Mine", kind: "image", poster: POSTER };
  const result = boot({ storage: { [HINTS]: SEEN, [ART]: JSON.stringify({ launch }) } });
  assert.ok(result.window.document.getElementById("harbor-custom-boot-art"));
  assert.equal(result.mode, "classic");
});

test("invalid custom launch art does not count", () => {
  const launch = { id: "art-1", name: "Mine", kind: "image", poster: "https://example.com/x.png" };
  assert.equal(
    boot({ storage: { [HINTS]: SEEN, [ART]: JSON.stringify({ launch }) } }).mode,
    "sail",
  );
});

test("classic with Big Picture autostart", () => {
  assert.equal(
    boot({ storage: { [HINTS]: JSON.stringify({ bigPicture: true }) } }).mode,
    "classic",
  );
  assert.equal(boot({ storage: { [HINTS]: JSON.stringify({ bigPicture: false }) } }).mode, "sail");
  assert.equal(
    boot({ storage: { [HINTS]: JSON.stringify({ bigPicture: "no" }) } }).mode,
    "classic",
  );
});

test("classic in an aux window", () => {
  for (const label of [
    "harbor-pip",
    "harbor-video-pip",
    "harbor-modal-overlay",
    "harbor-dj",
    "harbor-captions",
    "harbor-hdr-overlay",
  ]) {
    assert.equal(boot({ label, storage: { [HINTS]: SEEN } }).mode, "classic", label);
  }
  for (const query of [
    "pip",
    "harbor-video-pip",
    "harbor-modal",
    "harbor-dj",
    "harbor-captions",
    "harbor-overlay",
  ]) {
    assert.equal(
      boot({ url: `http://localhost/?${query}=1`, storage: { [HINTS]: SEEN } }).mode,
      "classic",
      query,
    );
  }
  assert.equal(boot({ url: "http://localhost/?pip=0", storage: { [HINTS]: SEEN } }).mode, "sail");
});

test("classic in remote and reader modes", () => {
  for (const url of [
    "http://localhost/remote",
    "http://localhost/app/reader/",
    "http://localhost/?remote=1",
    "http://localhost/?reader=1",
  ]) {
    assert.equal(boot({ url, label: null, storage: { [HINTS]: SEEN } }).mode, "classic", url);
  }
});

test("marks the main window in every mode, for the early zoom", () => {
  assert.equal(boot().kind, "main");
  assert.equal(boot({ label: null }).kind, "main");
  assert.equal(boot({ launch: "off" }).kind, "main");
  assert.equal(boot({ reduceMotion: true }).kind, "main");
  assert.equal(boot({ storage: { [HINTS]: JSON.stringify({ bigPicture: true }) } }).kind, "main");
  assert.equal(boot({ blockStorage: true }).kind, "main");
  assert.equal(boot({ label: "harbor-pip" }).kind, "aux");
  assert.equal(boot({ url: "http://localhost/?harbor-modal=1" }).kind, "aux");
  assert.equal(boot({ url: "http://localhost/remote", label: null }).kind, "aux");
});

test("reduce motion keeps today's splash", () => {
  const calm = boot({
    reduceMotion: true,
    storage: { [HINTS]: JSON.stringify({ bigPicture: false, canvas: "#fff" }) },
  });
  assert.equal(calm.mode, "classic");
  assert.equal(calm.canvas, "", "today's colors");
});

test("uses saved theme colors", () => {
  const hints = { bigPicture: false, canvas: "#fdefe0", ink: "rgb(59, 42, 32)" };
  const result = boot({ storage: { [HINTS]: JSON.stringify(hints) } });
  assert.equal(result.mode, "sail");
  assert.equal(result.canvas, "#fdefe0");
  assert.equal(result.ink, "rgb(59, 42, 32)");
});

test("the sail-in is painted in the saved colors, today's black and white without them", () => {
  const { window } = boot({ storage: { [HINTS]: SEEN } });
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const sail = rules.find((rule) => rule.selectorText === '#harbor-boot[data-boot-mode="sail"]');
  assert.equal(sail?.style.getPropertyValue("background"), "var(--hb-canvas, #0a0a0a)");
  assert.equal(sail?.style.getPropertyValue("color"), "var(--hb-ink, #f5f5f5)");
});

test("the lockup is the sidebar's brand row at 2.4 times, as the choreography expects", () => {
  // A 40 px mark, a 2 px gap, the label's 143.68 x 44 box, 2 px lower: tests/boot-splash-chrome-docks
  // holds the sidebar to those numbers, this holds the splash to them.
  const scale = 2.4;
  const { window } = boot({ storage: { [HINTS]: SEEN } });
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const style = (selector) => rules.find((rule) => rule.selectorText === selector)?.style;
  assert.equal(MARK_W, 40 * scale);
  assert.equal(MARK_GAP, 2 * scale);
  assert.equal(style("#hb-mark-slot")?.getPropertyValue("width"), `${MARK_W}px`);
  assert.equal(style("#hb-mark-slot")?.getPropertyValue("height"), `${MARK_W}px`);
  const lockup = style('#harbor-boot[data-boot-mode="sail"] > #hb-lockup');
  assert.equal(lockup?.getPropertyValue("gap"), `${MARK_GAP}px`);
  const [, , wide, high] = window.document
    .getElementById("hb-word-template")
    .getAttribute("viewBox")
    .split(" ")
    .map(Number);
  assert.deepEqual([wide, high], [143.68, 44], "the label's box (scripts/boot-wordmark.py)");
  const word = style("#hb-word-slot");
  assert.equal(word?.getPropertyValue("width"), `${Math.round(wide * scale * 100) / 100}px`);
  assert.equal(word?.getPropertyValue("height"), `${Math.round(high * scale * 100) / 100}px`);
  assert.equal(word?.getPropertyValue("top"), `${2 * scale}px`);
  // The o of the label is turned 7 degrees; its outline is turned the same way.
  const turned = window.document.querySelectorAll("#hb-word-glyphs path[transform]");
  assert.equal(turned.length, 1);
  assert.match(turned[0].getAttribute("transform"), /^rotate\(7 /);
});

test("ignores colors CSS rejects", () => {
  const hints = { bigPicture: false, canvas: "url(x)", ink: "#3b2a20" };
  const result = boot({
    storage: { [HINTS]: JSON.stringify(hints) },
    supports: (value) => value.startsWith("#"),
  });
  assert.equal(result.mode, "sail");
  assert.equal(result.canvas, "");
  assert.equal(result.ink, "#3b2a20");
  const typed = boot({
    storage: { [HINTS]: JSON.stringify({ bigPicture: false, canvas: 12, ink: ["#000"] }) },
  });
  assert.equal(typed.mode, "sail");
  assert.equal(typed.canvas, "");
  assert.equal(typed.ink, "");
});

test("bad hints give today's splash", () => {
  for (const saved of ["{", "null", "5", "[]"]) {
    const result = boot({ storage: { [HINTS]: saved } });
    assert.equal(result.mode, "classic", saved);
    assert.equal(result.canvas, "", saved);
  }
});

test("a throwing localStorage gives today's look", () => {
  const result = boot({ blockStorage: true });
  assert.equal(result.mode, "classic");
  assert.equal(result.canvas, "");
});

test("the classic mark stays first so custom art keeps working", () => {
  const { window } = boot();
  const splash = window.document.getElementById("harbor-boot");
  assert.equal(splash.firstElementChild.tagName.toLowerCase(), "svg");
  assert.equal(window.document.querySelector("#harbor-boot > svg"), splash.firstElementChild);
  assert.ok(window.document.querySelector("#hb-lockup #hb-mark-template"));
  assert.ok(window.document.querySelector("#hb-lockup #hb-word-template"));
});

test("the sail-in shows the lockup in place of today's boat; other modes keep the boat", () => {
  const display = (result, selector) =>
    result.window.getComputedStyle(result.window.document.querySelector(selector)).display;
  const sail = boot({ storage: { [HINTS]: SEEN } });
  assert.equal(sail.mode, "sail");
  assert.equal(display(sail, "#harbor-boot > svg"), "none", "today's boat is hidden");
  assert.equal(display(sail, "#hb-lockup"), "flex", "the lockup shows");
  for (const result of [boot(), boot({ storage: { [HINTS]: SEEN }, reduceMotion: true })]) {
    assert.notEqual(display(result, "#harbor-boot > svg"), "none", result.mode);
    assert.equal(display(result, "#hb-lockup"), "none", result.mode);
  }
});

test("the resting logo fades in after 3 s only if the boot module never starts", () => {
  const { window, splash } = boot({ storage: { [HINTS]: SEEN } });
  const style = (id) => window.getComputedStyle(window.document.getElementById(id));
  for (const id of ["hb-mark-template", "hb-word-template"]) {
    assert.equal(style(id).opacity, "0", id);
    assert.equal(style(id).getPropertyValue("animation"), "hbRest 280ms ease-out 3s forwards", id);
  }
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const rest = rules.find((rule) => rule.name === "hbRest");
  const to = [...(rest?.cssRules ?? [])].find((frame) => ["to", "100%"].includes(frame.keyText));
  assert.equal(to?.style.getPropertyValue("opacity"), "1", "it ends visible");
  // src/lib/boot-splash/runner.ts sets data-boot-started once the sail-in runs.
  splash.setAttribute("data-boot-started", "");
  for (const id of ["hb-mark-template", "hb-word-template"]) {
    assert.equal(style(id).getPropertyValue("animation"), "none", id);
  }
});

test("hidden dock targets cannot show through", () => {
  const { window } = boot();
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const hidden = rules.find((rule) => rule.selectorText === "[data-boot-hidden]");
  assert.ok(hidden, "a [data-boot-hidden] rule");
  assert.equal(hidden.style.getPropertyValue("opacity"), "0");
  assert.equal(hidden.style.getPropertyPriority("opacity"), "important");
});

test("a hidden dock target holds still, so it is where the flight lands", () => {
  // Dracula's moon mark bobs 2.5 px; measured at the dock's start, it must not drift until the
  // landing crossfade.
  const { window } = boot();
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const hidden = rules.find((rule) => rule.selectorText === "[data-boot-hidden]");
  assert.equal(hidden?.style.getPropertyValue("animation-play-state"), "paused");
  assert.equal(hidden?.style.getPropertyPriority("animation-play-state"), "important");
});

test("reduce motion stops today's bob in every mode", () => {
  const { window } = boot();
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const media = rules.find((rule) => rule.media?.mediaText === "(prefers-reduced-motion: reduce)");
  assert.ok(media, "a reduce-motion block");
  const bob = [...media.cssRules].find((rule) => rule.selectorText === "#harbor-boot > svg");
  assert.equal(bob?.style.getPropertyValue("animation"), "none");
});

test("the lockup stays boat first when the app turns the page right to left", () => {
  // i18n sets <html dir="rtl"> for Arabic while the logo rests; a flex row would swap its halves.
  const { window } = boot();
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const lockup = rules.find((rule) => rule.selectorText === "#hb-lockup");
  assert.equal(lockup?.style.getPropertyValue("direction"), "ltr");
});

test("the word's ink may overhang its box, as the label's does", () => {
  // The r's flag reaches past the advance box the viewBox spans; a clipping svg would cut it.
  const { window } = boot();
  const rules = [...window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  const svg = rules.find((rule) => rule.selectorText === "#hb-lockup svg");
  assert.equal(svg?.style.getPropertyValue("overflow"), "visible");
});

test("the launch animation loads as a module of its own, before the app's", () => {
  // Vite bundles an entry page's module scripts in document order, so the splash runs first.
  const { window } = boot();
  const sources = [...window.document.querySelectorAll('script[type="module"]')].map((script) =>
    script.getAttribute("src"),
  );
  const splash = sources.indexOf("/src/boot-splash.ts");
  assert.ok(splash >= 0, "a module script for src/boot-splash.ts");
  assert.ok(splash < sources.indexOf("/src/main.tsx"), "the splash comes before main.tsx");
  const root = window.document.getElementById("root");
  const script = window.document.querySelector('script[src="/src/boot-splash.ts"]');
  assert.ok(root.compareDocumentPosition(script) & window.Node.DOCUMENT_POSITION_FOLLOWING);
});

test("the first paint waits for no font server", () => {
  for (const page of ["index.html", "index-tv.html"]) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    const { document } = new JSDOM(html).window;
    const remote = [...document.querySelectorAll('link[rel="stylesheet"][href^="http"]')];
    assert.equal(remote.length, 2, page);
    for (const link of remote) assert.equal(link.media, "print", `${page}: ${link.href}`);
    assert.equal(document.querySelector("[onload]"), null, "the app's policy refuses these");

    const run = new JSDOM(html, { runScripts: "outside-only" }).window;
    const swap = [...document.scripts].find((s) => s.textContent.includes('link[media="print"]'));
    run.eval(swap.textContent);
    for (const link of run.document.querySelectorAll('link[rel="stylesheet"][href^="http"]')) {
      link.dispatchEvent(new run.Event("load"));
      assert.equal(link.media, "all", "a font sheet applies once it is here");
    }
  }
});
