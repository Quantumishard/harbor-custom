import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import "./_localstorage-stub.ts";
import * as christmas from "../src/lib/christmas.ts";
import * as christmasSeason from "../src/lib/christmas-season.ts";
import * as christmasFestival from "../src/lib/christmas-festival.ts";
import * as christmasMusic from "../src/lib/christmas-music.ts";
import * as sourceConsent from "../src/lib/music/source-consent.ts";
import * as spooktoberSeason from "../src/lib/spooktober-season.ts";

/** Runs a view's source with listed imports only; `globals` apply inside that module alone. */
function load(file, mocks, globals = {}) {
  const code = ts.transpileModule(
    readFileSync(new URL(`../src/views/${file}`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const exports = {};
  new Function("require", "exports", ...Object.keys(globals), code)(
    (name) => {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsx;
      if (name.endsWith(".css")) return {};
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected import ${name}`);
    },
    exports,
    ...Object.values(globals),
  );
  return exports;
}

/** Timers of the module under test: they are kept here and run only when a test fires them. */
function fakeTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    setTimeout(run, delay) {
      pending.set(next, { run, delay });
      return next++;
    },
    clearTimeout: (id) => pending.delete(id),
    fire: () =>
      React.act(() => {
        const due = [...pending.values()];
        pending.clear();
        for (const timer of due) timer.run();
      }),
  };
}

/** A clock that reads "now" from the test's state; a date given explicitly is kept. */
function clockOf(state) {
  return class Clock extends Date {
    constructor(...args) {
      if (args.length > 0) super(...args);
      else super(state.now);
    }
  };
}

/** The real local-day hook, run on the given clock and timers. */
function localDay(clock, timers, delay) {
  return load(
    "../hooks/use-local-day.ts",
    { "@/lib/local-day": { msUntilNextLocalDay: () => delay } },
    { Date: clock, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
  );
}

/** Translation keys stand in for texts: a test never pins wording. */
const t = (key, vars) => (vars ? `${key}${JSON.stringify(vars)}` : key);
const i18n = { useT: () => t, useUiLanguage: () => "en" };

/** One page per test; every mount gets its own root in it and is unmounted when the test ends. */
async function mount(t, element) {
  if (!pages.has(t)) {
    const dom = new JSDOM("<body></body>", { url: "http://localhost/", pretendToBeVisual: true });
    const names = [
      "window",
      "document",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "IS_REACT_ACT_ENVIRONMENT",
    ];
    const previous = Object.fromEntries(names.map((name) => [name, globalThis[name]]));
    Object.assign(globalThis, {
      window: dom.window,
      document: dom.window.document,
      requestAnimationFrame: (run) => setTimeout(run, 0),
      cancelAnimationFrame: (id) => clearTimeout(id),
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const roots = [];
    pages.set(t, { dom, roots });
    t.after(async () => {
      for (const root of roots) await React.act(() => root.unmount());
      dom.window.close();
      Object.assign(globalThis, previous);
    });
  }
  const { dom, roots } = pages.get(t);
  const host = dom.window.document.body.appendChild(dom.window.document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  const render = (next) => React.act(() => root.render(next));
  await render(element);
  const click = (target) =>
    React.act(() =>
      target.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true })),
    );
  const signal = (target, type) =>
    React.act(() => target.dispatchEvent(new dom.window.Event(type)));
  const unmount = () => {
    roots.splice(roots.indexOf(root), 1);
    return React.act(() => root.unmount());
  };
  return { host, document: dom.window.document, render, click, signal, unmount };
}
const pages = new WeakMap();

const image = load("christmas/christmas-image.tsx", {});

const { ChristmasAdvent } = load("christmas/christmas-advent.tsx", {
  "@/lib/settings": { useSettings: () => ({ settings: { rowTitleScale: 1.25 } }) },
  "@/lib/christmas": christmas,
  "@/lib/i18n": i18n,
  "./christmas-image": image,
});

async function advent(t, date, onOpen = () => {}, entryToken) {
  const page = await mount(t, React.createElement(ChristmasAdvent, { date, onOpen, entryToken }));
  const doors = [...page.host.querySelectorAll(".christmas-advent-grid > li > *")];
  return { ...page, doors, open: doors.filter((door) => door.tagName === "BUTTON") };
}

test("the Advent heading follows the chosen row title scale", async (t) => {
  const { host } = await advent(t, new Date(2026, 11, 8));
  assert.equal(host.querySelector("h2").style.getPropertyValue("--row-title-scale"), "1.25");
});

test("the calendar opens one door a day and marks only today's door", async (t) => {
  const opened = [];
  const { doors, open, click } = await advent(t, new Date(2026, 11, 8, 12), (meta) =>
    opened.push(meta.id),
  );
  assert.equal(doors.length, 24);
  assert.deepEqual(
    doors.map((door) => door.tagName),
    [...Array(8).fill("BUTTON"), ...Array(16).fill("SPAN")],
  );
  assert.deepEqual(
    open.map((door) => door.hasAttribute("data-today")),
    [false, false, false, false, false, false, false, true],
  );
  // Today's word sits on the day's badge, not on the poster; the other badges show the day alone.
  assert.deepEqual(
    open.map((door) => door.querySelector(".christmas-door-day").textContent),
    ["1", "2", "3", "4", "5", "6", "7", "8christmas.advent.today"],
  );
  // The word has its own box, so the badge can drop it whole when it doesn't fit.
  const badge = open[7].querySelector(".christmas-door-day");
  assert.deepEqual(
    [...badge.children].map((part) => [part.className, part.textContent]),
    [
      ["", "8"],
      ["christmas-door-day-word", "christmas.advent.today"],
    ],
  );
  assert.equal(open[6].querySelector(".christmas-door-day").children.length, 0);
  assert.ok(!doors[8].querySelector(".christmas-door-day"));
  // Today's door is also marked for a screen reader, which is not shown the "Today" label.
  assert.deepEqual(
    open.map((door) => door.getAttribute("aria-current")),
    [null, null, null, null, null, null, null, "date"],
  );
  for (const [index, door] of open.entries()) {
    assert.equal(
      door.getAttribute("aria-label"),
      `christmas.advent.door${JSON.stringify({ day: index + 1, name: christmas.CHRISTMAS_ADVENT[index].name })}`,
    );
    assert.ok(
      door.querySelector("img").getAttribute("src").includes(christmas.CHRISTMAS_ADVENT[index].id),
    );
    // 24 posters below the header: they load as they come into view.
    assert.equal(door.querySelector("img").getAttribute("loading"), "lazy");
  }
  await click(open[2]);
  assert.deepEqual(opened, [christmas.CHRISTMAS_ADVENT[2].id]);
});

test("each visit the open doors unwrap like presents, today's door last", async (t) => {
  const { open, doors, render } = await advent(t, new Date(2026, 11, 5, 12), () => {}, 1);
  const gifts = () => open.map((door) => door.querySelector(".christmas-door-gift"));
  const first = gifts();
  assert.ok(first.every((el) => el && el.getAttribute("aria-hidden") === "true"));
  // Paper in two halves, a ribbon each way and the bow.
  for (const gift of first) {
    assert.equal(gift.querySelectorAll(".christmas-gift-paper").length, 2);
    assert.equal(gift.querySelectorAll(".christmas-gift-ribbon").length, 2);
    assert.equal(gift.querySelectorAll(".christmas-gift-bow").length, 1);
  }
  // The day's number and the "Today" label stay on top of the paper.
  for (const door of open) {
    const children = [...door.children];
    const gift = children.indexOf(door.querySelector(".christmas-door-gift"));
    assert.ok(gift < children.indexOf(door.querySelector(".christmas-door-day")));
  }
  // The earlier doors open in a quick wave, then today's door on its own.
  const delays = first.map((el) => Number.parseInt(el.style.getPropertyValue("--gift-delay"), 10));
  assert.deepEqual(delays.slice(0, 4), [0, 60, 120, 180]);
  assert.ok(delays[4] > delays[3] + 60);
  assert.ok(doors.slice(5).every((door) => !door.querySelector(".christmas-door-gift")));
  await render(
    React.createElement(ChristmasAdvent, {
      date: new Date(2026, 11, 5, 12),
      onOpen() {},
      entryToken: 2,
    }),
  );
  // A new visit wraps every open door again, so it opens again.
  assert.ok(gifts().every((el, index) => el && el !== first[index]));
});

test("on Christmas Eve the wave stays short and today's door still opens last", async (t) => {
  const { open } = await advent(t, new Date(2026, 11, 24, 12));
  const delays = open.map((door) =>
    Number.parseInt(
      door.querySelector(".christmas-door-gift").style.getPropertyValue("--gift-delay"),
      10,
    ),
  );
  assert.equal(delays.length, 24);
  assert.ok(Math.max(...delays.slice(0, 23)) <= 600);
  assert.equal(Math.max(...delays), delays[23]);
  assert.ok(delays[23] <= 1000);
});

test("the calendar heading is a section heading of the page", async (t) => {
  const { host } = await advent(t, new Date(2026, 11, 5, 12));
  assert.equal(
    host.querySelector(".christmas-advent-head h2").textContent,
    "christmas.advent.title",
  );
});

test("an open door still names its title when the poster cannot be loaded", async (t) => {
  const { open, signal } = await advent(t, new Date(2026, 11, 3, 12));
  const door = open[1];
  assert.equal(door.querySelectorAll("img").length, 1);
  await signal(door.querySelector("img"), "error");
  assert.equal(door.querySelectorAll("img").length, 0);
  assert.equal(
    door.querySelector(".christmas-door-name").textContent,
    christmas.CHRISTMAS_ADVENT[1].name,
  );
  // The other doors keep their posters.
  assert.equal(open[0].querySelectorAll("img").length, 1);
});

test("a shut door says when it opens and gives nothing away", async (t) => {
  const { doors } = await advent(t, new Date(2026, 11, 8, 12));
  const shut = doors.slice(8);
  for (const [index, door] of shut.entries()) {
    const day = index + 9;
    const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "long" }).format(
      new Date(2026, 11, day),
    );
    assert.equal(door.getAttribute("role"), "img");
    assert.equal(
      door.getAttribute("aria-label"),
      `christmas.advent.locked${JSON.stringify({ date })}`,
    );
    assert.equal(door.querySelectorAll("img").length, 0);
    assert.equal(door.textContent, String(day));
    assert.equal(door.outerHTML.includes(christmas.CHRISTMAS_ADVENT[day - 1].name), false);
    assert.equal(door.outerHTML.includes(christmas.CHRISTMAS_ADVENT[day - 1].id), false);
  }
});

test("the calendar is shut before December and fully open from Christmas Eve on", async (t) => {
  assert.equal((await advent(t, new Date(2026, 10, 30, 23, 59))).open.length, 0);
  const eve = await advent(t, new Date(2026, 11, 24, 0, 1));
  assert.equal(eve.open.length, 24);
  assert.deepEqual(
    eve.open.flatMap((door, index) => (door.hasAttribute("data-today") ? [index + 1] : [])),
    [24],
  );
  const after = await advent(t, new Date(2026, 11, 28, 12));
  assert.equal(after.open.length, 24);
  assert.equal(
    after.open.some((door) => door.hasAttribute("data-today")),
    false,
  );
});

/** A translator that fills in its placeholders, so the countdown's sentence is real text. */
function translator(table = {}) {
  const t = (key, vars) => {
    let text = table[key] ?? key;
    for (const [name, value] of Object.entries(vars ?? {}))
      text = text.split(`{${name}}`).join(value);
    return text;
  };
  return { useT: () => t, useUiLanguage: () => "en" };
}

/** The Frost hero with Cinemeta answers the test controls; `answer(id, text)` resolves one fetch. */
function frostHero(table, { brokenImages = false } = {}) {
  const fetches = [];
  const saves = [];
  const overviews = [];
  const { ChristmasFrostHero } = load("christmas/christmas-frost-hero.tsx", {
    "@/lib/christmas": christmas,
    "@/lib/christmas-festival": christmasFestival,
    "@/lib/i18n": translator(table),
    "@/lib/cinemeta": {
      meta: (type, id) =>
        new Promise((resolve, reject) => fetches.push({ type, id, resolve, reject })),
    },
    "@/lib/use-localized-overview": {
      useLocalizedOverview: (meta, translate) => {
        overviews.push([meta.id, translate]);
        return meta.description;
      },
    },
    "./christmas-festival": {
      Save: ({ meta }) => {
        saves.push(meta.id);
        return React.createElement("button", { "data-save": meta.id });
      },
    },
    "./christmas-image": brokenImages ? { ChristmasImage: () => null } : image,
  });
  const answer = (id, description) =>
    React.act(async () => {
      for (const f of fetches.filter((f) => f.id === id)) f.resolve({ id, description });
    });
  const fail = (id) =>
    React.act(async () => {
      for (const f of fetches.filter((f) => f.id === id))
        f.reject(new TypeError("Failed to fetch"));
    });
  return { ChristmasFrostHero, fetches, saves, overviews, answer, fail };
}

async function hero(t, date, { table, onOpen = () => {}, children, brokenImages } = {}) {
  const kit = frostHero(table, { brokenImages });
  const page = await mount(
    t,
    React.createElement(kit.ChristmasFrostHero, { date, onOpen }, children),
  );
  const q = (selector) => page.host.querySelector(selector);
  return { ...kit, ...page, q };
}

test("the hero counts down to Christmas with the number drawn large", async (t) => {
  const { q } = await hero(t, new Date(2026, 11, 14, 12));
  assert.equal(q(".xf-count h1").textContent.replace(/\s+/g, " ").trim(), "11 days to Christmas");
  assert.equal(q(".xf-count-number").textContent, "11");
  assert.equal(q(".xf-count-after").textContent.trim(), "days to Christmas");
  // English has a space after the number, so the words keep their distance from it.
  assert.equal(q(".xf-count-number").dataset.spaced, "true");
  assert.ok(!q(".xf-count-before"));
});

test("Christmas Eve says one day, Christmas Day greets, and the days after show the page title", async (t) => {
  const eve = await hero(t, new Date(2026, 11, 24, 9));
  assert.equal(eve.q(".xf-count-number").textContent, "1");
  assert.equal(eve.q(".xf-count-after").textContent.trim(), "day to Christmas");
  // With no number left to count, the greeting takes the number's place.
  const day = await hero(t, new Date(2026, 11, 25, 9));
  assert.ok(!day.q(".xf-count-number"));
  assert.equal(day.q(".xf-count h1.xf-count-greeting").textContent, "Merry Christmas");
  const after = await hero(t, new Date(2026, 11, 28, 9));
  assert.ok(!after.q(".xf-count-number"));
  assert.equal(after.q(".xf-count h1.xf-count-greeting").textContent, "christmas.festival.title");
});

test("the countdown keeps each language's word order around the number", async (t) => {
  const ja = await hero(t, new Date(2026, 11, 14, 12), {
    table: { "{count} days to Christmas": "クリスマスまであと{count}日" },
  });
  assert.equal(ja.q(".xf-count-before").textContent.trim(), "クリスマスまであと");
  assert.equal(ja.q(".xf-count-number").textContent, "11");
  assert.equal(ja.q(".xf-count-after").textContent.trim(), "日");
  // Japanese puts no space around the number, so none is added.
  assert.ok(!ja.q(".xf-count-before").dataset.spaced);
  assert.ok(!ja.q(".xf-count-number").dataset.spaced);
  // A translation that leaves the number out is shown whole instead of losing words.
  const loose = await hero(t, new Date(2026, 11, 14, 12), {
    table: { "{count} days to Christmas": "Christmas is coming" },
  });
  assert.ok(!loose.q(".xf-count-number"));
  assert.equal(loose.q(".xf-count h1").textContent, "Christmas is coming");
});

test("the hero shows today's door and opens it", async (t) => {
  const opened = [];
  const date = new Date(2026, 11, 14, 12);
  const pick = christmas.christmasPick(date);
  const { q, host, click, saves } = await hero(t, date, { onOpen: (m) => opened.push(m.id) });
  assert.equal(q(".xf-panel h2").textContent, pick.name);
  // A Latin name on a right-to-left page keeps its own direction but not the far edge.
  assert.equal(q(".xf-panel h2 > bdi").textContent, pick.name);
  assert.ok(!q(".xf-panel h2").hasAttribute("dir"));
  // The name under the poster is for the eye; the heading already names the film.
  assert.equal(q(".xf-panel-poster-name").getAttribute("aria-hidden"), "true");
  assert.ok(q(".xf-panel-poster img").getAttribute("src").includes(pick.id));
  // The poster at the top of the page is wanted at once.
  assert.notEqual(q(".xf-panel-poster img").getAttribute("loading"), "lazy");
  assert.equal(q(".xf-panel .xf-overline").textContent, "christmas.advent.behind");
  await click(q(".xf-panel .xf-primary"));
  assert.deepEqual(opened, [pick.id]);
  assert.deepEqual([...new Set(saves)], [pick.id]);
  assert.equal(host.querySelectorAll("[data-save]").length, 1);
});

test("from Christmas Day the panel says today's pick and the film is named once", async (t) => {
  const eve = await hero(t, new Date(2026, 11, 24, 12));
  assert.equal(eve.q(".xf-panel .xf-overline").textContent, "christmas.advent.behind");
  for (const day of [14, 25, 27, 31]) {
    const date = new Date(2026, 11, day, 12);
    const { q, host } = await hero(t, date);
    const name = christmas.christmasPick(date).name;
    if (day > 24) {
      assert.equal(q(".xf-panel .xf-overline").textContent, "christmas.pick.eyebrow", `${day}`);
    }
    assert.equal(q(".xf-panel h2").textContent, name, `${day}`);
    // Only one line reads the film's name out; the one under the poster is for the eye.
    const named = [...host.querySelectorAll("h1, h2, h3, p, span, bdi")].filter(
      (el) =>
        el.textContent === name && !el.closest("[aria-hidden='true']") && !el.querySelector("*"),
    );
    assert.equal(named.length, 1, `${day}`);
    assert.equal(host.querySelectorAll(".xf-overline").length, 1, `${day}`);
  }
});

test("the jump buttons come after today's film, so View details is reached first", async (t) => {
  const date = new Date(2026, 11, 14, 12);
  const jumps = React.createElement("nav", { className: "xf-launch" }, "jumps");
  const { q, host } = await hero(t, date, { children: jumps });
  const order = [...host.querySelector(".xf-frost").children].map((el) => el.className);
  assert.deepEqual(order, ["xf-count", "xf-panel", "xf-jumps"]);
  assert.ok(q(".xf-jumps > .xf-launch"));
  // Nothing to jump to leaves no empty box under the count.
  const bare = await hero(t, date);
  assert.ok(!bare.q(".xf-jumps"));
});

test("a poster that does not load leaves the film's name in its place", async (t) => {
  const date = new Date(2026, 11, 14, 12);
  const { q } = await hero(t, date, { brokenImages: true });
  assert.ok(!q(".xf-panel-poster img"));
  assert.equal(
    q(".xf-panel-poster .xf-panel-poster-name").textContent,
    christmas.christmasPick(date).name,
  );
});

test("the panel tells the film's story once Cinemeta has it, and the tagline until then", async (t) => {
  const date = new Date(2026, 11, 14, 12);
  const pick = christmas.christmasPick(date);
  const { q, fetches, answer } = await hero(t, date);
  assert.equal(q(".xf-panel-story").textContent, "christmas.tagline");
  assert.deepEqual(
    fetches.map((f) => [f.type, f.id]),
    [[pick.type === "series" ? "series" : "movie", pick.id]],
  );
  await answer(pick.id, "Jack Skellington finds Christmas Town.");
  assert.equal(q(".xf-panel-story").textContent, "Jack Skellington finds Christmas Town.");
  assert.equal(q(".xf-panel-story").getAttribute("dir"), "auto");
});

test("the story is asked for in the app's language, as the detail page does", async (t) => {
  const date = new Date(2026, 11, 14, 12);
  const { overviews } = await hero(t, date);
  assert.ok(overviews.length > 0);
  assert.ok(overviews.every(([, translate]) => translate === true));
});

test("when Cinemeta cannot be reached the tagline stays and no error escapes", async (t) => {
  const escaped = [];
  const onRejection = (reason) => escaped.push(reason);
  process.on("unhandledRejection", onRejection);
  t.after(() => process.off("unhandledRejection", onRejection));
  const date = new Date(2026, 11, 14, 12);
  const { q, fail } = await hero(t, date);
  await fail(christmas.christmasPick(date).id);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(q(".xf-panel-story").textContent, "christmas.tagline");
  assert.deepEqual(escaped, []);
});

test("a late answer for yesterday's door never replaces today's story", async (t) => {
  const kit = frostHero();
  const day14 = new Date(2026, 11, 14, 23, 59);
  const day15 = new Date(2026, 11, 15, 0, 1);
  const page = await mount(
    t,
    React.createElement(kit.ChristmasFrostHero, { date: day14, onOpen() {} }),
  );
  await page.render(React.createElement(kit.ChristmasFrostHero, { date: day15, onOpen() {} }));
  const pick15 = christmas.christmasPick(day15);
  await kit.answer(christmas.christmasPick(day14).id, "Yesterday's story");
  assert.equal(page.host.querySelector(".xf-panel-story").textContent, "christmas.tagline");
  await kit.answer(pick15.id, "Today's story");
  assert.equal(page.host.querySelector(".xf-panel-story").textContent, "Today's story");
  assert.equal(page.host.querySelector(".xf-panel h2").textContent, pick15.name);
});

test("yesterday's story never shows on today's door, in either order of answers", async (t) => {
  const day14 = new Date(2026, 11, 14, 23, 59);
  const day15 = new Date(2026, 11, 15, 0, 1);
  const pick14 = christmas.christmasPick(day14);
  const pick15 = christmas.christmasPick(day15);

  // Yesterday's answer came before midnight: today's door waits on its own, with the tagline.
  const early = frostHero();
  const first = await mount(
    t,
    React.createElement(early.ChristmasFrostHero, { date: day14, onOpen() {} }),
  );
  await early.answer(pick14.id, "Yesterday's story");
  assert.equal(first.host.querySelector(".xf-panel-story").textContent, "Yesterday's story");
  await first.render(React.createElement(early.ChristmasFrostHero, { date: day15, onOpen() {} }));
  assert.equal(first.host.querySelector(".xf-panel-story").textContent, "christmas.tagline");

  // Today's answer came first and yesterday's was slow: the slow one changes nothing.
  const late = frostHero();
  const second = await mount(
    t,
    React.createElement(late.ChristmasFrostHero, { date: day14, onOpen() {} }),
  );
  await second.render(React.createElement(late.ChristmasFrostHero, { date: day15, onOpen() {} }));
  await late.answer(pick15.id, "Today's story");
  await late.answer(pick14.id, "Yesterday's story");
  assert.equal(second.host.querySelector(".xf-panel-story").textContent, "Today's story");
});

test("the hero holds the page's jump buttons", async (t) => {
  const { q } = await hero(t, new Date(2026, 11, 14, 12), {
    children: React.createElement("nav", { "data-launch": "" }),
  });
  assert.ok(q(".xf-frost [data-launch]"));
});

function section(state) {
  const calls = { dismiss: [], update: [], pageDefault: 0 };
  const views = { count: 0 };
  const isDismissed = (key) => key === "christmas" && state.dismissed;
  const dismiss = (key) => calls.dismiss.push(key);
  const update = (patch) => calls.update.push(patch);
  const timers = fakeTimers();
  const { useChristmasSection } = load("christmas/christmas-home.tsx", {
    "@/lib/christmas": christmas,
    "@/hooks/use-local-day": localDay(clockOf(state), timers, 3_600_000),
    "@/lib/christmas-season": christmasSeason,
    "@/lib/keyboard-navigation": { focusTvPageDefault: () => calls.pageDefault++ },
    "@/lib/onboarding": { useOnboarding: () => ({ isDismissed, dismiss }) },
    "@/lib/settings": { useSettings: () => ({ settings: state.settings, update }) },
    "@/views/home/home-types": {},
    "./christmas-entry": {
      ChristmasInvitation: ({ onOpen, onDismiss, collapsed }) =>
        React.createElement(
          "div",
          { "data-collapsed": String(collapsed) },
          React.createElement("button", { "data-christmas-invitation": "", onClick: onOpen }),
          React.createElement("button", { "data-dismiss": "", onClick: onDismiss }),
        ),
    },
    // Counts each load of the page's code.
    get "./christmas-view"() {
      views.count++;
      return {
        ChristmasView: ({ active, onBack }) =>
          React.createElement("button", {
            "data-christmas-page": "",
            "data-active": String(active),
            onClick: onBack,
          }),
      };
    },
  });
  const seen = [];
  function Probe() {
    const result = useChristmasSection(state.active ?? true);
    seen.push(result);
    // Home draws the invitation; `withoutBanner` stands for a Home that shows none.
    const invitation = state.withoutBanner ? null : result.invitation;
    return React.createElement(React.Fragment, null, invitation, result.surface);
  }
  return { Probe, seen, calls, timers, views };
}

const DECEMBER = new Date(2026, 11, 9, 12);
const NOVEMBER = new Date(2026, 10, 30, 12);
const settings = (patch = {}) => ({ christmasBanner: undefined, homeMode: "modern", ...patch });

test("Home gets the Christmas row in season, as one stable list", async (t) => {
  const state = { now: DECEMBER, dismissed: false, settings: settings() };
  const { Probe, seen } = section(state);
  const page = await mount(t, React.createElement(Probe));
  const rows = seen.at(-1).homeRows;
  assert.deepEqual(
    rows.map((row) => [row.key, row.name, row.type, row.hasMore, row.noDedup]),
    [["christmas-picks", "Christmas Picks", "movie", false, true]],
  );
  assert.deepEqual(
    rows[0].metas.map((meta) => meta.id),
    christmas.CHRISTMAS_HOME_PICKS.map((meta) => meta.id),
  );
  assert.equal(rows[0].fetcher, undefined);
  await page.render(React.createElement(Probe));
  // Home is memoized on this prop: a new array each render would redraw every row.
  assert.equal(seen.at(-1).homeRows, rows);
  assert.equal(seen.at(-1).placement, "small");
});

test("no Christmas row when the season is over, Christmas is switched off or Home is classic", async (t) => {
  for (const [label, state] of [
    ["out of season", { now: NOVEMBER, settings: settings() }],
    ["switched off", { now: DECEMBER, settings: settings({ christmasBanner: "disabled" }) }],
    ["classic Home", { now: DECEMBER, settings: settings({ homeMode: "classic" }) }],
  ]) {
    const { Probe, seen } = section({ dismissed: false, ...state });
    await mount(t, React.createElement(Probe));
    assert.deepEqual(seen.at(-1).homeRows, [], label);
  }
  const off = section({ now: NOVEMBER, dismissed: false, settings: settings() });
  const offPage = await mount(t, React.createElement(off.Probe));
  assert.equal(off.seen.at(-1).invitation, undefined);
  assert.equal(offPage.host.innerHTML, "");
  const hidden = section({
    now: DECEMBER,
    dismissed: false,
    settings: settings({ christmasBanner: "disabled" }),
  });
  await mount(t, React.createElement(hidden.Probe));
  assert.equal(hidden.seen.at(-1).invitation, undefined);
  // Classic Home keeps the banner: only the extra row is left out there.
  const classic = section({
    now: DECEMBER,
    dismissed: false,
    settings: settings({ homeMode: "classic" }),
  });
  await mount(t, React.createElement(classic.Probe));
  assert.notEqual(classic.seen.at(-1).invitation, undefined);
});

test("the invitation opens the Christmas page and Back returns to Home", async (t) => {
  const state = {
    now: DECEMBER,
    dismissed: false,
    settings: settings({ christmasBanner: "below-hero" }),
  };
  const { Probe, seen } = section(state);
  const { document, click } = await mount(t, React.createElement(Probe));
  assert.equal(seen.at(-1).open, false);
  assert.equal(seen.at(-1).placement, "below-hero");
  assert.equal(document.querySelector("[data-christmas-surface]"), null);
  await click(document.querySelector("[data-christmas-invitation]"));
  // The page is loaded on first use.
  await React.act(() => new Promise((done) => setTimeout(done, 0)));
  const surface = document.querySelector("[data-christmas-surface]");
  assert.equal(seen.at(-1).open, true);
  assert.equal(surface.hidden, false);
  assert.equal(surface.querySelector("[data-christmas-page]").dataset.active, "true");
  await click(surface.querySelector("[data-christmas-page]"));
  await React.act(() => new Promise((done) => setTimeout(done, 5)));
  assert.equal(seen.at(-1).open, false);
  // Kept mounted but out of reach, so the page keeps its place for the next visit.
  assert.equal(surface.hidden, true);
  assert.equal(surface.hasAttribute("inert"), true);
  assert.equal(surface.querySelector("[data-christmas-page]").dataset.active, "false");
  // Compared by attribute: a failed comparison of two DOM nodes takes minutes to print.
  assert.equal(document.activeElement?.hasAttribute("data-christmas-invitation"), true);
});

test("dismissing the banner keeps a small chip instead of switching Christmas off", async (t) => {
  const state = {
    now: DECEMBER,
    dismissed: false,
    settings: settings({ christmasBanner: "below-hero" }),
  };
  const { Probe, calls } = section(state);
  const { document, click, render } = await mount(t, React.createElement(Probe));
  assert.equal(document.querySelector("[data-collapsed]").dataset.collapsed, "false");
  await click(document.querySelector("[data-dismiss]"));
  assert.deepEqual(calls.dismiss, ["christmas"]);
  assert.deepEqual(calls.update, [{ christmasBanner: "small" }]);
  state.dismissed = true;
  state.settings = settings({ christmasBanner: "small" });
  const again = section(state);
  await render(React.createElement(again.Probe));
  assert.equal(document.querySelector("[data-collapsed]").dataset.collapsed, "true");
  assert.equal(again.seen.at(-1).homeRows.length, 1);
});

test("the season ending closes the Christmas page and takes Christmas off Home", async (t) => {
  const state = { now: DECEMBER, dismissed: false, settings: settings() };
  const { Probe, seen, calls, timers } = section(state);
  const { document, click, signal, unmount } = await mount(t, React.createElement(Probe));
  await click(document.querySelector("[data-christmas-invitation]"));
  await React.act(() => new Promise((done) => setTimeout(done, 0)));
  assert.equal(seen.at(-1).open, true);
  // One check waits, as far ahead as the season clock says.
  assert.deepEqual(
    [...timers.pending.values()].map((timer) => timer.delay),
    [3_600_000],
  );
  state.now = new Date(2027, 0, 1, 0, 0, 1);
  await timers.fire();
  await React.act(() => new Promise((done) => setTimeout(done, 5)));
  assert.equal(seen.at(-1).open, false);
  // The page was on screen, so focus goes to Home's default instead of staying on a hidden page.
  assert.equal(calls.pageDefault, 1);
  assert.equal(seen.at(-1).invitation, undefined);
  assert.deepEqual(seen.at(-1).homeRows, []);
  assert.equal(document.querySelector("[data-christmas-surface]").hidden, true);
  assert.equal(timers.pending.size, 1);
  // The window coming back checks at once: a sleeping computer does not run the timer on time.
  state.now = new Date(2027, 11, 1, 9);
  await signal(document, "visibilitychange");
  assert.notEqual(seen.at(-1).invitation, undefined);
  assert.equal(seen.at(-1).homeRows.length, 1);
  assert.equal(seen.at(-1).open, false);
  assert.equal(timers.pending.size, 1);
  await unmount();
  assert.equal(timers.pending.size, 0);
  await signal(document, "visibilitychange");
  assert.equal(timers.pending.size, 0);
});

const SIGNED_IN_SOURCE = {
  id: "spotify",
  status: "connected",
  capabilities: ["play"],
  anonymous: false,
};

function music(sources = { status: "ready", connections: [SIGNED_IN_SOURCE] }) {
  const asked = [];
  const played = [];
  const queued = [];
  const picked = [];
  const explored = [];
  const views = [];
  const artists = [];
  const backs = [];
  const now = { phase: "idle", id: null };
  const exports = load("christmas/christmas-music.tsx", {
    "@/components/music/music-collection-controls": {
      MusicCollectionControls: ({ tracks, onPlay }) =>
        React.createElement("button", {
          "data-collection": tracks.map((track) => track.id).join(","),
          onClick: () => onPlay(tracks[0], tracks),
        }),
    },
    "@/components/music/music-connections": {
      useMusicConnections: () => ({ ...sources, openConnections: () => asked.push("sources") }),
    },
    "@/lib/music/source-consent": sourceConsent,
    "@/components/music/music-navigate": {
      useMusicNavigate: () => ({ goToArtist: (name, track) => artists.push([name, track.id]) }),
    },
    "@/components/music/music-playlist-picker": {
      useMusicPlaylistPicker: () => ({ openPlaylistPicker: (track) => picked.push(track.id) }),
    },
    "@/components/music/music-track-row": {
      MusicTrackRow: (props) =>
        React.createElement(
          "div",
          {
            "data-track": props.track.id,
            "data-index": props.index,
            "data-now": String(props.nowPlaying),
            "data-paused": String(props.paused),
            "data-loading": String(props.loading),
            "data-duration": String(props.showDuration),
          },
          ...[
            "onPlay",
            "onAddToQueue",
            "onAddToPlaylist",
            "onGoToArtist",
            "onGoToAlbum",
            "onMoreLikeThis",
          ].map((name) =>
            React.createElement("button", { key: name, "data-do": name, onClick: props[name] }),
          ),
        ),
    },
    "@/lib/christmas-music": christmasMusic,
    "@/lib/i18n": i18n,
    "./christmas-image": image,
    "@/lib/music/navigation": {
      requestMusicExplore: (request) => explored.push([request.kind, request.track.id]),
    },
    "@/lib/music/now-playing-key": { nowPlayingMatches: (state, track) => state.id === track.id },
    "@/lib/music/player": { enqueueMusic: (track) => queued.push(track.id) },
    "@/lib/music/use-now-playing": { useMusicNowPlaying: () => now },
    "@/lib/section-back": { useSectionBack: (onBack, active) => backs.push([onBack, active]) },
    "@/lib/settings": { useSettings: () => ({ settings: { rowTitleScale: 1 } }) },
    "@/lib/view": { useView: () => ({ setView: (view) => views.push(view) }) },
    "@/views/spooktober/spooktober-playlist": {
      useSpooktoberMusicPlayback: () => ({
        play: (track, queue) => played.push([track.id, queue.map((item) => item.id)]),
      }),
    },
  });
  return { ...exports, asked, played, queued, picked, explored, views, artists, backs, now };
}

test("the music shelf offers every playlist and opens the one that is picked", async (t) => {
  const { ChristmasMusic } = music();
  const opened = [];
  const { document, click } = await mount(
    t,
    React.createElement(ChristmasMusic, { onOpen: (id) => opened.push(id) }),
  );
  const cards = [...document.querySelectorAll("button[data-christmas-mix]")];
  assert.deepEqual(
    cards.map((card) => card.dataset.christmasMix),
    christmasMusic.CHRISTMAS_PLAYLISTS.map((playlist) => playlist.id),
  );
  for (const [index, card] of cards.entries()) {
    const playlist = christmasMusic.CHRISTMAS_PLAYLISTS[index];
    assert.ok(card.textContent.includes(`christmas.playlist.${playlist.id}.title`));
    assert.ok(card.textContent.includes(`christmas.playlist.${playlist.id}.description`));
    assert.ok(
      card.textContent.includes(
        `music.trackCount${JSON.stringify({ count: playlist.tracks.length })}`,
      ),
    );
    assert.deepEqual(
      [...card.querySelectorAll("img")].map((image) => image.getAttribute("src")),
      playlist.tracks.slice(0, 4).map((track) => track.artwork),
    );
  }
  await click(cards[1]);
  assert.deepEqual(opened, [christmasMusic.CHRISTMAS_PLAYLISTS[1].id]);
});

test("a cover that cannot be loaded leaves its quarter empty and the others in place", async (t) => {
  const { ChristmasMusic } = music();
  const { document, signal } = await mount(t, React.createElement(ChristmasMusic, { onOpen() {} }));
  const covers = document.querySelector(".christmas-mix-covers");
  const artwork = christmasMusic.CHRISTMAS_PLAYLISTS[0].tracks.map((track) => track.artwork);
  await signal(covers.querySelectorAll("img")[1], "error");
  assert.deepEqual(
    [...covers.children].map((quarter) => quarter.querySelector("img")?.getAttribute("src")),
    [artwork[0], undefined, artwork[2], artwork[3]],
  );
});

test("today's pick opens its title and keeps its name when the picture cannot be loaded", async (t) => {
  const { ChristmasPick } = load("christmas/christmas-pick.tsx", {
    "lucide-react": { ArrowRight: () => null },
    "@/lib/i18n": i18n,
    "./christmas-image": image,
  });
  const [first, second] = christmas.CHRISTMAS_ADVENT;
  const opened = [];
  const onOpen = (meta) => opened.push(meta.id);
  const { host, render, click, signal } = await mount(
    t,
    React.createElement(ChristmasPick, { meta: first, onOpen }),
  );
  const pick = host.querySelector("button");
  assert.equal(pick.querySelector("img").getAttribute("src"), first.background);
  // The pick is the first thing on the page: its picture is not held back.
  assert.equal(pick.querySelector("img").hasAttribute("loading"), false);
  assert.ok(pick.textContent.includes("christmas.pick.eyebrow"));
  await signal(pick.querySelector("img"), "error");
  assert.equal(pick.querySelector("img"), null);
  assert.equal(pick.querySelector("strong").textContent, first.name);
  // The next day's pick is a new picture: one failure must not hide every later one.
  await render(React.createElement(ChristmasPick, { meta: second, onOpen }));
  assert.equal(pick.querySelector("img").getAttribute("src"), second.background);
  assert.equal(pick.querySelector("strong").textContent, second.name);
  await click(pick);
  assert.deepEqual(opened, [second.id]);
});

test("a playlist lists its songs in order and plays a song with the whole list queued", async (t) => {
  const kit = music();
  const playlist = christmasMusic.CHRISTMAS_PLAYLISTS[2];
  const ids = playlist.tracks.map((track) => track.id);
  const onBack = () => {};
  const { document, click } = await mount(
    t,
    React.createElement(kit.ChristmasPlaylistPage, {
      playlistId: playlist.id,
      active: true,
      onBack,
    }),
  );
  const rows = [...document.querySelectorAll(".christmas-playlist-rows > li > [data-track]")];
  assert.deepEqual(
    rows.map((row) => row.dataset.track),
    ids,
  );
  assert.deepEqual(
    rows.map((row) => Number(row.dataset.index)),
    ids.map((_, index) => index + 1),
  );
  assert.ok(rows.every((row) => row.dataset.duration === "true" && row.dataset.now === "false"));
  assert.equal(document.querySelector("[data-collection]").dataset.collection, ids.join(","));
  assert.equal(document.querySelector("h1").textContent, `christmas.playlist.${playlist.id}.title`);
  assert.equal(document.activeElement?.id, "christmas-playlist-title");
  assert.deepEqual(kit.backs.at(-1), [onBack, true]);

  const act = (row, name) => click(rows[row].querySelector(`[data-do="${name}"]`));
  await act(3, "onPlay");
  assert.deepEqual(kit.played, [[ids[3], ids]]);
  await click(document.querySelector("[data-collection]"));
  assert.deepEqual(kit.played.at(-1), [ids[0], ids]);
  await act(4, "onAddToQueue");
  await act(5, "onAddToPlaylist");
  await act(6, "onGoToArtist");
  await act(7, "onGoToAlbum");
  await act(8, "onMoreLikeThis");
  assert.deepEqual(kit.queued, [ids[4]]);
  assert.deepEqual(kit.picked, [ids[5]]);
  assert.deepEqual(kit.artists, [[playlist.tracks[6].artist, ids[6]]]);
  assert.deepEqual(kit.explored, [
    ["album", ids[7]],
    ["similar", ids[8]],
  ]);
  assert.deepEqual(kit.views, ["music", "music"]);
});

test("the song that is playing is marked in its playlist, and a parked playlist is out of reach", async (t) => {
  const kit = music();
  const playlist = christmasMusic.CHRISTMAS_PLAYLISTS[0];
  kit.now.id = playlist.tracks[1].id;
  kit.now.phase = "resolving";
  const props = { playlistId: playlist.id, onBack: () => {} };
  const { document, render } = await mount(
    t,
    React.createElement(kit.ChristmasPlaylistPage, { ...props, active: true }),
  );
  const marks = () =>
    [...document.querySelectorAll("[data-track]")].flatMap((row) =>
      row.dataset.now === "true"
        ? [[row.dataset.track, row.dataset.loading, row.dataset.paused]]
        : [],
    );
  assert.deepEqual(marks(), [[playlist.tracks[1].id, "true", "false"]]);
  // Only that song shows the loading mark while its source is looked up.
  assert.deepEqual(
    [...document.querySelectorAll("[data-track]")].filter((row) => row.dataset.loading === "true")
      .length,
    1,
  );
  kit.now.phase = "paused";
  await render(React.createElement(kit.ChristmasPlaylistPage, { ...props, active: true }));
  assert.deepEqual(marks(), [[playlist.tracks[1].id, "false", "true"]]);
  await render(React.createElement(kit.ChristmasPlaylistPage, { ...props, active: false }));
  assert.equal(document.querySelector(".christmas-playlist").hasAttribute("inert"), true);
  assert.equal(kit.backs.at(-1)[1], false);
});

function christmasPage(state) {
  const calls = { grids: [], metas: [], backs: [], scrolls: [], dates: [] };
  const timers = fakeTimers();
  class Clock extends Date {
    constructor(...args) {
      if (args.length > 0) super(...args);
      else super(state.now);
    }
  }
  const stub = (name, props, ...children) => React.createElement(name, props, ...children);
  const { ChristmasView } = load(
    "christmas/christmas-view.tsx",
    {
      "@/components/back-to-top": { BackToTop: () => null },
      "@/components/pick-card": { PickCard: ({ meta }) => stub("i", { "data-card": meta.id }) },
      "@/hooks/use-local-day": localDay(Clock, timers, 60_000),
      "@/components/row": {
        Row: ({ title, scrollKey, onViewAll, children }) =>
          stub(
            "section",
            { "data-row": scrollKey, "data-title": title },
            stub("button", { "data-view-all": "", onClick: onViewAll }),
            children,
          ),
        ScrollRootContext: React.createContext(null),
        usePosterRow: () => ({}),
      },
      "@/lib/christmas": christmas,
      "@/lib/features/install": {
        useInstallFeatures: () => ({ music: state.music }),
        useInstallFeaturesReady: () => state.ready,
      },
      "@/lib/i18n": i18n,
      "@/lib/section-back": {
        useSectionBack: (onBack, active) => calls.backs.push([onBack, active]),
      },
      "@/lib/view": {
        useScrollMemory: () => {},
        useView: () => ({
          openGrid: (spec) => calls.grids.push(spec),
          openMeta: (meta) => calls.metas.push(meta.id),
        }),
      },
      "@/views/spooktober/spooktober-playlist": {
        SpooktoberMusicProvider: ({ active, children }) =>
          stub("div", { "data-music-provider": String(active) }, children),
      },
      "./christmas-music": {
        ChristmasMusic: ({ onOpen }) =>
          stub("button", { "data-christmas-mix": "pop", onClick: () => onOpen("pop") }),
        ChristmasPlaylistPage: ({ playlistId, active, onBack }) =>
          stub("button", {
            "data-playlist": playlistId,
            "data-active": String(active),
            onClick: onBack,
          }),
      },
      "@/lib/christmas-festival": { FESTIVAL: { shows: [] }, festivalFilms: () => [] },
      "./christmas-art": { ChristmasPageSnow: () => null },
      "./christmas-frost-hero": {
        ChristmasFrostHero: ({ date, onOpen, children }) =>
          stub(
            "header",
            { "data-hero": "" },
            stub("button", {
              "data-pick": christmas.christmasPick(date).id,
              onClick: () => onOpen(christmas.christmasPick(date)),
            }),
            children,
          ),
      },
      "./christmas-advent": {
        ChristmasAdvent: ({ date, onOpen, entryToken }) => {
          calls.dates.push(date);
          return stub("button", {
            "data-calendar": `${date.getMonth() + 1}-${date.getDate()}`,
            "data-entry": String(entryToken),
            onClick: () => onOpen(christmas.CHRISTMAS_ADVENT[0]),
          });
        },
      },
      "./christmas-festival": {
        FestivalLaunch: ({ music }) => stub("nav", { "data-launch": String(music) }),
        NightPlanner: () => stub("section", { "data-plan": "" }),
        FestivalCreators: () => stub("section", { "data-makers": "" }),
        FestivalShelf: ({ title, items }) =>
          stub(
            "section",
            { "data-title": title },
            ...items.map((meta) => stub("i", { "data-card": meta.id, key: meta.id })),
          ),
        FestivalCollections: () => stub("section", { "data-collections": "" }),
        FestivalStars: () => null,
        FestivalPostcards: () => null,
        FestivalCarol: () => null,
        FestivalSpecials: () => null,
        FestivalAfterDark: () => null,
        FestivalReading: () => null,
      },
    },
    { Date: Clock, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
  );
  return { ChristmasView, calls, timers };
}

const pageState = (patch = {}) => ({
  now: new Date(2026, 11, 8, 12),
  ready: true,
  music: true,
  ...patch,
});

test("the Christmas page has its music only when the music component is installed", async (t) => {
  const filmRows = christmas.CHRISTMAS_ROWS.map((row) => row.title);
  for (const [label, state, shown] of [
    ["not installed", pageState({ music: false }), false],
    ["not known yet", pageState({ ready: false }), false],
    ["installed", pageState(), true],
  ]) {
    const kit = christmasPage(state);
    const { host } = await mount(
      t,
      React.createElement(kit.ChristmasView, { active: true, onBack() {} }),
    );
    assert.equal(host.querySelectorAll("[data-christmas-mix]").length, shown ? 1 : 0, label);
    assert.equal(host.querySelectorAll("[data-music-provider]").length, shown ? 1 : 0, label);
    // The jump buttons sit in the hero, where the first screen shows them.
    // The jump buttons offer Music only when the page has it.
    assert.equal(host.querySelector("[data-hero] [data-launch]").dataset.launch, String(shown));
    assert.equal(host.querySelectorAll("[data-launch]").length, 1);
    assert.ok(host.querySelector("[data-calendar]"));
    assert.ok(host.querySelector("[data-plan]"));
    assert.ok(host.querySelector("[data-makers]"));
    assert.ok(host.querySelector("[data-collections]"));
    assert.ok(filmRows.every((key) => typeof key === "string"));
  }
});

test("native Christmas page passes the full classics catalog and today's title to its sections", async (t) => {
  const kit = christmasPage(pageState());
  const { host, click } = await mount(
    t,
    React.createElement(kit.ChristmasView, { active: true, onBack() {} }),
  );
  const row = christmas.CHRISTMAS_ROWS.find((row) => row.id === "classics");
  const shown = host.querySelector(`[data-title="${row.title}"]`);
  assert.deepEqual(
    [...shown.querySelectorAll("[data-card]")].map((card) => card.dataset.card),
    row.metas.map((meta) => meta.id),
  );
  const pick = christmas.christmasPick(new Date(2026, 11, 8, 12));
  await click(host.querySelector(`[data-pick="${pick.id}"]`));
  await click(host.querySelector("[data-calendar]"));
  assert.deepEqual(kit.calls.metas, [pick.id, christmas.CHRISTMAS_ADVENT[0].id]);
});

test("each visit from Home hands the calendar a new entry, so its doors clear again", async (t) => {
  const kit = christmasPage(pageState());
  const { host, render } = await mount(
    t,
    React.createElement(kit.ChristmasView, { active: true, onBack() {}, entryToken: 1 }),
  );
  assert.equal(host.querySelector("[data-calendar]").dataset.entry, "1");
  await render(
    React.createElement(kit.ChristmasView, { active: true, onBack() {}, entryToken: 2 }),
  );
  assert.equal(host.querySelector("[data-calendar]").dataset.entry, "2");
});

test("Back leaves an open playlist first, then the page, which starts at the top next time", async (t) => {
  const kit = christmasPage(pageState());
  let left = 0;
  const { host, document, click } = await mount(
    t,
    React.createElement(kit.ChristmasView, { active: true, onBack: () => left++ }),
  );
  const main = host.querySelector("main");
  main.scrollTo = (to) => kit.calls.scrolls.push(to.top);
  assert.equal(kit.calls.backs.at(-1)[1], true);
  assert.equal(host.querySelector("[data-playlist]"), null);

  await click(host.querySelector("[data-christmas-mix]"));
  const playlist = host.querySelector("[data-playlist]");
  assert.equal(playlist.dataset.playlist, "pop");
  assert.equal(playlist.dataset.active, "true");
  // The page waits under the playlist, out of reach: Back now belongs to the playlist alone.
  assert.equal(main.hasAttribute("inert"), true);
  assert.equal(main.hasAttribute("data-covered"), true);
  assert.equal(kit.calls.backs.at(-1)[1], false);
  assert.equal(left, 0);

  await click(playlist);
  await React.act(() => new Promise((done) => setTimeout(done, 5)));
  assert.equal(host.querySelector("[data-playlist]"), null);
  assert.equal(main.hasAttribute("inert"), false);
  assert.equal(main.hasAttribute("data-covered"), false);
  assert.equal(document.activeElement?.dataset.christmasMix, "pop");
  assert.equal(kit.calls.backs.at(-1)[1], true);
  assert.deepEqual(kit.calls.scrolls, []);

  await React.act(() => kit.calls.backs.at(-1)[0]());
  assert.equal(left, 1);
  assert.deepEqual(kit.calls.scrolls, [0]);
});

test("a parked Christmas page gives Back away and stops watching the clock", async (t) => {
  const kit = christmasPage(pageState());
  const { render, document, signal } = await mount(
    t,
    React.createElement(kit.ChristmasView, { active: true, onBack() {} }),
  );
  assert.equal(kit.timers.pending.size, 1);
  await render(React.createElement(kit.ChristmasView, { active: false, onBack() {} }));
  assert.equal(kit.calls.backs.at(-1)[1], false);
  assert.equal(kit.timers.pending.size, 0);
  await signal(document, "visibilitychange");
  assert.equal(kit.timers.pending.size, 0);
});

test("the page moves to the next day at midnight and when the window comes back", async (t) => {
  const state = pageState({ now: new Date(2026, 11, 8, 23, 59, 30) });
  const kit = christmasPage(state);
  const { host, document, signal } = await mount(
    t,
    React.createElement(kit.ChristmasView, { active: true, onBack() {} }),
  );
  const shows = () => [
    host.querySelector("[data-calendar]").dataset.calendar,
    host.querySelector("[data-pick]").dataset.pick,
  ];
  const pick = (day) => christmas.christmasPick(new Date(2026, 11, day, 12)).id;
  assert.deepEqual(shows(), ["12-8", pick(8)]);
  assert.deepEqual(
    [...kit.timers.pending.values()].map((timer) => timer.delay),
    [60_000],
  );

  // The same day again: the page keeps the very same date, so nothing is drawn anew.
  const before = kit.calls.dates.length;
  await signal(document, "visibilitychange");
  assert.equal(kit.calls.dates.length, before);
  assert.equal(kit.timers.pending.size, 1);

  state.now = new Date(2026, 11, 9, 0, 0, 1);
  await kit.timers.fire();
  assert.deepEqual(shows(), ["12-9", pick(9)]);
  assert.equal(kit.timers.pending.size, 1);

  // A computer that slept through midnight: no timer ran, the window just shows again.
  state.now = new Date(2026, 11, 10, 7);
  await signal(document, "visibilitychange");
  assert.deepEqual(shows(), ["12-10", pick(10)]);
  assert.equal(kit.timers.pending.size, 1);
});

test("switching Christmas off in Settings closes its page as well", async (t) => {
  const state = { now: DECEMBER, dismissed: false, settings: settings() };
  const { Probe, seen, calls } = section(state);
  const { document, click, render } = await mount(t, React.createElement(Probe));
  await click(document.querySelector("[data-christmas-invitation]"));
  await React.act(() => new Promise((done) => setTimeout(done, 0)));
  const surface = document.querySelector("[data-christmas-surface]");
  assert.equal(seen.at(-1).open, true);
  // Home stays mounted, inactive, while Settings is on top, so the choice reaches an open page.
  state.active = false;
  state.settings = settings({ christmasBanner: "disabled" });
  await render(React.createElement(Probe));
  await React.act(() => new Promise((done) => setTimeout(done, 5)));
  assert.equal(seen.at(-1).open, false);
  // Focus stays in Settings, where the user is.
  assert.equal(calls.pageDefault, 0);
  assert.equal(surface.hidden, true);
  assert.equal(surface.hasAttribute("inert"), true);
  assert.equal(surface.querySelector("[data-christmas-page]").dataset.active, "false");
  // Switched on again, Home is back as it was and the page stays closed.
  state.settings = settings();
  await render(React.createElement(Probe));
  assert.equal(seen.at(-1).open, false);
  assert.notEqual(seen.at(-1).invitation, undefined);
});

test("Back from the page hands focus to the page's default when the banner is gone", async (t) => {
  const state = { now: DECEMBER, dismissed: false, settings: settings() };
  const { Probe, calls } = section(state);
  const { document, click, render } = await mount(t, React.createElement(Probe));
  await click(document.querySelector("[data-christmas-invitation]"));
  await React.act(() => new Promise((done) => setTimeout(done, 0)));
  state.withoutBanner = true;
  await render(React.createElement(Probe));
  await click(document.querySelector("[data-christmas-page]"));
  await React.act(() => new Promise((done) => setTimeout(done, 5)));
  assert.equal(calls.pageDefault, 1);
});

test("a dismissed banner placed below the hero still shows in full", async (t) => {
  const state = {
    now: DECEMBER,
    dismissed: true,
    settings: settings({ christmasBanner: "below-hero" }),
  };
  const { Probe, seen } = section(state);
  const { document } = await mount(t, React.createElement(Probe));
  assert.equal(seen.at(-1).placement, "below-hero");
  assert.equal(document.querySelector("[data-collapsed]").dataset.collapsed, "false");
});

test("with no music source on, a song asks to turn one on instead of playing", async (t) => {
  const playlist = christmasMusic.CHRISTMAS_PLAYLISTS[0];
  for (const [label, sources, asked, played] of [
    ["none on", { status: "ready", connections: [] }, ["sources", "sources"], 0],
    ["one on", { status: "ready", connections: [SIGNED_IN_SOURCE] }, [], 2],
    // Until the sources are known a press plays, as it did before.
    ["still loading", { status: "loading", connections: [] }, [], 2],
  ]) {
    const kit = music(sources);
    const { host, click } = await mount(
      t,
      React.createElement(kit.ChristmasPlaylistPage, {
        playlistId: playlist.id,
        active: true,
        onBack() {},
      }),
    );
    await click(host.querySelector("[data-collection]"));
    await click(host.querySelector('[data-track] [data-do="onPlay"]'));
    assert.deepEqual(kit.asked, asked, label);
    assert.equal(kit.played.length, played, label);
  }
});

function spooktoberHome(state) {
  const homes = [];
  const timers = fakeTimers();
  const { SpooktoberHome } = load(
    "spooktober/spooktober-home.tsx",
    {
      "@/views/home": {
        Home: (props) => {
          homes.push(props);
          return null;
        },
      },
      "@/lib/spooktober-season": {
        isSpooktoberSeason: () => false,
        nextSpooktoberDateCheck: () => 60_000,
      },
      "@/lib/view": { useView: () => ({ setView() {} }) },
      "@/lib/spooktober-navigation": {
        SPOOKTOBER_PLAYLIST_EVENT: "spooktober-playlist",
        takeSpooktoberPlaylistRequest: () => null,
      },
      "@/views/christmas/christmas-home": { useChristmasSection: () => state.christmas },
      "./spooktober-entry": { SpooktoberInvitation: () => null },
      "./spooktober-loading": { SpooktoberLoadingScene: () => null },
      "@/lib/onboarding": { useOnboarding: () => ({ isDismissed: () => false, dismiss() {} }) },
      "@/lib/settings": { useSettings: () => ({ settings: {}, update() {} }) },
    },
    { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
  );
  return { SpooktoberHome, homes };
}

test("Home is out of reach while the Christmas page covers it", async (t) => {
  const christmasSection = (open) => ({
    open,
    invitation: undefined,
    placement: "small",
    homeRows: [],
    surface: null,
  });
  const state = { christmas: christmasSection(false) };
  const kit = spooktoberHome(state);
  const { host, render } = await mount(
    t,
    React.createElement(kit.SpooktoberHome, { active: true }),
  );
  const base = host.querySelector(".spooktober-home-base");
  assert.equal(kit.homes.at(-1).active, true);
  assert.equal(base.hasAttribute("inert"), false);
  state.christmas = christmasSection(true);
  await render(React.createElement(kit.SpooktoberHome, { active: true }));
  assert.equal(kit.homes.at(-1).active, false);
  assert.equal(base.hasAttribute("inert"), true);
  assert.equal(base.style.visibility, "hidden");
});

/** Settings' "Seasonal events" group on the state's day, with the stored choices in `state`. */
function seasonalSettings(state) {
  const h = React.createElement;
  return load("settings/theme-panel/seasonal-section.tsx", {
    "@/components/dropdown": {
      Dropdown: ({ value, options, onChange }) =>
        h(
          "div",
          { "data-value": value },
          options.map((option) =>
            h("button", { key: option.value, onClick: () => onChange(option.value) }, option.value),
          ),
        ),
    },
    "@/lib/christmas-season": {
      isChristmasSeason: () => christmasSeason.isChristmasSeason(state.now),
    },
    "@/lib/spooktober-season": {
      isSpooktoberSeason: () => spooktoberSeason.isSpooktoberSeason(state.now),
    },
    "@/lib/i18n": i18n,
    "@/lib/settings": {
      useSettings: () => ({
        settings: state.settings,
        update: (patch) => state.updates.push(patch),
      }),
    },
    "../icons": { Moon: () => null, Snowflake: () => null },
    "../kit": {
      SettingGroup: ({ children }) => h("div", null, children),
      SettingRow: ({ label, children }) => h("div", { "data-row": label }, children),
    },
    "../shared": { Section: ({ title, children }) => h("section", { title }, children) },
  }).SeasonalEventsSection;
}

test("Settings offers the Christmas banner only in December", async (t) => {
  const state = { now: DECEMBER, settings: settings(), updates: [] };
  const Section = seasonalSettings(state);
  const page = await mount(t, React.createElement(Section));
  const rows = () => [...page.host.querySelectorAll("[data-row]")].map((row) => row.dataset.row);
  assert.deepEqual(rows(), ["christmas.settings.banner"]);
  assert.equal(page.host.querySelector("[data-value]").dataset.value, "small");
  await page.click(
    [...page.host.querySelectorAll("button")].find((b) => b.textContent === "below-hero"),
  );
  assert.deepEqual(state.updates, [{ christmasBanner: "below-hero" }]);
  for (const day of [new Date(2026, 11, 1), new Date(2026, 11, 31, 23, 59)]) {
    state.now = day;
    await page.render(React.createElement(Section));
    assert.deepEqual(rows(), ["christmas.settings.banner"], day.toDateString());
  }
  state.settings = settings({ christmasBanner: "disabled" });
  await page.render(React.createElement(Section));
  assert.equal(page.host.querySelector("[data-value]").dataset.value, "disabled");
  // Out of December the group has no Christmas row; in October it holds Spooktober's alone.
  state.now = new Date(2026, 9, 15, 12);
  await page.render(React.createElement(Section));
  assert.deepEqual(rows(), ["Spooktober banner"]);
  for (const day of [NOVEMBER, new Date(2027, 0, 1), new Date(2027, 5, 1)]) {
    state.now = day;
    await page.render(React.createElement(Section));
    assert.ok(!page.host.querySelector("section"), day.toDateString());
  }
});

test("the top has one page heading and one film heading, and the line over the film is plain text", async (t) => {
  const { q, host } = await hero(t, new Date(2026, 11, 14, 12));
  const headings = [...host.querySelectorAll("h1, h2, h3, h4, h5, h6, [role='heading']")];
  assert.deepEqual(
    headings.map((h) => h.tagName),
    ["H1", "H2"],
  );
  assert.equal(q(".xf-panel .xf-overline").tagName, "P");
  // The glow is the poster a second time; only the poster itself is for readers.
  assert.equal(q(".xf-panel-glow").getAttribute("aria-hidden"), "true");
});

test("the card's facts line gives the year and the genres in the page's language", async (t) => {
  const date = new Date(2026, 11, 14, 12);
  const pick = christmas.christmasPick(date);
  const film = christmasFestival.festivalMeta(pick.id) ?? pick;
  const genres = (film.genres ?? []).slice(0, 2);
  assert.ok(film.releaseInfo && genres.length > 0, "the fixture film needs a year and a genre");
  const table = Object.fromEntries(genres.map((genre) => [genre, `translated:${genre}`]));
  const { q } = await hero(t, date, { table });
  const line = q(".xf-panel-meta").textContent;
  assert.ok(line.includes(film.releaseInfo), line);
  for (const genre of genres) assert.ok(line.includes(`translated:${genre}`), line);
});

test("pointing at or focusing the invitation loads the page before it opens", async (t) => {
  const prepared = [];
  const { ChristmasInvitation } = load("christmas/christmas-entry.tsx", {
    "lucide-react": { ArrowRight: () => null, X: () => null },
    "@/lib/i18n": i18n,
    "./christmas-art": { ChristmasHills: () => null, ChristmasTree: () => null },
  });
  for (const collapsed of [false, true]) {
    const page = await mount(
      t,
      React.createElement(ChristmasInvitation, {
        collapsed,
        onOpen() {},
        onDismiss() {},
        onPrepare: () => prepared.push(collapsed),
      }),
    );
    const invitation = page.host.querySelector("[data-christmas-invitation]");
    // React reads pointer entry from a bubbling pointerover.
    await React.act(() =>
      invitation.dispatchEvent(
        new page.document.defaultView.MouseEvent("pointerover", { bubbles: true }),
      ),
    );
    await React.act(() => invitation.focus());
    assert.deepEqual(prepared.splice(0), [collapsed, collapsed], `collapsed: ${collapsed}`);
  }
});

test("a page loaded before the click is drawn on the click, with no empty frame", async (t) => {
  const state = { now: DECEMBER, dismissed: false, settings: settings() };
  const { Probe, seen, views } = section(state);
  const page = await mount(t, React.createElement(Probe));
  assert.equal(views.count, 0, "nothing loads before the invitation is reached");
  seen.at(-1).invitation.props.onPrepare();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(views.count, 1);
  // A plain act runs no promise: the page has to be there from the click alone.
  React.act(() => page.host.querySelector("[data-christmas-invitation]").click());
  assert.ok(page.host.querySelector("[data-christmas-page]"), "the page waits behind Suspense");
});

test("a page opened before its code was loaded stays the same page when opened again", async (t) => {
  const state = { now: DECEMBER, dismissed: false, settings: settings() };
  const { Probe, seen } = section(state);
  const page = await mount(t, React.createElement(Probe));
  // No pointer or focus first: the page comes through Suspense, as it always did.
  await page.click(page.host.querySelector("[data-christmas-invitation]"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await React.act(async () => {});
  const first = page.host.querySelector("[data-christmas-page]");
  assert.ok(first);
  await page.click(first);
  seen.at(-1).invitation.props.onPrepare();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await page.click(page.host.querySelector("[data-christmas-invitation]"));
  assert.ok(page.host.querySelector("[data-christmas-page]") === first, "the page was drawn anew");
});
