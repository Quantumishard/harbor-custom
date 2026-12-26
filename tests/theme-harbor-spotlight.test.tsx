// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import assert from "node:assert/strict";
// @ts-expect-error Node test types are intentionally outside the browser-only tsconfig.
import test from "node:test";
import * as React from "react";
import {
  spotlightModule,
  type SpotlightCalls,
  type SpotlightWide,
} from "./helpers/harbor-spotlight.ts";
import { withDomPage, type DomPage } from "./helpers/module-dom.ts";

const h = React.createElement;

type Calls = SpotlightCalls;

const FULL = {
  id: "mal:52991",
  type: "series",
  name: "Frieren: Beyond Journey's End",
  poster: "poster.jpg",
  description: "An elf mage outlives her party.",
  releaseInfo: "2023",
  genres: ["Adventure", "Drama", "Fantasy"],
  imdbRating: "9.3",
};
const BARE = { id: "mal:1", type: "series", name: "Bare", poster: "poster.jpg" };

async function renderSpotlight(
  meta: Record<string, unknown>,
  run: (page: DomPage, root: HTMLElement, calls: Calls) => Promise<void>,
  wide?: SpotlightWide,
  extra: Record<string, unknown> = {},
) {
  const calls: Calls = { opened: [], saved: [], menus: [], priorities: [] };
  const { HarborSpotlightCard } = spotlightModule(calls, wide);
  await withDomPage(async (page) => {
    await page.render(h(HarborSpotlightCard, { meta, style: { gridColumn: "span 3" }, ...extra }));
    await page.act(async () => {
      await Promise.resolve();
    });
    const root = page.document.querySelector("[data-harbor-spotlight]") as HTMLElement;
    assert.ok(root);
    await run(page, root, calls);
  });
  return calls;
}

const inner = (root: HTMLElement) => [...root.querySelectorAll("button")];

test("a full pick: title, facts, description and both actions in one focus stop", async () => {
  await renderSpotlight(FULL, async (_page, root) => {
    const text = root.textContent ?? "";
    assert.match(text, /Frieren/);
    assert.match(text, /9\.3/);
    assert.match(text, /2023/);
    assert.match(text, /Adventure/);
    assert.match(text, /An elf mage/);
    assert.match(text, /\[Start Watching\]/);
    assert.ok(root.querySelector("[aria-label='[Save for later]']"));
    assert.notEqual(root.tagName, "BUTTON");
    assert.equal(root.getAttribute("role"), "link");
    assert.equal(root.getAttribute("data-focusable"), "true");
    assert.equal(root.getAttribute("tabindex"), "0");
    assert.equal(inner(root).length, 2);
    for (const button of inner(root)) {
      assert.equal(button.getAttribute("tabindex"), "-1");
      assert.equal(button.hasAttribute("data-tv-skip"), true);
    }
  });
});

test("a bare pick: no empty description, no genres, no undefined, the poster stands in", async () => {
  await renderSpotlight(BARE, async (_page, root) => {
    assert.equal(!!root.querySelector("[data-spotlight-description]"), false);
    assert.doesNotMatch(root.textContent ?? "", /Adventure|undefined|null/);
    assert.doesNotMatch(root.innerHTML, /undefined/);
    assert.ok(root.querySelector("img[data-spotlight-poster]"), "sharp poster");
    assert.ok(root.querySelector("img[data-spotlight-blur]"), "blurred poster behind");
    assert.match(root.textContent ?? "", /Bare/);
  });
});

test("an AniList Trending item: its banner, its description, no genres and no gaps", async () => {
  const anilist = {
    id: "anilist:171627",
    type: "movie",
    name: "Chainsaw Man – The Movie: Reze Arc",
    poster: "poster.jpg",
    background: "banner.jpg",
    description: "Denji meets Reze.",
    releaseInfo: "2025",
    imdbRating: "9.0",
  };
  await renderSpotlight(
    anilist,
    async (page, root) => {
      const wide = root.querySelector("img[data-spotlight-wide]") as HTMLImageElement;
      assert.equal(wide.getAttribute("src"), "banner.jpg");
      await page.act(() => {
        wide.dispatchEvent(new page.window.Event("load"));
      });
      assert.equal(wide.style.opacity, "1");
      assert.ok(root.querySelector("[data-spotlight-description]"));
      // Score and year only: nothing empty where the genres would be.
      assert.equal(root.querySelector("[data-poster-facts]")?.textContent, "9.0 2025");
      assert.doesNotMatch(root.innerHTML, /undefined/);
    },
    "banner.jpg",
  );
});

const picture = (root: HTMLElement, kind: string) =>
  root.querySelector(`img[data-spotlight-${kind}]`) as HTMLImageElement | null;

test("the wide picture fades in over the poster, which leaves only after that", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await renderSpotlight(
    FULL,
    async (page, root) => {
      const wide = picture(root, "wide");
      assert.equal(wide?.getAttribute("src"), "wide.jpg");
      assert.equal(wide?.style.opacity, "0");
      await page.act(() => t.mock.timers.tick(5000));
      assert.ok(picture(root, "poster"), "kept while loading, however long that takes");
      await page.act(() => {
        wide?.dispatchEvent(new page.window.Event("load"));
      });
      assert.equal(wide?.style.opacity, "1");
      assert.ok(picture(root, "poster") && picture(root, "blur"), "kept while it fades in");
      await page.act(() => t.mock.timers.tick(1000));
      assert.ok(!picture(root, "poster") && !picture(root, "blur"), "gone after the fade");
      assert.ok(picture(root, "wide"));
    },
    "wide.jpg",
  );
});

test("the text keeps its place while the picture behind it changes", async () => {
  let answer: (url: string | undefined) => void = () => {};
  const later = new Promise<string | undefined>((resolve) => {
    answer = resolve;
  });
  await renderSpotlight(
    FULL,
    async (page, root) => {
      const text = root.lastElementChild as HTMLElement;
      assert.match(text.textContent ?? "", /Frieren/);
      assert.ok(!text.querySelector("img"));
      const before = text.outerHTML;
      await page.act(async () => {
        answer("wide.jpg");
        await later;
      });
      assert.equal(text.outerHTML, before, "with a picture on its way");
      await page.act(() => {
        picture(root, "wide")?.dispatchEvent(new page.window.Event("load"));
      });
      assert.ok(root.lastElementChild === text);
      assert.equal(text.outerHTML, before, "with the picture there");
    },
    later,
  );
});

test("no picture ever stands in front of the text", async () => {
  await renderSpotlight(
    FULL,
    async (_page, root) => {
      const pictures = [...root.querySelectorAll("img")];
      assert.equal(pictures.length, 3);
      for (const img of pictures)
        assert.ok(img.closest("[aria-hidden]") === root.firstElementChild);
    },
    "wide.jpg",
  );
});

test("a title whose data grows keeps its wide picture until the next one is there", async () => {
  const calls: Calls = { opened: [], saved: [], menus: [] };
  let answer: (url: string | undefined) => void = () => {};
  const later = new Promise<string | undefined>((resolve) => {
    answer = resolve;
  });
  const { HarborSpotlightCard } = spotlightModule(calls, (meta) =>
    meta.background ? later : Promise.resolve("wide.jpg"),
  );
  await withDomPage(async (page) => {
    const show = async (meta: Record<string, unknown>) => {
      await page.render(h(HarborSpotlightCard, { meta }));
      await page.act(async () => {
        await Promise.resolve();
      });
      return page.document.querySelector("[data-harbor-spotlight]") as HTMLElement;
    };
    const root = await show(FULL);
    await page.act(() => {
      picture(root, "wide")?.dispatchEvent(new page.window.Event("load"));
    });
    await show({ ...FULL, background: "better.jpg" });
    assert.equal(picture(root, "wide")?.getAttribute("src"), "wide.jpg");
    assert.equal(picture(root, "wide")?.style.opacity, "1");
    await page.act(async () => {
      answer("better.jpg");
      await later;
    });
    assert.equal(picture(root, "wide")?.getAttribute("src"), "better.jpg");
    assert.equal(picture(root, "wide")?.style.opacity, "1", "no second fade");
  });
});

test("Enter on a focused Save button is the button's own: it saves and does not open", async () => {
  await renderSpotlight(FULL, async (page, root, seen) => {
    const save = root.querySelector("[aria-label='[Save for later]']") as HTMLButtonElement;
    save.focus();
    const enter = new page.window.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    await page.act(() => {
      save.dispatchEvent(enter);
    });
    assert.equal(seen.opened.length, 0);
    // The browser presses a focused button on Enter unless a handler cancelled the key.
    assert.equal(enter.defaultPrevented, false);
    await page.act(() => save.click());
    assert.deepEqual(seen.saved, [FULL.id]);
    assert.equal(seen.opened.length, 0);
  });
});

test("Enter and Start watching open the pick once each, Save only saves", async () => {
  const calls = await renderSpotlight(FULL, async (page, root, seen) => {
    await page.act(() => {
      root.dispatchEvent(new page.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    assert.equal(seen.opened.length, 1);
    const [start, save] = inner(root);
    await page.act(() => start.click());
    assert.equal(seen.opened.length, 2);
    await page.act(() => save.click());
    assert.equal(seen.opened.length, 2);
    assert.deepEqual(seen.saved, [FULL.id]);
    assert.ok(root.querySelector("[aria-label='[Remove from saved]']"), "shows it is saved");
    await page.act(() => root.click());
    assert.equal(seen.opened.length, 3);
    root.dispatchEvent(new page.window.MouseEvent("contextmenu", { bubbles: true }));
    assert.equal(seen.menus.length, 1);
  });
  // Anime picks open their exact entry, as a poster card does.
  assert.deepEqual(calls.opened[0], [FULL, { exact: true }]);
});

const MOVIE = {
  id: "tt0816692",
  type: "movie",
  name: "Interstellar",
  poster: "poster.jpg",
  releaseInfo: "2014",
};

test("a page's own actions: its labels, its handlers, Enter on the card only opens", async () => {
  const done: string[] = [];
  const actions = {
    primaryLabel: "[Play]",
    onPrimary: () => done.push("primary"),
    saved: false,
    saveLabel: "[Save to library]",
    onToggleSave: () => done.push("save"),
  };
  const calls = await renderSpotlight(
    MOVIE,
    async (page, root, seen) => {
      const [start, save] = inner(root);
      assert.match(start.textContent ?? "", /\[Play\]/);
      assert.doesNotMatch(root.textContent ?? "", /Start Watching/);
      assert.equal(save.getAttribute("aria-label"), "[Save to library]");
      assert.equal(save.getAttribute("aria-pressed"), "false");
      assert.equal(!!root.querySelector("[aria-label='[Save for later]']"), false);
      await page.act(() => start.click());
      assert.deepEqual(done, ["primary"]);
      assert.equal(seen.opened.length, 0);
      await page.act(() => save.click());
      assert.deepEqual(done, ["primary", "save"]);
      assert.deepEqual(seen.saved, [], "the feed's saved list is not touched");
      assert.equal(seen.opened.length, 0);
      await page.act(() => {
        root.dispatchEvent(
          new page.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      });
      assert.deepEqual(done, ["primary", "save"], "Enter calls neither handler");
      assert.equal(seen.opened.length, 1);
    },
    undefined,
    { actions },
  );
  // Enter opens the title exactly as a poster card does (no `exact` for a non-anime id).
  assert.deepEqual(calls.opened[0], [MOVIE, undefined]);
});

test("a page's saved state shows on the save button", async () => {
  const actions = {
    primaryLabel: "[Play]",
    onPrimary: () => {},
    saved: true,
    saveLabel: "[In library]",
    onToggleSave: () => {},
  };
  await renderSpotlight(
    MOVIE,
    async (_page, root) => {
      const save = inner(root)[1];
      assert.equal(save.getAttribute("aria-label"), "[In library]");
      assert.equal(save.getAttribute("aria-pressed"), "true");
    },
    undefined,
    { actions },
  );
});

test("the save button names its action for the mouse too", async () => {
  await renderSpotlight(FULL, async (page, root) => {
    const save = inner(root)[1];
    assert.equal(save.getAttribute("title"), "[Save for later]");
    await page.act(() => save.click());
    assert.equal(save.getAttribute("title"), "[Remove from saved]");
  });
  await renderSpotlight(
    MOVIE,
    async (_page, root) => {
      assert.equal(inner(root)[1].getAttribute("title"), "[Save to library]");
    },
    undefined,
    {
      actions: {
        primaryLabel: "[Play]",
        onPrimary: () => {},
        saved: false,
        saveLabel: "[Save to library]",
        onToggleSave: () => {},
      },
    },
  );
});

test("the wide picture is asked for at the priority of posters on screen, not above them", async () => {
  const calls = await renderSpotlight(FULL, async () => {}, "wide.jpg");
  assert.deepEqual(calls.priorities, ["auto"]);
});
