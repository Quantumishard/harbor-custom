import test from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import * as ranges from "../src/lib/virtual-grid-range.ts";
import { evaluateModule, quietImports, withDomPage, type DomPage } from "./helpers/module-dom";
import { scrollMemory } from "./helpers/scroll-page";

// While it is loaded the library looks whether there is a page, and only then works before the paint.
let reactVirtual = {};
await withDomPage(async () => void (reactVirtual = await import("@tanstack/react-virtual")));

type Scroller = React.RefObject<HTMLElement | null>;
type Lists = Record<string, (scrollRef: Scroller) => React.ReactNode>;

class NoResize {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** The lists of the app that draw only what is in sight, with the real virtualizer in them. */
function listsOf({ window }: DomPage): Lists {
  Object.assign(window, { ResizeObserver: NoResize });
  Object.assign(globalThis, {
    ResizeObserver: NoResize,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  });
  const virtual = { "@tanstack/react-virtual": reactVirtual };
  const known = {
    ...virtual,
    "@/lib/platform": { isTvBuild: () => false },
    "@/lib/scene/artwork-queue": {},
    "@/lib/virtual-grid-range": ranges,
    "@/lib/visibility": {
      observeWithin: (_: Element, __: string, seen: (entry: object) => void) => {
        seen({ isIntersecting: true });
        return () => {};
      },
    },
    "@/lib/page-virtualizer": evaluateModule("src/lib/page-virtualizer.ts", virtual),
    "@/lib/scroll-margin": evaluateModule("src/lib/scroll-margin.ts", {}),
  };
  const { VirtualGrid } = evaluateModule("src/components/virtual-grid.tsx", known);
  const { MusicVirtualTrackList } = evaluateModule(
    "src/components/music/music-virtual-track-list.tsx",
    known,
  );
  const { ChapterList } = evaluateModule(
    "src/views/manga/manga-detail/chapter-list.tsx",
    quietImports({
      ...known,
      "@/components/virtual-grid": { VirtualGrid },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "@/lib/i18n": { t: (text: string) => text, useT: () => (text: string) => text },
      "@/lib/manga/chapter-identity": { chapterGroupKey: ({ id }: { id: string }) => id },
      "@/lib/manga/sources": { listMangaSources: () => [], activeMangaSourceId: () => "" },
      "@/lib/manga-downloads": {
        useMangaDownloadBatch: () => null,
        useMangaDownloadGroup: () => ({ status: "idle" }),
      },
      "@/lib/manga-progress": {
        useMangaProgressEntry: () => null,
        useReadMangaChapterIds: () => new Set(),
      },
    }),
  );
  const items = Array.from({ length: 400 }, (_, i) => `title ${i}`);
  const chapters = items.map((id, i) => ({ id, chapter: String(i + 1), title: id }));
  window.localStorage.setItem("harbor.manga.chapterview", "list");
  Object.assign(globalThis, { localStorage: window.localStorage });
  return {
    "the posters of My Library": (scrollRef) => (
      <VirtualGrid items={items} scrollRef={scrollRef} renderItem={(name: string) => name} />
    ),
    "the tracks of a playlist": () => (
      <MusicVirtualTrackList keys={items} compact={false} renderRow={(i: number) => items[i]} />
    ),
    "the chapters of a manga": (scrollRef) => (
      <ChapterList chapters={chapters} langs={[]} selectedLang="en" scrollRoot={scrollRef} />
    ),
  };
}

for (const name of [
  "the posters of My Library",
  "the tracks of a playlist",
  "the chapters of a manga",
]) {
  for (const [when, late] of [
    ["is there at once", false],
    ["comes after the page", true],
  ] as const) {
    test(`Back finds the place in ${name} when the list ${when}`, () =>
      withDomPage(async (page) => {
        const { useScrollMemory, scrollTo } = scrollMemory(page.window);
        const list = listsOf(page)[name];
        let again = () => {};
        const View = () => {
          const scrollRef = React.useRef<HTMLElement>(null);
          const [shown, setShown] = React.useState(!late);
          const [, draw] = React.useReducer((n: number) => n + 1, 0);
          again = () => {
            setShown(true);
            draw();
          };
          useScrollMemory("page", scrollRef);
          return <main ref={scrollRef}>{shown && list(scrollRef)}</main>;
        };
        const main = () => page.document.querySelector("main")!;
        await page.render(<View />);
        await page.act(() => again());
        assert.equal(main().scrollTop, 0);
        scrollTo(main(), 1500);
        await page.render(<p>a title</p>);
        await page.render(<View />);
        // The page is drawn again for many reasons, and the list with it.
        await page.act(() => again());
        assert.equal(main().scrollTop, 1500);
      }));
  }
}

for (const [name, rowHeight] of [
  ["the posters of My Library", 255],
  ["the chapters of a manga", 70],
] as const) {
  test(`Back finds the same rows in ${name} when they are lower than the list believes`, () =>
    withDomPage(async (page) => {
      const { useScrollMemory, scrollTo } = scrollMemory(page.window);
      const list = listsOf(page)[name];
      const View = () => {
        const scrollRef = React.useRef<HTMLElement>(null);
        const [, draw] = React.useReducer((n: number) => n + 1, 0);
        React.useEffect(draw, []);
        useScrollMemory("page", scrollRef);
        return <main ref={scrollRef}>{list(scrollRef)}</main>;
      };
      const main = () => page.document.querySelector("main")!;
      // The browser tells the height of a row right after it is drawn, and when it changes.
      const measureAgain: Array<() => void> = [];
      let covered = false;
      class Measured extends NoResize {
        constructor(private tell: (entries: object[]) => void) {
          super();
        }
        observe(target?: HTMLElement) {
          if (!target?.dataset.index) return;
          const measure = () => this.tell([{ target }]);
          measureAgain.push(measure);
          queueMicrotask(measure);
        }
      }
      Object.assign(page.window, { ResizeObserver: Measured });
      const proto = page.window.HTMLElement.prototype;
      Object.defineProperty(proto, "offsetHeight", {
        configurable: true,
        get: () => (covered ? 0 : 800),
      });
      proto.getBoundingClientRect = function (this: HTMLElement) {
        const height = covered ? 0 : this.dataset.index ? rowHeight : 800;
        return { top: this === main() ? 0 : -main().scrollTop, height } as DOMRect;
      };
      // Where the rows stand in the window, by the words in them.
      const inSight = () =>
        [...main().querySelectorAll<HTMLElement>("[data-index]")]
          .map((row) => {
            const start = Number(/translateY\((.+)px\)/.exec(row.style.transform)![1]);
            return [row.dataset.index, start - main().scrollTop] as const;
          })
          .filter(([, top]) => top > -rowHeight && top < 800);
      await page.render(<View />);
      for (let top = 0; top <= 3000; top += 300)
        await page.act(() => {
          scrollTo(main(), top);
          main().dispatchEvent(new page.window.Event("scroll"));
        });
      const before = inSight();
      assert.ok(before.length > 2);
      // A title covers the page, which is hidden first and thrown away ten seconds later.
      covered = true;
      await page.act(() => measureAgain.forEach((measure) => measure()));
      await page.render(<p>a title</p>);
      covered = false;
      await page.render(<View />);
      await page.act(() => void main().dispatchEvent(new page.window.Event("scroll")));
      assert.deepEqual(inSight(), before);
    }));
}
