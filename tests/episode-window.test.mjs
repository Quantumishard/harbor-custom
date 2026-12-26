import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import * as react from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { loadModule, readSource } from "../scripts/benchmark-discover.mjs";

test("distant episodes retain jump targets, reserve measured height and hand focus to the real button", async () => {
  const { window } = new JSDOM("<main></main>");
  const document = window.document;
  const host = document.querySelector("main");
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  const mocks = { window, document, IS_REACT_ACT_ENVIRONMENT: true };
  Object.assign(globalThis, mocks);
  let observer, queued;
  const { EpisodeWindow } = loadModule(
    readSource("src/views/detail/episode-window.tsx"),
    {
      react,
      "react/jsx-runtime": jsx,
      "@/lib/visibility": {
        observeWithin(el, margin, callback, root) {
          assert.equal(root, host);
          observer = (isIntersecting) =>
            callback({ isIntersecting, boundingClientRect: { height: 172 } });
          return () => {
            observer = null;
          };
        },
      },
      "@/components/row": {
        queueRowCardUpdate(update) {
          queued = update;
          return () => {
            queued = null;
          };
        },
      },
    },
    { document },
  );
  const root = createRoot(host);
  try {
    const view = react.createElement(
      EpisodeWindow,
      {
        episode: 68,
        episodeId: 313,
        heatmapSeason: 2,
        heatmapEpisode: 5,
        label: "68",
        initial: false,
      },
      () => react.createElement("div", null, react.createElement("button")),
    );
    await react.act(() => root.render(view));
    const marker = () => host.querySelector('[data-epid="313"]');
    const slot = host.firstElementChild;
    assert.equal(marker().dataset.heatmapEpisode, "5");
    observer(true);
    assert.ok(queued);
    observer(false);
    assert.equal(queued, null);
    observer(true);
    await react.act(() => queued());
    assert.equal(host.firstElementChild, slot);
    assert.ok(host.querySelector("button"));
    await react.act(() => observer(false));
    assert.equal(host.firstElementChild, slot);
    assert.equal(marker().style.height, "172px");
    await react.act(() => marker().focus());
    assert.equal(document.activeElement, host.querySelector("button"));
    await react.act(() => observer(false));
    assert.equal(host.firstElementChild, slot);
    assert.ok(host.querySelector("button"));
  } finally {
    await react.act(() => root.unmount());
    window.close();
    for (const k of Object.keys(mocks)) {
      if (saved[k]) Object.defineProperty(globalThis, k, saved[k]);
      else Reflect.deleteProperty(globalThis, k);
    }
  }
  assert.equal(observer, null);
});
