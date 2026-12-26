import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { useRef, useState, type ReactNode } from "react";
import { usePageHandover } from "../src/lib/page-handover.ts";
import { withDomPage, type DomPage } from "./helpers/module-dom.ts";
import { cssRules, cssValue } from "./helpers/css-rules.ts";

const PAGE_RULES = cssRules(readFileSync(new URL("../src/index.css", import.meta.url), "utf8"))
  .map((rule) => ({ ...rule, selectors: rule.selectors.filter((s) => s.includes("[data-page-")) }))
  .filter(({ selectors }) => selectors.length > 0 && !selectors.some((s) => s.includes("::")));

const LOADING = <div className="animate-pulse" />;

/** The pages as App.tsx keeps them: one layer each, only the one in front active. */
function Pages(props: { top: string; layers: Record<string, ReactNode>; allowed?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  usePageHandover(host, props.allowed ?? true);
  return (
    <div ref={host}>
      {Object.entries(props.layers).map(([name, page]) => (
        <div key={name} id={name} className={name === props.top ? "harbor-layer-active" : "hidden"}>
          {page}
        </div>
      ))}
    </div>
  );
}

async function pages(
  run: (
    page: DomPage & {
      show: (top: string, layers: Record<string, ReactNode>, allowed?: boolean) => Promise<void>;
      wait: (ms: number) => Promise<void>;
      /** What lies over the page in front, if anything. */
      over: () => string | null;
      /** The room of the pages gets another width. */
      resize: (width: number) => void;
    },
  ) => Promise<void>,
  reducedMotion = false,
) {
  const g = globalThis as Record<string, any>;
  let before: Array<readonly [string, unknown]> = [];
  await withDomPage(async (page) => {
    let resized: (entries: unknown[]) => void = () => {};
    const mine = {
      ResizeObserver: class {
        constructor(callback: typeof resized) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
      requestAnimationFrame: page.window.requestAnimationFrame.bind(page.window),
      cancelAnimationFrame: page.window.cancelAnimationFrame.bind(page.window),
      MutationObserver: (page.window as any).MutationObserver,
      matchMedia: () => ({ matches: reducedMotion }),
      innerWidth: 1600,
      innerHeight: 900,
    };
    before = Object.keys(mine).map((key) => [key, g[key]] as const);
    Object.assign(g, mine);
    const { prototype } = (page.window as any).Element;
    prototype.getBoundingClientRect = () => ({
      width: 90,
      height: 90,
      top: 0,
      bottom: 90,
      left: 0,
    });
    prototype.scrollTo = function (at: { top: number }) {
      this.scrollTop = at.top;
    };
    const wait = (ms: number) => page.act(() => new Promise<void>((done) => setTimeout(done, ms)));
    await run({
      ...page,
      wait,
      resize: (width) => resized([{ contentRect: { width, height: 900 } }]),
      show: (top, layers, allowed) =>
        page.render(<Pages top={top} layers={layers} allowed={allowed} />),
      over: () => page.document.querySelector("[data-page-leaving]")?.textContent ?? null,
    });
  }).finally(() => {
    for (const [key, value] of before) g[key] = value;
  });
}
const text = (value: string) => <p key={value}>{value}</p>;

test("the old page stays until the next one has something to show", () =>
  pages(async ({ document, show, wait, over }) => {
    await show("home", { home: text("Home") });
    assert.equal(over(), null, "nothing lies over the first page");
    await show("shows", { home: text("Home"), shows: null });
    await wait(400);
    assert.equal(over(), "Home", "an empty page would be a black window");
    await show("shows", { home: text("Home"), shows: LOADING });
    await show("shows", { home: text("Home"), shows: text("Shows") });
    await wait(250);
    assert.equal(over(), null);
    assert.equal(document.querySelectorAll("[data-page-leaving], [style*='--page']").length, 0);
  }));

test("a page that takes long is shown unfinished, and one that stays empty as well", () =>
  pages(async ({ show, wait, over }) => {
    await show("home", { home: text("Home") });
    await show("shows", {
      home: text("Home"),
      shows: (
        <div>
          {LOADING}
          <p>Shows</p>
        </div>
      ),
    });
    await wait(150);
    assert.equal(over(), "Home");
    await wait(450);
    assert.equal(over(), null);
    await show("empty", { shows: text("Shows"), empty: null });
    await wait(700);
    assert.equal(over(), "Shows");
    await wait(900);
    assert.equal(over(), null);
  }));

test("a page that React takes away stays too, where it was scrolled to and without its film", () =>
  pages(async ({ document, window, show, wait, over }) => {
    const title = (name: string) => (
      <main key={name}>
        <p>{name}</p>
        <video />
      </main>
    );
    await show("title", { title: title("One Piece") });
    const main = document.querySelector("main")!;
    main.scrollTop = 700;
    main.dispatchEvent(new window.Event("scroll"));
    main.scrollTop = 0;
    await show("title", { title: <main key="next" /> });
    assert.equal(over(), "One Piece");
    assert.equal(document.querySelector("[data-page-leaving] main")?.scrollTop, 700);
    assert.equal(document.querySelectorAll("video").length, 0);
    await show("title", { title: title("Bleach") });
    await wait(250);
    assert.equal(document.querySelectorAll("main").length, 1, "nothing is left behind");
    await show("games", { games: [text("Dock"), text("Games")] });
    await wait(250);
    await show("home", { home: null });
    assert.equal(over(), "DockGames", "the whole layer, when that goes");
  }));

// A size asked for, and scrolling is that too, makes the browser work out both pages at once. What
// changes how they look afterwards makes it do so again.
test("a page put back is scrolled once both pages look the way they stay", () =>
  pages(async ({ document, window, show }) => {
    const { prototype } = (window as any).Element;
    const scrollTo = prototype.scrollTo;
    const looks: Array<[string, string]> = [];
    const outside = (el: Element | null) => {
      const copy = el!.cloneNode(false) as Element;
      return copy.outerHTML;
    };
    const both = () =>
      [document.querySelector("[data-page-removed]"), document.getElementById("home")]
        .map(outside)
        .join(" ");
    prototype.scrollTo = function (at: { top: number }) {
      looks.push([both(), String(at.top)]);
      scrollTo.call(this, at);
    };
    const shows = (
      <main>
        <p>Shows</p>
      </main>
    );
    await show("shows", { shows });
    const main = document.querySelector("main")!;
    main.scrollTop = 700;
    main.dispatchEvent(new window.Event("scroll"));
    await show("home", { shows: null, home: null });
    assert.equal(looks.length, 1);
    assert.deepEqual(looks[0], [both().replace(/ ?--page-left: 0px;/, ""), "700"]);
  }));

test("a page that waits is not seen, nor what comes in its place meanwhile", () =>
  pages(async ({ document, show, wait, act }) => {
    const hidden = () =>
      [...document.querySelectorAll("#shows > *")].map(
        (el) => cssValue(PAGE_RULES, el, "opacity") === "0 !important",
      );
    // The page's own code comes later: App.tsx is not drawn again for it.
    let arrive!: () => void;
    function Late() {
      const [here, setHere] = useState(false);
      arrive = () => setHere(true);
      return here ? (
        <main>
          {LOADING}
          <p>Shows</p>
        </main>
      ) : (
        LOADING
      );
    }
    const home = text("Home");
    await show("home", { home });
    await show("shows", { home, shows: <Late /> });
    const arriving = document.getElementById("shows")!;
    assert.equal(arriving.hasAttribute("inert"), true);
    assert.deepEqual(hidden(), [true]);
    await act(() => arrive());
    assert.equal(document.querySelectorAll("#shows > main").length, 1);
    assert.deepEqual(hidden(), [true]);
    await wait(500);
    assert.deepEqual(hidden(), [false]);
    assert.equal(arriving.hasAttribute("inert"), false);
    assert.equal(document.querySelectorAll("[data-page-part]").length, 0);
  }));

// A rule that ends in "> *" is for the page alone, but the browser cannot tell from the attribute
// which elements that is: it styles all of them anew, each time the attribute changes.
test("no change of an arriving page's state is a change for everything in it", () => {
  const all = PAGE_RULES.flatMap(({ selectors }) => selectors).filter((selector) =>
    /\[data-page-arriving[^\]]*\].*[\s>]\*(::?[\w-]+)*$/.test(selector),
  );
  assert.deepEqual(all, []);
});

test("a page whose own code came later is known by what it shows now", () =>
  pages(async ({ show, over, act }) => {
    let arrive!: () => void;
    function Late() {
      const [ready, setReady] = useState(false);
      arrive = () => setReady(true);
      return ready ? <main>Games</main> : LOADING;
    }
    await show("games", { games: <Late /> });
    await act(() => arrive());
    await show("home", { games: null, home: null });
    assert.equal(over(), "Games");
  }));

test("a page that was here before is let in at once", () =>
  pages(async ({ document, show, wait }) => {
    const layers = { home: LOADING, shows: text("Shows") };
    await show("home", layers);
    await show("shows", layers);
    await wait(250);
    await show("home", layers);
    assert.equal(document.getElementById("home")?.getAttribute("data-page-arriving"), "shown");
  }));

test("parts and rows that are not built yet count as unfinished", () =>
  pages(async ({ show, wait, over }) => {
    const home = text("Home");
    const parts = {
      part: <div className="harbor-lazy-cull" aria-hidden="true" />,
      place: <div aria-busy="true" />,
    };
    for (const [name, notBuilt] of Object.entries(parts)) {
      const page = (more: ReactNode) => (
        <div>
          <h1>{name}</h1>
          {more}
        </div>
      );
      await show("home", { home });
      await show(name, { home, [name]: page(notBuilt) });
      await wait(120);
      assert.equal(over(), "Home", name);
      await show(name, { home, [name]: page(<p>Built</p>) });
      await wait(60);
      assert.notEqual(over(), null, "it fades, it does not wait");
      await wait(200);
      assert.equal(over(), null);
    }
  }));

test("a page that was here before but still looks for its scroll place is waited for", () =>
  pages(async ({ document, show, wait }) => {
    const at = (id: string) => document.getElementById(id)?.getAttribute("data-page-arriving");
    const layers = { home: text("Home"), shows: text("Shows") };
    await show("home", layers);
    await show("shows", layers);
    await wait(250);
    const home = document.querySelector<HTMLElement>("#home > p")!;
    home.style.opacity = "0";
    await show("home", layers);
    await wait(60);
    assert.equal(at("home"), "waiting");
    home.style.opacity = "";
    await wait(60);
    assert.equal(at("home"), "shown");
  }));

test("changing again before the next page came into sight keeps the one that was in sight", () =>
  pages(async ({ document, show, over, resize }) => {
    const home = text("Home");
    const width = () =>
      document
        .querySelector<HTMLElement>("[data-page-leaving]")
        ?.style.getPropertyValue("--page-width");
    await show("home", { home });
    resize(1600);
    await show("shows", { home, shows: null });
    resize(1900);
    await show("movies", { home, shows: null, movies: null });
    assert.equal(over(), "Home");
    assert.equal(width(), "1600px", "though the page between them had more room");
    assert.equal(document.querySelectorAll("[data-page-leaving]").length, 1);
    await show("home", { home, shows: null, movies: null });
    assert.equal(over(), null, "and going back to it needs no change at all");
  }));

test("nothing lies over the player, the list of sources or what follows them", () =>
  pages(async ({ show, over }) => {
    const home = text("Home");
    await show("home", { home });
    await show("player", { home, player: text("Player") }, false);
    assert.equal(over(), null);
    await show("shows", { home, shows: null }, true);
    assert.equal(over(), null);
  }));

test("with less motion the pages change without a fade", () =>
  pages(async ({ show, wait, over }) => {
    await show("home", { home: text("Home") });
    await show("shows", { home: text("Home"), shows: text("Shows") });
    await wait(60);
    assert.equal(over(), null);
  }, true));
