import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import {
  centerWebOsShelf,
  revealWebOsCard,
  scrollWebOsRow,
} from "../src/lib/keyboard-navigation/webos-scroll.ts";
import { adjacentPoster } from "../src/lib/keyboard-navigation/poster-grid.ts";
import { moveFocus, focusTvPageDefault } from "../src/lib/keyboard-navigation.ts";
import { recycledRange, stationaryRows } from "../src/lib/virtual-grid-range.ts";

test("uniform grids keep stable slots at partial boundaries and never skip visible rows", () => {
  const range = (startIndex, endIndex, count = 100) =>
    recycledRange({ startIndex, endIndex, count, overscan: 2 }, 9);
  assert.deepEqual(range(0, 3, 3), [0, 1, 2]);
  assert.deepEqual(range(0, 3), range(0, 4));
  const a = range(15, 18);
  const b = range(16, 20);
  assert.equal(a.length, 9);
  assert.equal(b.length, 9);
  assert.deepEqual(a.slice(1), b.slice(0, -1));
  assert.equal(a[0] % 9, b.at(-1) % 9);
  const slots = (indices) =>
    stationaryRows(indices.map((index) => ({ index }))).map((row) => row.index);
  assert.deepEqual(slots([]), []);
  assert.deepEqual(slots(a), [18, 19, 20, 21, 13, 14, 15, 16, 17]);
  assert.deepEqual(slots(b), [18, 19, 20, 21, 22, 14, 15, 16, 17]);
  assert.deepEqual(range(98, 99), [91, 92, 93, 94, 95, 96, 97, 98, 99]);
});

test("new poster pages fill spare rows progressively without delaying visible items", () => {
  const range = (startIndex, endIndex, ready, count = 100) =>
    recycledRange({ startIndex, endIndex, count, overscan: 2 }, 9, ready);
  assert.deepEqual(range(0, 2, 0), [0, 1, 2]);
  assert.deepEqual(range(0, 2, 4), [0, 1, 2, 3]);
  assert.deepEqual(range(0, 2, 9, 4), [0, 1, 2, 3]);
  assert.deepEqual(range(0, 5, 4), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(range(1, 5, 0), range(1, 5, 9));
  assert.deepEqual(range(15, 18, 0), range(15, 18, 9));
});

test("webOS walks lists and transport locally, with spatial fallback at boundaries", (t) => {
  const { window } = new JSDOM(
    "<html data-harbor-webos><body><div data-tv-list><button>A</button><button>B</button></div><div data-tv-control-bar><button>C</button><button>D</button></div><button>E</button></body></html>",
  );
  const { document } = window;
  for (const key of [
    "window",
    "document",
    "Event",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
  ]) {
    const prior = globalThis[key];
    globalThis[key] = window[key];
    t.after(() => {
      globalThis[key] = prior;
    });
  }
  const [a, b, c, d, e] = document.querySelectorAll("button");
  let unrelated = 0;
  for (const [i, el] of [a, b, c, d, e].entries()) {
    el.getBoundingClientRect = () => {
      if (el === e) unrelated++;
      return new window.DOMRect(el === d ? 120 : 0, el === d ? 240 : i * 120, 100, 100);
    };
    el.getClientRects = () => [el.getBoundingClientRect()];
    el.scrollIntoView = () => {};
  }
  a.focus();
  moveFocus("down");
  assert.equal(document.activeElement, b);
  assert.equal(unrelated, 0);
  moveFocus("down");
  assert.equal(document.activeElement, c);
  unrelated = 0;
  moveFocus("right");
  assert.equal(document.activeElement, d);
  assert.equal(unrelated, 0);
  b.disabled = true;
  a.focus();
  moveFocus("down");
  assert.equal(document.activeElement, c);
});

test("Up from the first canvas row returns to the preceding catalog controls before chrome", (t) => {
  const { window } = new JSDOM(
    '<html data-harbor-webos><body><header data-tv-top-chrome><button>Search</button></header><main data-catalog-page><button>Resume</button><button data-scene-home="standard" data-scene-catalog="standard-shows">Shows</button></main></body></html>',
  );
  const { document } = window;
  for (const key of [
    "window",
    "document",
    "Event",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "CustomEvent",
  ]) {
    const prior = globalThis[key];
    globalThis[key] = window[key];
    t.after(() => {
      globalThis[key] = prior;
    });
  }
  const [chrome, resume, scene] = document.querySelectorAll("button");
  for (const el of [chrome, resume, scene]) {
    el.getBoundingClientRect = () =>
      new window.DOMRect(
        0,
        el === chrome ? 0 : el === resume ? -250 : 48,
        800,
        el === scene ? 984 : 45,
      );
    el.getClientRects = () => [el.getBoundingClientRect()];
    el.scrollIntoView = () => {};
  }
  scene.focus();
  scene.addEventListener("harbor:scene-move", (e) => e.preventDefault(), { once: true });
  moveFocus("up");
  assert.equal(document.activeElement, scene);
  moveFocus("up");
  assert.equal(document.activeElement, resume);
});

test("poster grids respect wrap, partial rows and hidden cells", (t) => {
  const { window } = new JSDOM("<main>" + "<button>Card</button>".repeat(5) + "</main>");
  for (const key of ["window", "HTMLElement"]) {
    const prior = globalThis[key];
    globalThis[key] = window[key];
    t.after(() => {
      globalThis[key] = prior;
    });
  }
  const cells = window.document.querySelectorAll("button");
  cells.forEach((cell, i) =>
    Object.defineProperties(cell, {
      offsetWidth: { value: 80 },
      offsetLeft: { value: (i % 3) * 100 },
      offsetTop: { value: Math.floor(i / 3) * 120 },
    }),
  );
  assert.equal(adjacentPoster(cells[1], "down", false), cells[4]);
  assert.equal(adjacentPoster(cells[3], "up", true), cells[0]);
  assert.equal(adjacentPoster(cells[2], "right", false), null);
  assert.equal(adjacentPoster(cells[2], "right", true), cells[3]);
  assert.equal(adjacentPoster(cells[2], "down", false), null);
  cells[1].disabled = true;
  assert.equal(adjacentPoster(cells[0], "right", false), null);
  const parent = window.document.querySelector("main");
  parent.innerHTML = [5, 6]
    .map(
      (i) =>
        `<div data-virtual-grid-row data-index="${i}">${"<div><button></button></div>".repeat(i === 5 ? 3 : 2)}</div>`,
    )
    .join("");
  const virtual = parent.querySelectorAll("button");
  for (const el of virtual) Object.defineProperty(el, "offsetWidth", { value: 80 });
  assert.equal(adjacentPoster(virtual[1], "down", false), virtual[4]);
  assert.equal(adjacentPoster(virtual[4], "up", false), virtual[1]);
  assert.equal(adjacentPoster(virtual[2], "down", false), null);
  assert.equal(adjacentPoster(virtual[0], "right", false), virtual[1]);
  assert.equal(adjacentPoster(virtual[3], "left", false), null);
  parent.appendChild(parent.firstElementChild);
  assert.equal(adjacentPoster(virtual[1], "down", false), virtual[4]);
  assert.equal(adjacentPoster(virtual[4], "up", false), virtual[1]);
  parent.firstElementChild.dataset.index = "8";
  assert.equal(adjacentPoster(virtual[1], "down", false), null);
});

test("catalog moves stay local and respect direction and hidden cells", () => {
  const { window } = new JSDOM(
    '<div class="harbor-row-track"><div><button>A</button></div><div><button>B</button></div><div><button>C</button></div></div><button>D</button>',
  );
  const { document, HTMLElement } = window;
  Object.assign(globalThis, {
    window,
    document,
    HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
  });
  const [a, b, c, d] = document.querySelectorAll("button");
  const track = document.querySelector(".harbor-row-track");
  let unrelated = 0;
  for (const [i, el] of [a, b, c, d].entries()) {
    el.getBoundingClientRect = () => {
      if (el === d) unrelated++;
      return new window.DOMRect(
        (track.style.direction === "rtl" ? 3 - i : i) * 120,
        el === d ? 300 : 0,
        100,
        100,
      );
    };
    el.getClientRects = () => [el.getBoundingClientRect()];
    el.scrollIntoView = () => {};
  }
  a.focus();
  moveFocus("right");
  assert.equal(document.activeElement, b);
  assert.equal(unrelated, 0);
  track.style.direction = "rtl";
  moveFocus("left");
  assert.equal(document.activeElement, c);
  assert.equal(unrelated, 0);
  b.hidden = true;
  moveFocus("right");
  assert.equal(document.activeElement, a);
  const shell = document.createElement("div");
  shell.className = "harbor-row-shell";
  track.before(shell);
  shell.append(track);
  const next = shell.cloneNode(true);
  shell.after(next);
  const below = next.querySelector("button");
  below.getBoundingClientRect = () => new window.DOMRect(360, 150, 100, 100);
  below.getClientRects = () => [below.getBoundingClientRect()];
  below.scrollIntoView = () => {};
  a.focus();
  unrelated = 0;
  moveFocus("down");
  assert.equal(document.activeElement, below);
  moveFocus("up");
  assert.equal(document.activeElement, a);
  assert.equal(unrelated, 0);
  document.documentElement.dataset.harborWebos = "";
  document.body.dataset.homePage = "";
  document.body.getBoundingClientRect = () => new window.DOMRect(0, 10, 600, 300);
  const nextTrack = next.querySelector(".harbor-row-track");
  nextTrack.getBoundingClientRect = () => new window.DOMRect(0, 150, 600, 100);
  next.getBoundingClientRect = () => new window.DOMRect(0, 100, 600, 150);
  Object.defineProperty(document.body, "scrollHeight", { value: 2000 });
  document.body.scrollTop = 80;
  const calls = [];
  document.body.scrollTo = (options) => calls.push(options);
  below.scrollIntoView = () => calls.push("nested");
  moveFocus("down");
  assert.deepEqual(calls, [{ top: 95, behavior: "smooth" }]);
  // An offscreen column also needs horizontal scrolling.
  a.focus();
  nextTrack.getBoundingClientRect = () => new window.DOMRect(0, 150, 400, 100);
  moveFocus("down");
  assert.equal(calls.at(-1), "nested");
  window.close();
});

test("LG scrolls only the active horizontal track and releases it on exit", () => {
  const { window } = new JSDOM(
    '<main data-home-page><section class="harbor-row-track"><button>A</button><button>B</button></section><button>C</button></main>',
  );
  const { document, Node } = window;
  Object.assign(globalThis, { window, document, Node });
  const [a, b, c] = document.querySelectorAll("button");
  const track = a.parentElement;
  const calls = [];
  track.parentElement.getBoundingClientRect = () => new window.DOMRect(0, 0, 600, 600);
  track.getBoundingClientRect = () => new window.DOMRect(10, 0, 400, 200);
  track.scrollTo = (options) => calls.push(options);
  a.getBoundingClientRect = () => new window.DOMRect(335, 0, 100, 160);
  a.focus();
  assert.ok(revealWebOsCard(a));
  assert.deepEqual(calls, [{ left: 33, behavior: "smooth" }]);
  b.focus();
  assert.ok(track.hasAttribute("data-webos-horizontal"));
  c.focus();
  assert.ok(!track.hasAttribute("data-webos-horizontal"));
  window.close();
});

test("LG can reverse a native move without waiting for its old destination", () => {
  const calls = [];
  const page = { scrollTop: 100, scrollTo: (opts) => calls.push(opts.top) };
  scrollWebOsRow(page, 500, "smooth");
  page.scrollTop = 350;
  scrollWebOsRow(page, 100, "smooth");
  assert.deepEqual(calls, [500, 100]);
});

test("LG header and card share a destination, and wheel input interrupts a rapid repeat", () => {
  const { window } = new JSDOM(
    '<main data-home-page><section class="harbor-row-shell"><button>Heading</button><button>Card</button></section></main>',
  );
  const { document } = window;
  const frames = new Map();
  let next = 0;
  Object.assign(globalThis, {
    window,
    document,
    requestAnimationFrame: (fn) => (frames.set(++next, fn), next),
    cancelAnimationFrame: (id) => frames.delete(id),
  });
  const page = document.querySelector("main");
  const shelf = document.querySelector("section");
  const [header, card] = document.querySelectorAll("button");
  let y = 400;
  const native = [];
  Object.defineProperty(page, "scrollHeight", { value: 2000 });
  page.scrollTo = (opts) => native.push(opts.top);
  page.getBoundingClientRect = () => new window.DOMRect(0, 0, 800, 600);
  shelf.getBoundingClientRect = () => new window.DOMRect(0, y - page.scrollTop, 800, 200);
  header.focus();
  assert.ok(centerWebOsShelf(header));
  page.scrollTop = 100;
  card.focus();
  assert.ok(centerWebOsShelf(card));
  assert.deepEqual(native, [200]);
  y += 350;
  centerWebOsShelf(card);
  assert.equal(frames.size, 1);
  y += 350;
  centerWebOsShelf(card);
  assert.equal(frames.size, 1);
  page.dispatchEvent(new window.Event("wheel"));
  assert.equal(frames.size, 0);
  assert.deepEqual(native, [200]);
  window.close();
});

test("page entry skips parked controls and avoids measuring the rest of the catalog", (t) => {
  const { window } = new JSDOM(
    '<html data-harbor-webos><body><div data-tv-list><button>A</button><button>B</button></div><section hidden><button data-tv-initial-focus></button></section><main><div tabindex="0"><button></button></div><button></button><button></button></main></body></html>',
  );
  const { document } = window;
  t.after(() => window.close());
  for (const key of [
    "window",
    "document",
    "Event",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
  ]) {
    const prior = globalThis[key];
    globalThis[key] = window[key];
    t.after(() => {
      globalThis[key] = prior;
    });
  }
  const reads = new Set();
  const list = document.querySelector("[data-tv-list]");
  for (const el of document.querySelectorAll("button,[tabindex]")) {
    el.getBoundingClientRect = () => {
      reads.add(el);
      return new window.DOMRect(0, 0, 80, 30);
    };
    el.getClientRects = () => [el.getBoundingClientRect()];
    el.scrollIntoView = () => {};
  }
  list.firstElementChild.focus();
  moveFocus("down");
  list.remove();
  const [parent, nested, preferred, tail] = document.querySelectorAll(
    "main [tabindex],main button",
  );
  const scrolls = [];
  parent.scrollIntoView = (options) => scrolls.push(options.block);
  reads.clear();
  focusTvPageDefault();
  assert.equal(document.activeElement, parent);
  assert.deepEqual(scrolls, ["nearest"]);
  assert.equal(reads.has(tail), false);
  nested.setAttribute("data-tv-initial-focus", "");
  preferred.setAttribute("data-tv-initial-focus", "");
  focusTvPageDefault();
  assert.equal(document.activeElement, preferred);
  assert.equal(reads.has(tail), false);
  document.querySelector("main").setAttribute("data-tv-focus-scope", "");
  preferred.hidden = true;
  focusTvPageDefault();
  assert.equal(document.activeElement, parent);
  assert.equal(reads.has(tail), false);

  // Buttons floating over the page are there first; the highlight waits for the page.
  const shown = (el) => {
    el.getBoundingClientRect = () => new window.DOMRect(0, 0, 80, 30);
    el.getClientRects = () => [el.getBoundingClientRect()];
    el.scrollIntoView = () => {};
    return el;
  };
  document.body.innerHTML =
    '<div class="harbor-bp-proxy"><button>Big Picture</button></div><div data-harbor-topbar-content><button>Watch together</button></div><nav data-tv-nav-zone><button>Home</button></nav><main></main>';
  document.querySelectorAll("button").forEach(shown);
  focusTvPageDefault({ navFallback: false });
  assert.ok(document.activeElement === document.body);
  const play = shown(document.createElement("button"));
  document.querySelector("main").append(play);
  focusTvPageDefault({ navFallback: false });
  assert.ok(document.activeElement === play);
});

test("a TV remote reaches the page's Play button from the sidebar, the top bar and back up", (t) => {
  const { window } = new JSDOM(
    `<html data-harbor-webos><body>
      <nav data-harbor-sidebar><button id="movies">Movies</button></nav>
      <header><div data-harbor-topbar-content><button id="back">Back</button><button id="search">Search</button></div></header>
      <div data-layer-inactive><button id="home" data-tv-initial-focus>Play</button></div>
      <main><button id="customize">Customize layout</button><section id="hero"><button id="play" data-tv-initial-focus>Play</button></section>
      <button id="row">First row</button></main></body></html>`,
  );
  const { document } = window;
  window.HTMLElement.prototype.scrollTo = () => {};
  for (const key of [
    "window",
    "document",
    "Event",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
  ]) {
    const prior = globalThis[key];
    globalThis[key] = window[key];
    t.after(() => {
      globalThis[key] = prior;
    });
  }
  const at = {
    movies: [10, 300, 200, 50],
    back: [300, 20, 80, 40],
    search: [700, 20, 500, 40],
    play: [320, 700, 120, 48],
    row: [240, 1000, 1600, 300],
    customize: [1700, 820, 150, 30],
    home: [320, 700, 120, 48],
  };
  for (const [id, box] of Object.entries(at)) {
    const el = document.getElementById(id);
    el.getBoundingClientRect = () => new window.DOMRect(...box);
    el.getClientRects = () => [el.getBoundingClientRect()];
    el.scrollIntoView = () => {};
  }
  const go = (from, dir) => {
    document.getElementById(from).focus();
    moveFocus(dir);
    return document.activeElement.id;
  };
  assert.equal(go("movies", "right"), "play");
  assert.equal(go("search", "down"), "play");

  // Inside a hero zone, Down never climbs back to the top bar and Up can reach it.
  document.getElementById("hero").setAttribute("data-tv-hero-zone", "");
  assert.notEqual(go("play", "down"), "back");
  assert.equal(go("play", "up"), "back");
  assert.equal(go("back", "up"), "back");

  // With the page scrolled, the floating bar is nearer than the hero, but comes after it.
  at.play[1] = -60;
  at.customize[1] = -40;
  at.row[1] = 300;
  assert.equal(go("row", "up"), "customize");
  document.getElementById("customize").hidden = true;
  assert.equal(go("row", "up"), "play");
  document.getElementById("customize").hidden = false;
  // A banner above the hero leads to the bar, not down into the hero.
  at.customize[1] = 100;
  at.play[1] = 700;
  assert.ok(["back", "search"].includes(go("customize", "up")));
  at.customize[1] = 820;
  at.row[1] = 1000;

  // Opening a title focuses its own Play, not the one on the page kept behind it.
  document.activeElement.blur();
  focusTvPageDefault();
  assert.equal(document.activeElement.id, "play");
  document.activeElement.blur();
  moveFocus("down");
  assert.equal(document.activeElement.id, "play");

  // Once the hero has scrolled away, the sidebar enters whatever is on screen.
  at.play[1] = -400;
  assert.notEqual(go("movies", "right"), "play");
});
