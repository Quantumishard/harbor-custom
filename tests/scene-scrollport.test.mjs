import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as react from "react";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";
import { sceneBandTop } from "../src/lib/scene/panel-window";
import { scrollBufferHeight } from "../src/lib/scene/scene-cache";

test("theme identities survive tab remounts but never reuse paint from an edited stylesheet", () => {
  let css = ":root{--bp-panel:red}";
  let tokens = { "--color-edge": "gray" };
  const { sceneThemeKey } = loadModule(
    readSource("src/lib/scene/scene-page.ts").replaceAll("import.meta.env", "env"),
    {
      react,
      "@/lib/big-picture": {},
      "@/lib/platform": {},
      "@/lib/theme": { getThemeById: () => ({ css, tokens }) },
      "@/lib/custom-themes": {},
      "./scene-backdrop": {},
      "./theme-css": {},
    },
  );
  const settings = { theme: { preset: "user:test" }, customCss: ":root{--color-ink:white}" };
  const first = sceneThemeKey(settings, "system");
  assert.equal(sceneThemeKey({ ...settings }, "system"), first);
  assert.equal(first.includes("--color-ink"), false);
  assert.notEqual(sceneThemeKey(settings, "serif"), first);
  assert.notEqual(sceneThemeKey({ ...settings, customCss: "" }, "system"), first);
  assert.equal(sceneThemeKey(settings, "system"), first);
  css = ":root{--bp-panel:blue}";
  const revised = sceneThemeKey(settings, "system");
  assert.notEqual(revised, first);
  tokens = { "--color-edge": "purple" };
  assert.notEqual(sceneThemeKey(settings, "system"), revised);
});

test("catalogs and title pages reserve a single hidden port only for compatible scenes", () => {
  const { window } = new JSDOM("<main><section></section></main>");
  const page = window.document.querySelector("main");
  let release;
  const { useScenePort } = loadModule(
    readSource("src/lib/scene/scene-page.ts").replaceAll("import.meta.env", "env"),
    {
      react: {
        createContext: react.createContext,
        useEffect() {},
        useLayoutEffect: (run) => {
          release = run();
        },
      },
      "@/lib/big-picture": {},
      "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
      "@/lib/theme": { getThemeById: () => null },
      "@/lib/custom-themes": {},
      "./scene-backdrop": {},
      "./theme-css": { supportsSceneCss: () => true },
    },
    {
      document: window.document,
      location: window.location,
      env: { HARBOR_TV: true, VITE_TV_SCENE: "1" },
    },
  );
  const mount = (active = true, customJs = "") => {
    useScenePort({ current: page }, { theme: {}, customJs }, { active });
    return release;
  };
  try {
    mount();
    assert.equal(page.childElementCount, 1);
    for (const attr of ["data-catalog-page", "data-bp-detail-scroll"]) {
      page.setAttribute(attr, "");
      mount(false);
      mount(true, "custom");
      assert.equal(page.childElementCount, 1);
      const cleanup = mount();
      const first = page.firstElementChild;
      assert.ok(first.hidden && first.hasAttribute("data-scene-reserved"));
      mount();
      assert.equal(page.childElementCount, 2);
      cleanup();
      assert.equal(page.childElementCount, 1);
      page.removeAttribute(attr);
    }
  } finally {
    window.close();
  }
});

test("a short scrollport never exposes unpositioned overscan, including after reusing its last rail", async () => {
  const { window } = new JSDOM("<main><h1>Music</h1></main>");
  const { document } = window;
  const page = document.querySelector("main");
  const title = page.firstElementChild;
  Object.defineProperties(page, {
    clientHeight: { value: 1080, writable: true },
    clientWidth: { value: 1680, writable: true },
    offsetWidth: { value: 1680 },
  });
  const owner = new AbortController();
  const releases = [];
  const events = new Map();
  let sample;
  let resize;
  const watched = new Set();
  let titleObservations = 0;
  class Observer {
    constructor(notify) {
      this.notify = notify;
    }
    observe(target) {
      if (target === title) titleObservations++;
      if (target !== page) watched.add(target);
      if (target === page) resize = this.notify;
      if (target?.hasAttribute("data-scene-scroll"))
        sample = (top) => this.notify([{ boundingClientRect: { width: 1680, top } }]);
    }
    unobserve(el) {
      watched.delete(el);
    }
    disconnect() {}
  }
  let borrowed = false;
  const sizes = [];
  const { mountScrollScene } = loadModule(
    readSource("src/lib/scene/scroll-scene.ts"),
    {
      "@/lib/active-profile-id": {},
      "./card-template": {},
      "./panel-window": { sceneBandTop },
      "./scene-cache": { scrollBufferHeight },
      react,
      "./jsx-runtime": { SceneHost: react.createContext(null) },
      "./lightning-host": {
        lightningHost: () => null,
        sceneStyles(_host, scope) {
          assert.equal(scope, undefined);
          return () => ({});
        },
      },
      "./scene-root": {
        async mountSceneRoot(port, width, height, theme, options) {
          sizes.push([width, options]);
          const surface = document.createElement("div");
          surface.style.height = height + "px";
          port.append(surface);
          assert.ok(port.hidden);
          assert.ok(height > page.clientHeight);
          return {
            surface,
            borrowed,
            renderer: {
              requestRender() {
                events.get("frameTick")();
              },
              on(event, fn) {
                events.set(event, fn);
              },
              off(event) {
                events.delete(event);
              },
            },
            render(_, done) {
              done();
            },
            release(reuse) {
              surface.remove();
              releases.push([theme, reuse]);
            },
          };
        },
      },
    },
    {
      document,
      window,
      getComputedStyle: window.getComputedStyle,
      IntersectionObserver: Observer,
      ResizeObserver: Observer,
      MutationObserver: Observer,
    },
  );
  const mount = () => mountScrollScene(page, title, 500, 50, "controls", owner.signal);
  try {
    const first = await mount();
    const port = first.surface.parentElement;
    assert.equal(port.hidden, false);
    assert.equal(first.surface.style.top, "-864px");
    first.surface.style.top = "500px";
    first.release(false);
    assert.equal(port.hidden, true);
    const again = await mount();
    assert.equal(again.surface, first.surface);
    assert.equal(port.hidden, false);
    assert.equal(again.surface.style.top, "-864px");
    again.release(false);
    owner.abort();
    assert.equal(port.isConnected, false);
    // Standard pages can have a single main scrollport (Music), or
    // a sibling header and scrollport (Add-ons). Neither owns a dialog.
    window.innerWidth = 1920;
    window.innerHeight = 1080;
    page.classList.add("overflow-y-auto");
    for (const viewport of [page, document.createElement("div")]) {
      if (viewport !== page) {
        page.append(viewport);
        viewport.className = "overflow-y-auto";
        Object.defineProperties(viewport, {
          clientWidth: { value: 1672 },
          offsetWidth: { value: 1680 },
          clientHeight: { value: 932 },
        });
      }
      const route = new AbortController();
      const rail = await mountScrollScene(viewport, title, 500, 50, "controls", route.signal);
      if (viewport !== page) {
        assert.deepEqual(sizes.at(-1), [1672, { pinned: true, outerWidth: 1680 }]);
      } else {
        const port = rail.surface.parentElement;
        port.getBoundingClientRect = () => ({ width: page.clientWidth, top: 0 });
        Object.defineProperty(port, "offsetWidth", { get: () => page.clientWidth });
        rail.render(null, () => {});
        await Promise.resolve();
        const mounts = sizes.length;
        for (const width of [1672, 1680]) {
          page.clientWidth = width;
          resize();
          assert.equal(rail.surface.style.maxWidth, width + "px");
          assert.equal(sizes.length, mounts);
        }
      }
      route.abort();
      rail.release(false);
      assert.equal(rail.surface.isConnected, false);
      if (viewport !== page) viewport.remove();
    }
    page.classList.add("harbor-search-body");
    page.clientHeight = 608;
    window.innerHeight = 1080;
    const search = new AbortController();
    const result = await mountScrollScene(page, title, 500, 50, "controls", search.signal);
    assert.equal(result.surface.style.height, "1944px");
    const viewport = result.surface.parentElement;
    viewport.getBoundingClientRect = () => ({ width: 1680, top: 0 });
    Object.defineProperty(viewport, "offsetWidth", { value: 1680 });
    const heights = [];
    result.onViewport((_top, _origin, height) => heights.push(height));
    result.render(null, () => {});
    await Promise.resolve();
    resize();
    page.clientHeight = 933;
    resize();
    assert.deepEqual(heights, [608, 933]);
    assert.equal(result.surface.style.top, "-1011px");

    const originalReads = titleObservations;
    assert.ok(originalReads > 0);
    const group = page.appendChild(document.createElement("section"));
    const card = group.appendChild(document.createElement("button"));
    const more = await mountScrollScene(page, card, 300, 48, "controls", search.signal);
    more.render(null, () => {});
    await Promise.resolve();
    assert.ok(watched.has(card) && watched.has(group));
    assert.equal(titleObservations, originalReads);
    group.remove();
    more.release(false);
    await Promise.resolve();
    assert.ok(!watched.has(card) && !watched.has(group));
    assert.equal(titleObservations, originalReads);
    search.abort();
    result.release(false);
    page.clientHeight = 1080;
    page.classList.remove("harbor-search-body");
    document.body.setAttribute("data-bp-root", "");
    borrowed = true;
    for (const failure of [null, "contextLost", "outOfMemory"]) {
      const controller = new AbortController();
      const scene = await mountScrollScene(page, title, 500, 50, "controls", controller.signal);
      if (failure) events.get(failure)();
      controller.abort();
      scene.release(false);
      assert.deepEqual(releases.pop(), ["controls", !failure]);
      assert.equal(events.size, 0);
    }
    borrowed = false;
    document.body.removeAttribute("data-bp-root");
    page.setAttribute("data-bp-detail-scroll", "");
    for (const failure of [null, "contextLost", "outOfMemory"]) {
      const controller = new AbortController();
      const scene = await mountScrollScene(page, title, 500, 50, "controls", controller.signal);
      if (failure) events.get(failure)();
      controller.abort();
      scene.release(false);
      assert.equal(events.size, 0);
    }
    page.removeAttribute("data-bp-detail-scroll");
    page.setAttribute("data-catalog-page", "");
    const reserved = document.createElement("div");
    reserved.hidden = true;
    reserved.dataset.sceneReserved = "";
    page.prepend(reserved);
    const writes = [];
    const changes = new window.MutationObserver((entries) => writes.push(...entries));
    changes.observe(page, { childList: true });
    const session = new AbortController();
    const controls = await mountScrollScene(page, title, 500, 50, "controls", session.signal);
    assert.equal(controls.surface.parentElement === reserved, true);
    assert.equal(writes.length, 0);
    assert.equal(reserved.hasAttribute("data-scene-reserved"), false);
    changes.disconnect();
    const range = document.createElement("div");
    range.dataset.sceneRange = "";
    page.append(range);
    const catalog = await mountScrollScene(page, range, 1680, 1080, "controls", session.signal);
    assert.equal(catalog.surface, controls.surface);
    const seen = [];
    catalog.onViewport((top, origin, height) => seen.push([top, origin, height]));
    Object.defineProperty(page, "scrollTop", {
      get() {
        throw new Error("forced layout");
      },
    });
    page.dispatchEvent(new window.Event("scroll"));
    sample(-220);
    assert.deepEqual(seen, [[220, 0, 1080]]);
    page.setAttribute("data-home-page", "");
    document.body.setAttribute("data-layer-inactive", "");
    session.abort();
    controls.release(false);
    assert.ok(catalog.surface.isConnected);
    catalog.release(true);
    assert.equal(catalog.surface.isConnected, false);
    assert.equal(page.firstElementChild === reserved, true);
    assert.equal(reserved.hidden, true);
    assert.equal(reserved.childElementCount, 0);
    assert.ok(reserved.hasAttribute("data-scene-reserved"));
    assert.equal(reserved.hasAttribute("data-scene-scroll"), false);
    document.body.removeAttribute("data-layer-inactive");
    const next = new AbortController();
    const restored = await mountScrollScene(page, title, 500, 50, "controls", next.signal);
    assert.equal(restored.surface.parentElement === reserved, true);
    next.abort();
    restored.release(false);
    assert.equal(reserved.isConnected, false);
    // A catalog can create the viewport before the control observer.
    // Its release request must survive the last control unmounting.
    for (const failure of [null, "contextLost", "outOfMemory"]) {
      const firstRail = await mountScrollScene(page, range, 1680, 1080, "controls");
      const button = await mountScrollScene(page, title, 500, 50, "controls");
      firstRail.release(true);
      assert.equal(button.surface.isConnected, true);
      if (failure) events.get(failure)();
      button.release(false);
      assert.deepEqual(releases.pop(), ["catalog", !failure]);
    }
    assert.deepEqual(releases, [
      ["controls", false],
      ["catalog", true],
      ["catalog", true],
      ["controls", false],
      ["detail", true],
      ["detail", false],
      ["detail", false],
      ["catalog", true],
      ["catalog", true],
    ]);
  } finally {
    owner.abort();
    window.close();
  }
});
