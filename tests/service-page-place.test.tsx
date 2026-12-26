import test from "node:test";
import assert from "node:assert/strict";
import { evaluateModule, withDomPage, type DomPage } from "./helpers/module-dom";
import { scrollMemory, withEmptyParts } from "./helpers/scroll-page";

const CATEGORIES = ["all", "action", "drama"].map((id) => ({ id, label: id }));

function servicePage(page: DomPage) {
  const memory = scrollMemory(page.window);
  // As in a browser: the whole page moves as well when a part of it is brought into view.
  page.window.HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    const main = this.closest("main");
    if (main) main.scrollTop = 282;
  };
  const strip: number[] = [];
  page.window.HTMLElement.prototype.scrollBy = function (options?: ScrollToOptions | number) {
    strip.push((options as ScrollToOptions).left!);
  };
  // The strip shows 0 to 300 px of the window, the pills are 200 px wide.
  page.window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const at = CATEGORIES.findIndex(({ id }) => id === this.dataset.cat);
    return (
      at < 0 ? { left: 0, right: 300 } : { left: at * 200, right: at * 200 + 200 }
    ) as DOMRect;
  };
  Object.assign(globalThis, {
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  const { ServiceView } = evaluateModule(
    "src/views/service.tsx",
    withEmptyParts({
      "@/components/row": { usePosterRow: () => ({ min: 144 }) },
      "@/lib/i18n": { useT: () => (text: string) => text },
      "@/lib/providers/service-catalog": { CATEGORIES },
      "@/lib/providers/streaming": { SERVICES: { netflix: { name: "Netflix", tint: "#e50914" } } },
      "@/lib/providers/use-service-catalog": {
        useServiceCatalog: () => ({ bucket: { movies: [], series: [] }, metas: [], loading: true }),
      },
      "@/lib/settings": { useSettings: () => ({ settings: { posterScale: 1 } }) },
      "@/lib/view": { useView: () => memory.view, useScrollMemory: memory.useScrollMemory },
      "@/themes/harbor/harbor-rank-card": { HARBOR_CHART_MIN: 180 },
      "@/themes/harbor/use-harbor-rows": { useHarborRows: () => false },
    }),
  );
  return {
    ...memory,
    strip,
    open: () => page.render(<ServiceView service="netflix" />),
    leave: () => page.render(<p>a title</p>),
    main: () => page.document.querySelector("main")!,
    choose: (id: string) =>
      page.act(() => page.document.querySelector<HTMLElement>(`[data-cat="${id}"]`)!.click()),
  };
}

test("Back finds the page of a service where it was left, not at its categories", () =>
  withDomPage(async (page) => {
    const service = servicePage(page);
    await service.open();
    service.scrollTo(service.main(), 1200);
    await service.leave();
    await service.open();
    assert.equal(service.main().scrollTop, 1200);
  }));

test("a chosen category comes into view in its strip, and the page stays", () =>
  withDomPage(async (page) => {
    const service = servicePage(page);
    await service.open();
    service.main().scrollTop = 120;
    service.strip.length = 0;
    await service.choose("drama");
    assert.deepEqual(service.strip, [324], "with the strip's own 24 px of room");
    await service.choose("action");
    await service.choose("all");
    assert.deepEqual(service.strip, [324, 124, -24]);
    assert.equal(service.main().scrollTop, 120);
  }));
