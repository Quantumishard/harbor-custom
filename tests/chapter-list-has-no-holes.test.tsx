import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import * as ranges from "../src/lib/virtual-grid-range.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

// While it is loaded the library looks whether there is a page, and only then works before the paint.
let reactVirtual = {};
await withDomPage(async () => void (reactVirtual = await import("@tanstack/react-virtual")));

const ROW = 92;
const VIEW = 667;
const chapters = Array.from({ length: 400 }, (_, i) => ({
  id: `c${i}`,
  chapter: `${i + 1}`,
  title: `title ${i}`,
}));

test("a long list of chapters draws every row in sight, however much page stands above it", () =>
  withDomPage(async ({ document, window, act, render }) => {
    let above = 300;
    const watched = new Map<Element, () => void>();
    class Observer {
      constructor(private tell: (entries: object[]) => void) {}
      observe(target: Element) {
        if (!(target as HTMLElement).dataset.index) watched.set(target, () => this.tell([]));
      }
      unobserve() {}
      disconnect() {}
    }
    Object.assign(window, { ResizeObserver: Observer });
    Object.assign(globalThis, { ResizeObserver: Observer, localStorage: window.localStorage });
    window.localStorage.setItem("harbor.manga.chapterview", "list");
    const proto = window.HTMLElement.prototype;
    Object.defineProperty(proto, "offsetHeight", {
      get(this: HTMLElement) {
        return this.tagName === "MAIN" ? VIEW : ROW;
      },
    });
    Object.defineProperty(proto, "offsetWidth", { get: () => 900 });
    proto.getBoundingClientRect = function (this: HTMLElement) {
      const main = document.querySelector("main")!;
      const top = this.tagName === "MAIN" ? 0 : above - main.scrollTop;
      return { top, height: this.dataset.index ? ROW : VIEW } as DOMRect;
    };
    // Measured in the next frame there, at once here.
    Object.assign(globalThis, {
      ResizeObserver: Observer,
      requestAnimationFrame: (run: () => void) => (run(), 0),
      cancelAnimationFrame: () => {},
    });
    const grid = evaluateModule("src/components/virtual-grid.tsx", {
      "@tanstack/react-virtual": reactVirtual,
      "@/lib/page-virtualizer": evaluateModule("src/lib/page-virtualizer.ts", {
        "@tanstack/react-virtual": reactVirtual,
      }),
      "@/lib/platform": { isTvBuild: () => false },
      "@/lib/scene/artwork-queue": {},
      "@/lib/virtual-grid-range": ranges,
      "@/lib/visibility": {
        observeWithin: (_: Element, __: string, seen: (entry: object) => void) => {
          seen({ isIntersecting: true });
          return () => {};
        },
      },
    });
    const { ChapterList } = evaluateModule(
      "src/views/manga/manga-detail/chapter-list.tsx",
      quietImports({
        "@/components/virtual-grid": grid,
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
    const Page = () => {
      const page = React.useRef<HTMLElement>(null);
      // The page is there first; its chapters come from a source.
      const [come, setCome] = React.useState(false);
      React.useEffect(() => setCome(true), []);
      return (
        <main ref={page}>
          {come && (
            <ChapterList chapters={chapters} langs={[]} selectedLang="en" scrollRoot={page} />
          )}
        </main>
      );
    };
    await render(<Page />);
    const main = document.querySelector("main")!;
    const check = async (first: number, when: string) => {
      await act(() => {
        main.scrollTop = above + first * ROW;
        main.dispatchEvent(new window.Event("scroll"));
      });
      const rows = [...document.querySelectorAll<HTMLElement>("[data-index]")];
      const drawn = rows.map((row) => Number(row.dataset.index));
      for (let row = first; row * ROW < first * ROW + VIEW; row++)
        assert.ok(drawn.includes(row), `${when}: row ${row} is missing, drawn: ${drawn}`);
      const at = rows[0].style.transform;
      assert.equal(at, `translateY(${drawn[0] * ROW}px)`, `${when}: rows stand in their place`);
    };
    await check(100, "little above it");
    // The covers and the text above the list arrive later than the list.
    above = 1500;
    await act(() => watched.forEach((tell) => tell()));
    await check(100, "much above it");
    await check(0, "at its beginning");
  }));
