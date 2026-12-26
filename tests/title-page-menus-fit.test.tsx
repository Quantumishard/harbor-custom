import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const blank = new Proxy({}, { get: () => () => null }) as Record<string, unknown>;
const portal = { createPortal: (children: React.ReactNode) => children };
const i18n = { useT: () => (text: string) => text };
const tooltip = { HoverTooltip: ({ children }: { children: React.ReactNode }) => children };
const view = { useView: () => ({ openPicker: () => {}, setView: () => {} }) };
const anchored = () =>
  evaluateModule("src/components/anchored-menu.tsx", {
    "react-dom": portal,
    "@/components/tv-modal-close": blank,
    "@/lib/back-intercept": { pushBackHandler: () => () => {} },
  });

const MENUS: Record<string, () => React.ReactElement> = {
  "More actions": () => {
    const { HeroActionOverflow } = evaluateModule("src/views/detail/hero-action-overflow.tsx", {
      "lucide-react": blank,
      "react-dom": portal,
      "@/components/anchored-menu": anchored(),
      "@/components/hover-tooltip": tooltip,
      "@/components/lists/add-to-list-menu": blank,
      "@/components/tv-modal-close": blank,
      "@/lib/back-intercept": { pushBackHandler: () => () => {} },
      "@/components/ui-icon": blank,
      "@/lib/download/downloads-store": { useDownloads: () => {}, activeDownloadFor: () => null },
      "@/lib/i18n": i18n,
      "@/lib/platform": { isTvBuild: () => false },
      "@/lib/view": view,
      "./overflow-sync-items": blank,
    });
    return <HeroActionOverflow meta={{ id: "tt1", type: "movie", name: "One" }} canDownload />;
  },
  "the downloads of a season": () => {
    const { EpisodeDownloadsMenu } = evaluateModule("src/views/detail/episode-downloads-menu.tsx", {
      "lucide-react": blank,
      "react-dom": portal,
      "@/components/anchored-menu": anchored(),
      "@/components/hover-tooltip": tooltip,
      "@/components/tv-modal-close": blank,
      "@/lib/back-intercept": { pushBackHandler: () => () => {} },
      "@/lib/auto-download": { useIsAutoDownloaded: () => true },
      "@/lib/download/downloads-store": { useDownloads: () => {} },
      "@/lib/download/season-download": { pendingSeasonEpisodes: () => [{}] },
      "@/lib/i18n": i18n,
      "@/lib/view": view,
      "@/views/downloads/auto-download-feedback": blank,
    });
    return <EpisodeDownloadsMenu meta={{ id: "tt1", type: "series", name: "One" }} episodes={[]} />;
  },
};

const WINDOW = { width: 1067, height: 667 };
const BUTTON = { left: 417, right: 465, top: 437, bottom: 485, width: 48, height: 48 };

type Place = { top: number; bottom: number };

/** Opens the menu as a browser would lay it out, `content` pixels high, and tells where it is once it is `later` pixels high. */
async function opened(name: string, content: number, later = content): Promise<Place> {
  let place: Place = { top: Number.NaN, bottom: Number.NaN };
  await withDomPage(async ({ document, window, render, act }) => {
    Object.assign(globalThis, {
      requestAnimationFrame: window.requestAnimationFrame.bind(window),
      cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    });
    Object.assign(window, { innerWidth: WINDOW.width, innerHeight: WINDOW.height });
    window.HTMLButtonElement.prototype.getBoundingClientRect = () => BUTTON as DOMRect;
    Object.defineProperty(window.HTMLElement.prototype, "offsetHeight", { get: () => content });
    await render(MENUS[name]!());
    await act(() => document.querySelector<HTMLElement>("button")!.click());
    const { style } = document
      .querySelector('[role="menu"]')!
      .closest<HTMLElement>("[style*=left]")!;
    const high = Math.min(later, Number.parseFloat(style.maxHeight) || later);
    const top = Number.parseFloat(style.top);
    const bottom = WINDOW.height - Number.parseFloat(style.bottom);
    place = style.top ? { top, bottom: top + high } : { top: bottom - high, bottom };
  });
  return place;
}

for (const name of Object.keys(MENUS)) {
  test(`${name}: a menu with room under its button opens there`, async () => {
    const { top } = await opened(name, 120);
    assert.ok(top >= BUTTON.bottom && top < BUTTON.bottom + 20, `top ${top}`);
  });

  // Five entries, and all trackers in one menu.
  for (const content of [199, 560])
    test(`${name}: a menu ${content} pixels high stays inside the window`, async () => {
      const { top, bottom } = await opened(name, content);
      assert.ok(top >= 0, `top ${top}`);
      assert.ok(bottom <= WINDOW.height, `bottom ${bottom}`);
    });
}

test("a tracker's list unfolded in the open menu does not push it out of the window", async () => {
  const { top, bottom } = await opened("More actions", 199, 420);
  assert.ok(top >= 0, `top ${top}`);
  assert.ok(bottom <= BUTTON.top, `bottom ${bottom}`);
});
