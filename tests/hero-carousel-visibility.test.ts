import assert from "node:assert/strict";
import test from "node:test";
import { hookHarness } from "./helpers/hook-harness";

test("late carousel slides pause when scrolled offscreen and detach on returning to the skeleton", () => {
  let report: ((visible: boolean) => void) | undefined;
  let rotating = false;
  const viewport = {};
  const jsx = (_type: unknown, props: { ref?: { current: object } }) => {
    if (props.ref) props.ref.current = viewport;
  };
  const carousel = hookHarness(
    "src/components/hero-carousel.tsx",
    "HeroCarousel",
    {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "@/lib/keyboard-navigation/geometry": { keysAreIn: () => false },
      "@/lib/page-in-sight": { usePageInSight: () => true },
      "@/lib/visibility": {
        observe(el: object, callback: (visible: boolean) => void) {
          assert.equal(el, viewport);
          report = callback;
          return () => {
            report = undefined;
          };
        },
      },
      "@/lib/use-reduced-motion": { useReducedMotion: () => false },
      "@/lib/i18n": { isRtl: () => false, useT: () => () => "", useUiLanguage: () => "en" },
      "@/lib/platform": { isWebOsTv: () => false, isTvBuild: () => false },
      "@/lib/settings": { useSettings: () => ({ settings: {} }) },
      "./hero": {},
      "@/components/nav-arrow": {},
    },
    {
      setInterval() {
        rotating = true;
        return 1;
      },
      clearInterval() {
        rotating = false;
      },
    },
  );
  const slides = [{ meta: { id: "one" } }, { meta: { id: "two" } }];
  carousel.render({ slides: [] });
  carousel.render({ slides });
  assert.ok(rotating);
  assert.ok(report);
  report(false);
  carousel.render({ slides });
  assert.equal(rotating, false);
  report(true);
  carousel.render({ slides });
  assert.ok(rotating);
  carousel.render({ slides: [] });
  assert.equal(report, undefined);
  assert.equal(rotating, false);
  carousel.unmount();
});

test("webOS mounts the visible hero first and accepts navigation before the neighbor warms", () => {
  let idle: (() => void) | undefined;
  const mounted: string[] = [];
  let next: () => void = () => assert.fail("Missing next button");
  const jsx = (
    tag: unknown,
    props: { meta?: { id: string }; "aria-label"?: string; onClick?: () => void },
  ) => {
    if (tag === "hero" && props.meta) mounted.push(props.meta.id);
    if (props["aria-label"] === "Next" && props.onClick) next = props.onClick;
  };
  const carousel = hookHarness(
    "src/components/hero-carousel.tsx",
    "HeroCarousel",
    {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "@/lib/keyboard-navigation/geometry": { keysAreIn: () => false },
      "@/lib/page-in-sight": { usePageInSight: () => true },
      "@/lib/visibility": {},
      "@/lib/use-reduced-motion": { useReducedMotion: () => false },
      "@/lib/i18n": { isRtl: () => false, useT: () => (s: string) => s, useUiLanguage: () => "en" },
      "@/lib/platform": { isWebOsTv: () => true, isTvBuild: () => true },
      "@/lib/settings": { useSettings: () => ({ settings: { heroTrailerAudio: true } }) },
      "./hero": { Hero: "hero" },
      "@/components/nav-arrow": {},
    },
    {
      window: {
        requestIdleCallback(cb: () => void) {
          idle = cb;
          return 1;
        },
        cancelIdleCallback() {
          idle = undefined;
        },
      },
    },
  );
  const slides = [{ meta: { id: "one" } }, { meta: { id: "two" } }];
  carousel.render({ slides });
  assert.deepEqual(mounted, ["one"]);
  assert.ok(idle);
  next();
  mounted.length = 0;
  carousel.render({ slides });
  assert.deepEqual(mounted, ["one", "two"]);
  carousel.unmount();
  assert.equal(idle, undefined);
});
