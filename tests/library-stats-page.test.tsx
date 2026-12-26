import assert from "node:assert/strict";
import test from "node:test";
import { evaluateModule, withDomPage } from "./helpers/module-dom.ts";

const card = (name: string) => () => <i data-card={name} />;
const stats = { source: "local", totalPlays: 3, topTitles: [], posters: {} };

function statsPage() {
  const runs: Array<{ traktConnected: boolean; answer: () => void }> = [];
  const trakt = { isConnected: false };
  const profiles = { activeId: "first" };
  const { WrappedView } = evaluateModule("src/views/wrapped.tsx", {
    "lucide-react": { ArrowLeft: () => null },
    "@/lib/i18n": { useT: () => (text: string) => text },
    "@/lib/settings": { useSettings: () => ({ settings: {} }) },
    "@/lib/profiles": { useProfiles: () => profiles },
    "@/lib/view": { useView: () => ({ setView() {}, openMeta() {}, goBack() {} }) },
    "@/lib/trakt/provider": { useTrakt: () => trakt },
    "@/lib/wrapped/aggregate": { aggregateWrapped: () => stats },
    "@/lib/wrapped/collect": {
      collectWatchEvents: ({ traktConnected }: { traktConnected: boolean }) =>
        new Promise((resolve) => {
          runs.push({
            traktConnected,
            answer: () => resolve({ events: [{}], source: "local" }),
          });
        }),
    },
    "@/lib/wrapped/enrich": { enrichTopTitles: async () => ({}) },
    "./wrapped/cards": Object.fromEntries(
      [
        "ActorsCard",
        "GenresCard",
        "HeatmapCard",
        "HeroCard",
        "HighlightsCard",
        "SplitCard",
        "TopTitlesCard",
        "WrappedEmpty",
      ].map((name) => [name, card(name)]),
    ),
  });
  return { WrappedView, runs, trakt, profiles };
}

const cards = (document: Document) => document.querySelectorAll("[data-card]").length;

test("Stats left and opened again while it counts still ends with its cards", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const { WrappedView, runs } = statsPage();
    await render(<WrappedView active />);
    assert.equal(cards(document), 0);
    await render(<WrappedView active={false} />);
    await render(<WrappedView active />);
    await act(() => runs.forEach((run) => run.answer()));
    assert.equal(cards(document), 7);
  });
});

test("Trakt that connects while Stats counts is asked too", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const { WrappedView, runs, trakt } = statsPage();
    await render(<WrappedView active />);
    trakt.isConnected = true;
    await render(<WrappedView active />);
    await act(() => runs.forEach((run) => run.answer()));
    assert.equal(runs.at(-1)?.traktConnected, true);
    assert.equal(cards(document), 7);
  });
});

test("Trakt that connects after Stats has counted is asked as well", async () => {
  await withDomPage(async ({ render, act }) => {
    const { WrappedView, runs, trakt } = statsPage();
    await render(<WrappedView active />);
    await act(() => runs[0].answer());
    trakt.isConnected = true;
    await render(<WrappedView active />);
    assert.deepEqual(
      runs.map((run) => run.traktConnected),
      [false, true],
    );
  });
});

test("Stats that has its numbers does not count again when one comes back to it", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const { WrappedView, runs } = statsPage();
    await render(<WrappedView active />);
    await act(() => runs[0].answer());
    await render(<WrappedView active={false} />);
    await render(<WrappedView active />);
    assert.equal(runs.length, 1);
    assert.equal(cards(document), 7);
  });
});

test("Stats that is open while the profile changes counts for the new one", async () => {
  await withDomPage(async ({ document, render, act }) => {
    const { WrappedView, runs, profiles } = statsPage();
    await render(<WrappedView active />);
    await act(() => runs[0].answer());
    profiles.activeId = "second";
    await render(<WrappedView active />);
    assert.equal(cards(document), 0, "the numbers of the first one are gone at once");
    await act(() => runs[1]?.answer());
    assert.equal(runs.length, 2);
    assert.equal(cards(document), 7);
  });
});
