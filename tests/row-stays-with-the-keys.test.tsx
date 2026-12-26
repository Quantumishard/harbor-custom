import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const settings = {
  posterScale: 1,
  rowTitleScale: 1,
  rowCardStyle: "poster",
  posterBackdropExpansion: false,
  posterDockMagnification: false,
};

/** A row that stands 386 px from its start; `enter` is what happened in it before more titles come. */
const placeAfterMoreTitles = async (enter: (card: HTMLElement) => void) => {
  let place = NaN;
  const { requestAnimationFrame, cancelAnimationFrame, getComputedStyle } = globalThis;
  await withDomPage(async ({ act, document, render, window }) => {
    Object.assign(globalThis, {
      requestAnimationFrame: (run: () => void) => {
        queueMicrotask(run);
        return 1;
      },
      cancelAnimationFrame: () => {},
      getComputedStyle: window.getComputedStyle.bind(window),
    });
    const { Row } = evaluateModule("src/components/row.tsx", {
      "@/components/row-card-expansion": {},
      "@/components/ThreeLiquidGlassSurface": {},
      "@/lib/i18n": {
        useT: () => (text: string) => text,
        useUiLanguage: () => "en",
        isRtl: () => false,
      },
      "@/lib/poster-backdrop-expansion": {},
      "@/lib/poster-dock": { resetPosterDock: () => {} },
      "@/lib/platform": { isMobilePhoneLayout: () => false, isTvBuild: () => false },
      "@/lib/scroll-activity": { isScrollActive: () => false },
      "@/lib/settings": { useSettings: () => ({ settings }) },
      "@/lib/view": {
        useViewActions: () => ({ rememberRowScroll: () => {}, recallRowScroll: () => null }),
      },
      "@/lib/visibility": {
        observeResize: (_: Element, tell: (rect: object) => void) => {
          tell({ width: 1000, height: 240 });
          return () => {};
        },
        observeWithin: (_: Element, _margin: string, tell: (entry: object) => void) => {
          tell({ isIntersecting: true });
          return () => {};
        },
      },
      "lucide-react": { ChevronLeft: () => null, ChevronRight: () => null },
      "@/lib/theme": {},
      "./nav-arrow": { NavChevron: () => null },
      "./shelf-heading": { ShelfHeading: () => null },
    });
    const draw = (cards: number) =>
      render(
        <Row scrollKey="kids:animated">
          {Array.from({ length: cards }, (_, i) => (
            <button key={i} />
          ))}
        </Row>,
      );
    await draw(12);
    const track = document.querySelector<HTMLElement>(".harbor-row-track")!;
    await act(() => {
      enter(track.querySelector("button")!);
      track.scrollLeft = 386;
      track.dispatchEvent(new window.Event("scroll"));
    });
    await draw(28);
    place = track.scrollLeft;
  });
  Object.assign(globalThis, { requestAnimationFrame, cancelAnimationFrame, getComputedStyle });
  return place;
};

test("a row one walks through with the keys or a gamepad stays there when more titles come", async () => {
  assert.equal(await placeAfterMoreTitles((card) => card.focus()), 386);
});

test("a row nobody has been in goes back to its start when more titles come", async () => {
  assert.equal(await placeAfterMoreTitles(() => {}), 0);
});
