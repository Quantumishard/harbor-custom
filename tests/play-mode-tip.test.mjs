import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const h = React.createElement;
const nothing = new Proxy({}, { get: (_, key) => (key === "__esModule" ? true : () => null) });
const load = (file, mocks) =>
  evaluateModule(
    file,
    new Proxy(mocks, { has: () => true, get: (own, key) => own[key] ?? nothing }),
  );
const TITLE = "Auto-loading the best stream";
const SERIES = { id: "tt1", type: "series", name: "Show" };
const EPISODE = { seasonNumber: 1, episodeNumber: 2, name: "Two", runtime: 49 };

/** The real episode page with the real tip, for somebody who has not seen it yet. */
async function openEpisode(settings, run) {
  const calls = [];
  const dismissed = new Set();
  let redraw;
  const mocks = {
    "@/lib/episode-data-fetcher": { fetchEpisodeData: async () => EPISODE },
    "@/lib/i18n": { useT: () => (key) => key },
    "@/lib/onboarding": {
      useOnboarding: () => ({
        isDismissed: (key) => dismissed.has(key),
        dismiss: (key) => {
          dismissed.add(key);
          redraw();
        },
      }),
    },
    "@/lib/settings": { useSettings: () => ({ settings: { instantPlay: true, ...settings } }) },
    "@/lib/trakt/ids": { stremioIdToTraktTarget: () => ({ ok: false }) },
    "@/lib/view": {
      useScrollMemory() {},
      useView: () => ({
        goBack() {},
        openPicker: () => calls.push("play"),
        openSettings: () => calls.push("settings"),
      }),
    },
    "@/lib/providers/harbor-imdb": { harborImdbEpisodes: async () => new Map() },
    "@/views/detail/pill": { Pill: ({ children }) => h("span", null, children) },
  };
  mocks["@/views/detail/play-mode-hint"] = load("src/views/detail/play-mode-hint.tsx", mocks);
  const { EpisodeDetailView: View } = load("src/views/episode-detail.tsx", mocks);
  const App = () => {
    redraw = React.useReducer((n) => n + 1, 0)[1];
    return h(View, { seriesId: "tt1", season: 1, episode: 2, seriesMeta: SERIES });
  };
  await withDomPage(async (page) => {
    await page.render(h(App));
    await page.act(async () => {});
    const buttons = () => [...page.document.querySelectorAll("button")];
    await run({
      calls,
      title: () => [...page.document.querySelectorAll("p")].find((p) => p.textContent === TITLE),
      play: () => buttons().find((b) => b.textContent.includes("Play Episode")),
      press: (find) => page.act(() => buttons().find(find).click()),
    });
  });
}

test("the tip about the play button has a line of its own under the buttons", async () => {
  await openEpisode({}, async ({ title, play }) => {
    assert.ok(title() && play());
    // Laid over the page it would hide what is there: above the button the facts of the title.
    let shared = title();
    for (; !shared.contains(play()); shared = shared.parentElement)
      assert.doesNotMatch(shared.className, /(^|\s)(absolute|fixed)(\s|$)/);
    assert.ok(play().compareDocumentPosition(title()) & 4, "after the button");
    assert.doesNotMatch(shared.className, /(^|\s)(inline-)?flex(\s|$)/, "not in the buttons' line");
  });
});

test("the tip goes with its cross and with the first press on play", async () => {
  await openEpisode({}, async ({ calls, title, press }) => {
    await press((b) => b.getAttribute("aria-label") === "Dismiss");
    assert.ok(!title());
    assert.deepEqual(calls, []);
  });
  await openEpisode({}, async ({ calls, title, press }) => {
    await press((b) => b.textContent.includes("Play Episode"));
    assert.ok(!title());
    assert.deepEqual(calls, ["play"]);
  });
  await openEpisode({}, async ({ calls, title, press }) => {
    await press((b) => b.textContent === "Open settings");
    assert.ok(title());
    assert.deepEqual(calls, ["settings"]);
  });
});

test("somebody who picks the source by hand sees no tip", async () => {
  await openEpisode({ instantPlay: false }, async ({ title, play }) => {
    assert.ok(play());
    assert.ok(!title());
  });
});
