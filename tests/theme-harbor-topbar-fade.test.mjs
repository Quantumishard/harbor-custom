import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./_localstorage-stub.ts";
import { createElement as h } from "react";
import { cssRules } from "./helpers/css-rules.ts";
import { turns } from "./helpers/flaky-service.ts";
import { blank, menuPage } from "./helpers/harbor-menu.ts";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const FADE = "[data-harbor-topbar-fade]";

/** The real top bar over one page that scrolls. `run` gets a way to scroll and to see the fade. */
async function withTopbar(given, run) {
  const { mocks } = menuPage(given);
  let place = { view: "home", topKind: "home", ...given.place };
  const { Topbar } = evaluateModule(
    "src/chrome/topbar.tsx",
    new Proxy(
      {
        ...mocks,
        "@/lib/view": { useView: () => ({ canGoBack: true, setView() {}, ...place }) },
        "@/lib/iptv/playlists-store": { usePlaylists: () => [] },
        "@/lib/search-context": { useSearchActions: () => ({ setOpen() {} }) },
        "@/lib/together/provider": {
          useTogether: () => ({ snapshot: { state: "idle", participants: [] } }),
        },
        "@/lib/together/use-self-identity": { useSelfIdentity: () => ({}) },
      },
      { has: () => true, get: (known, name) => known[name] ?? blank },
    ),
  );
  await withDomPage(async ({ document, window, render, act }) => {
    globalThis.requestAnimationFrame = setImmediate;
    globalThis.cancelAnimationFrame = clearImmediate;
    // JSDOM lays nothing out: a page is 700px tall while it is on the screen.
    Object.defineProperty(window.HTMLElement.prototype, "clientHeight", {
      get() {
        return this.isConnected && !this.closest("[hidden]") ? 700 : 0;
      },
    });
    const watched = new Map();
    globalThis.ResizeObserver = class {
      constructor(tell) {
        this.tell = tell;
      }
      observe(el) {
        watched.set(el, { tell: this.tell, height: el.clientHeight });
      }
      disconnect() {
        for (const [el, seen] of watched) if (seen.tell === this.tell) watched.delete(el);
      }
    };
    const page = document.createElement("div");
    page.innerHTML = "<div class='harbor-layer-active'><main></main></div>";
    document.body.append(page);
    const main = page.querySelector("main");
    const settle = () =>
      act(async () => {
        for (const [el, seen] of watched) {
          if (el.clientHeight === seen.height) continue;
          seen.height = el.clientHeight;
          seen.tell();
        }
        await turns();
      });
    const draw = async () => {
      await render(h(Topbar, { key: "bar" }));
      await settle();
    };
    await draw();
    await run({
      document,
      main,
      settle,
      watched,
      fade: () => document.querySelector(FADE),
      scroll: async (top) => {
        main.scrollTop = top;
        main.dispatchEvent(new window.Event("scroll"));
        await settle();
      },
      go: async (topKind, top) => {
        place = { view: "home", topKind };
        main.scrollTop = top;
        await draw();
      },
    });
  });
}

test("the fade comes once the page is scrolled and goes with it", async () => {
  await withTopbar({}, async ({ fade, scroll, go }) => {
    assert.ok(fade(), "it is there");
    assert.equal(fade().style.opacity, "0", "the picture at the top is free");
    assert.equal(fade().getAttribute("aria-hidden"), "true");
    await scroll(30);
    assert.equal(fade().style.opacity, "0");
    await scroll(300);
    assert.equal(fade().style.opacity, "1");
    await scroll(0);
    assert.equal(fade().style.opacity, "0");
    // A page that comes back scrolled has it from the start.
    await go("meta", 500);
    assert.equal(fade().style.opacity, "1");
  });
});

test("a page that takes the place of a scrolled one starts with its picture free", async () => {
  // One title leads to the next: the same kind of page, with a new scroller.
  await withTopbar({}, async ({ document, main, fade, scroll, settle, watched }) => {
    await scroll(300);
    const next = document.createElement("main");
    main.replaceWith(next);
    await settle();
    assert.equal(fade().style.opacity, "0");
    assert.equal(watched.has(main), false, "the page that has gone is let go");
  });
  // Manga keeps its first page mounted and hides it under the others.
  await withTopbar({}, async ({ document, main, fade, scroll, settle }) => {
    await scroll(300);
    const inner = document.createElement("main");
    main.hidden = true;
    main.after(inner);
    await settle();
    assert.equal(fade().style.opacity, "0");
    inner.scrollTop = 300;
    inner.dispatchEvent(new document.defaultView.Event("scroll"));
    await settle();
    assert.equal(fade().style.opacity, "1");
    main.hidden = false;
    main.scrollTop = 0;
    inner.remove();
    await settle();
    assert.equal(fade().style.opacity, "0");
  });
});

test("no page is watched once the fade is gone, nor in another theme", async () => {
  await withTopbar({}, async ({ watched, go }) => {
    assert.equal(watched.size, 1);
    await go("picker", 0);
    assert.equal(watched.size, 0);
  });
  const settings = { topbarScrollBlur: true, topbarAppearance: "glass" };
  await withTopbar({ preset: "cool-grey", settings }, async ({ watched }) => {
    assert.equal(watched.size, 0);
  });
});

test("the blur a user chose takes its place", async () => {
  const blur = { topbarScrollBlur: true, topbarAppearance: "glass" };
  await withTopbar({ settings: blur }, async ({ document, fade, scroll }) => {
    assert.ok(!fade());
    await scroll(300);
    const behind = document.querySelector("header > [aria-hidden]");
    assert.equal(behind.style.opacity, "1");
  });
  // Chosen, but the see-through bar never draws it: the fade stays.
  const unseen = { topbarScrollBlur: true, topbarAppearance: "transparent" };
  await withTopbar({ settings: unseen }, async ({ fade }) => assert.ok(fade()));
});

test("Settings has no letters under the bar, and every other theme no fade", async () => {
  for (const given of [
    { place: { view: "settings", topKind: "settings" } },
    { preset: "harbor-classic" },
    { preset: "cool-grey" },
    { kid: true },
    { studio: true },
  ])
    await withTopbar(given, async ({ document }) => {
      assert.ok(!document.querySelector("header > [aria-hidden]"), JSON.stringify(given));
    });
});

test("it is drawn from the page's own colour, without a blur, and lets clicks through", () => {
  const css = readFileSync(new URL("../src/themes/harbor/harbor.css", import.meta.url), "utf8");
  const body = cssRules(css)
    .filter((rule) => rule.selectors.some((s) => s.endsWith(FADE)))
    .map((rule) => rule.body)
    .join(" ");
  assert.match(body, /background-image: linear-gradient\([^;]*var\(--color-canvas\)/);
  assert.match(body, /pointer-events: none/);
  assert.doesNotMatch(body, /filter|mask/);
});
