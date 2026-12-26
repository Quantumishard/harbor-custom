// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import "./_localstorage-stub.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import type { Root } from "react-dom/client";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const dirIconRules = read("index.css").match(/^[^\n{}]*\.dir-icon \{[^}]*\}/gm)!;

// JSDOM knows neither the `scale` property nor :dir(), so the rules that mirror with them are
// matched by hand: every one of them turns an element round once more.
const mirrorSelectors = ["", "views/games/"].flatMap((folder) =>
  readdirSync(new URL(`../src/${folder}`, import.meta.url))
    .filter((name) => name.endsWith(".css"))
    .flatMap((name) =>
      [...read(folder + name).matchAll(/([^{}]+)\{[^{}]*\bscale:\s*-1 1;[^{}]*\}/g)].map((rule) =>
        rule[1]
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/:dir\((\w+)\)/g, ':is([dir="$1"], [dir="$1"] *)')
          .trim(),
      ),
    ),
);

const dom = new JSDOM(
  `<!doctype html><html><head><style>${dirIconRules.join("\n")} [dir="rtl"] * { direction: rtl }</style></head><body></body></html>`,
  { url: "http://localhost/" },
);
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  getComputedStyle: window.getComputedStyle.bind(window),
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  IntersectionObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
});
Object.assign(window, { matchMedia: globalThis.matchMedia });

const { createRoot } = await import("react-dom/client");
const i18n = await import("../src/lib/i18n/index.ts");
const horizontalScroll = await import("../src/lib/horizontal-scroll.ts");
const navArrow = await import("../src/components/nav-arrow.tsx");
const { setUiLanguage, t } = i18n;
const { NavArrow, NavChevron, RailChevron } = navArrow;
const { ensureUiLocale } = await import("../src/lib/i18n/load-locale.ts");
await ensureUiLocale("ar");

let root: Root | undefined;
let host: HTMLElement;

async function unmount() {
  await React.act(() => root?.unmount());
  root = undefined;
}

async function render(element: React.ReactNode, language: "en" | "ar", wrapper = "<div id=app>") {
  await unmount();
  setUiLanguage(language);
  document.body.innerHTML = wrapper;
  host = document.querySelector<HTMLElement>("#app")!;
  root = createRoot(host);
  await React.act(async () => root!.render(element));
}

afterEach(async () => {
  await unmount();
  setUiLanguage("en");
});

const turned = (value: string, property: string) =>
  Number(new RegExp(`(?:^|;)\\s*${property}:\\s*(?:rotate\\()?(-?\\d+)deg`).exec(value)?.[1] ?? 0);

/** Which way the arrow really points once the page's direction and every rule had their say. */
function points(svg: Element): string {
  let mirrored = false;
  let degrees = Number(
    /^rotate\((-?\d+) /.exec(svg.firstElementChild!.getAttribute("transform") ?? "")?.[1] ?? 0,
  );
  for (let node: Element | null = svg; node; node = node.parentElement) {
    const inline = node.getAttribute("style") ?? "";
    degrees += turned(inline, "rotate") + turned(inline, "transform");
    if (getComputedStyle(node).transform === "scaleX(-1)") mirrored = !mirrored;
    for (const selector of mirrorSelectors) if (node.matches(selector)) mirrored = !mirrored;
  }
  const way = ["right", "down", "left", "up"][(((degrees / 90) % 4) + 4) % 4];
  if (!mirrored) return way;
  return way === "left" ? "right" : way === "right" ? "left" : way;
}
const arrows = () => [...host.querySelectorAll("svg")].map(points);
const labels = () => [...host.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));

const both = (
  <>
    <NavChevron dir="left" />
    <NavChevron dir="right" />
  </>
);

test("the arrows at a row's start and end point outwards in both reading directions", async () => {
  await render(both, "en");
  assert.deepEqual(arrows(), ["left", "right"]);
  await render(both, "ar");
  assert.deepEqual(arrows(), ["right", "left"]);
});

test("arrows that point up and down do not care about the reading direction", async () => {
  const vertical = (
    <>
      <NavChevron dir="up" />
      <NavChevron dir="down" />
    </>
  );
  for (const language of ["en", "ar"] as const) {
    await render(vertical, language);
    assert.deepEqual(arrows(), ["up", "down"]);
  }
});

test("an open group still turns its down arrow round", async () => {
  // .pokemon-map-group and .games-recommend-history do it with the `rotate` property, which an
  // inline `rotate` on the arrow would overrule.
  await render(<NavChevron dir="down" />, "en");
  assert.equal(
    /(?:^|;)\s*rotate:/.test(host.querySelector("svg")!.getAttribute("style") ?? ""),
    false,
  );
});

test("an arrow fixed to the real left or right keeps its direction", async () => {
  const fixed = (
    <>
      <NavChevron dir="left" physical />
      <NavArrow dir="right" physical label="next" onClick={() => {}} />
    </>
  );
  for (const language of ["en", "ar"] as const) {
    await render(fixed, language);
    assert.deepEqual(arrows(), ["left", "right"]);
  }
});

test("no Games stylesheet turns the arrows a second time", async () => {
  const spots = [
    '<div class="games-library-news"><div class="games-page-controls"><button id=app class="games-icon-button">',
    '<div class="games-recommendations"><div class="games-page-controls"><button id=app class="games-icon-button">',
    '<div class="games-rom-chart-actions"><button id=app class="games-icon-button">',
    '<div class="games-content-rail"><button class="group/edge"><span id=app>',
  ];
  for (const spot of spots) {
    await render(both, "ar", spot);
    assert.deepEqual(arrows(), ["right", "left"], spot);
  }
});

test("a rail's arrows are named after the side they sit on", async () => {
  const rail = (
    <>
      <RailChevron side="left" visible onClick={() => {}} />
      <RailChevron side="right" visible onClick={() => {}} />
    </>
  );
  await render(rail, "en");
  assert.deepEqual(labels(), [t("Scroll left"), t("Scroll right")]);
  await render(rail, "ar");
  assert.deepEqual(arrows(), ["right", "left"]);
  assert.deepEqual(labels(), [t("Scroll right"), t("Scroll left")]);
});

test("ArrowedScrollRow turns its arrows once", async () => {
  const { ArrowedScrollRow } = screen("components/arrowed-scroll-row.tsx", {
    "./nav-arrow": navArrow,
    "./row": { isCovered: () => false },
    "@/lib/view": {
      useViewActions: () => ({ rememberRowScroll: nothing, recallRowScroll: () => null }),
    },
  });
  await render(<ArrowedScrollRow scrollKey="x">x</ArrowedScrollRow>, "en");
  assert.deepEqual(arrows(), ["left", "right"]);
  await render(<ArrowedScrollRow scrollKey="x">x</ArrowedScrollRow>, "ar");
  assert.deepEqual(arrows(), ["right", "left"]);
  assert.deepEqual(labels(), [t("Scroll right"), t("Scroll left")]);
});

/** Runs one screen file with stand-ins, so a rail can be tried without the app around it. */
function screen(path: string, stubs: Record<string, unknown>) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports = {} as Record<string, React.ComponentType<Record<string, unknown>>>;
  const known: Record<string, unknown> = {
    react: React,
    "react/jsx-runtime": jsx,
    "@/lib/i18n": i18n,
    "@/lib/horizontal-scroll": horizontalScroll,
    "@/components/nav-arrow": navArrow,
    ...stubs,
  };
  new Function("require", "exports", outputText)((name: string) => known[name] ?? {}, exports);
  return exports;
}
const nothing = () => null;
const entries = Array.from({ length: 6 }, (_, i) => ({ id: `m${i}`, chapterId: "c", title: "" }));

test("the manga rails move to the side their arrow points to", async () => {
  const { MangaContinue } = screen("views/manga/manga-continue.tsx", {
    "@/lib/profiles": { useProfiles: () => ({ activeId: "p" }) },
    "@/lib/manga-progress": { CONTINUE_READING_LIMIT: 9, useMangaProgressList: () => entries },
    "@/lib/use-manga-context": { useMangaContext: () => ({ ref: null }) },
    "@/components/poster": { Poster: nothing },
    "lucide-react": { Loader2: nothing, X: nothing, ListX: nothing, Check: nothing },
  });
  const { MangaRecommendedRail } = screen("views/manga/manga-extras.tsx", {
    "@/lib/manga/related": { similarManga: async () => entries },
    "@/components/poster": { Poster: nothing },
  });
  const moves: string[] = [];
  window.HTMLElement.prototype.scrollBy = ((to: ScrollToOptions) => {
    moves.push(to.left! < 0 ? "left" : "right");
  }) as typeof window.HTMLElement.prototype.scrollBy;
  for (const rail of [
    <MangaContinue onResume={() => {}} />,
    <MangaRecommendedRail title="a" mangaId="b" onOpen={() => {}} />,
  ]) {
    for (const language of ["en", "ar"] as const) {
      await render(rail, language);
      const buttons = [...host.querySelectorAll<HTMLButtonElement>("button.group\\/edge")];
      assert.equal(buttons.length, 2);
      moves.length = 0;
      for (const button of buttons) await React.act(() => button.click());
      assert.deepEqual(
        moves,
        buttons.map((button) => points(button.querySelector("svg")!)),
      );
    }
  }
});

test("a row's arrows point outwards and are named after the side they sit on", async () => {
  const settings = { posterScale: 1, rowTitleScale: 1, rowCardStyle: "poster" };
  const { Row } = screen("components/row.tsx", {
    "./nav-arrow": navArrow,
    "@/lib/poster-dock": { resetPosterDock: nothing, updatePosterDock: nothing },
    "@/lib/platform": { isMobilePhoneLayout: () => false, isTvBuild: () => false },
    "@/lib/visibility": { observeResize: () => nothing, observeWithin: () => nothing },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/view": {
      useViewActions: () => ({ rememberRowScroll: nothing, recallRowScroll: () => null }),
    },
  });
  await render(<Row>x</Row>, "en");
  assert.deepEqual(arrows(), ["left", "right"]);
  assert.deepEqual(labels(), [t("Scroll left"), t("Scroll right")]);
  await render(<Row>x</Row>, "ar");
  assert.deepEqual(arrows(), ["right", "left"]);
  assert.deepEqual(labels(), [t("Scroll right"), t("Scroll left")]);
});

test("arrows placed at the real left and right are not mirrored", async () => {
  const { HeroCarousel } = screen("components/hero-carousel.tsx", {
    "./hero": { Hero: nothing },
    "@/lib/settings": { useSettings: () => ({ settings: {} }) },
    "@/lib/page-in-sight": { usePageInSight: () => false },
    "@/lib/platform": { isTvBuild: () => false },
    "@/lib/visibility": { observe: () => nothing },
    "@/lib/use-reduced-motion": { useReducedMotion: () => true },
  });
  const { PeopleRail } = screen("components/player/cast-modal/rails.tsx", {
    "lucide-react": { Check: nothing },
  });
  const { RomConsoles } = screen("views/games/game-rom-sections.tsx", {
    "@/lib/games/rom-discovery": { ROM_PLATFORMS: [{ id: 1, name: "a" }] },
    "./game-art": { GameArt: nothing },
  });
  // Every rail is scrolled half way, so both of its arrows are there.
  const { HTMLElement } = window;
  const box = {
    scrollLeft: () => (document.documentElement.dir === "rtl" ? -50 : 50),
    clientWidth: () => 100,
    scrollWidth: () => 200,
  };
  for (const [name, get] of Object.entries(box))
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const wide = this.tagName === "BUTTON";
    return { left: wide ? -50 : 0, right: wide ? 150 : 100 } as DOMRect;
  };
  const slides = [{ meta: { id: "a" } }, { meta: { id: "b" } }];
  for (const place of [
    <HeroCarousel slides={slides} />,
    <PeopleRail people={[]} />,
    <RomConsoles change={nothing} more={nothing} />,
  ]) {
    for (const language of ["en", "ar"] as const) {
      await render(place, language);
      assert.deepEqual(arrows(), ["left", "right"]);
    }
  }
});

test("a rail offers, names and moves by the side its arrow sits on", async () => {
  const { MediaRail } = await import("../src/views/detail/media-gallery/media-rail.tsx");
  const { PeopleRow } = screen("components/search/people-row.tsx", {
    "lucide-react": { User: nothing, UserRound: nothing },
    "@/components/paced-image": { PacedImage: nothing },
    "@/lib/view": { useView: () => ({}) },
    "@/lib/context-menu": { useContextMenu: () => ({}) },
  });
  const { BadgesRow } = screen("views/profile/badges-row.tsx", {
    "lucide-react": { Award: nothing },
    "@/components/hover-tooltip": { HoverTooltip: nothing },
    "./section-header": { SectionHeader: nothing },
  });
  const { PeopleRail } = screen("components/player/cast-modal/rails.tsx", {
    "lucide-react": { Check: nothing },
  });
  let position = 0;
  const moves: string[] = [];
  const { HTMLElement } = window;
  for (const [name, get] of Object.entries({
    clientWidth: () => 100,
    scrollWidth: () => 300,
    scrollLeft: () => position,
  }))
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
  HTMLElement.prototype.scrollBy = ((to: ScrollToOptions) => {
    moves.push(to.left! < 0 ? "left" : "right");
  }) as typeof HTMLElement.prototype.scrollBy;

  const rails = {
    media: <MediaRail>x</MediaRail>,
    people: <PeopleRow people={[{ id: 1, name: "a", profile: "/a.jpg" }]} onClose={nothing} />,
    badges: <BadgesRow badges={[{ id: "a", name: "a" }]} />,
    cast: <PeopleRail people={[]} />,
  };
  for (const [name, rail] of Object.entries(rails))
    for (const language of ["en", "ar"] as const)
      for (const [read, sides] of Object.entries({ 0: 1, 100: 2, 200: 1 })) {
        const at = `${name}, ${language}, ${read} of 200`;
        position = language === "ar" ? -read : +read;
        await render(rail, language);
        const offered = [...host.querySelectorAll("button")].filter(
          (b) =>
            b.querySelector('svg[viewBox="0 0 320 512"]') &&
            !b.classList.contains("pointer-events-none"),
        );
        const way = offered.map((b) => points(b.querySelector("svg")!)).sort();
        const onward = language === "ar" ? "left" : "right";
        const back = language === "ar" ? "right" : "left";
        const expected = sides === 2 ? ["left", "right"] : [read === "0" ? onward : back];
        assert.deepEqual(way, expected, at);
        for (const b of offered) {
          const arrow = points(b.querySelector("svg")!);
          moves.length = 0;
          await React.act(() => b.click());
          assert.deepEqual(moves, [arrow], at);
          assert.equal(
            b.getAttribute("aria-label"),
            t(arrow === "left" ? "Scroll left" : "Scroll right"),
            at,
          );
        }
      }
});

test("the wheel moves the badges on in both reading directions", async () => {
  const { BadgesRow } = screen("views/profile/badges-row.tsx", {
    "lucide-react": { Award: nothing },
    "@/components/hover-tooltip": { HoverTooltip: nothing },
    "./section-header": { SectionHeader: nothing },
  });
  let position = 0;
  const { HTMLElement } = window;
  for (const [name, value] of Object.entries({ clientWidth: 100, scrollWidth: 300 }))
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
  Object.defineProperty(HTMLElement.prototype, "scrollLeft", {
    configurable: true,
    get: () => position,
    set: (value) => {
      position = value;
    },
  });
  for (const language of ["en", "ar"] as const) {
    const sign = language === "ar" ? -1 : 1;
    position = 0;
    await render(<BadgesRow badges={[{ id: "a", name: "a" }]} />, language);
    const track = host.querySelector(".overflow-x-auto")!;
    const wheel = (deltaY: number) => {
      const event = new window.WheelEvent("wheel", { deltaY, cancelable: true });
      track.dispatchEvent(event);
      return event.defaultPrevented;
    };
    // At the start, wheeling back belongs to the page.
    assert.equal(wheel(-50), false, language);
    assert.equal(wheel(50), true, language);
    assert.equal(position, 50 * sign, language);
    assert.equal(wheel(-20), true, language);
    assert.equal(position, 30 * sign, language);
    position = 200 * sign;
    assert.equal(wheel(50), false, language);
  }
});

const cards = [
  { id: "one", name: "One" },
  { id: "two", name: "Two" },
];
const cardStubs = {
  "@/lib/settings": { useSettings: () => ({ settings: {} }) },
  "@/lib/logo": { peekCachedLogo: nothing, resolveLogo: async () => undefined },
};
function arrowKey(button: Element) {
  const key = points(button.querySelector("svg")!) === "left" ? "ArrowLeft" : "ArrowRight";
  return new window.KeyboardEvent("keydown", { key, bubbles: true });
}

test("Discovery Queue keys go where the visible arrows point", async (ctx) => {
  const identity = (items: unknown) => items;
  const { QueueView } = screen("views/queue.tsx", {
    ...cardStubs,
    "@/lib/feed": { getPool: async () => cards.map((meta) => ({ meta })) },
    "@/lib/feed/rank": { rankByAffinity: identity },
    "@/lib/feed/skipped": { filterQueuePool: identity, shuffleQueuePool: identity },
    "@/lib/feed/preferences": { getDownvotedIds: () => [], getUpvotedIds: () => [] },
    "@/components/feed-hero": { FeedHero: nothing },
    "@/components/poster": { Poster: nothing },
  });
  window.HTMLElement.prototype.scrollIntoView = nothing;
  ctx.mock.method(window, "setTimeout", (fn: () => void) => {
    fn();
    return 1;
  });
  for (const language of ["en", "ar"] as const) {
    await render(<QueueView />, language);
    Object.defineProperty(host.querySelector("main")!, "offsetParent", { value: host });
    const [prev, next] = host.querySelectorAll(".harbor-queue-arrow");
    for (const button of [next, prev]) {
      await React.act(() => {
        window.dispatchEvent(arrowKey(button));
      });
      assert.ok(button.hasAttribute("disabled"), language);
    }
  }
});

test("featured cards follow their arrows with keys and swipes", async () => {
  const { BigCardStack } = screen("components/featured-banner/big-card-stack.tsx", {
    ...cardStubs,
    "@/lib/view": { useView: () => ({}) },
    "@/lib/providers/tmdb": { useTmdbImdbId: nothing },
    "@/lib/use-reduced-motion": { useReducedMotion: nothing },
    "@/components/context-menu/use-title-context": { useTitleContext: nothing },
    "../meta-awards-corner": { MetaAwardsCorner: nothing },
    "./thumbs-dock": { ThumbsDock: nothing },
    "./types": { upsizeTmdb: nothing },
  });
  for (const language of ["en", "ar"] as const) {
    const moves: string[] = [];
    await render(
      <BigCardStack
        items={cards}
        active={0}
        onNext={() => moves.push("next")}
        onPrev={() => moves.push("prev")}
      />,
      language,
    );
    const card = host.querySelector('[role="button"]')!;
    for (const button of host.querySelectorAll("button")) {
      const key = arrowKey(button);
      const clientX = key.key === "ArrowLeft" ? 60 : -60;
      await React.act(() => {
        button.click();
        card.dispatchEvent(key);
        for (const type of ["pointerdown", "pointermove", "pointerup"]) {
          card.dispatchEvent(
            new window.MouseEvent(type, {
              bubbles: true,
              clientX: type === "pointerdown" ? 0 : clientX,
            }),
          );
        }
      });
    }
    assert.deepEqual(moves, ["prev", "prev", "prev", "next", "next", "next"], language);
  }
});
